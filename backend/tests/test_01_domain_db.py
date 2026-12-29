from __future__ import annotations

from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import inspect, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session


def test_ac01_all_tables_and_unique_constraints_created(
    db_engine: Any, db_session: Session
) -> None:
    from app.models import Subject, User

    inspector = inspect(db_engine)
    table_names = set(inspector.get_table_names())
    expected_tables = {
        "users",
        "subjects",
        "topics",
        "tasks",
        "variants",
        "variant_tasks",
        "attempts",
        "attempt_answers",
        "task_solves",
    }
    assert expected_tables.issubset(table_names)

    u1 = User(
        email="dup@example.com",
        username="dupuser",
        password_hash="hashed",
        role="student",
    )
    db_session.add(u1)
    db_session.commit()

    u2 = User(
        email="dup@example.com",
        username="otheruser",
        password_hash="hashed",
        role="student",
    )
    db_session.add(u2)
    with pytest.raises(IntegrityError):
        db_session.commit()
    db_session.rollback()

    s1 = Subject(
        slug="math_prof",
        title="Профильная математика",
        total_kim_tasks=19,
        max_primary_score=32,
        default_duration_min=235,
        kim_structure_json="[]",
        score_scale_json="{}",
    )
    s2 = Subject(
        slug="math_prof",
        title="Duplicate",
        total_kim_tasks=19,
        max_primary_score=32,
        default_duration_min=235,
        kim_structure_json="[]",
        score_scale_json="{}",
    )
    db_session.add_all([s1, s2])
    with pytest.raises(IntegrityError):
        db_session.commit()
    db_session.rollback()


def test_ac02_idempotent_seed_coverage(db_session: Session) -> None:
    from app.core.seed import seed_database
    from app.models import Subject, Task, Topic, User

    seed_database(db_session)

    subjects = {
        s.slug: s for s in db_session.scalars(select(Subject)).all()
    }
    assert set(subjects.keys()) == {
        "math_prof",
        "physics",
        "math_base",
        "russian",
        "informatics",
    }
    assert subjects["math_prof"].total_kim_tasks == 19
    assert subjects["math_prof"].max_primary_score == 32
    assert subjects["physics"].total_kim_tasks == 26
    assert subjects["physics"].max_primary_score == 45

    admins = db_session.scalars(select(User).where(User.role == "admin")).all()
    assert len(admins) >= 1

    for slug, kim_count in [("math_prof", 19), ("physics", 26)]:
        subj = subjects[slug]
        topics = db_session.scalars(
            select(Topic).where(Topic.subject_id == subj.id)
        ).all()
        assert len(topics) >= 6
        assert any(t.parent_id is not None for t in topics)

        tasks = db_session.scalars(
            select(Task).where(
                Task.subject_id == subj.id,
                Task.status == "verified",
            )
        ).all()
        assert len(tasks) >= kim_count * 2
        for kim_num in range(1, kim_count + 1):
            kim_tasks = [t for t in tasks if t.kim_number == kim_num]
            assert len(kim_tasks) >= 2, f"Missing >=2 tasks for {slug} KIM #{kim_num}"
            for kt in kim_tasks:
                assert kt.condition_text.strip()
                assert kt.solution_text and kt.solution_text.strip()
                if kt.part == 1:
                    assert kt.short_answer is not None and kt.short_answer.strip()
                else:
                    assert kt.grading_criteria_json != "[]"

    total_tasks_first = len(db_session.scalars(select(Task)).all())
    total_topics_first = len(db_session.scalars(select(Topic)).all())
    total_users_first = len(db_session.scalars(select(User)).all())

    # Second seed call must be completely idempotent
    seed_database(db_session)
    assert len(db_session.scalars(select(Task)).all()) == total_tasks_first
    assert len(db_session.scalars(select(Topic)).all()) == total_topics_first
    assert len(db_session.scalars(select(User)).all()) == total_users_first


def test_ac03_get_subjects_endpoint(client: TestClient) -> None:
    resp = client.get("/api/v1/subjects")
    assert resp.status_code == 200
    data = resp.json()
    assert len(data) == 5
    by_slug = {item["slug"]: item for item in data}
    assert set(by_slug.keys()) == {
        "math_prof",
        "physics",
        "math_base",
        "russian",
        "informatics",
    }

    math_item = by_slug["math_prof"]
    assert math_item["title"] == "Профильная математика"
    assert math_item["total_kim_tasks"] == 19
    assert math_item["max_primary_score"] == 32
    assert math_item["default_duration_min"] == 235
    assert len(math_item["kim_structure"]) == 19
    assert math_item["score_scale"]["0"] == 0
    assert math_item["score_scale"]["12"] == 70
    assert math_item["score_scale"]["32"] == 100

    phys_item = by_slug["physics"]
    assert phys_item["title"] == "Физика"
    assert phys_item["total_kim_tasks"] == 26
    assert phys_item["max_primary_score"] == 45
    assert len(phys_item["kim_structure"]) == 26
    assert phys_item["score_scale"]["0"] == 0
    assert phys_item["score_scale"]["45"] == 100


def test_ac04_get_subject_topics_tree_endpoint(client: TestClient) -> None:
    resp = client.get("/api/v1/subjects/math_prof/topics")
    assert resp.status_code == 200
    tree = resp.json()
    assert isinstance(tree, list)
    assert len(tree) >= 3
    assert all(node["parent_id"] is None for node in tree)
    assert any(len(node["children"]) >= 1 for node in tree)

    not_found = client.get("/api/v1/subjects/chemistry/topics")
    assert not_found.status_code == 404
