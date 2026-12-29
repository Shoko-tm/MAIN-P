from __future__ import annotations

import asyncio
import logging
import re
import struct
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from pathlib import Path
from urllib.parse import urljoin, urlparse

import httpx
from bs4 import BeautifulSoup, Tag

from app.core.ege_specs import SUBJECT_SPECS
from tools.fipi_pipeline.schemas import (
    ScrapedTaskRecord,
    ScrapeResult,
    SubjectSlug,
    TaskAttachmentRecord,
)

logger = logging.getLogger(__name__)

FIPI_PROJECT_IDS: dict[str, str] = {
    slug: spec.fipi_project_id
    for slug, spec in SUBJECT_SPECS.items()
    if spec.fipi_project_id
}

ANTIBOT_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(r"cf-turnstile", re.IGNORECASE),
    re.compile(r"g-recaptcha", re.IGNORECASE),
    re.compile(r"hcaptcha", re.IGNORECASE),
    re.compile(r"verify\s+you\s+are\s+human", re.IGNORECASE),
    re.compile(r"подтвердите,\s*что\s*вы\s*не\s*робот", re.IGNORECASE),
    re.compile(r"доступ\s+ограничен.*робот", re.IGNORECASE | re.DOTALL),
)

KES_PATTERN = re.compile(r"(?:КЭС[:\s]*)?(\d+(?:\.\d+)*)\s*[—\-:]?\s*(.*)", re.UNICODE)
FIPI_ID_PATTERN = re.compile(r"(?:Номер|ID|ФИПИ)[:\s#]*([0-9A-Za-zА-Яа-я_-]{4,32})", re.UNICODE)
QBLOCK_ID_RE = re.compile(r"^q([0-9A-Za-z_-]{4,32})$")
SHOW_PICTURE_RE = re.compile(r"ShowPicture\w*\(\s*['\"]([^'\"]+)['\"]", re.IGNORECASE)
SAFE_FILENAME_RE = re.compile(r"[^0-9A-Za-z._-]+")

ATTACHMENT_EXTENSIONS: frozenset[str] = frozenset(
    {".zip", ".ods", ".xlsx", ".xls", ".odt", ".docx", ".doc", ".txt", ".csv", ".pdf"}
)

PageFetcher = Callable[[SubjectSlug, int], Awaitable[tuple[int, str]]]


class AntiBotDetectedError(RuntimeError):
    """Raised when an HTTP 403/429 status or CAPTCHA/anti-bot page is encountered."""


def detect_antibot_html(html: str) -> bool:
    """Return True if HTML contains CAPTCHA or anti-bot verification markers."""
    return any(pattern.search(html) is not None for pattern in ANTIBOT_PATTERNS)


def check_for_antibot(status_code: int, html: str) -> None:
    """Raise AntiBotDetectedError if status is 403/429 or HTML has CAPTCHA markers."""
    if status_code in (403, 429):
        raise AntiBotDetectedError(
            f"Server returned HTTP {status_code}; halting politely without retry."
        )
    if detect_antibot_html(html):
        raise AntiBotDetectedError(
            "Detected CAPTCHA / anti-bot challenge in HTML; halting immediately."
        )


@dataclass
class ParsedTaskBlock:
    fipi_id: str
    kes_code: str
    topic_title: str
    condition_tag: Tag
    answer_unit: str | None = None
    attachment_refs: list[tuple[str, str]] = field(default_factory=list)


def _is_attachment_path(raw_path: str) -> bool:
    ext = Path(urlparse(raw_path).path).suffix.lower()
    return ext in ATTACHMENT_EXTENSIONS


def _is_small_square_icon(data: bytes) -> bool:
    """Detect tiny FIPI decorative download-arrow icons (e.g. 49x43 PNG/GIF)."""
    if len(data) >= 24 and data[:8] == b"\x89PNG\r\n\x1a\n":
        w, h = struct.unpack(">II", data[16:24])
        return 0 < w <= 64 and 0 < h <= 64 and abs(w - h) <= 16
    if len(data) >= 10 and data[:6] in (b"GIF87a", b"GIF89a"):
        w, h = struct.unpack("<HH", data[6:10])
        return 0 < w <= 64 and 0 < h <= 64 and abs(w - h) <= 16
    return False


