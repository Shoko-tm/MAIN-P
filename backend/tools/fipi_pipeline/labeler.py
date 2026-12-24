from __future__ import annotations

import asyncio
import base64
import json
import logging
import re
from pathlib import Path
from typing import Any

import httpx

from tools.fipi_pipeline.schemas import (
    LabeledTaskRecord,
    LabelerConfig,
    ScrapedTaskRecord,
    SubjectSlug,
)

logger = logging.getLogger(__name__)

THINK_TAG_RE = re.compile(r"<think>.*?</think>", flags=re.DOTALL | re.IGNORECASE)
CODE_FENCE_RE = re.compile(r"^```(?:json)?\s*|\s*```$", flags=re.IGNORECASE)
INLINE_PAREN_TEX_RE = re.compile(r"\\\((.+?)\\\)", flags=re.DOTALL)
BLOCK_BRACKET_TEX_RE = re.compile(r"\\\[(.+?)\\\]", flags=re.DOTALL)


def normalize_latex_delimiters(text: str) -> str:
    """Convert \\(...\\) and \\[...\\] delimiters into KaTeX $...$ and $$...$$."""
    text = BLOCK_BRACKET_TEX_RE.sub(lambda m: f"$${m.group(1).strip()}$$", text)
    text = INLINE_PAREN_TEX_RE.sub(lambda m: f"${m.group(1).strip()}$", text)
    return text

MIME_BY_SUFFIX: dict[str, str] = {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".gif": "image/gif",
    ".webp": "image/webp",
    ".svg": "image/svg+xml",
}

SYSTEM_PROMPT = """Ты — эксперт предметной комиссии ЕГЭ-2026 по профильной математике и физике.
Преобразуй задание из Открытого банка ФИПИ в строго валидный JSON без пояснений вне JSON.
Обязательные поля JSON:
- fipi_id (строка)
- subject_slug ("math_prof" или "physics")
- kes_code (код КЭС, например "1.2")
- topic_title (название темы)
- kim_number (номер задания КИМ ЕГЭ-2026: 1..19 для math_prof, 1..26 для physics)
- part (1 или 2)
- answer_type ("number", "seq_ordered", "seq_unordered" или "extended")
- max_primary_score (1..4)
- difficulty ("basic", "medium" или "high")
- condition_text (чистый текст условия; формулы LaTeX оформляй СТРОГО через $...$ и $$...$$, без \\(...\\) и \\[...\\])
- images (массив локальных URL изображений)
- short_answer (СТРОКА краткого ответа для части 1, например "4" или "0.25", или null для части 2)
- solution_text (подробное пошаговое решение; формулы LaTeX СТРОГО через $...$ и $$...$$)
- grading_criteria (массив [{"score": int, "description": str}] для части 2, иначе [])
- confidence (число от 0.0 до 1.0)

Правила формата краткого ответа (Часть 1): только число (десятичная точка ".") или последовательность цифр без пробелов, единиц измерения и знаков ";".

Точная карта номеров КИМ ЕГЭ-2026:
1) math_prof (1..19):
   Часть 1 (number, 1 балл): №1 планиметрия; №2 векторы; №3 стереометрия; №4 начала теории вероятностей; №5 вероятности сложных событий; №6 простейшие уравнения; №7 вычисления и преобразования выражений; №8 производная и первообразная (графики); №9 задачи с прикладным содержанием; №10 текстовые задачи; №11 графики функций; №12 наибольшее/наименьшее значение функции.
   Часть 2 (extended): №13 уравнения (2 б.); №14 стереометрия (3->2 б. в нашей схеме); №15 неравенства (2 б.); №16 экономическая задача (2 б.); №17 планиметрия (4 б.); №18 задача с параметром (4 б.); №19 числа и их свойства (4 б.).
2) physics (1..26):
   Часть 1: №1 кинематика (1 б., number); №2 динамика (1 б., number); №3 статика/законы сохранения (1 б., number); №4 колебания/волны (1 б., number); №5 механика 2 верных утверждения (2 б., seq_unordered); №6 механика соответствие/изменение величин (2 б., seq_ordered); №7 МКТ/газы (1 б., number); №8 термодинамика/КПД (1 б., number); №9 МКТ/термодинамика 2 утверждения (2 б., seq_unordered); №10 МКТ/термодинамика соответствие (2 б., seq_ordered); №11 электродинамика/цепи (1 б., number); №12 магнетизм/оптика (1 б., number); №13 оптика/колебания (1 б., number); №14 электродинамика соответствие (2 б., seq_ordered); №15 электродинамика 2 утверждения (2 б., seq_unordered); №16 квантовая/ядерная физика (1 б., number); №17 квантовая соответствие (2 б., seq_ordered); №18 выбор верных утверждений о физических явлениях (2 б., seq_unordered); №19 показания приборов/погрешность (1 б., number); №20 планирование эксперимента (1 б., number).
   Часть 2 (extended): №21 качественная задача (3 б.); №22-№23 расчётные задачи повышенного уровня (2 б.); №24-№25 расчётные задачи высокого уровня (3 б.); №26 механика с обоснованием (4 б.).
"""


