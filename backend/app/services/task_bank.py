from __future__ import annotations

import json
from collections import defaultdict
from datetime import UTC, datetime
from typing import Literal

from fastapi import HTTPException, status
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.core.ege_specs import SUBJECT_SPECS
from app.models import Attempt, Subject, Task, TaskSolve, Topic, User, Variant, VariantTask
from app.schemas.tasks import (
    AdminTaskItem,
    GradingCriterionItem,
    KimMasteryItem,
    MyVariantSummaryItem,
    RecentAttemptItem,
    TaskBankItem,
    TaskCheckResponse,
    TaskListResponse,
    TopicBriefOut,
    UserStatsResponse,
)
from app.services.grading import grade_part1_answer

SolveStatusLiteral = Literal["unsolved", "solved", "wrong"]


def parse_images(images_json: str | None) -> list[str]:
    if not images_json:
        return []
    try:
        parsed = json.loads(images_json)
        if isinstance(parsed, list):
            return [str(x) for x in parsed]
    except json.JSONDecodeError:
        pass
    return []


def parse_criteria(criteria_json: str | None) -> list[GradingCriterionItem]:
    if not criteria_json:
        return []
    try:
        parsed = json.loads(criteria_json)
        if isinstance(parsed, list):
            items: list[GradingCriterionItem] = []
            for entry in parsed:
                if isinstance(entry, dict) and "score" in entry and "description" in entry:
                    items.append(
                        GradingCriterionItem(
                            score=int(entry["score"]),
                            description=str(entry["description"]),
                        )
                    )
            return items
    except (json.JSONDecodeError, TypeError, ValueError):
        pass
    return []


def get_user_solve_map(
    db: Session,
    user_id: int | None,
    task_ids: list[int],
) -> dict[int, SolveStatusLiteral]:
    if user_id is None or not task_ids:
        return {}
    rows = db.scalars(
        select(TaskSolve).where(
            TaskSolve.user_id == user_id,
            TaskSolve.task_id.in_(task_ids),
        )
    ).all()
    return {
        row.task_id: ("solved" if row.is_correct else "wrong")
        for row in rows
    }


def serialize_task_bank_item(
    task: Task,
    subject_slug: str,
    topic: Topic | None,
    solve_status: SolveStatusLiteral = "unsolved",
) -> TaskBankItem:
    topic_out = (
        TopicBriefOut(id=topic.id, kes_code=topic.kes_code, title=topic.title)
        if topic is not None
        else None
    )
    return TaskBankItem(
        id=task.id,
        fipi_id=task.fipi_id,
        subject_slug=subject_slug,
        topic=topic_out,
        kim_number=task.kim_number,
        part=task.part,
        answer_type=task.answer_type,
        max_primary_score=task.max_primary_score,
        difficulty=task.difficulty,
        condition_text=task.condition_text,
        images=parse_images(task.images_json),
        short_answer=task.short_answer,
        answer_unit=task.answer_unit,
        solution_text=task.solution_text,
        grading_criteria=parse_criteria(task.grading_criteria_json),
        user_solve_status=solve_status,
    )


def serialize_admin_task_item(
    task: Task,
    subject_slug: str,
    topic: Topic | None,
) -> AdminTaskItem:
    base = serialize_task_bank_item(task, subject_slug, topic, "unsolved")
    return AdminTaskItem(
        **base.model_dump(),
        status=task.status,
        created_at=task.created_at,
    )


def get_descendant_topic_ids(db: Session, root_topic_id: int) -> list[int]:
    root = db.scalar(select(Topic).where(Topic.id == root_topic_id))
    if root is None:
        return [root_topic_id]
    all_topics = db.scalars(
        select(Topic).where(Topic.subject_id == root.subject_id)
    ).all()
    children_map: dict[int, list[int]] = defaultdict(list)
    for t in all_topics:
        if t.parent_id is not None:
            children_map[t.parent_id].append(t.id)

    result: list[int] = []
    queue: list[int] = [root_topic_id]
    visited: set[int] = set()
    while queue:
        curr = queue.pop(0)
        if curr in visited:
            continue
        visited.add(curr)
        result.append(curr)
        queue.extend(children_map.get(curr, []))
    return result


def parse_csv_ints(raw: str | None) -> list[int]:
    if not raw:
        return []
    values: list[int] = []
    for part in raw.split(","):
        part = part.strip()
        if not part:
            continue
        try:
            values.append(int(part))
        except ValueError:
            continue
    return values


def parse_csv_strings(raw: str | None) -> list[str]:
    if not raw:
        return []
    return [p.strip() for p in raw.split(",") if p.strip()]