def _append_distractor_options(block: Tag, condition_tag: Tag, soup: BeautifulSoup) -> None:
    """Append numbered answer choices from FIPI table.distractors-table into condition_tag."""
    if condition_tag is block:
        return
    distractor_table = block.select_one("table.distractors-table")
    if not isinstance(distractor_table, Tag):
        return
    existing_text = condition_tag.get_text(" ", strip=True)
    if re.search(r"(?:^|\s)1\)\s+\S", existing_text):
        return
    rows = distractor_table.select("tr")
    options: list[str] = []
    for row in rows:
        tds = row.find_all("td", recursive=False)
        if len(tds) >= 3:
            num_txt = re.sub(r"\s+", " ", tds[1].get_text(" ", strip=True)).strip()
            body_html = tds[2].get_text(" ", strip=True)
            if num_txt and body_html:
                options.append(f"{num_txt} {body_html}")
    if not options:
        return
    for opt in options:
        p_tag = soup.new_tag("p")
        p_tag.string = opt
        condition_tag.append(p_tag)


def _extract_fipi_id(block: Tag) -> str | None:
    attr_val = block.get("data-fipi-id")
    if isinstance(attr_val, str) and attr_val.strip():
        return attr_val.strip()

    dom_id = block.get("id")
    if isinstance(dom_id, str):
        id_match = QBLOCK_ID_RE.match(dom_id.strip())
        if id_match:
            return id_match.group(1)

    for selector in (".canselect", ".fipi-id", ".task-id"):
        found = block.select_one(selector)
        if found is not None:
            txt = found.get_text(strip=True)
            if txt:
                return txt

    header_text = block.get_text(" ", strip=True)
    match = FIPI_ID_PATTERN.search(header_text)
    if match:
        return match.group(1).strip()
    return None


def _extract_kes_and_topic(block: Tag) -> tuple[str, str]:
    kes_attr = block.get("data-kes-code")
    topic_attr = block.get("data-topic-title")
    if isinstance(kes_attr, str) and kes_attr.strip():
        return kes_attr.strip(), (topic_attr.strip() if isinstance(topic_attr, str) else "")

    for selector in (".kes-info", ".param-kes", ".topic-info", ".qparam"):
        node = block.select_one(selector)
        if node is not None:
            raw = node.get_text(" ", strip=True)
            match = KES_PATTERN.search(raw)
            if match:
                return match.group(1).strip(), match.group(2).strip()

    next_info: Tag | None = None
    for sib in block.find_next_siblings():
        if not isinstance(sib, Tag):
            continue
        raw_classes = sib.get("class")
        sib_classes: list[str] = (
            [str(c) for c in raw_classes] if isinstance(raw_classes, list) else []
        )
        if sib.name == "div" and "qblock" in sib_classes:
            break
        if "task-info-content" in sib_classes:
            next_info = sib
            break
        found_nested = sib.select_one(".task-info-content")
        if isinstance(found_nested, Tag):
            next_info = found_nested
            break

    if next_info is not None:
        for row in next_info.select("tr"):
            label = row.select_one(".param-name")
            if label is not None and "КЭС" in label.get_text(strip=True):
                val_node = row.select_one(".param-row") or row
                raw_val = val_node.get_text(" ", strip=True)
                match = KES_PATTERN.search(raw_val)
                if match:
                    return match.group(1).strip(), match.group(2).strip()
    return "", ""


def _materialize_show_picture_scripts(
    condition_tag: Tag,
    soup: BeautifulSoup,
) -> list[tuple[str, str]]:
    """
    Convert FIPI inline ShowPictureQ('docs/...') scripts into plain <img> tags for images,
    or extract non-image attachment paths (.zip, .ods, .txt, etc.) for offline mirroring.
    """
    attachment_refs: list[tuple[str, str]] = []
    for script_tag in list(condition_tag.find_all("script")):
        script_text = script_tag.string or script_tag.get_text() or ""
        matches = SHOW_PICTURE_RE.findall(script_text)
        if not matches:
            continue
        for raw_path in matches:
            cleaned = raw_path.strip()
            if _is_attachment_path(cleaned):
                filename = Path(urlparse(cleaned).path).name or "attachment"
                attachment_refs.append((cleaned, filename))
            else:
                img_tag = soup.new_tag("img", src=cleaned)
                script_tag.insert_before(img_tag)
        script_tag.decompose()
    return attachment_refs


