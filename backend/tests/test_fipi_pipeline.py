from __future__ import annotations

import asyncio
import base64
import json
import sqlite3
from pathlib import Path
from typing import Any

import httpx
import pytest
from pydantic import ValidationError

from tools.fipi_pipeline.cli import main as cli_main
from tools.fipi_pipeline.importer import import_labeled_jsonl
from tools.fipi_pipeline.labeler import label_tasks, strip_reasoning_and_fences
from tools.fipi_pipeline.schemas import (
    LabeledTaskRecord,
    LabelerConfig,
    ScrapedTaskRecord,
)
from tools.fipi_pipeline.scraper import (
    AntiBotDetectedError,
    check_for_antibot,
    scrape_fipi_tasks,
)

FIXTURES_DIR = Path(__file__).parent / "fixtures"
# Minimal valid 1x1 transparent PNG bytes for offline multimodal testing
TINY_PNG_BYTES = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="
)


# ---------------------------------------------------------------------------
# AC-01: HTML extraction + local image mirroring + offline path rewriting
# ---------------------------------------------------------------------------
def test_ac01_scrape_html_and_rewrite_offline_images(tmp_path: Path) -> None:
    async def _run() -> None:
        page1_html = (FIXTURES_DIR / "fipi_math_page1.html").read_text(encoding="utf-8")
        raw_jsonl = tmp_path / "data" / "raw" / "math_prof_raw.jsonl"
        static_dir = tmp_path / "static"

        requested_urls: list[str] = []

        def handler(request: httpx.Request) -> httpx.Response:
            requested_urls.append(str(request.url))
            if request.url.path.endswith("/bank/math_prof"):
                return httpx.Response(200, text=page1_html)
            if request.url.path.endswith("7F2D9E_graph.png"):
                return httpx.Response(
                    200,
                    content=TINY_PNG_BYTES,
                    headers={"content-type": "image/png"},
                )
            return httpx.Response(404, text="Not Found")

        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
            result = await scrape_fipi_tasks(
                subject_slug="math_prof",
                raw_jsonl_path=raw_jsonl,
                static_dir=static_dir,
                max_pages=1,
                delay_sec=0.0,
                base_url="https://os.fipi.ru/bank/",
                http_client=client,
            )

        assert result.halted_by_antibot is False
        assert len(result.new_records) == 2

        rec1, rec2 = result.new_records
        assert rec1.fipi_id == "4A9B1C"
        assert rec1.kes_code == "1.2"
        assert rec1.topic_title == "Логарифмические уравнения"
        assert rec1.images == []

        assert rec2.fipi_id == "7F2D9E"
        assert rec2.kes_code == "2.1"
        assert len(rec2.images) == 1
        rewritten_url = rec2.images[0]
        assert rewritten_url.startswith("/static/fipi_images/math_prof/")
        assert rewritten_url.endswith(".png")
        assert rewritten_url in rec2.condition_text
        assert "../docs/EA/" not in rec2.condition_text

        saved_img_path = static_dir / rewritten_url.removeprefix("/static/")
        assert saved_img_path.exists()
        assert saved_img_path.read_bytes() == TINY_PNG_BYTES

        lines = raw_jsonl.read_text(encoding="utf-8").strip().splitlines()
        assert len(lines) == 2
        parsed_back = ScrapedTaskRecord.model_validate_json(lines[1])
        assert parsed_back.fipi_id == "7F2D9E"

    asyncio.run(_run())


# ---------------------------------------------------------------------------
# AC-02: Scraper JSONL checkpoint resume (skips already-scraped fipi_id)
# ---------------------------------------------------------------------------
def test_ac02_scraper_resumes_and_skips_existing_fipi_ids(tmp_path: Path) -> None:
    async def _run() -> None:
        page1_html = (FIXTURES_DIR / "fipi_math_page1.html").read_text(encoding="utf-8")
        raw_jsonl = tmp_path / "data" / "raw" / "math_prof_raw.jsonl"
        raw_jsonl.parent.mkdir(parents=True, exist_ok=True)
        static_dir = tmp_path / "static"

        existing = ScrapedTaskRecord(
            fipi_id="4A9B1C",
            subject_slug="math_prof",
            kes_code="1.2",
            topic_title="Логарифмические уравнения",
            condition_text="<p>Уже сохранено</p>",
            images=[],
        )
        raw_jsonl.write_text(existing.model_dump_json() + "\n", encoding="utf-8")

        image_downloads = 0

        def handler(request: httpx.Request) -> httpx.Response:
            nonlocal image_downloads
            if "7F2D9E_graph.png" in request.url.path:
                image_downloads += 1
                return httpx.Response(200, content=TINY_PNG_BYTES)
            return httpx.Response(200, text=page1_html)

        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
            result = await scrape_fipi_tasks(
                subject_slug="math_prof",
                raw_jsonl_path=raw_jsonl,
                static_dir=static_dir,
                max_pages=1,
                delay_sec=0.0,
                base_url="https://os.fipi.ru/bank/",
                http_client=client,
            )

        assert result.skipped_existing == 1
        assert [r.fipi_id for r in result.new_records] == ["7F2D9E"]
        assert image_downloads == 1

        all_lines = raw_jsonl.read_text(encoding="utf-8").strip().splitlines()
        assert len(all_lines) == 2
        assert [json.loads(line)["fipi_id"] for line in all_lines] == ["4A9B1C", "7F2D9E"]

    asyncio.run(_run())


