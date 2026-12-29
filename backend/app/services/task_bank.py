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
    ExamSummaryOut,
    GradingCriterionItem,
    KimMasteryItem,
    MyVariantSummaryItem,
    RecentAttemptItem,
    ScoreHistoryPointOut,
    TaskAttachmentItem,
    TaskBankItem,
    TaskCheckResponse,
    TaskListResponse,
    TopicBriefOut,
    TopicMasteryItemOut,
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


def parse_attachments(attachments_json: str | None) -> list[TaskAttachmentItem]:
    if not attachments_json:
        return []
    try:
        parsed = json.loads(attachments_json)
        if isinstance(parsed, list):
            items: list[TaskAttachmentItem] = []
            for entry in parsed:
                if isinstance(entry, dict) and "name" in entry and "url" in entry:
                    raw_size = entry.get("size_bytes")
                    size_val = int(raw_size) if isinstance(raw_size, int) else None
                    items.append(
                        TaskAttachmentItem(
                            name=str(entry["name"]),
                            url=str(entry["url"]),
                            size_bytes=size_val,
                        )
                    )
            return items
    except (json.JSONDecodeError, TypeError, ValueError):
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
        attachments=parse_attachments(task.attachments_json),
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


def _as_utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=UTC)
    return value.astimezone(UTC)


