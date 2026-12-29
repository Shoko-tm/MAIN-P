from __future__ import annotations

import asyncio
import sqlite3
from pathlib import Path

import httpx
from fastapi.testclient import TestClient

from app.core.ege_specs import SUBJECT_SPECS
from app.services.grading import (
    convert_primary_to_test_score,
    grade_extended_self_check,
    grade_part1_answer,
)


def _login_admin(client: TestClient) -> dict[str, str]:
    from app.core.config import settings

    resp = client.post(
        "/api/v1/auth/login",
        json={
            "login": settings.admin_init_email,
            "password": settings.effective_admin_password,
        },
    )
    assert resp.status_code == 200
    token = resp.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


def test_ac01_five_subjects_registry_and_api(client: TestClient) -> None:
    resp = client.get("/api/v1/subjects")
    assert resp.status_code == 200
    by_slug = {item["slug"]: item for item in resp.json()}

    expected = {
        "math_prof": (19, 32, 235, "test_100"),
        "physics": (26, 45, 235, "test_100"),
        "math_base": (21, 21, 180, "grade_5"),
        "russian": (27, 50, 210, "test_100"),
        "informatics": (27, 29, 235, "test_100"),
    }
    assert set(expected.keys()).issubset(by_slug.keys())

    for slug, (total_kims, max_pts, dur, scale_type) in expected.items():
        subj = by_slug[slug]
        assert subj["total_kim_tasks"] == total_kims
        assert subj["max_primary_score"] == max_pts
        assert subj["default_duration_min"] == dur
        assert subj["scale_type"] == scale_type
        assert len(subj["kim_structure"]) == total_kims
        assert sum(slot["max_primary_score"] for slot in subj["kim_structure"]) == max_pts

    # Every new subject has starter verified tasks covering all KIM numbers
    for slug in ("math_base", "russian", "informatics"):
        tasks_resp = client.get(f"/api/v1/tasks?subject={slug}&page_size=100")
        assert tasks_resp.status_code == 200
        items = tasks_resp.json()["items"]
        kims_present = {t["kim_number"] for t in items}
        expected_kims = set(range(1, expected[slug][0] + 1))
        assert kims_present == expected_kims, f"Missing starter KIM tasks for {slug}"


def test_ac02_text_grading_russian_and_kege() -> None:
    res1 = grade_part1_answer("text", "Несмотря на", "несмотряна|вопреки", 1)
    assert res1.match_status == "correct"
    assert res1.awarded_primary_score == 1
    assert res1.is_correct is True

    res2 = grade_part1_answer("text", "  ВОПРЕКИ! ", "несмотряна|вопреки", 1)
    assert res2.match_status == "correct"
    assert res2.awarded_primary_score == 1

    res3 = grade_part1_answer("text", "несмотря", "несмотряна|вопреки", 1)
    assert res3.match_status == "wrong"
    assert res3.awarded_primary_score == 0
    assert res3.is_correct is False

    res_yo = grade_part1_answer("text", "ёлка", "елка", 1)
    assert res_yo.match_status == "correct"
    assert res_yo.awarded_primary_score == 1

    res_kege2 = grade_part1_answer("text", "W X Y Z", "wxyz", 1)
    assert res_kege2.match_status == "correct"
    assert res_kege2.awarded_primary_score == 1