# ---------------------------------------------------------------------------
# AC-03: Polite anti-bot / CAPTCHA / 403 / 429 halt preserving checkpoint
# ---------------------------------------------------------------------------
def test_ac03_antibot_halt_preserves_checkpoint(tmp_path: Path) -> None:
    async def _run() -> None:
        page1_html = (FIXTURES_DIR / "fipi_math_page1.html").read_text(encoding="utf-8")
        captcha_html = (FIXTURES_DIR / "fipi_captcha_block.html").read_text(encoding="utf-8")

        with pytest.raises(AntiBotDetectedError):
            check_for_antibot(429, "<html>Too Many Requests</html>")

        with pytest.raises(AntiBotDetectedError):
            check_for_antibot(200, captcha_html)

        raw_jsonl = tmp_path / "data" / "raw" / "math_prof_raw.jsonl"
        static_dir = tmp_path / "static"
        pages_fetched: list[int] = []

        def handler(request: httpx.Request) -> httpx.Response:
            if "7F2D9E_graph.png" in request.url.path:
                return httpx.Response(200, content=TINY_PNG_BYTES)
            page_num = int(request.url.params.get("page", "1"))
            pages_fetched.append(page_num)
            if page_num == 1:
                return httpx.Response(200, text=page1_html)
            if page_num == 2:
                return httpx.Response(200, text=captcha_html)
            return httpx.Response(200, text="<html></html>")

        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
            result = await scrape_fipi_tasks(
                subject_slug="math_prof",
                raw_jsonl_path=raw_jsonl,
                static_dir=static_dir,
                max_pages=4,
                delay_sec=0.0,
                base_url="https://os.fipi.ru/bank/",
                http_client=client,
            )

        # Halted immediately at page 2 without fetching pages 3 or 4
        assert result.halted_by_antibot is True
        assert pages_fetched == [1, 2]
        saved_lines = raw_jsonl.read_text(encoding="utf-8").strip().splitlines()
        assert len(saved_lines) == 2

    asyncio.run(_run())