def compute_duration_minutes(started_at: datetime, finished_at: datetime | None) -> float | None:
    if finished_at is None:
        return None
    seconds = (_as_utc(finished_at) - _as_utc(started_at)).total_seconds()
    if seconds < 0:
        return None
    return round(seconds / 60.0, 1)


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

    # Completed exam attempts drive all-time mock-exam analytics and recent history.
    completed_pairs = list(
        db.execute(
            select(Attempt, Variant)
            .join(Variant, Attempt.variant_id == Variant.id)
            .where(
                Attempt.user_id == user.id,
                Variant.subject_id == subject.id,
                Attempt.status == "completed",
            )
        ).all()
    )
    chrono_completed = sorted(
        completed_pairs,
        key=lambda pair: (
            _as_utc(pair[0].finished_at or pair[0].started_at),
            _as_utc(pair[0].started_at),
            pair[0].id,
        ),
    )
    recent_completed = sorted(
        chrono_completed,
        key=lambda pair: (
            _as_utc(pair[0].finished_at or pair[0].started_at),
            _as_utc(pair[0].started_at),
            pair[0].id,
        ),
        reverse=True,
    )

    recent_attempts = [
        RecentAttemptItem(
            attempt_id=att.id,
            variant_share_code=var.share_code,
            variant_title=var.title,
            subject_slug=subject.slug,
            status=att.status,
            primary_score=att.primary_score,
            max_primary_score=att.max_primary_score,
            test_score_100=att.test_score_100,
            started_at=att.started_at,
            finished_at=att.finished_at,
        )
        for att, var in recent_completed[:10]
    ]

    unfinished_attempts = int(
        db.scalar(
            select(func.count())
            .select_from(Attempt)
            .join(Variant, Attempt.variant_id == Variant.id)
            .where(
                Attempt.user_id == user.id,
                Variant.subject_id == subject.id,
                Attempt.status.in_(("in_progress", "awaiting_self_check")),
            )
        )
        or 0
    )

    test_scores = [
        int(att.test_score_100)
        for att, _ in chrono_completed
        if att.test_score_100 is not None
    ]
    primary_pcts = [
        (att.primary_score / att.max_primary_score) * 100.0
        for att, _ in chrono_completed
        if att.max_primary_score > 0
    ]
    durations = [
        dur
        for dur in (
            compute_duration_minutes(att.started_at, att.finished_at)
            for att, _ in chrono_completed
        )
        if dur is not None
    ]
    full_kim_completed = sum(1 for _, var in completed_pairs if var.is_full_kim)

    exam_summary = ExamSummaryOut(
        completed_attempts=len(chrono_completed),
        unfinished_attempts=unfinished_attempts,
        full_kim_completed=full_kim_completed,
        avg_test_score=round(sum(test_scores) / len(test_scores), 1) if test_scores else None,
        best_test_score=max(test_scores) if test_scores else None,
        last_test_score=test_scores[-1] if test_scores else None,
        test_score_delta=(test_scores[-1] - test_scores[0]) if len(test_scores) >= 2 else None,
        avg_primary_pct=(
            round(sum(primary_pcts) / len(primary_pcts), 1) if primary_pcts else None
        ),
        avg_duration_min=(
            round(sum(durations) / len(durations), 1) if durations else None
        ),
    )

    score_history = [
        ScoreHistoryPointOut(
            attempt_id=att.id,
            variant_share_code=var.share_code,
            variant_title=var.title,
            is_full_kim=var.is_full_kim,
            primary_score=att.primary_score,
            max_primary_score=att.max_primary_score,
            test_score_100=att.test_score_100,
            finished_at=att.finished_at,
            duration_min=compute_duration_minutes(att.started_at, att.finished_at),
        )
        for att, var in chrono_completed[-30:]
    ]

    topic_rows = db.execute(
        select(Topic.id, Topic.kes_code, Topic.title, TaskSolve.is_correct)
        .select_from(TaskSolve)
        .join(Task, TaskSolve.task_id == Task.id)
        .join(Topic, Task.topic_id == Topic.id)
        .where(
            TaskSolve.user_id == user.id,
            Task.subject_id == subject.id,
            Task.topic_id.is_not(None),
        )
    ).all()
    topic_acc: dict[int, tuple[str, str, int, int]] = {}
    for topic_id, kes_code, title, is_correct in topic_rows:
        tid = int(topic_id)
        kes, ttl, att_c, corr_c = topic_acc.get(tid, (str(kes_code), str(title), 0, 0))
        topic_acc[tid] = (kes, ttl, att_c + 1, corr_c + (1 if is_correct else 0))

    by_topic = [
        TopicMasteryItemOut(
            topic_id=tid,
            kes_code=kes,
            title=ttl,
            attempted=att_c,
            correct=corr_c,
            accuracy_pct=round((corr_c / att_c) * 100.0, 1) if att_c > 0 else 0.0,
        )
        for tid, (kes, ttl, att_c, corr_c) in topic_acc.items()
    ]
    by_topic.sort(
        key=lambda item: (item.accuracy_pct, -item.attempted, item.kes_code, item.topic_id)
    )

    my_vars = list(
        db.scalars(
            select(Variant)
            .where(
                Variant.author_id == user.id,
                Variant.subject_id == subject.id,
            )
            .order_by(Variant.created_at.desc())
        ).all()
    )
    my_var_ids = [mv.id for mv in my_vars]
    task_counts: dict[int, int] = {}
    submission_counts: dict[int, int] = {}
    if my_var_ids:
        task_counts = {
            int(vid): int(cnt)
            for vid, cnt in db.execute(
                select(VariantTask.variant_id, func.count())
                .where(VariantTask.variant_id.in_(my_var_ids))
                .group_by(VariantTask.variant_id)
            ).all()
        }
        submission_counts = {
            int(vid): int(cnt)
            for vid, cnt in db.execute(
                select(Attempt.variant_id, func.count())
                .where(
                    Attempt.variant_id.in_(my_var_ids),
                    Attempt.status == "completed",
                )
                .group_by(Attempt.variant_id)
            ).all()
        }

    my_variants_out = [
        MyVariantSummaryItem(
            id=mv.id,
            share_code=mv.share_code,
            subject_slug=subject.slug,
            title=mv.title,
            is_full_kim=mv.is_full_kim,
            task_count=task_counts.get(mv.id, 0),
            submissions_count=submission_counts.get(mv.id, 0),
            created_at=mv.created_at,
        )
        for mv in my_vars
    ]

    return UserStatsResponse(
        subject_slug=subject.slug,
        total_solved=total_solved,
        total_correct=total_correct,
        accuracy_pct=accuracy_pct,
        by_kim=by_kim,
        recent_attempts=recent_attempts,
        my_variants=my_variants_out,
        exam_summary=exam_summary,
        score_history=score_history,
        by_topic=by_topic,
    )
