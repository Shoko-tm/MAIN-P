from __future__ import annotations

import argparse
import asyncio
import os
import sqlite3
from collections.abc import Sequence
from pathlib import Path
from typing import cast

from tools.fipi_pipeline.importer import import_labeled_jsonl, resolve_sqlite_path
from tools.fipi_pipeline.labeler import label_tasks
from tools.fipi_pipeline.schemas import LabelerConfig, SubjectSlug
from tools.fipi_pipeline.scraper import scrape_fipi_tasks


def _count_jsonl_lines(path: Path) -> int:
    if not path.exists():
        return 0
    return sum(1 for line in path.read_text(encoding="utf-8").splitlines() if line.strip())


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="python -m tools.fipi_pipeline",
        description=(
            "EGE-2026 FIPI Open Bank scraper, 3-tier OpenAI-compatible LLM auto-labeler, "
            "and idempotent SQLite importer."
        ),
    )
    subparsers = parser.add_subparsers(dest="command", required=True)

    # 1. scrape
    scrape_p = subparsers.add_parser(
        "scrape",
        help="Scrape tasks & mirror offline images from os.fipi.ru into JSONL checkpoint.",
    )
    scrape_p.add_argument(
        "--subject",
        choices=("math_prof", "physics"),
        required=True,
        help="Target EGE subject slug.",
    )
    scrape_p.add_argument(
        "--max-pages",
        type=int,
        default=5,
        help="Maximum number of bank pages to fetch (default: 5).",
    )
    scrape_p.add_argument(
        "--delay-sec",
        type=float,
        default=1.5,
        help="Polite delay in seconds between requests (default: 1.5).",
    )
    scrape_p.add_argument(
        "--raw-out",
        type=Path,
        default=None,
        help="Output raw JSONL checkpoint path (default: data/raw/<subject>_raw.jsonl).",
    )
    scrape_p.add_argument(
        "--static-dir",
        type=Path,
        default=Path("static"),
        help="Backend static directory for mirrored fipi_images (default: static).",
    )
    scrape_p.add_argument(
        "--base-url",
        type=str,
        default="https://ege.fipi.ru",
        help="FIPI open bank base URL.",
    )

    # 2. label
    label_p = subparsers.add_parser(
        "label",
        help="Auto-label scraped tasks via 3-tier OpenAI-compatible LLM API.",
    )
    label_p.add_argument(
        "--subject",
        choices=("math_prof", "physics"),
        required=True,
        help="Target EGE subject slug.",
    )
    label_p.add_argument(
        "--raw-in",
        type=Path,
        default=None,
        help="Input raw JSONL path (default: data/raw/<subject>_raw.jsonl).",
    )
    label_p.add_argument(
        "--labeled-out",
        type=Path,
        default=None,
        help="Output labeled JSONL checkpoint path (default: data/labeled/<subject>_labeled.jsonl).",
    )
    label_p.add_argument(
        "--static-dir",
        type=Path,
        default=Path("static"),
        help="Static directory containing mirrored fipi_images (default: static).",
    )
    label_p.add_argument(
        "--max-tasks",
        type=int,
        default=20,
        help="Strict upper limit on newly labeled tasks in this run (default: 20).",
    )
    label_p.add_argument(
        "--recheck-hard",
        action="store_true",
        help="Run a second verification pass with LLM_HARD_MODEL for Part 2 or confidence < 0.85.",
    )
    label_p.add_argument(
        "--concurrency",
        type=int,
        default=1,
        help="Number of concurrent labeling requests (default: 1).",
    )
    label_p.add_argument(
        "--skip-errors",
        action="store_true",
        help="Log and skip individual malformed/timed-out tasks instead of aborting the batch.",
    )
    label_p.add_argument(
        "--env-file",
        type=Path,
        default=None,
        help="Optional path to .env file with LLM_* credentials.",
    )

    # 3. import-db
    import_p = subparsers.add_parser(
        "import-db",
        help="Idempotently upsert labeled JSONL tasks and topics into SQLite.",
    )
    import_p.add_argument(
        "--labeled-in",
        type=Path,
        default=None,
        help="Path to labeled JSONL file.",
    )
    import_p.add_argument(
        "--subject",
        choices=("math_prof", "physics"),
        default=None,
        help="Subject slug if --labeled-in is omitted (resolves data/labeled/<subject>_labeled.jsonl).",
    )
    import_p.add_argument(
        "--db-path",
        type=str,
        default=os.environ.get("DATABASE_URL", "data/app.db"),
        help="SQLite DB file path or sqlite:/// URL (default: data/app.db).",
    )
    import_p.add_argument(
        "--verify-above-confidence",
        type=float,
        default=None,
        help="Automatically mark tasks as 'verified' when confidence >= threshold (0.0..1.0).",
    )

    # 4. status
    status_p = subparsers.add_parser(
        "status",
        help="Display checkpoint and SQLite task counts per subject.",
    )
    status_p.add_argument(
        "--data-dir",
        type=Path,
        default=Path("data"),
        help="Pipeline data directory containing raw/ and labeled/ checkpoints.",
    )
    status_p.add_argument(
        "--db-path",
        type=str,
        default=os.environ.get("DATABASE_URL", "data/app.db"),
        help="SQLite DB file path or sqlite:/// URL (default: data/app.db).",
    )

    return parser