def test_ac03_multi_number_grading_kege() -> None:
    r_exact = grade_part1_answer("multi_number", "120  450", "120 450", 2)
    assert r_exact.match_status == "correct"
    assert r_exact.awarded_primary_score == 2

    r_semi = grade_part1_answer("multi_number", "120;450", "120 450", 2)
    assert r_semi.match_status == "correct"
    assert r_semi.awarded_primary_score == 2

    r_partial = grade_part1_answer("multi_number", "120 999", "120 450", 2)
    assert r_partial.match_status == "partial"
    assert r_partial.awarded_primary_score == 1
    assert r_partial.is_correct is False

    r_swapped = grade_part1_answer("multi_number", "450 120", "120 450", 2)
    assert r_swapped.match_status == "wrong"
    assert r_swapped.awarded_primary_score == 0

    r_wrong = grade_part1_answer("multi_number", "999 888", "120 450", 2)
    assert r_wrong.match_status == "wrong"
    assert r_wrong.awarded_primary_score == 0

    # 4-token (2 pairs) KEGE 27 partial credit: 1 full pair matched -> 1 pt
    r_pair_partial = grade_part1_answer("multi_number", "10 20 99 88", "10 20 30 40", 2)
    assert r_pair_partial.match_status == "partial"
    assert r_pair_partial.awarded_primary_score == 1

    r_pair_exact = grade_part1_answer("multi_number", "10 20\n30 40", "10 20 30 40", 2)
    assert r_pair_exact.match_status == "correct"
    assert r_pair_exact.awarded_primary_score == 2

    # 1-point multi_number (e.g. KEGE #17) has no partial credit
    r_1pt_partial = grade_part1_answer("multi_number", "12 999", "12 345", 1)
    assert r_1pt_partial.match_status == "wrong"
    assert r_1pt_partial.awarded_primary_score == 0


def test_ac04_five_position_seq_ordered_russian() -> None:
    assert grade_part1_answer("seq_ordered", "35179", "35179", 2).awarded_primary_score == 2
    r1 = grade_part1_answer("seq_ordered", "35178", "35179", 2)
    assert r1.match_status == "partial" and r1.awarded_primary_score == 1
    r2 = grade_part1_answer("seq_ordered", "35278", "35179", 2)
    assert r2.match_status == "partial" and r2.awarded_primary_score == 1
    r3 = grade_part1_answer("seq_ordered", "12345", "35179", 2)
    assert r3.match_status == "wrong" and r3.awarded_primary_score == 0


def test_ac05_conversion_scales_and_22pt_essay() -> None:
    assert convert_primary_to_test_score("math_base", 0, True) == 2
    assert convert_primary_to_test_score("math_base", 6, True) == 2
    assert convert_primary_to_test_score("math_base", 7, True) == 3
    assert convert_primary_to_test_score("math_base", 11, True) == 3
    assert convert_primary_to_test_score("math_base", 12, True) == 4
    assert convert_primary_to_test_score("math_base", 16, True) == 4
    assert convert_primary_to_test_score("math_base", 17, True) == 5
    assert convert_primary_to_test_score("math_base", 21, True) == 5
    assert convert_primary_to_test_score("math_base", 20, False) is None

    assert convert_primary_to_test_score("russian", 0, True) == 0
    assert convert_primary_to_test_score("russian", 10, True) == 24
    assert convert_primary_to_test_score("russian", 15, True) == 36
    assert convert_primary_to_test_score("russian", 50, True) == 100

    assert convert_primary_to_test_score("informatics", 0, True) == 0
    assert convert_primary_to_test_score("informatics", 6, True) == 40
    assert convert_primary_to_test_score("informatics", 29, True) == 100

    essay_ok = grade_extended_self_check(22, 22)
    assert essay_ok.awarded_primary_score == 22
    assert essay_ok.match_status == "self_checked"
    assert essay_ok.is_correct is True
    assert grade_extended_self_check(30, 22).awarded_primary_score == 22

    assert "math_base" in SUBJECT_SPECS
    assert "russian" in SUBJECT_SPECS
    assert "informatics" in SUBJECT_SPECS


