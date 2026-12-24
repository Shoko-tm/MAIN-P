from __future__ import annotations

import json
import sqlite3
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from tools.fipi_pipeline.schemas import ImportSummary, LabeledTaskRecord, SubjectSlug

DDL_STATEMENTS: tuple[str, ...] = (
    """
    CREATE TABLE IF NOT EXISTS subjects (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        slug VARCHAR(50) NOT NULL UNIQUE,
        title VARCHAR(200) NOT NULL,
        total_kim_tasks INTEGER NOT NULL,
        max_primary_score INTEGER NOT NULL,
        default_duration_min INTEGER NOT NULL,
        kim_structure_json TEXT NOT NULL,
        score_scale_json TEXT NOT NULL
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS topics (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
        parent_id INTEGER NULL REFERENCES topics(id) ON DELETE SET NULL,
        kes_code VARCHAR(50) NOT NULL,
        title VARCHAR(255) NOT NULL
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS tasks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        fipi_id VARCHAR(64) NOT NULL UNIQUE,
        subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
        topic_id INTEGER NULL REFERENCES topics(id) ON DELETE SET NULL,
        kim_number INTEGER NOT NULL,
        part INTEGER NOT NULL,
        answer_type VARCHAR(30) NOT NULL,
        max_primary_score INTEGER NOT NULL,
        difficulty VARCHAR(20) NOT NULL,
        condition_text TEXT NOT NULL,
        images_json TEXT NOT NULL DEFAULT '[]',
        short_answer VARCHAR(255) NULL,
        answer_unit VARCHAR(32) NULL,
        solution_text TEXT NULL,
        grading_criteria_json TEXT NOT NULL DEFAULT '[]',
        status VARCHAR(20) NOT NULL DEFAULT 'draft',
        created_at DATETIME NOT NULL
    )
    """,
)


def _default_subject_metadata(slug: SubjectSlug) -> dict[str, Any]:
    if slug == "math_prof":
        kim_structure = [
            {"kim_number": n, "part": 1, "answer_type": "number", "max_primary_score": 1}
            for n in range(1, 13)
        ] + [
            {
                "kim_number": n,
                "part": 2,
                "answer_type": "extended",
                "max_primary_score": 2 if n <= 16 else 4,
            }
            for n in range(13, 20)
        ]
        scale = {
            "0": 0, "1": 6, "2": 11, "3": 17, "4": 22, "5": 27, "6": 34, "7": 40,
            "8": 46, "9": 52, "10": 58, "11": 64, "12": 70, "13": 72, "14": 74,
            "15": 76, "16": 78, "17": 80, "18": 82, "19": 84, "20": 86, "21": 88,
            "22": 90, "23": 92, "24": 94, "25": 95, "26": 96, "27": 97, "28": 98,
            "29": 99, "30": 100, "31": 100, "32": 100,
        }
        return {
            "slug": "math_prof",
            "title": "Профильная математика",
            "total_kim_tasks": 19,
            "max_primary_score": 32,
            "default_duration_min": 235,
            "kim_structure_json": json.dumps(kim_structure, ensure_ascii=False),
            "score_scale_json": json.dumps(scale, ensure_ascii=False),
        }

    seq_unordered_nums = {5, 10, 15, 18}
    seq_ordered_nums = {6, 9, 14, 17}
    part2_scores = {21: 3, 22: 2, 23: 2, 24: 3, 25: 3, 26: 4}
    phys_structure: list[dict[str, Any]] = []
    for n in range(1, 21):
        if n in seq_unordered_nums:
            phys_structure.append(
                {"kim_number": n, "part": 1, "answer_type": "seq_unordered", "max_primary_score": 2}
            )
        elif n in seq_ordered_nums:
            phys_structure.append(
                {"kim_number": n, "part": 1, "answer_type": "seq_ordered", "max_primary_score": 2}
            )
        else:
            phys_structure.append(
                {"kim_number": n, "part": 1, "answer_type": "number", "max_primary_score": 1}
            )
    for n in range(21, 27):
        phys_structure.append(
            {
                "kim_number": n,
                "part": 2,
                "answer_type": "extended",
                "max_primary_score": part2_scores[n],
            }
        )
    phys_scale = {str(p): min(100, round(p * 100 / 45)) for p in range(46)}
    return {
        "slug": "physics",
        "title": "Физика",
        "total_kim_tasks": 26,
        "max_primary_score": 45,
        "default_duration_min": 235,
        "kim_structure_json": json.dumps(phys_structure, ensure_ascii=False),
        "score_scale_json": json.dumps(phys_scale, ensure_ascii=False),
    }