def _run_status(data_dir: Path, db_path_str: str) -> int:
    db_file = resolve_sqlite_path(db_path_str)
    db_counts: dict[str, dict[str, int]] = {
        "math_prof": {"draft": 0, "verified": 0},
        "physics": {"draft": 0, "verified": 0},
    }
    if db_file.exists():
        with sqlite3.connect(db_file) as conn:
            tables = {
                row[0]
                for row in conn.execute(
                    "SELECT name FROM sqlite_master WHERE type='table'"
                ).fetchall()
            }
            if {"subjects", "tasks"}.issubset(tables):
                rows = conn.execute(
                    """
                    SELECT s.slug, t.status, COUNT(t.id)
                    FROM subjects s
                    LEFT JOIN tasks t ON t.subject_id = s.id
                    GROUP BY s.slug, t.status
                    """
                ).fetchall()
                for slug, status, count in rows:
                    if slug in db_counts and status in ("draft", "verified"):
                        db_counts[str(slug)][str(status)] = int(count)

    print("FIPI Pipeline Status:")
    for slug in ("math_prof", "physics"):
        raw_count = _count_jsonl_lines(data_dir / "raw" / f"{slug}_raw.jsonl")
        labeled_count = _count_jsonl_lines(data_dir / "labeled" / f"{slug}_labeled.jsonl")
        draft_cnt = db_counts[slug]["draft"]
        ver_cnt = db_counts[slug]["verified"]
        print(
            f"  {slug}: raw={raw_count}, labeled={labeled_count}, "
            f"db_verified={ver_cnt}, db_draft={draft_cnt}, db_total={ver_cnt + draft_cnt}"
        )
    return 0


def main(argv: Sequence[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(list(argv) if argv is not None else None)
    cmd = str(args.command)

    if cmd == "scrape":
        subject = cast(SubjectSlug, args.subject)
        raw_out: Path = args.raw_out or (Path("data") / "raw" / f"{subject}_raw.jsonl")
        result = asyncio.run(
            scrape_fipi_tasks(
                subject_slug=subject,
                raw_jsonl_path=raw_out,
                static_dir=args.static_dir,
                max_pages=args.max_pages,
                delay_sec=args.delay_sec,
                base_url=args.base_url,
            )
        )
        print(
            f"Scrape finished ({subject}): new={len(result.new_records)}, "
            f"skipped={result.skipped_existing}, halted_by_antibot={result.halted_by_antibot}"
        )
        return 0

    if cmd == "label":
        subject = cast(SubjectSlug, args.subject)
        raw_in: Path = args.raw_in or (Path("data") / "raw" / f"{subject}_raw.jsonl")
        labeled_out: Path = args.labeled_out or (
            Path("data") / "labeled" / f"{subject}_labeled.jsonl"
        )
        config = LabelerConfig.from_env(env_file=args.env_file)
        if not config.llm_api_key or config.llm_api_key == "replace-with-your-api-key":
            parser.error("LLM_API_KEY is not configured. Set LLM_API_KEY in .env or environment.")
        labeled = asyncio.run(
            label_tasks(
                subject_slug=subject,
                raw_jsonl_path=raw_in,
                labeled_jsonl_path=labeled_out,
                static_dir=args.static_dir,
                config=config,
                max_tasks=args.max_tasks,
                recheck_hard=args.recheck_hard,
                concurrency=args.concurrency,
                skip_errors=args.skip_errors,
            )
        )
        print(f"Labeled {len(labeled)} tasks for {subject} -> {labeled_out}")
        return 0

    if cmd == "import-db":
        labeled_path: Path | None = args.labeled_in
        if labeled_path is None and args.subject is not None:
            labeled_path = Path("data") / "labeled" / f"{args.subject}_labeled.jsonl"
        if labeled_path is None:
            parser.error("import-db requires either --labeled-in or --subject.")
        summary = import_labeled_jsonl(
            labeled_jsonl_path=labeled_path,
            db_path=args.db_path,
            verify_above_confidence=args.verify_above_confidence,
        )
        print(
            f"Import finished: inserted={summary.inserted_tasks}, "
            f"updated={summary.updated_tasks}, topics={summary.upserted_topics}, "
            f"verified={summary.verified_tasks}, draft={summary.draft_tasks}"
        )
        return 0

    if cmd == "status":
        return _run_status(args.data_dir, args.db_path)

    return 1