def _extract_anchor_attachments(condition_tag: Tag) -> list[tuple[str, str]]:
    """Extract downloadable file links from <a href="..."> inside condition HTML."""
    refs: list[tuple[str, str]] = []
    for a_tag in list(condition_tag.find_all("a", href=True)):
        if not isinstance(a_tag, Tag):
            continue
        href = a_tag.get("href")
        if not isinstance(href, str) or not href.strip():
            continue
        cleaned = href.strip()
        if _is_attachment_path(cleaned):
            display_name = Path(urlparse(cleaned).path).name or a_tag.get_text(strip=True) or "file"
            refs.append((cleaned, display_name))
    return refs


def _extract_answer_unit(block: Tag) -> str | None:
    """Extract a short answer unit (e.g. 'кПа', '%', 'В', 'мг') from FIPI submit-outblock."""
    sub = block.select_one("table.submit-outblock")
    if not isinstance(sub, Tag):
        return None
    if sub.select_one("select, input[type='checkbox'], input[type='radio']") is not None:
        return None
    raw_text = re.sub(r"\s+", " ", sub.get_text(" ", strip=True)).strip()
    if not raw_text or len(raw_text) > 16:
        return None
    if re.search(r"\d\s+\d", raw_text) or raw_text.count(" ") >= 2:
        return None
    return raw_text


def parse_fipi_html_blocks(html: str) -> list[ParsedTaskBlock]:
    """Parse raw FIPI bank HTML into structured task DOM blocks."""
    soup = BeautifulSoup(html, "html.parser")
    candidates = soup.select("[data-fipi-id], div.qblock, div.task-card, div.question-item")
    parsed: list[ParsedTaskBlock] = []
    seen_in_page: set[str] = set()

    for block in candidates:
        fipi_id = _extract_fipi_id(block)
        if not fipi_id or fipi_id in seen_in_page:
            continue
        seen_in_page.add(fipi_id)

        kes_code, topic_title = _extract_kes_and_topic(block)
        answer_unit = _extract_answer_unit(block)
        cond_node = block.select_one(".qtext, .task-text, .condition-body, td.cell_0")
        target_tag = cond_node if isinstance(cond_node, Tag) else block
        script_attachments = _materialize_show_picture_scripts(target_tag, soup)
        if target_tag is not block:
            for extra_script in list(block.find_all("script")):
                extra_text = extra_script.string or extra_script.get_text() or ""
                for raw_path in SHOW_PICTURE_RE.findall(extra_text):
                    cleaned = raw_path.strip()
                    if _is_attachment_path(cleaned):
                        filename = Path(urlparse(cleaned).path).name or "attachment"
                        script_attachments.append((cleaned, filename))
        _append_distractor_options(block, target_tag, soup)
        anchor_attachments = _extract_anchor_attachments(target_tag)

        seen_hrefs: set[str] = set()
        combined_attachments: list[tuple[str, str]] = []
        for raw_href, name in script_attachments + anchor_attachments:
            if raw_href not in seen_hrefs:
                seen_hrefs.add(raw_href)
                combined_attachments.append((raw_href, name))

        parsed.append(
            ParsedTaskBlock(
                fipi_id=fipi_id,
                kes_code=kes_code,
                topic_title=topic_title,
                condition_tag=target_tag,
                answer_unit=answer_unit,
                attachment_refs=combined_attachments,
            )
        )
    return parsed


def load_seen_fipi_ids(jsonl_path: Path) -> set[str]:
    """Load already-processed fipi_id values from an existing JSONL checkpoint."""
    seen: set[str] = set()
    if not jsonl_path.exists():
        return seen
    for raw_line in jsonl_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line:
            continue
        try:
            rec = ScrapedTaskRecord.model_validate_json(line)
            seen.add(rec.fipi_id)
        except Exception:
            continue
    return seen


def _build_local_image_filename(fipi_id: str, index: int, remote_url: str, content_type: str) -> str:
    parsed_path = urlparse(remote_url).path
    ext = Path(parsed_path).suffix.lower()
    if ext not in {".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg"}:
        if "jpeg" in content_type or "jpg" in content_type:
            ext = ".jpg"
        elif "gif" in content_type:
            ext = ".gif"
        elif "svg" in content_type:
            ext = ".svg"
        elif "webp" in content_type:
            ext = ".webp"
        else:
            ext = ".png"
    safe_id = SAFE_FILENAME_RE.sub("_", fipi_id).strip("_") or "task"
    return f"{safe_id}_{index}{ext}"