def test_ac06_offline_attachments_and_high_score_admin(client: TestClient) -> None:
    headers = _login_admin(client)

    # Create Informatics task #27 with attachment
    create_inf = client.post(
        "/api/v1/admin/tasks",
        headers=headers,
        json={
            "fipi_id": "INF_ATTACH_27",
            "subject_slug": "informatics",
            "kim_number": 27,
            "difficulty": "high",
            "condition_text": "Обработайте данные из приложенного файла.",
            "short_answer": "100 200",
            "attachments": [
                {
                    "name": "27_A.txt",
                    "url": "/static/fipi_files/informatics/demo_27_A.txt",
                    "size_bytes": 512,
                }
            ],
            "status": "verified",
        },
    )
    assert create_inf.status_code == 201, create_inf.text
    created_data = create_inf.json()
    assert created_data["attachments"][0]["name"] == "27_A.txt"
    assert created_data["answer_type"] == "multi_number"
    assert created_data["max_primary_score"] == 2

    # Create Russian essay #27 with max_primary_score=22
    create_rus = client.post(
        "/api/v1/admin/tasks",
        headers=headers,
        json={
            "fipi_id": "RUS_ESSAY_27_TEST",
            "subject_slug": "russian",
            "kim_number": 27,
            "difficulty": "high",
            "condition_text": "Напишите сочинение-рассуждение по прочитанному тексту.",
            "grading_criteria": [{"score": 22, "description": "Максимум по К1–К10"}],
            "status": "verified",
        },
    )
    assert create_rus.status_code == 201, create_rus.text
    assert create_rus.json()["max_primary_score"] == 22
    assert create_rus.json()["part"] == 2

    # Build a variant containing the Informatics task and verify attachments appear on exam sheet
    var_resp = client.post(
        "/api/v1/variants",
        json={
            "subject_slug": "informatics",
            "title": "Проверка КЕГЭ",
            "task_ids": [created_data["id"]],
            "is_full_kim": False,
            "time_limit_min": 30,
        },
    )
    assert var_resp.status_code == 201
    code = var_resp.json()["share_code"]
    sheet = client.get(f"/api/v1/variants/{code}").json()
    assert sheet["tasks"][0]["attachments"][0]["name"] == "27_A.txt"


def test_ac07_fipi_pipeline_attachments_and_cli(tmp_path: Path) -> None:
    from tools.fipi_pipeline.cli import build_parser
    from tools.fipi_pipeline.importer import import_labeled_jsonl
    from tools.fipi_pipeline.schemas import LabeledTaskRecord, TaskAttachmentRecord
    from tools.fipi_pipeline.scraper import scrape_fipi_tasks

    # CLI accepts all 5 subjects
    parser = build_parser()
    for slug in ("math_prof", "physics", "math_base", "russian", "informatics"):
        args = parser.parse_args(["scrape", "--subject", slug])
        assert args.subject == slug

    sample_html = """
    <div id="qINF999" class="qblock">
      <div class="qtext">
        <p>Откройте файл и вычислите сумму.</p>
        <script>ShowPictureQ2WH('docs/B9AC/task_26.zip', 'Скачать архив', 100, 50);</script>
        <a href="docs/B9AC/table_9.ods">Таблица</a>
        <img src="docs/B9AC/graph.png" />
      </div>
    </div>
    """

    async def fake_fetcher(subject: str, page_num: int) -> tuple[int, str]:
        return (200, sample_html) if page_num == 1 else (200, "<html></html>")

    def mock_transport_handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith(".zip"):
            return httpx.Response(200, content=b"PK\x03\x04zipdata", headers={"content-type": "application/zip"})
        if request.url.path.endswith(".ods"):
            return httpx.Response(200, content=b"odsdata", headers={"content-type": "application/octet-stream"})
        return httpx.Response(200, content=b"\x89PNG\r\n", headers={"content-type": "image/png"})

    raw_jsonl = tmp_path / "informatics_raw.jsonl"
    static_dir = tmp_path / "static"

    async def _run() -> None:
        async with httpx.AsyncClient(transport=httpx.MockTransport(mock_transport_handler)) as mock_client:
            res = await scrape_fipi_tasks(
                subject_slug="informatics",
                raw_jsonl_path=raw_jsonl,
                static_dir=static_dir,
                max_pages=1,
                delay_sec=0.0,
                base_url="https://ege.fipi.ru",
                http_client=mock_client,
                page_fetcher=fake_fetcher,
            )
            assert len(res.new_records) == 1
            rec = res.new_records[0]
            assert len(rec.images) == 1
            assert rec.images[0].endswith(".png")
            assert len(rec.attachments) == 2
            att_urls = [a.url for a in rec.attachments]
            assert any(u.startswith("/static/fipi_files/informatics/") and u.endswith(".zip") for u in att_urls)
            assert any(u.startswith("/static/fipi_files/informatics/") and u.endswith(".ods") for u in att_urls)

    asyncio.run(_run())

    # Test importing labeled informatics record with attachments into SQLite
    labeled_path = tmp_path / "informatics_labeled.jsonl"
    rec = LabeledTaskRecord(
        fipi_id="INF999",
        subject_slug="informatics",
        kes_code="2.3",
        topic_title="Обработка данных",
        kim_number=26,
        part=1,
        answer_type="multi_number",
        max_primary_score=2,
        difficulty="high",
        condition_text="Вычислите два числа из файла.",
        images=[],
        attachments=[
            TaskAttachmentRecord(
                name="task_26.zip",
                url="/static/fipi_files/informatics/INF999_1.zip",
                size_bytes=11,
            )
        ],
        short_answer="42 108",
        solution_text="Отсортируем массив...",
        grading_criteria=[],
        confidence=0.95,
    )
    labeled_path.write_text(rec.model_dump_json() + "\n", encoding="utf-8")

    db_file = tmp_path / "pipeline.db"
    summary = import_labeled_jsonl(
        labeled_jsonl_path=labeled_path,
        db_path=db_file,
        verify_above_confidence=0.9,
    )
    assert summary.inserted_tasks == 1
    assert summary.verified_tasks == 1
    with sqlite3.connect(db_file) as conn:
        row = conn.execute(
            "SELECT attachments_json, short_answer FROM tasks WHERE fipi_id = 'INF999'"
        ).fetchone()
        assert row is not None
        assert "task_26.zip" in row[0]
        assert row[1] == "42 108"