# ---------------------------------------------------------------------------
# AC-04: 3-Tier LLM routing (text vs vision base64 vs hard recheck) + <think> stripping
# ---------------------------------------------------------------------------
def test_ac04_three_tier_llm_routing_multimodal_and_think_stripping(
    tmp_path: Path,
) -> None:
    async def _run() -> None:
        raw_with_think = (
            "<think>\nLet us solve log_2(x+3)=4 => x+3=16 => x=13.\n</think>\n"
            '```json\n{"answer": 13}\n```'
        )
        assert json.loads(strip_reasoning_and_fences(raw_with_think)) == {"answer": 13}

        static_dir = tmp_path / "static"
        img_rel = Path("fipi_images/math_prof/7F2D9E_1.png")
        img_full = static_dir / img_rel
        img_full.parent.mkdir(parents=True, exist_ok=True)
        img_full.write_bytes(TINY_PNG_BYTES)

        raw_jsonl = tmp_path / "math_prof_raw.jsonl"
        labeled_jsonl = tmp_path / "math_prof_labeled.jsonl"

        task_text_part2 = ScrapedTaskRecord(
            fipi_id="TASK_P2",
            subject_slug="math_prof",
            kes_code="1.4",
            topic_title="Тригонометрические уравнения",
            condition_text="Решите уравнение $\\sin 2x = \\cos x$ и укажите корни на $[0; \\pi]$.",
            images=[],
        )
        task_vision_part1 = ScrapedTaskRecord(
            fipi_id="7F2D9E",
            subject_slug="math_prof",
            kes_code="2.1",
            topic_title="Производная на графике",
            condition_text="Найдите значение производной $f'(x_0)$.",
            images=["/static/fipi_images/math_prof/7F2D9E_1.png"],
        )
        raw_jsonl.write_text(
            "\n".join(
                [
                    task_text_part2.model_dump_json(),
                    task_vision_part1.model_dump_json(),
                ]
            )
            + "\n",
            encoding="utf-8",
        )

        config = LabelerConfig(
            llm_base_url="https://mock-llm.local/v1",
            llm_api_key="sk-test-key",
            llm_model="deepseek-v4-pro",
            llm_vision_model="gemini-3.8-flash",
            llm_hard_model="gpt-6.1-sol",
        )

        captured_calls: list[dict[str, Any]] = []

        def llm_handler(request: httpx.Request) -> httpx.Response:
            assert request.headers.get("authorization") == "Bearer sk-test-key"
            payload = json.loads(request.content.decode("utf-8"))
            captured_calls.append(payload)
            model = payload["model"]

            if model == "deepseek-v4-pro":
                body = {
                    "fipi_id": "TASK_P2",
                    "subject_slug": "math_prof",
                    "kes_code": "1.4",
                    "topic_title": "Тригонометрические уравнения",
                    "kim_number": 13,
                    "part": 2,
                    "answer_type": "extended",
                    "max_primary_score": 2,
                    "difficulty": "medium",
                    "condition_text": task_text_part2.condition_text,
                    "images": [],
                    "short_answer": None,
                    "solution_text": "Черновое решение...",
                    "grading_criteria": [
                        {"score": 1, "description": "Верно решено уравнение"},
                        {"score": 2, "description": "Верно выполнен отбор корней"},
                    ],
                    "confidence": 0.80,
                }
                content_str = (
                    f"<think>Анализирую задачу №13...</think>\n"
                    f"{json.dumps(body, ensure_ascii=False)}"
                )
            elif model == "gpt-6.1-sol":
                body = {
                    "fipi_id": "TASK_P2",
                    "subject_slug": "math_prof",
                    "kes_code": "1.4",
                    "topic_title": "Тригонометрические уравнения",
                    "kim_number": 13,
                    "part": 2,
                    "answer_type": "extended",
                    "max_primary_score": 2,
                    "difficulty": "medium",
                    "condition_text": task_text_part2.condition_text,
                    "images": [],
                    "short_answer": None,
                    "solution_text": "Проверенное полное решение с отбором корней.",
                    "grading_criteria": [
                        {"score": 1, "description": "Обоснованно получены оба семейства корней"},
                        {"score": 2, "description": "Обоснованно получены верные ответы в п. а и б"},
                    ],
                    "confidence": 0.97,
                }
                content_str = json.dumps(body, ensure_ascii=False)
            elif model == "gemini-3.8-flash":
                body = {
                    "fipi_id": "7F2D9E",
                    "subject_slug": "math_prof",
                    "kes_code": "2.1",
                    "topic_title": "Производная на графике",
                    "kim_number": 8,
                    "part": 1,
                    "answer_type": "number",
                    "max_primary_score": 1,
                    "difficulty": "basic",
                    "condition_text": task_vision_part1.condition_text,
                    "images": ["/static/fipi_images/math_prof/7F2D9E_1.png"],
                    "short_answer": "-0.5",
                    "solution_text": "Производная равна угловому коэффициенту касательной: -0.5.",
                    "grading_criteria": [],
                    "confidence": 0.94,
                }
                content_str = f"```json\n{json.dumps(body, ensure_ascii=False)}\n```"
            else:
                raise AssertionError(f"Unexpected model: {model}")

            return httpx.Response(
                200,
                json={"choices": [{"message": {"role": "assistant", "content": content_str}}]},
            )

        async with httpx.AsyncClient(transport=httpx.MockTransport(llm_handler)) as client:
            labeled = await label_tasks(
                subject_slug="math_prof",
                raw_jsonl_path=raw_jsonl,
                labeled_jsonl_path=labeled_jsonl,
                static_dir=static_dir,
                config=config,
                max_tasks=10,
                recheck_hard=True,
                http_client=client,
            )

        assert len(labeled) == 2
        assert [c["model"] for c in captured_calls] == [
            "deepseek-v4-pro",
            "gpt-6.1-sol",
            "gemini-3.8-flash",
        ]

        assert labeled[0].fipi_id == "TASK_P2"
        assert labeled[0].confidence == pytest.approx(0.97)
        assert "Проверенное полное решение" in (labeled[0].solution_text or "")

        vision_user_msg = captured_calls[2]["messages"][-1]["content"]
        assert isinstance(vision_user_msg, list)
        image_blocks = [b for b in vision_user_msg if b.get("type") == "image_url"]
        assert len(image_blocks) == 1
        expected_b64 = base64.b64encode(TINY_PNG_BYTES).decode("ascii")
        assert image_blocks[0]["image_url"]["url"] == f"data:image/png;base64,{expected_b64}"

    asyncio.run(_run())