def _build_local_attachment_filename(fipi_id: str, index: int, remote_url: str) -> str:
    parsed_path = Path(urlparse(remote_url).path)
    ext = parsed_path.suffix.lower() or ".bin"
    safe_id = SAFE_FILENAME_RE.sub("_", fipi_id).strip("_") or "task"
    return f"{safe_id}_{index}{ext}"


async def fetch_pages_with_playwright(
    subject_slug: SubjectSlug,
    max_pages: int,
    delay_sec: float,
    base_url: str = "https://ege.fipi.ru",
) -> list[tuple[int, str]]:
    """Drive Chromium headlessly via Playwright to collect raw FIPI bank page HTMLs."""
    from playwright.async_api import async_playwright

    proj_id = FIPI_PROJECT_IDS[subject_slug]
    results: list[tuple[int, str]] = []
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(headless=True)
        context = await browser.new_context(locale="ru-RU")
        page = await context.new_page()
        try:
            for page_num in range(1, max_pages + 1):
                if page_num > 1 and delay_sec > 0:
                    await asyncio.sleep(delay_sec)
                target_url = (
                    f"{base_url.rstrip('/')}/tasks?proj={proj_id}&page={page_num}"
                )
                response = await page.goto(target_url, wait_until="networkidle", timeout=30000)
                status = response.status if response is not None else 200
                html = await page.content()
                check_for_antibot(status, html)
                results.append((status, html))
        finally:
            await context.close()
            await browser.close()
    return results


