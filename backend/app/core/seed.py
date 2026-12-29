from __future__ import annotations

import json
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.ege_specs import SUBJECT_SPECS, SubjectSpec
from app.core.security import hash_password
from app.core.seed_tasks_informatics import INFORMATICS_TASKS_SEED, INFORMATICS_TOPICS_SEED
from app.core.seed_tasks_math import MATH_TASKS_SEED, MATH_TOPICS_SEED
from app.core.seed_tasks_math_base import MATH_BASE_TASKS_SEED, MATH_BASE_TOPICS_SEED
from app.core.seed_tasks_physics import PHYSICS_TASKS_SEED, PHYSICS_TOPICS_SEED
from app.core.seed_tasks_russian import RUSSIAN_TASKS_SEED, RUSSIAN_TOPICS_SEED
from app.models import Subject, Task, Topic, User

SUBJECT_SEEDS: dict[str, tuple[list[dict[str, str | None]], list[dict[str, Any]]]] = {
    "math_prof": (MATH_TOPICS_SEED, MATH_TASKS_SEED),
    "physics": (PHYSICS_TOPICS_SEED, PHYSICS_TASKS_SEED),
    "math_base": (MATH_BASE_TOPICS_SEED, MATH_BASE_TASKS_SEED),
    "russian": (RUSSIAN_TOPICS_SEED, RUSSIAN_TASKS_SEED),
    "informatics": (INFORMATICS_TOPICS_SEED, INFORMATICS_TASKS_SEED),
}


def _upsert_subject(db: Session, spec: SubjectSpec) -> Subject:
    existing = db.scalar(select(Subject).where(Subject.slug == spec.slug))
    structure_json = json.dumps([slot.to_dict() for slot in spec.kim_structure], ensure_ascii=False)
    scale_json = json.dumps({str(k): v for k, v in spec.score_scale.items()}, ensure_ascii=False)
    if existing is not None:
        existing.title = spec.title
        existing.total_kim_tasks = spec.total_kim_tasks
        existing.max_primary_score = spec.max_primary_score
        existing.default_duration_min = spec.default_duration_min
        existing.kim_structure_json = structure_json
        existing.score_scale_json = scale_json
        db.flush()
        return existing

    subj = Subject(
        slug=spec.slug,
        title=spec.title,
        total_kim_tasks=spec.total_kim_tasks,
        max_primary_score=spec.max_primary_score,
        default_duration_min=spec.default_duration_min,
        kim_structure_json=structure_json,
        score_scale_json=scale_json,
    )
    db.add(subj)
    db.flush()
    return subj


def _seed_topics_for_subject(
    db: Session,
    subject_id: int,
    topic_defs: list[dict[str, str | None]],
) -> dict[str, int]:
    existing_topics = db.scalars(
        select(Topic).where(Topic.subject_id == subject_id)
    ).all()
    by_kes: dict[str, Topic] = {t.kes_code: t for t in existing_topics}

    for item in topic_defs:
        kes = str(item["kes_code"])
        title = str(item["title"])
        parent_kes = item.get("parent_kes")
        parent_id = by_kes[parent_kes].id if parent_kes and parent_kes in by_kes else None

        if kes not in by_kes:
            topic = Topic(
                subject_id=subject_id,
                parent_id=parent_id,
                kes_code=kes,
                title=title,
            )
            db.add(topic)
            db.flush()
            by_kes[kes] = topic

    return {kes: t.id for kes, t in by_kes.items()}


def _seed_tasks_for_subject(
    db: Session,
    subject: Subject,
    spec: SubjectSpec,
    topic_ids_by_kes: dict[str, int],
    task_defs: list[dict[str, Any]],
) -> None:
    existing_fipi_ids = set(
        db.scalars(select(Task.fipi_id).where(Task.subject_id == subject.id)).all()
    )

    for raw in task_defs:
        fipi_id = str(raw["fipi_id"])
        if fipi_id in existing_fipi_ids:
            continue
        kim_num = int(raw["kim_number"])
        slot = spec.slot_by_kim(kim_num)
        if slot is None:
            continue

        kes_code = str(raw.get("kes_code", ""))
        topic_id = topic_ids_by_kes.get(kes_code)
        criteria = raw.get("grading_criteria", [])
        images = raw.get("images", [])
        attachments = raw.get("attachments", [])

        task = Task(
            fipi_id=fipi_id,
            subject_id=subject.id,
            topic_id=topic_id,
            kim_number=kim_num,
            part=slot.part,
            answer_type=slot.answer_type,
            max_primary_score=slot.max_primary_score,
            difficulty=str(raw.get("difficulty", "basic")),
            condition_text=str(raw["condition_text"]),
            images_json=json.dumps(images, ensure_ascii=False),
            attachments_json=json.dumps(attachments, ensure_ascii=False),
            short_answer=raw.get("short_answer"),
            solution_text=raw.get("solution_text"),
            grading_criteria_json=json.dumps(criteria, ensure_ascii=False),
            status="verified",
        )
        db.add(task)
        existing_fipi_ids.add(fipi_id)
    db.flush()


def _seed_admin_user(db: Session) -> None:
    email = settings.admin_init_email.strip().lower()
    username = settings.admin_init_username.strip()
    existing = db.scalar(
        select(User).where((User.email == email) | (User.username == username))
    )
    if existing is not None:
        return

    admin = User(
        email=email,
        username=username,
        password_hash=hash_password(settings.effective_admin_password),
        role="admin",
    )
    db.add(admin)
    db.flush()


def seed_database(db: Session) -> None:
    _seed_admin_user(db)

    for slug, spec in SUBJECT_SPECS.items():
        subj = _upsert_subject(db, spec)
        topic_defs, task_defs = SUBJECT_SEEDS.get(slug, ([], []))
        topics_map = _seed_topics_for_subject(db, subj.id, topic_defs)
        _seed_tasks_for_subject(db, subj, spec, topics_map, task_defs)

    db.commit()