# ---------------------------------------------------------------------------
# AC-05: Labeler checkpoint resume + strict --max-tasks budget cap
# ---------------------------------------------------------------------------
def test_ac05_labeler_checkpoint_resume_and_max_tasks_cap(tmp_path: Path) -> None:
    async def _run() -> None:
        raw_jsonl = tmp_path / "physics_raw.jsonl"
        labeled_jsonl = tmp_path / "physics_labeled.jsonl"

        raw_records = [
            ScrapedTaskRecord(
                fipi_id=f"PHYS_{i}",
                subject_slug="physics",
                kes_code="1.1",
                topic_title="Кинематика",
                condition_text=f"Задача по физике №{i}",
                images=[],
            )
            for i in range(1, 6)
        ]
        raw_jsonl.write_text(
            "\n".join(r.model_dump_json() for r in raw_records) + "\n",
            encoding="utf-8",
        )

        already_labeled = LabeledTaskRecord(
            fipi_id="PHYS_1",
            subject_slug="physics",
            kes_code="1.1",
            topic_title="Кинематика",
            kim_number=1,
            part=1,
            answer_type="number",
            max_primary_score=1,
            difficulty="basic",
            condition_text="Задача по физике №1",
            images=[],
            short_answer="10",
            solution_text="v = s/t = 10",
            grading_criteria=[],
            confidence=0.95,
        )
        labeled_jsonl.write_text(already_labeled.model_dump_json() + "\n", encoding="utf-8")

        api_calls = 0

        def handler(request: httpx.Request) -> httpx.Response:
            nonlocal api_calls
            api_calls += 1
            payload = json.loads(request.content.decode("utf-8"))
            prompt_text = str(payload["messages"][-1]["content"])
            matched_id = next(f"PHYS_{i}" for i in range(2, 6) if f"PHYS_{i}" in prompt_text)
            resp_obj = {
                "fipi_id": matched_id,
                "subject_slug": "physics",
                "kes_code": "1.1",
                "topic_title": "Кинематика",
                "kim_number": 1,
                "part": 1,
                "answer_type": "number",
                "max_primary_score": 1,
                "difficulty": "basic",
                "condition_text": f"Задача {matched_id}",
                "images": [],
                "short_answer": "5",
                "solution_text": "Решение",
                "grading_criteria": [],
                "confidence": 0.91,
            }
            return httpx.Response(
                200,
                json={"choices": [{"message": {"content": json.dumps(resp_obj, ensure_ascii=False)}}]},
            )

        config = LabelerConfig(llm_api_key="test-key")
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
            newly_labeled = await label_tasks(
                subject_slug="physics",
                raw_jsonl_path=raw_jsonl,
                labeled_jsonl_path=labeled_jsonl,
                static_dir=tmp_path / "static",
                config=config,
                max_tasks=2,
                recheck_hard=False,
                http_client=client,
            )

        assert api_calls == 2
        assert [r.fipi_id for r in newly_labeled] == ["PHYS_2", "PHYS_3"]
        persisted = [
            LabeledTaskRecord.model_validate_json(line)
            for line in labeled_jsonl.read_text(encoding="utf-8").strip().splitlines()
        ]
        assert [r.fipi_id for r in persisted] == ["PHYS_1", "PHYS_2", "PHYS_3"]

    asyncio.run(_run())


# ---------------------------------------------------------------------------
# AC-06: Strict Pydantic validation per subject KIM range & confidence bounds
# ---------------------------------------------------------------------------
def test_ac06_schema_kim_number_and_confidence_validation() -> None:
    base_kwargs: dict[str, Any] = {
        "fipi_id": "X1",
        "kes_code": "1.1",
        "topic_title": "Тема",
        "part": 1,
        "answer_type": "number",
        "max_primary_score": 1,
        "difficulty": "basic",
        "condition_text": "Условие",
        "confidence": 0.9,
    }
    # math_prof allows 1..19, rejects 20
    with pytest.raises(ValidationError):
        LabeledTaskRecord(subject_slug="math_prof", kim_number=20, **base_kwargs)

    # physics allows 1..26 (e.g. 25) and rejects 27
    valid_phys = LabeledTaskRecord(
        subject_slug="physics",
        kim_number=25,
        **{**base_kwargs, "part": 2, "answer_type": "extended", "max_primary_score": 3},
    )
    assert valid_phys.kim_number == 25

    with pytest.raises(ValidationError):
        LabeledTaskRecord(subject_slug="physics", kim_number=27, **base_kwargs)

    with pytest.raises(ValidationError):
        LabeledTaskRecord(
            subject_slug="math_prof",
            kim_number=5,
            **{**base_kwargs, "confidence": 1.2},
        )