async def scrape_fipi_tasks(
    *,
    subject_slug: SubjectSlug,
    raw_jsonl_path: Path,
    static_dir: Path,
    max_pages: int = 5,
    delay_sec: float = 1.5,
    base_url: str = "https://ege.fipi.ru",
    http_client: httpx.AsyncClient | None = None,
    page_fetcher: PageFetcher | None = None,
) -> ScrapeResult:
    """
    Scrape FIPI Open Bank pages, mirror images and file attachments locally for 100% offline use,
    append line-by-line to a resumable JSONL checkpoint, and politely halt on anti-bot/403/429.
    """
    seen_ids = load_seen_fipi_ids(raw_jsonl_path)
    raw_jsonl_path.parent.mkdir(parents=True, exist_ok=True)
    subject_images_dir = static_dir / "fipi_images" / subject_slug
    subject_images_dir.mkdir(parents=True, exist_ok=True)
    subject_files_dir = static_dir / "fipi_files" / subject_slug

    owns_client = http_client is None
    default_headers = {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
        "Referer": "https://ege.fipi.ru/bank/",
    }
    client = (
        http_client
        if http_client is not None
        else httpx.AsyncClient(timeout=30.0, headers=default_headers, follow_redirects=True)
    )

    parsed_base = urlparse(base_url)
    is_ege_questions_bank = "ege.fipi.ru" in parsed_base.netloc.lower()
    site_origin = f"{parsed_base.scheme}://{parsed_base.netloc}/" if parsed_base.netloc else base_url

    new_records: list[ScrapedTaskRecord] = []
    skipped_existing = 0
    halted_by_antibot = False
    halt_reason: str | None = None

    playwright_pages: list[tuple[int, str]] | None = None
    if page_fetcher is None and owns_client and not is_ege_questions_bank:
        try:
            playwright_pages = await fetch_pages_with_playwright(
                subject_slug=subject_slug,
                max_pages=max_pages,
                delay_sec=delay_sec,
                base_url=base_url,
            )
        except AntiBotDetectedError as exc:
            halted_by_antibot = True
            halt_reason = str(exc)
            logger.warning("Halting FIPI scrape due to anti-bot gate: %s", exc)
            await client.aclose()
            return ScrapeResult(
                new_records=[],
                skipped_existing=0,
                halted_by_antibot=True,
                halt_reason=halt_reason,
            )

    try:
        with raw_jsonl_path.open("a", encoding="utf-8") as checkpoint_fp:
            for page_num in range(1, max_pages + 1):
                if page_num > 1 and delay_sec > 0 and playwright_pages is None:
                    await asyncio.sleep(delay_sec)

                if is_ege_questions_bank:
                    proj_id = FIPI_PROJECT_IDS[subject_slug]
                    page_url = (
                        f"{site_origin.rstrip('/')}/bank/questions.php"
                        f"?proj={proj_id}&page={page_num - 1}"
                    )
                else:
                    page_url = f"{base_url.rstrip('/')}/{subject_slug}?page={page_num}"
                try:
                    if playwright_pages is not None:
                        if page_num > len(playwright_pages):
                            break
                        status_code, html = playwright_pages[page_num - 1]
                    elif page_fetcher is not None:
                        status_code, html = await page_fetcher(subject_slug, page_num)
                    else:
                        resp = await client.get(page_url)
                        status_code, html = resp.status_code, resp.text

                    check_for_antibot(status_code, html)
                except AntiBotDetectedError as exc:
                    halted_by_antibot = True
                    halt_reason = str(exc)
                    checkpoint_fp.flush()
                    logger.warning("Polite halt on page %d: %s", page_num, exc)
                    break

                blocks = parse_fipi_html_blocks(html)
                if not blocks:
                    break

                for block in blocks:
                    if block.fipi_id in seen_ids:
                        skipped_existing += 1
                        continue

                    rewritten_images: list[str] = []
                    img_tags = block.condition_tag.find_all("img")
                    for idx, img_node in enumerate(img_tags, start=1):
                        if not isinstance(img_node, Tag):
                            continue
                        raw_src = img_node.get("src")
                        if not isinstance(raw_src, str) or not raw_src.strip():
                            continue
                        src_stripped = raw_src.strip()
                        if src_stripped.startswith("docs/") and is_ege_questions_bank:
                            abs_img_url = urljoin(site_origin, src_stripped)
                        else:
                            abs_img_url = urljoin(page_url, src_stripped)
                        img_resp = await client.get(abs_img_url)
                        if img_resp.status_code in (403, 429):
                            halted_by_antibot = True
                            halt_reason = f"Image HTTP {img_resp.status_code} for {abs_img_url}"
                            break
                        if img_resp.status_code == 200:
                            if block.attachment_refs and _is_small_square_icon(img_resp.content):
                                img_node.decompose()
                                continue
                            ctype = img_resp.headers.get("content-type", "image/png")
                            filename = _build_local_image_filename(
                                block.fipi_id, idx, abs_img_url, ctype
                            )
                            dest_path = subject_images_dir / filename
                            dest_path.write_bytes(img_resp.content)
                            public_url = f"/static/fipi_images/{subject_slug}/{filename}"
                            img_node["src"] = public_url
                            rewritten_images.append(public_url)

                    if halted_by_antibot:
                        checkpoint_fp.flush()
                        break

                    mirrored_attachments: list[TaskAttachmentRecord] = []
                    if block.attachment_refs:
                        subject_files_dir.mkdir(parents=True, exist_ok=True)
                    for att_idx, (raw_href, orig_name) in enumerate(block.attachment_refs, start=1):
                        if raw_href.startswith("docs/") and is_ege_questions_bank:
                            abs_att_url = urljoin(site_origin, raw_href)
                        else:
                            abs_att_url = urljoin(page_url, raw_href)
                        att_resp = await client.get(abs_att_url)
                        if att_resp.status_code in (403, 429):
                            halted_by_antibot = True
                            halt_reason = f"Attachment HTTP {att_resp.status_code} for {abs_att_url}"
                            break
                        if att_resp.status_code == 200:
                            local_name = _build_local_attachment_filename(
                                block.fipi_id, att_idx, abs_att_url
                            )
                            dest_file = subject_files_dir / local_name
                            dest_file.write_bytes(att_resp.content)
                            public_att_url = f"/static/fipi_files/{subject_slug}/{local_name}"
                            mirrored_attachments.append(
                                TaskAttachmentRecord(
                                    name=orig_name,
                                    url=public_att_url,
                                    size_bytes=len(att_resp.content),
                                )
                            )

                    if halted_by_antibot:
                        checkpoint_fp.flush()
                        break

                    condition_html = block.condition_tag.decode_contents().strip()
                    record = ScrapedTaskRecord(
                        fipi_id=block.fipi_id,
                        subject_slug=subject_slug,
                        kes_code=block.kes_code,
                        topic_title=block.topic_title,
                        condition_text=condition_html,
                        images=rewritten_images,
                        attachments=mirrored_attachments,
                        answer_unit=block.answer_unit,
                        source_url=page_url,
                    )
                    checkpoint_fp.write(record.model_dump_json() + "\n")
                    checkpoint_fp.flush()
                    seen_ids.add(record.fipi_id)
                    new_records.append(record)

                if halted_by_antibot:
                    break
    finally:
        if owns_client:
            await client.aclose()

    return ScrapeResult(
        new_records=new_records,
        skipped_existing=skipped_existing,
        halted_by_antibot=halted_by_antibot,
        halt_reason=halt_reason,
    )