def strip_reasoning_and_fences(raw_text: str) -> str:
    """Strip <think>...</think> blocks and markdown code fences before JSON parsing."""
    cleaned = THINK_TAG_RE.sub("", raw_text).strip()
    if cleaned.startswith("```"):
        cleaned = CODE_FENCE_RE.sub("", cleaned).strip()
    first_brace = cleaned.find("{")
    last_brace = cleaned.rfind("}")
    if first_brace != -1 and last_brace != -1 and last_brace > first_brace:
        return cleaned[first_brace : last_brace + 1]
    return cleaned


def _load_seen_labeled_ids(labeled_jsonl_path: Path) -> set[str]:
    seen: set[str] = set()
    if not labeled_jsonl_path.exists():
        return seen
    for raw_line in labeled_jsonl_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line:
            continue
        try:
            obj = json.loads(line)
            fipi_id = obj.get("fipi_id")
            if isinstance(fipi_id, str) and fipi_id:
                seen.add(fipi_id)
        except Exception:
            continue
    return seen


def _encode_local_image_as_data_uri(public_image_url: str, static_dir: Path) -> str | None:
    rel_str = public_image_url.removeprefix("/static/").lstrip("/")
    file_path = static_dir / Path(rel_str)
    if not file_path.exists():
        return None
    # Prefer sibling .png sidecar for .gif images (better support & faster on vision gateways)
    if file_path.suffix.lower() == ".gif":
        png_sidecar = file_path.with_suffix(".png")
        if png_sidecar.exists():
            file_path = png_sidecar
    mime = MIME_BY_SUFFIX.get(file_path.suffix.lower(), "image/png")
    b64 = base64.b64encode(file_path.read_bytes()).decode("ascii")
    return f"data:{mime};base64,{b64}"


def _build_user_message_content(
    record: ScrapedTaskRecord,
    static_dir: Path,
    first_pass_draft: LabeledTaskRecord | None = None,
) -> str | list[dict[str, Any]]:
    prompt_lines = [
        f"Предмет (subject_slug): {record.subject_slug}",
        f"ФИПИ ID (fipi_id): {record.fipi_id}",
        f"Код КЭС (kes_code): {record.kes_code or '1.1'}",
        f"Тема (topic_title): {record.topic_title or 'Общий раздел'}",
        f"Изображения (images): {json.dumps(record.images, ensure_ascii=False)}",
        f"Исходный HTML условия:\n{record.condition_text}",
    ]
    if first_pass_draft is not None:
        prompt_lines.append(
            "Перепроверь математическую/физическую строгость решения, критериев оценивания и ответа "
            f"для черновика:\n{first_pass_draft.model_dump_json()}"
        )
    text_prompt = "\n".join(prompt_lines)

    if not record.images:
        return text_prompt

    blocks: list[dict[str, Any]] = [{"type": "text", "text": text_prompt}]
    for img_url in record.images:
        data_uri = _encode_local_image_as_data_uri(img_url, static_dir)
        if data_uri is not None:
            blocks.append({"type": "image_url", "image_url": {"url": data_uri}})
    return blocks if len(blocks) > 1 else text_prompt


async def _call_chat_completion(
    *,
    client: httpx.AsyncClient,
    config: LabelerConfig,
    model: str,
    user_content: str | list[dict[str, Any]],
    source_record: ScrapedTaskRecord,
) -> LabeledTaskRecord:
    endpoint = f"{config.llm_base_url.rstrip('/')}/chat/completions"
    headers = {
        "Authorization": f"Bearer {config.llm_api_key}",
        "Content-Type": "application/json",
    }
    payload: dict[str, Any] = {
        "model": model,
        "temperature": 0.1,
        "messages": [
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": user_content},
        ],
    }
    response: httpx.Response | None = None
    for attempt in range(3):
        response = await client.post(endpoint, headers=headers, json=payload)
        if response.status_code in (502, 503, 504) and attempt < 2:
            await asyncio.sleep(1.5 * (attempt + 1))
            continue
        response.raise_for_status()
        break
    assert response is not None
    data = response.json()
    raw_content: str = data["choices"][0]["message"]["content"]
    cleaned_json = strip_reasoning_and_fences(raw_content)
    parsed_dict: dict[str, Any] = json.loads(cleaned_json)

    # Guarantee source identity, KaTeX delimiters, and mirrored image paths cannot drift
    parsed_dict["fipi_id"] = source_record.fipi_id
    parsed_dict["subject_slug"] = source_record.subject_slug
    if isinstance(parsed_dict.get("condition_text"), str):
        parsed_dict["condition_text"] = normalize_latex_delimiters(parsed_dict["condition_text"])
    if isinstance(parsed_dict.get("solution_text"), str):
        parsed_dict["solution_text"] = normalize_latex_delimiters(parsed_dict["solution_text"])
    if not parsed_dict.get("answer_unit") and source_record.answer_unit:
        parsed_dict["answer_unit"] = source_record.answer_unit
    if not parsed_dict.get("images") and source_record.images:
        parsed_dict["images"] = list(source_record.images)
    if not parsed_dict.get("kes_code") and source_record.kes_code:
        parsed_dict["kes_code"] = source_record.kes_code
    if not parsed_dict.get("topic_title") and source_record.topic_title:
        parsed_dict["topic_title"] = source_record.topic_title

    return LabeledTaskRecord.model_validate(parsed_dict)