def query_public_tasks(
    db: Session,
    *,
    subject_slug: str | None,
    kim_numbers_raw: str | None,
    topic_id: int | None,
    difficulty_raw: str | None,
    solve_status: str | None,
    q: str | None,
    page: int,
    page_size: int,
    current_user: User | None,
) -> TaskListResponse:
    stmt = (
        select(Task, Subject.slug)
        .join(Subject, Task.subject_id == Subject.id)
        .where(Task.status == "verified")
    )

    if subject_slug:
        stmt = stmt.where(Subject.slug == subject_slug)

    kim_nums = parse_csv_ints(kim_numbers_raw)
    if kim_nums:
        stmt = stmt.where(Task.kim_number.in_(kim_nums))

    if topic_id is not None:
        desc_ids = get_descendant_topic_ids(db, topic_id)
        stmt = stmt.where(Task.topic_id.in_(desc_ids))

    diffs = parse_csv_strings(difficulty_raw)
    if diffs:
        stmt = stmt.where(Task.difficulty.in_(diffs))

    if q and q.strip():
        needle = q.strip()
        stmt = stmt.where(
            or_(
                Task.fipi_id.ilike(f"%{needle}%"),
                Task.condition_text.ilike(f"%{needle}%"),
                Task.condition_text.like(f"%{needle.lower()}%"),
                Task.condition_text.like(f"%{needle.capitalize()}%"),
            )
        )

    norm_solve = (solve_status or "").strip().lower()
    if norm_solve in ("solved", "correct"):
        if current_user is None:
            return TaskListResponse(items=[], total=0, page=page, page_size=page_size)
        solved_subq = select(TaskSolve.task_id).where(
            TaskSolve.user_id == current_user.id,
            TaskSolve.is_correct.is_(True),
        )
        stmt = stmt.where(Task.id.in_(solved_subq))
    elif norm_solve == "wrong":
        if current_user is None:
            return TaskListResponse(items=[], total=0, page=page, page_size=page_size)
        wrong_subq = select(TaskSolve.task_id).where(
            TaskSolve.user_id == current_user.id,
            TaskSolve.is_correct.is_(False),
        )
        stmt = stmt.where(Task.id.in_(wrong_subq))
    elif norm_solve == "unsolved" and current_user is not None:
        attempted_subq = select(TaskSolve.task_id).where(
            TaskSolve.user_id == current_user.id,
        )
        stmt = stmt.where(Task.id.not_in(attempted_subq))

    count_stmt = select(func.count()).select_from(stmt.subquery())
    total = int(db.scalar(count_stmt) or 0)

    offset = (page - 1) * page_size
    rows = db.execute(
        stmt.order_by(Task.kim_number.asc(), Task.id.asc())
        .offset(offset)
        .limit(page_size)
    ).all()

    tasks = [r[0] for r in rows]
    topic_ids = [t.topic_id for t in tasks if t.topic_id is not None]
    topics_by_id: dict[int, Topic] = {}
    if topic_ids:
        for tp in db.scalars(select(Topic).where(Topic.id.in_(topic_ids))).all():
            topics_by_id[tp.id] = tp

    solve_map = get_user_solve_map(
        db,
        current_user.id if current_user is not None else None,
        [t.id for t in tasks],
    )

    items = [
        serialize_task_bank_item(
            task=t,
            subject_slug=slug,
            topic=topics_by_id.get(t.topic_id) if t.topic_id is not None else None,
            solve_status=solve_map.get(t.id, "unsolved"),
        )
        for t, slug in rows
    ]
    return TaskListResponse(items=items, total=total, page=page, page_size=page_size)


def upsert_task_solve(
    db: Session,
    *,
    user_id: int,
    task_id: int,
    is_correct: bool,
    last_answer: str,
) -> None:
    existing = db.scalar(
        select(TaskSolve).where(
            TaskSolve.user_id == user_id,
            TaskSolve.task_id == task_id,
        )
    )
    now = datetime.now(UTC)
    if existing is not None:
        existing.is_correct = is_correct
        existing.last_answer = last_answer
        existing.updated_at = now
    else:
        db.add(
            TaskSolve(
                user_id=user_id,
                task_id=task_id,
                is_correct=is_correct,
                last_answer=last_answer,
                updated_at=now,
            )
        )