def resolve_sqlite_path(db_path_or_url: Path | str) -> Path:
    """Resolve either a filesystem Path or a sqlite:/// SQLAlchemy URL to a Path."""
    if isinstance(db_path_or_url, Path):
        return db_path_or_url
    raw = db_path_or_url.strip()
    if raw.startswith("sqlite:///"):
        stripped = raw.removeprefix("sqlite:///")
        return Path(stripped)
    return Path(raw)


def _ensure_subject(conn: sqlite3.Connection, slug: SubjectSlug) -> int:
    row = conn.execute("SELECT id FROM subjects WHERE slug = ?", (slug,)).fetchone()
    if row is not None:
        return int(row[0])
    meta = _default_subject_metadata(slug)
    cur = conn.execute(
        """
        INSERT INTO subjects (
            slug, title, total_kim_tasks, max_primary_score,
            default_duration_min, kim_structure_json, score_scale_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
        """,
        (
            meta["slug"],
            meta["title"],
            meta["total_kim_tasks"],
            meta["max_primary_score"],
            meta["default_duration_min"],
            meta["kim_structure_json"],
            meta["score_scale_json"],
        ),
    )
    assert cur.lastrowid is not None
    return int(cur.lastrowid)


def _find_parent_topic_id(conn: sqlite3.Connection, subject_id: int, kes_code: str) -> int | None:
    if "." not in kes_code:
        return None
    parts = kes_code.split(".")
    for idx in range(len(parts) - 1, 0, -1):
        candidate_parent_kes = ".".join(parts[:idx])
        parent_row = conn.execute(
            "SELECT id FROM topics WHERE subject_id = ? AND kes_code = ?",
            (subject_id, candidate_parent_kes),
        ).fetchone()
        if parent_row is not None:
            return int(parent_row[0])
    return None


def _upsert_topic(
    conn: sqlite3.Connection,
    subject_id: int,
    kes_code: str,
    topic_title: str,
) -> tuple[int, bool]:
    existing = conn.execute(
        "SELECT id, parent_id, title FROM topics WHERE subject_id = ? AND kes_code = ?",
        (subject_id, kes_code),
    ).fetchone()
    parent_id = _find_parent_topic_id(conn, subject_id, kes_code)

    if existing is not None:
        topic_id = int(existing[0])
        new_parent = existing[1] if existing[1] is not None else parent_id
        if existing[2] != topic_title or existing[1] != new_parent:
            conn.execute(
                "UPDATE topics SET title = ?, parent_id = ? WHERE id = ?",
                (topic_title, new_parent, topic_id),
            )
        return topic_id, False

    cur = conn.execute(
        "INSERT INTO topics (subject_id, parent_id, kes_code, title) VALUES (?, ?, ?, ?)",
        (subject_id, parent_id, kes_code, topic_title),
    )
    assert cur.lastrowid is not None
    new_topic_id = int(cur.lastrowid)

    # Link any previously inserted orphan children whose prefix matches this parent kes_code
    orphan_children = conn.execute(
        "SELECT id, kes_code FROM topics WHERE subject_id = ? AND parent_id IS NULL AND id != ?",
        (subject_id, new_topic_id),
    ).fetchall()
    for child_id, child_kes in orphan_children:
        if isinstance(child_kes, str) and child_kes.startswith(f"{kes_code}."):
            resolved_parent = _find_parent_topic_id(conn, subject_id, child_kes)
            if resolved_parent is not None:
                conn.execute(
                    "UPDATE topics SET parent_id = ? WHERE id = ?",
                    (resolved_parent, int(child_id)),
                )

    return new_topic_id, True