# ---------------------------------------------------------------------------
# AC-07: Idempotent SQLite upsert + hierarchical topic parent link + confidence threshold
# ---------------------------------------------------------------------------
def test_ac07_idempotent_sqlite_importer_and_confidence_threshold(tmp_path: Path) -> None:
    db_path = tmp_path / "app.db"
    labeled_jsonl = tmp_path / "math_prof_labeled.jsonl"

    rec_root_topic_task = LabeledTaskRecord(
        fipi_id="MATH_001",
        subject_slug="math_prof",
        kes_code="1",
        topic_title="Алгебра",
        kim_number=6,
        part=1,
        answer_type="number",
        max_primary_score=1,
        difficulty="basic",
        condition_text="Решите уравнение $2x = 10$.",
        images=[],
        short_answer="5",
        solution_text="$x = 5$.",
        grading_criteria=[],
        confidence=0.95,
    )
    rec_child_topic_task = LabeledTaskRecord(
        fipi_id="MATH_002",
        subject_slug="math_prof",
        kes_code="1.2",
        topic_title="Логарифмические уравнения",
        kim_number=13,
        part=2,
        answer_type="extended",
        max_primary_score=2,
        difficulty="medium",
        condition_text="Решите уравнение $\\log_2 x = 3$.",
        images=["/static/fipi_images/math_prof/m2.png"],
        short_answer=None,
        solution_text="$x = 8$.",
        grading_criteria=[{"score": 2, "description": "Полное обоснованное решение"}],
        confidence=0.72,
    )
    labeled_jsonl.write_text(
        "\n".join([rec_root_topic_task.model_dump_json(), rec_child_topic_task.model_dump_json()])
        + "\n",
        encoding="utf-8",
    )

    summary1 = import_labeled_jsonl(
        labeled_jsonl_path=labeled_jsonl,
        db_path=db_path,
        verify_above_confidence=0.90,
    )
    assert summary1.inserted_tasks == 2
    assert summary1.updated_tasks == 0
    assert summary1.verified_tasks == 1
    assert summary1.draft_tasks == 1

    # Re-import with updated condition_text on MATH_001 -> idempotent update, zero duplicates
    updated_rec1 = rec_root_topic_task.model_copy(
        update={"condition_text": "Решите обновлённое уравнение $2x = 10$."}
    )
    labeled_jsonl.write_text(
        "\n".join([updated_rec1.model_dump_json(), rec_child_topic_task.model_dump_json()]) + "\n",
        encoding="utf-8",
    )

    summary2 = import_labeled_jsonl(
        labeled_jsonl_path=labeled_jsonl,
        db_path=db_path,
        verify_above_confidence=0.90,
    )
    assert summary2.inserted_tasks == 0
    assert summary2.updated_tasks == 2

    with sqlite3.connect(db_path) as conn:
        conn.row_factory = sqlite3.Row
        tasks_rows = conn.execute(
            "SELECT fipi_id, condition_text, status, images_json, grading_criteria_json "
            "FROM tasks ORDER BY fipi_id"
        ).fetchall()
        assert len(tasks_rows) == 2
        assert tasks_rows[0]["fipi_id"] == "MATH_001"
        assert "обновлённое" in tasks_rows[0]["condition_text"]
        assert tasks_rows[0]["status"] == "verified"

        assert tasks_rows[1]["fipi_id"] == "MATH_002"
        assert tasks_rows[1]["status"] == "draft"
        assert json.loads(tasks_rows[1]["images_json"]) == ["/static/fipi_images/math_prof/m2.png"]
        assert json.loads(tasks_rows[1]["grading_criteria_json"])[0]["score"] == 2

        topics_rows = conn.execute(
            "SELECT id, kes_code, parent_id FROM topics ORDER BY kes_code"
        ).fetchall()
        assert len(topics_rows) == 2
        assert topics_rows[0]["kes_code"] == "1"
        assert topics_rows[0]["parent_id"] is None
        assert topics_rows[1]["kes_code"] == "1.2"
        assert topics_rows[1]["parent_id"] == topics_rows[0]["id"]