async def _label_single_record(
    *,
    client: httpx.AsyncClient,
    config: LabelerConfig,
    record: ScrapedTaskRecord,
    static_dir: Path,
    recheck_hard: bool,
) -> LabeledTaskRecord:
    user_content = _build_user_message_content(record, static_dir)
    has_multimodal_block = isinstance(user_content, list)
    first_model = config.llm_vision_model if has_multimodal_block else config.llm_model

    labeled = await _call_chat_completion(
        client=client,
        config=config,
        model=first_model,
        user_content=user_content,
        source_record=record,
    )

    if recheck_hard and (labeled.part == 2 or labeled.confidence < 0.85):
        recheck_content = _build_user_message_content(
            record, static_dir, first_pass_draft=labeled
        )
        labeled = await _call_chat_completion(
            client=client,
            config=config,
            model=config.llm_hard_model,
            user_content=recheck_content,
            source_record=record,
        )
    return labeled


async def label_tasks(
    *,
    subject_slug: SubjectSlug,
    raw_jsonl_path: Path,
    labeled_jsonl_path: Path,
    static_dir: Path,
    config: LabelerConfig,
    max_tasks: int = 20,
    recheck_hard: bool = False,
    concurrency: int = 1,
    skip_errors: bool = False,
    http_client: httpx.AsyncClient | None = None,
) -> list[LabeledTaskRecord]:
    """
    Auto-label raw FIPI tasks using 3-tier OpenAI-compatible model routing:
      - Tasks with images -> config.llm_vision_model (with base64 image_url blocks)
      - Text-only tasks   -> config.llm_model
      - Optional --recheck-hard second pass -> config.llm_hard_model when part==2 or confidence<0.85
    Enforces a strict max_tasks budget cap and persists a resumable JSONL checkpoint.
    """
    if max_tasks < 1:
        raise ValueError("max_tasks must be >= 1 to enforce a strict token budget cap.")
    if concurrency < 1:
        raise ValueError("concurrency must be >= 1.")
    if not raw_jsonl_path.exists():
        return []

    seen_ids = _load_seen_labeled_ids(labeled_jsonl_path)
    labeled_jsonl_path.parent.mkdir(parents=True, exist_ok=True)

    candidates: list[ScrapedTaskRecord] = []
    for raw_line in raw_jsonl_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line:
            continue
        rec = ScrapedTaskRecord.model_validate_json(line)
        if rec.subject_slug == subject_slug and rec.fipi_id not in seen_ids:
            candidates.append(rec)
            if len(candidates) >= max_tasks:
                break

    if not candidates:
        return []

    owns_client = http_client is None
    client = http_client if http_client is not None else httpx.AsyncClient(timeout=120.0)

    newly_labeled: list[LabeledTaskRecord] = []
    try:
        with labeled_jsonl_path.open("a", encoding="utf-8") as out_fp:
            if concurrency == 1:
                for record in candidates:
                    try:
                        labeled = await _label_single_record(
                            client=client,
                            config=config,
                            record=record,
                            static_dir=static_dir,
                            recheck_hard=recheck_hard,
                        )
                    except Exception as exc:
                        if not skip_errors:
                            raise
                        logger.warning("Skipping %s due to error: %s", record.fipi_id, exc)
                        print(f"[SKIP] {record.fipi_id}: {type(exc).__name__}: {exc}", flush=True)
                        continue
                    out_fp.write(labeled.model_dump_json() + "\n")
                    out_fp.flush()
                    seen_ids.add(labeled.fipi_id)
                    newly_labeled.append(labeled)
            else:
                semaphore = asyncio.Semaphore(concurrency)

                async def _worker(rec: ScrapedTaskRecord) -> LabeledTaskRecord | None:
                    async with semaphore:
                        try:
                            return await _label_single_record(
                                client=client,
                                config=config,
                                record=rec,
                                static_dir=static_dir,
                                recheck_hard=recheck_hard,
                            )
                        except Exception as exc:
                            if not skip_errors:
                                raise
                            logger.warning("Skipping %s due to error: %s", rec.fipi_id, exc)
                            print(f"[SKIP] {rec.fipi_id}: {type(exc).__name__}: {exc}", flush=True)
                            return None

                coros = [_worker(rec) for rec in candidates]
                for fut in asyncio.as_completed(coros):
                    labeled_opt = await fut
                    if labeled_opt is None:
                        continue
                    out_fp.write(labeled_opt.model_dump_json() + "\n")
                    out_fp.flush()
                    seen_ids.add(labeled_opt.fipi_id)
                    newly_labeled.append(labeled_opt)
    finally:
        if owns_client:
            await client.aclose()

    return newly_labeled