def import_labeled_jsonl(
    *,
    labeled_jsonl_path: Path,
    db_path: Path | str,
    verify_above_confidence: float | None = None,
) -> ImportSummary:
    """
    Idempotently upsert topics and tasks from a labeled JSONL file into SQLite
    matching Spec 01 DDL without tight coupling to app/ internal modules.
    """
    if not labeled_jsonl_path.exists():
        raise FileNotFoundError(f"Labeled JSONL file not found: {labeled_jsonl_path}")

    records: list[LabeledTaskRecord] = []
    for raw_line in labeled_jsonl_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line:
            continue
        records.append(LabeledTaskRecord.model_validate_json(line))

    resolved_db = resolve_sqlite_path(db_path)
    resolved_db.parent.mkdir(parents=True, exist_ok=True)

    summary = ImportSummary()
    now_iso = datetime.now(UTC).replace(tzinfo=None).isoformat(sep=" ", timespec="microseconds")

    with sqlite3.connect(resolved_db) as conn:
        conn.execute("PRAGMA foreign_keys = ON")
        for ddl in DDL_STATEMENTS:
            conn.execute(ddl)
        task_cols = {str(r[1]) for r in conn.execute("PRAGMA table_info(tasks)").fetchall()}
        if task_cols and "answer_unit" not in task_cols:
            conn.execute("ALTER TABLE tasks ADD COLUMN answer_unit VARCHAR(32)")

        seen_topics: set[tuple[int, str]] = set()
        for record in records:
            subject_id = _ensure_subject(conn, record.subject_slug)
            topic_id, created_topic = _upsert_topic(
                conn, subject_id, record.kes_code, record.topic_title
            )
            if created_topic or (subject_id, record.kes_code) not in seen_topics:
                seen_topics.add((subject_id, record.kes_code))
                summary.upserted_topics += 1

            is_auto_verified = (
                verify_above_confidence is not None
                and record.confidence >= verify_above_confidence
            )
            target_status = "verified" if is_auto_verified else "draft"

            images_json = json.dumps(record.images, ensure_ascii=False)
            criteria_json = json.dumps(
                [c.model_dump() for c in record.grading_criteria],
                ensure_ascii=False,
            )

            existing_task = conn.execute(
                "SELECT id, status FROM tasks WHERE fipi_id = ?",
                (record.fipi_id,),
            ).fetchone()

            if existing_task is None:
                conn.execute(
                    """
                    INSERT INTO tasks (
                        fipi_id, subject_id, topic_id, kim_number, part,
                        answer_type, max_primary_score, difficulty, condition_text,
                        images_json, short_answer, answer_unit, solution_text,
                        grading_criteria_json, status, created_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        record.fipi_id,
                        subject_id,
                        topic_id,
                        record.kim_number,
                        record.part,
                        record.answer_type,
                        record.max_primary_score,
                        record.difficulty,
                        record.condition_text,
                        images_json,
                        record.short_answer,
                        record.answer_unit,
                        record.solution_text,
                        criteria_json,
                        target_status,
                        now_iso,
                    ),
                )
                summary.inserted_tasks += 1
                final_status = target_status
            else:
                existing_status = str(existing_task[1])
                final_status = (
                    "verified"
                    if (existing_status == "verified" or target_status == "verified")
                    else "draft"
                )
                conn.execute(
                    """
                    UPDATE tasks SET
                        subject_id = ?,
                        topic_id = ?,
                        kim_number = ?,
                        part = ?,
                        answer_type = ?,
                        max_primary_score = ?,
                        difficulty = ?,
                        condition_text = ?,
                        images_json = ?,
                        short_answer = ?,
                        answer_unit = COALESCE(?, answer_unit),
                        solution_text = ?,
                        grading_criteria_json = ?,
                        status = ?
                    WHERE fipi_id = ?
                    """,
                    (
                        subject_id,
                        topic_id,
                        record.kim_number,
                        record.part,
                        record.answer_type,
                        record.max_primary_score,
                        record.difficulty,
                        record.condition_text,
                        images_json,
                        record.short_answer,
                        record.answer_unit,
                        record.solution_text,
                        criteria_json,
                        final_status,
                        record.fipi_id,
                    ),
                )
                summary.updated_tasks += 1

            if final_status == "verified":
                summary.verified_tasks += 1
            else:
                summary.draft_tasks += 1

        conn.commit()

    return summary