# ---------------------------------------------------------------------------
# AC-08: CLI --help, import-db, and status subcommands
# ---------------------------------------------------------------------------
def test_ac08_cli_help_import_and_status(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    with pytest.raises(SystemExit) as exc_info:
        cli_main(["--help"])
    assert exc_info.value.code == 0
    help_out = capsys.readouterr().out
    for subcmd in ("scrape", "label", "import-db", "status"):
        assert subcmd in help_out

    db_path = tmp_path / "cli_app.db"
    data_dir = tmp_path / "data"
    labeled_dir = data_dir / "labeled"
    labeled_dir.mkdir(parents=True, exist_ok=True)
    labeled_file = labeled_dir / "physics_labeled.jsonl"

    phys_rec = LabeledTaskRecord(
        fipi_id="CLI_PHYS_01",
        subject_slug="physics",
        kes_code="2.1",
        topic_title="Молекулярная физика",
        kim_number=7,
        part=1,
        answer_type="number",
        max_primary_score=1,
        difficulty="basic",
        condition_text="Найдите абсолютную температуру газа (в К).",
        images=[],
        short_answer="300",
        solution_text="$T = 27 + 273 = 300$ К.",
        grading_criteria=[],
        confidence=0.98,
    )
    labeled_file.write_text(phys_rec.model_dump_json() + "\n", encoding="utf-8")

    rc_import = cli_main(
        [
            "import-db",
            "--labeled-in",
            str(labeled_file),
            "--db-path",
            str(db_path),
            "--verify-above-confidence",
            "0.90",
        ]
    )
    assert rc_import == 0
    capsys.readouterr()

    rc_status = cli_main(
        [
            "status",
            "--data-dir",
            str(data_dir),
            "--db-path",
            str(db_path),
        ]
    )
    assert rc_status == 0
    status_out = capsys.readouterr().out
    assert "physics" in status_out
    assert "1" in status_out


# ---------------------------------------------------------------------------
# Extra edge cases: .env config loader, Part 1 low-confidence recheck, sqlite:/// URL & comma answer
# ---------------------------------------------------------------------------
def test_env_config_low_confidence_recheck_and_sqlite_url(tmp_path: Path) -> None:
    env_file = tmp_path / ".env"
    env_file.write_text(
        "\n".join(
            [
                "LLM_BASE_URL=https://custom.llm/v1",
                "LLM_API_KEY=secret-token",
                "LLM_MODEL=deepseek-v4-pro",
                "LLM_VISION_MODEL=gemini-3.8-flash",
                "LLM_HARD_MODEL=gpt-6.1-sol",
            ]
        ),
        encoding="utf-8",
    )
    cfg = LabelerConfig.from_env(env_file=env_file)
    assert cfg.llm_base_url == "https://custom.llm/v1"
    assert cfg.llm_api_key == "secret-token"
    assert cfg.llm_hard_model == "gpt-6.1-sol"

    async def _run() -> None:
        raw_jsonl = tmp_path / "raw.jsonl"
        labeled_jsonl = tmp_path / "labeled.jsonl"
        raw_rec = ScrapedTaskRecord(
            fipi_id="LOW_CONF_P1",
            subject_slug="math_prof",
            kes_code="3.1",
            topic_title="Теория вероятностей",
            condition_text="Найдите вероятность события $A$.",
            images=[],
        )
        raw_jsonl.write_text(raw_rec.model_dump_json() + "\n", encoding="utf-8")

        models_called: list[str] = []

        def handler(request: httpx.Request) -> httpx.Response:
            payload = json.loads(request.content.decode("utf-8"))
            model = payload["model"]
            models_called.append(model)
            conf = 0.70 if model == "deepseek-v4-pro" else 0.96
            ans = "-0,25" if model == "deepseek-v4-pro" else "0,25"
            body = {
                "fipi_id": "LOW_CONF_P1",
                "subject_slug": "math_prof",
                "kes_code": "3.1",
                "topic_title": "Теория вероятностей",
                "kim_number": 4,
                "part": 1,
                "answer_type": "number",
                "max_primary_score": 1,
                "difficulty": "basic",
                "condition_text": raw_rec.condition_text,
                "images": [],
                "short_answer": ans,
                "solution_text": "$P(A) = 0.25$.",
                "grading_criteria": [],
                "confidence": conf,
            }
            return httpx.Response(
                200,
                json={"choices": [{"message": {"content": json.dumps(body, ensure_ascii=False)}}]},
            )

        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
            res = await label_tasks(
                subject_slug="math_prof",
                raw_jsonl_path=raw_jsonl,
                labeled_jsonl_path=labeled_jsonl,
                static_dir=tmp_path / "static",
                config=cfg,
                max_tasks=5,
                recheck_hard=True,
                http_client=client,
            )

        assert models_called == ["deepseek-v4-pro", "gpt-6.1-sol"]
        assert res[0].short_answer == "0.25"

    asyncio.run(_run())

    db_file = tmp_path / "url_test.db"
    sqlite_url = f"sqlite:///{db_file.as_posix()}"
    summary = import_labeled_jsonl(
        labeled_jsonl_path=tmp_path / "labeled.jsonl",
        db_path=sqlite_url,
        verify_above_confidence=0.95,
    )
    assert summary.inserted_tasks == 1
    assert summary.verified_tasks == 1


# ---------------------------------------------------------------------------
# AC-09: Real ege.fipi.ru/bank/questions.php DOM, sibling KES & ShowPictureQ
# ---------------------------------------------------------------------------
def test_ac09_real_ege_fipi_questions_dom_and_show_picture(tmp_path: Path) -> None:
    async def _run() -> None:
        html = (FIXTURES_DIR / "fipi_real_questions_sample.html").read_text(encoding="utf-8")
        raw_jsonl = tmp_path / "data" / "raw" / "physics_raw.jsonl"
        static_dir = tmp_path / "static"
        requested_urls: list[str] = []

        def handler(request: httpx.Request) -> httpx.Response:
            requested_urls.append(str(request.url))
            if request.url.path == "/bank/questions.php":
                assert request.url.params.get("proj") == "BA1F39653304A5B041B656915DC36B38"
                assert request.url.params.get("page") == "0"
                return httpx.Response(200, text=html)
            if request.url.path == "/docs/BA1F39653304A5B041B656915DC36B38/questions/62CDA602/termometr.gif":
                return httpx.Response(
                    200,
                    content=b"GIF89a\x01\x00\x01\x00\x00\x00\x00;",
                    headers={"content-type": "image/gif"},
                )
            return httpx.Response(404, text="Not Found")

        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
            result = await scrape_fipi_tasks(
                subject_slug="physics",
                raw_jsonl_path=raw_jsonl,
                static_dir=static_dir,
                max_pages=1,
                delay_sec=0.0,
                base_url="https://ege.fipi.ru",
                http_client=client,
            )

        assert result.halted_by_antibot is False
        assert [r.fipi_id for r in result.new_records] == ["40B442", "474F4B"]

        rec_math, rec_phys = result.new_records
        assert rec_math.kes_code == "7.5"
        assert rec_math.topic_title == "Координаты и векторы"
        assert "checkform40B442" not in rec_math.condition_text
        assert "submit-outblock" not in rec_math.condition_text
        assert "<m:math" in rec_math.condition_text

        assert rec_phys.kes_code == "2.1.7"
        assert rec_phys.topic_title == "Абсолютная температура"
        assert len(rec_phys.images) == 1
        assert rec_phys.images[0].startswith("/static/fipi_images/physics/")
        assert rec_phys.images[0].endswith(".gif")
        assert "ShowPictureQ" not in rec_phys.condition_text
        assert f'<img src="{rec_phys.images[0]}"' in rec_phys.condition_text
        saved_gif = static_dir / rec_phys.images[0].removeprefix("/static/")
        assert saved_gif.exists()

    asyncio.run(_run())


def test_labeler_coerces_numeric_short_answer_and_retries_504(tmp_path: Path) -> None:
    rec = LabeledTaskRecord(
        fipi_id="NUM_ANS",
        subject_slug="math_prof",
        kes_code="1.5",
        topic_title="Тригонометрия",
        kim_number=7,
        part=1,
        answer_type="number",
        max_primary_score=1,
        difficulty="basic",
        condition_text="Вычислите значение выражения.",
        short_answer=4,  # type: ignore[arg-type]
        confidence=0.95,
    )
    assert rec.short_answer == "4"

    async def _run() -> None:
        raw_jsonl = tmp_path / "raw.jsonl"
        labeled_jsonl = tmp_path / "labeled.jsonl"
        raw_jsonl.write_text(
            ScrapedTaskRecord(
                fipi_id="RETRY_504",
                subject_slug="math_prof",
                kes_code="1.5",
                topic_title="Тригонометрия",
                condition_text="Вычислите выражение.",
            ).model_dump_json()
            + "\n",
            encoding="utf-8",
        )
        attempts = 0

        def handler(_request: httpx.Request) -> httpx.Response:
            nonlocal attempts
            attempts += 1
            if attempts == 1:
                return httpx.Response(504, text="Gateway Timeout")
            payload = {
                "fipi_id": "RETRY_504",
                "subject_slug": "math_prof",
                "kes_code": "1.5",
                "topic_title": "Тригонометрия",
                "kim_number": 7,
                "part": 1,
                "answer_type": "number",
                "max_primary_score": 1,
                "difficulty": "basic",
                "condition_text": "Вычислите выражение.",
                "images": [],
                "short_answer": 4,
                "solution_text": "Ответ: $4$.",
                "grading_criteria": [],
                "confidence": 0.99,
            }
            return httpx.Response(
                200,
                json={"choices": [{"message": {"content": json.dumps(payload)}}]},
            )

        cfg = LabelerConfig(llm_api_key="test-key")
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
            res = await label_tasks(
                subject_slug="math_prof",
                raw_jsonl_path=raw_jsonl,
                labeled_jsonl_path=labeled_jsonl,
                static_dir=tmp_path / "static",
                config=cfg,
                max_tasks=1,
                http_client=client,
            )

        assert attempts == 2
        assert len(res) == 1
        assert res[0].short_answer == "4"

    asyncio.run(_run())


def test_labeler_normalizes_bracket_latex_delimiters_and_has_kim_guide() -> None:
    from tools.fipi_pipeline.labeler import SYSTEM_PROMPT, normalize_latex_delimiters

    sample = r"Вычислите \(2x + 1\), если \[x^2 = 9.\]"
    normalized = normalize_latex_delimiters(sample)
    assert normalized == "Вычислите $2x + 1$, если $$x^2 = 9.$$"
    assert r"\(" not in normalized
    assert r"\[" not in normalized

    # Official EGE-2026 KIM reference table must be embedded to avoid misnumbering (e.g. #5 vs #6)
    assert "№6" in SYSTEM_PROMPT
    assert "№13" in SYSTEM_PROMPT
    assert "№26" in SYSTEM_PROMPT


def test_labeler_uses_gif_png_sidecar_and_skip_errors_with_concurrency(tmp_path: Path) -> None:
    async def _run() -> None:
        static_dir = tmp_path / "static"
        img_dir = static_dir / "fipi_images" / "physics"
        img_dir.mkdir(parents=True, exist_ok=True)
        (img_dir / "G1.gif").write_bytes(b"GIF89a\x01\x00\x01\x00;")
        (img_dir / "G1.png").write_bytes(TINY_PNG_BYTES)

        raw_jsonl = tmp_path / "raw.jsonl"
        labeled_jsonl = tmp_path / "labeled.jsonl"
        raw_records = [
            ScrapedTaskRecord(
                fipi_id="BAD_ONE",
                subject_slug="physics",
                kes_code="1.1",
                topic_title="Кинематика",
                condition_text="Задача со сломанным JSON.",
                images=[],
            ),
            ScrapedTaskRecord(
                fipi_id="G1",
                subject_slug="physics",
                kes_code="2.1",
                topic_title="Термодинамика",
                condition_text="Задача с GIF.",
                images=["/static/fipi_images/physics/G1.gif"],
            ),
        ]
        raw_jsonl.write_text("\n".join(r.model_dump_json() for r in raw_records) + "\n", encoding="utf-8")

        captured_mime = ""

        def handler(request: httpx.Request) -> httpx.Response:
            nonlocal captured_mime
            payload = json.loads(request.content.decode("utf-8"))
            content = payload["messages"][-1]["content"]
            if isinstance(content, list):
                img_block = next(b for b in content if b.get("type") == "image_url")
                captured_mime = img_block["image_url"]["url"].split(";", 1)[0]
                body = {
                    "fipi_id": "G1",
                    "subject_slug": "physics",
                    "kes_code": "2.1",
                    "topic_title": "Термодинамика",
                    "kim_number": 19,
                    "part": 1,
                    "answer_type": "number",
                    "max_primary_score": 1,
                    "difficulty": "basic",
                    "condition_text": "Задача с GIF.",
                    "images": ["/static/fipi_images/physics/G1.gif"],
                    "short_answer": "421",
                    "solution_text": "Решение.",
                    "grading_criteria": [],
                    "confidence": 0.9,
                }
                return httpx.Response(200, json={"choices": [{"message": {"content": json.dumps(body)}}]})
            return httpx.Response(200, json={"choices": [{"message": {"content": "NOT_JSON"}}]})

        cfg = LabelerConfig(llm_api_key="test-key")
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
            res = await label_tasks(
                subject_slug="physics",
                raw_jsonl_path=raw_jsonl,
                labeled_jsonl_path=labeled_jsonl,
                static_dir=static_dir,
                config=cfg,
                max_tasks=5,
                concurrency=2,
                skip_errors=True,
                http_client=client,
            )

        assert captured_mime == "data:image/png"
        assert [r.fipi_id for r in res] == ["G1"]
        assert res[0].images == ["/static/fipi_images/physics/G1.gif"]

    asyncio.run(_run())


def test_ac10_scraper_extracts_answer_unit_and_importer_persists(tmp_path: Path) -> None:
    html = """
    <html><body>
      <div class="qblock" id="qUNIT01">
        <form id="checkformUNIT01">
          <table>
            <tr><td class="cell_0"><p>Найдите КПД тепловой машины.</p></td></tr>
            <tr><td><table class="submit-outblock"><tr><td><input name="answer" type="text" /> %</td></tr></table></td></tr>
          </table>
        </form>
      </div>
      <div id="iUNIT01"><div class="task-info-content"><table><tr><td class="param-name">КЭС:</td><td class="param-row">2.2.9 КПД</td></tr></table></div></div>

      <div class="qblock" id="qMATCH02">
        <form id="checkformMATCH02">
          <table>
            <tr><td class="cell_0"><p>Установите соответствие.</p></td></tr>
            <tr><td><table class="submit-outblock"><tr><td>А Б 1 2 3 4 1 2 3 4</td></tr></table></td></tr>
          </table>
        </form>
      </div>
      <div id="iMATCH02"><div class="task-info-content"><table><tr><td class="param-name">КЭС:</td><td class="param-row">3.2.6 Закон Ома</td></tr></table></div></div>
    </body></html>
    """

    async def _run() -> None:
        raw_jsonl = tmp_path / "physics_raw.jsonl"
        def handler(_req: httpx.Request) -> httpx.Response:
            return httpx.Response(200, text=html)
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
            res = await scrape_fipi_tasks(
                subject_slug="physics",
                raw_jsonl_path=raw_jsonl,
                static_dir=tmp_path / "static",
                max_pages=1,
                delay_sec=0.0,
                base_url="https://ege.fipi.ru",
                http_client=client,
            )
        assert [r.fipi_id for r in res.new_records] == ["UNIT01", "MATCH02"]
        assert res.new_records[0].answer_unit == "%"
        assert res.new_records[1].answer_unit is None

    asyncio.run(_run())

    labeled_jsonl = tmp_path / "physics_labeled.jsonl"
    rec = LabeledTaskRecord(
        fipi_id="UNIT01",
        subject_slug="physics",
        kes_code="2.2.9",
        topic_title="КПД",
        kim_number=8,
        part=1,
        answer_type="number",
        max_primary_score=1,
        difficulty="basic",
        condition_text="Найдите КПД тепловой машины.",
        short_answer="40",
        answer_unit="%",
        solution_text="КПД = 40%.",
        confidence=0.99,
    )
    labeled_jsonl.write_text(rec.model_dump_json() + "\n", encoding="utf-8")

    db_path = tmp_path / "app.db"
    summary = import_labeled_jsonl(labeled_jsonl_path=labeled_jsonl, db_path=db_path)
    assert summary.inserted_tasks == 1
    with sqlite3.connect(db_path) as conn:
        unit_val = conn.execute("SELECT answer_unit FROM tasks WHERE fipi_id = 'UNIT01'").fetchone()[0]
    assert unit_val == "%"