def check_single_task(
    db: Session,
    *,
    task_id: int,
    answer: str,
    current_user: User | None,
) -> TaskCheckResponse:
    task = db.scalar(
        select(Task).where(Task.id == task_id, Task.status == "verified")
    )
    if task is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Задание не найдено",
        )

    grade = grade_part1_answer(
        answer_type=task.answer_type,
        user_answer=answer,
        expected_answer=task.short_answer,
        max_primary_score=task.max_primary_score,
    )

    if current_user is not None:
        upsert_task_solve(
            db,
            user_id=current_user.id,
            task_id=task.id,
            is_correct=grade.is_correct,
            last_answer=answer,
        )
        db.commit()

    return TaskCheckResponse(
        is_correct=grade.is_correct,
        match_status=grade.match_status,
        awarded_primary_score=grade.awarded_primary_score,
        max_primary_score=task.max_primary_score,
        correct_answer=task.short_answer,
        solution_text=task.solution_text,
    )


def compute_user_stats(
    db: Session,
    *,
    user: User,
    subject_slug: str,
) -> UserStatsResponse:
    subject = db.scalar(select(Subject).where(Subject.slug == subject_slug))
    spec = SUBJECT_SPECS.get(subject_slug)
    if subject is None or spec is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Предмет '{subject_slug}' не найден",
        )

    solve_rows = db.execute(
        select(TaskSolve, Task.kim_number)
        .join(Task, TaskSolve.task_id == Task.id)
        .where(
            TaskSolve.user_id == user.id,
            Task.subject_id == subject.id,
        )
    ).all()

    total_solved = len(solve_rows)
    total_correct = sum(1 for ts, _ in solve_rows if ts.is_correct)
    accuracy_pct = round((total_correct / total_solved) * 100.0, 1) if total_solved > 0 else 0.0

    attempted_by_kim: dict[int, int] = defaultdict(int)
    correct_by_kim: dict[int, int] = defaultdict(int)
    for ts, kim_num in solve_rows:
        attempted_by_kim[int(kim_num)] += 1
        if ts.is_correct:
            correct_by_kim[int(kim_num)] += 1

    by_kim: list[KimMasteryItem] = []
    for slot in spec.kim_structure:
        att_cnt = attempted_by_kim[slot.kim_number]
        corr_cnt = correct_by_kim[slot.kim_number]
        pct = round((corr_cnt / att_cnt) * 100.0, 1) if att_cnt > 0 else 0.0
        by_kim.append(
            KimMasteryItem(
                kim_number=slot.kim_number,
                part=slot.part,
                attempted=att_cnt,
                correct=corr_cnt,
                accuracy_pct=pct,
            )
        )

    attempt_rows = db.execute(
        select(Attempt, Variant, Subject.slug)
        .join(Variant, Attempt.variant_id == Variant.id)
        .join(Subject, Variant.subject_id == Subject.id)
        .where(
            Attempt.user_id == user.id,
            Variant.subject_id == subject.id,
        )
        .order_by(Attempt.started_at.desc())
        .limit(15)
    ).all()

    recent_attempts = [
        RecentAttemptItem(
            attempt_id=att.id,
            variant_share_code=var.share_code,
            variant_title=var.title,
            subject_slug=slug,
            status=att.status,
            primary_score=att.primary_score,
            max_primary_score=att.max_primary_score,
            test_score_100=att.test_score_100,
            started_at=att.started_at,
            finished_at=att.finished_at,
        )
        for att, var, slug in attempt_rows
    ]

    my_vars = db.scalars(
        select(Variant)
        .where(
            Variant.author_id == user.id,
            Variant.subject_id == subject.id,
        )
        .order_by(Variant.created_at.desc())
    ).all()

    my_variants_out: list[MyVariantSummaryItem] = []
    for mv in my_vars:
        t_cnt = int(
            db.scalar(
                select(func.count()).where(VariantTask.variant_id == mv.id)
            )
            or 0
        )
        s_cnt = int(
            db.scalar(
                select(func.count()).where(
                    Attempt.variant_id == mv.id,
                    Attempt.status == "completed",
                )
            )
            or 0
        )
        my_variants_out.append(
            MyVariantSummaryItem(
                id=mv.id,
                share_code=mv.share_code,
                subject_slug=subject.slug,
                title=mv.title,
                is_full_kim=mv.is_full_kim,
                task_count=t_cnt,
                submissions_count=s_cnt,
                created_at=mv.created_at,
            )
        )

    return UserStatsResponse(
        subject_slug=subject.slug,
        total_solved=total_solved,
        total_correct=total_correct,
        accuracy_pct=accuracy_pct,
        by_kim=by_kim,
        recent_attempts=recent_attempts,
        my_variants=my_variants_out,
    )