def test_labeler_disable_thinking_and_429_retry(tmp_path: Path) -> None:
    from tools.fipi_pipeline.labeler import label_tasks
    from tools.fipi_pipeline.schemas import LabelerConfig, ScrapedTaskRecord

    raw_jsonl = tmp_path / "raw.jsonl"
    labeled_jsonl = tmp_path / "labeled.jsonl"
    rec = ScrapedTaskRecord(
        fipi_id="NV_TEST_1",
        subject_slug="math_base",
        kes_code="1.1",
        topic_title="Вычисления",
        condition_text="Найдите 2 + 2.",
    )
    raw_jsonl.write_text(rec.model_dump_json() + "\n", encoding="utf-8")

    attempts = 0
    seen_payloads: list[dict[str, object]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal attempts
        import json as _json

        attempts += 1
        seen_payloads.append(_json.loads(request.content.decode("utf-8")))
        if attempts == 1:
            return httpx.Response(429, headers={"Retry-After": "0"}, text="rate limited")
        body = {
            "choices": [
                {
                    "message": {
                        "content": _json.dumps(
                            {
                                "fipi_id": "NV_TEST_1",
                                "subject_slug": "math_base",
                                "kes_code": "1.1",
                                "topic_title": "Вычисления",
                                "kim_number": 1,
                                "part": 1,
                                "answer_type": "number",
                                "max_primary_score": 1,
                                "difficulty": "basic",
                                "condition_text": "Найдите $2 + 2$.",
                                "images": [],
                                "attachments": [],
                                "short_answer": "4",
                                "solution_text": "$2 + 2 = 4$.",
                                "grading_criteria": [],
                                "confidence": 0.99,
                            }
                        )
                    }
                }
            ]
        }
        return httpx.Response(200, json=body)

    cfg = LabelerConfig(
        llm_base_url="https://integrate.api.nvidia.com/v1",
        llm_api_key="nvapi-test",
        llm_model="nvidia/nemotron-3.5-super-vl-120b-a12b",
        llm_disable_thinking=True,
    )

    async def _run() -> None:
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as mock_client:
            out = await label_tasks(
                subject_slug="math_base",
                raw_jsonl_path=raw_jsonl,
                labeled_jsonl_path=labeled_jsonl,
                static_dir=tmp_path / "static",
                config=cfg,
                max_tasks=1,
                http_client=mock_client,
            )
            assert len(out) == 1
            assert out[0].short_answer == "4"

    asyncio.run(_run())
    assert attempts == 2
    assert seen_payloads[0].get("chat_template_kwargs") == {"enable_thinking": False}


def test_scraper_extracts_distractors_and_skips_download_arrow_icon(tmp_path: Path) -> None:
    import struct
    import zlib

    from tools.fipi_pipeline.scraper import parse_fipi_html_blocks, scrape_fipi_tasks

    def _make_png(w: int, h: int) -> bytes:
        def _chunk(ctype: bytes, data: bytes) -> bytes:
            crc = zlib.crc32(ctype + data) & 0xFFFFFFFF
            return struct.pack(">I", len(data)) + ctype + data + struct.pack(">I", crc)

        ihdr = struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)
        raw = b"".join(b"\x00" + b"\x00\x00\x00" * w for _ in range(h))
        return b"\x89PNG\r\n\x1a\n" + _chunk(b"IHDR", ihdr) + _chunk(b"IDAT", zlib.compress(raw)) + _chunk(b"IEND", b"")

    rus_html = """
    <div id="qRUS_DIST_1" class="qblock">
      <table>
        <tr><td class="cell_0"><p>Укажите варианты, где НЕ пишется СЛИТНО.</p></td></tr>
        <tr><td>
          <table class="submit-outblock">
            <tr><td>
              <table class="distractors-table">
                <tr class="active-distractor"><td><input type="checkbox"/></td><td> 1) </td><td><p>(не)доумевать</p></td></tr>
                <tr class="active-distractor"><td><input type="checkbox"/></td><td> 2) </td><td><p>(не)красивый, а уродливый</p></td></tr>
              </table>
            </td></tr>
          </table>
        </td></tr>
      </table>
    </div>
    """
    blocks = parse_fipi_html_blocks(rus_html)
    assert len(blocks) == 1
    cond = blocks[0].condition_tag.get_text("\n", strip=True)
    assert "1)" in cond and "(не)доумевать" in cond
    assert "2)" in cond and "(не)красивый, а уродливый" in cond

    icon_png = _make_png(49, 43)
    inf_html = """
    <div id="qINF_ICON_1" class="qblock">
      <table>
        <tr><td class="cell_0">
          <p>Откройте файл.</p>
          <script>ShowPictureQ('docs/B9AC/icon.png');</script>
        </td></tr>
        <tr><td><script>ShowPictureQ2WH('docs/B9AC/data.zip','docs/B9AC/simg.gif','',600,400);</script></td></tr>
      </table>
    </div>
    """

    async def fake_fetcher(subject: str, page_num: int) -> tuple[int, str]:
        return (200, inf_html) if page_num == 1 else (200, "<html></html>")

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith(".zip"):
            return httpx.Response(200, content=b"PK\x03\x04zip", headers={"content-type": "application/zip"})
        return httpx.Response(200, content=icon_png, headers={"content-type": "image/png"})

    async def _run() -> None:
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as mock_client:
            res = await scrape_fipi_tasks(
                subject_slug="informatics",
                raw_jsonl_path=tmp_path / "inf_raw.jsonl",
                static_dir=tmp_path / "static",
                max_pages=1,
                delay_sec=0.0,
                base_url="https://ege.fipi.ru",
                http_client=mock_client,
                page_fetcher=fake_fetcher,
            )
            assert len(res.new_records) == 1
            rec = res.new_records[0]
            assert len(rec.attachments) == 1
            assert rec.images == []
            assert "<img" not in rec.condition_text.lower()

    asyncio.run(_run())


def test_gzip_compression_and_immutable_assets_cache_header(client: TestClient) -> None:
    resp = client.get("/api/v1/subjects", headers={"Accept-Encoding": "gzip"})
    assert resp.status_code == 200
    assert resp.headers.get("content-encoding") == "gzip"

    # When frontend/dist/assets has a built JS bundle, check gzip + immutable Cache-Control
    assets_dir = Path(__file__).resolve().parents[2] / "frontend" / "dist" / "assets"
    js_files = sorted(assets_dir.glob("*.js")) if assets_dir.is_dir() else []
    if js_files:
        asset_resp = client.get(
            f"/assets/{js_files[0].name}",
            headers={"Accept-Encoding": "gzip"},
        )
        assert asset_resp.status_code == 200
        assert asset_resp.headers.get("content-encoding") == "gzip"
        assert "immutable" in asset_resp.headers.get("cache-control", "")
        assert "max-age=31536000" in asset_resp.headers.get("cache-control", "")



