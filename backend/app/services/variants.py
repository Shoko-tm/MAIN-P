from __future__ import annotations

import hmac
import random
import secrets
from collections import defaultdict
from datetime import UTC, datetime

from fastapi import HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from app.core.ege_specs import SUBJECT_SPECS
from app.models import Attempt, AttemptAnswer, Subject, Task, Topic, User, Variant, VariantTask
from app.schemas.tasks import TaskBankItem
from app.schemas.variants import (
    AttemptHistoryItem,
    AttemptHistoryResponse,
    AttemptItemResultOut,
    AttemptResult,
    AttemptSessionResponse,
    FinalizeAttemptRequest,
    GeneratePreviewRequest,
    GeneratePreviewResponse,
    Part2SelfCheckTaskOut,
    SaveAttemptDraftRequest,
    SaveAttemptDraftResponse,
    StartAttemptRequest,
    StartAttemptResponse,
    SubmitPart1Request,
    SubmitPart1Response,
    SwapTaskRequest,
    VariantClassAnalyticsOut,
    VariantCreatedResponse,
    VariantCreateRequest,
    VariantExamTaskOut,
    VariantHardestTaskOut,
    VariantSheetResponse,
    VariantSubmissionSummary,
)
from app.services.grading import (
    convert_primary_to_test_score,
    grade_extended_self_check,
    grade_part1_answer,
)
from app.services.task_bank import (
    compute_duration_minutes,
    get_user_solve_map,
    parse_attachments,
    parse_criteria,
    parse_images,
    serialize_task_bank_item,
    upsert_task_solve,
)

_SHARE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"


def _generate_unique_share_code(db: Session) -> str:
    for _ in range(30):
        code = "".join(secrets.choice(_SHARE_ALPHABET) for _ in range(6))
        exists = db.scalar(select(Variant.id).where(Variant.share_code == code))
        if exists is None:
            return code
    raise RuntimeError("Не удалось сгенерировать уникальный код варианта")


def _get_subject_or_404(db: Session, slug: str) -> Subject:
    subj = db.scalar(select(Subject).where(Subject.slug == slug))
    if subj is None or slug not in SUBJECT_SPECS:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Предмет '{slug}' не найден",
        )
    return subj


def generate_variant_preview(
    db: Session,
    req: GeneratePreviewRequest,
    current_user: User | None,
) -> GeneratePreviewResponse:
    subject = _get_subject_or_404(db, req.subject_slug)
    spec = SUBJECT_SPECS[req.subject_slug]

    desired_counts: dict[int, int] = {}
    if req.counts_by_kim and not req.full_kim:
        for raw_k, cnt in req.counts_by_kim.items():
            try:
                k_int = int(raw_k)
            except ValueError:
                continue
            if cnt > 0 and spec.slot_by_kim(k_int) is not None:
                desired_counts[k_int] = int(cnt)
    else:
        for slot in spec.kim_structure:
            desired_counts[slot.kim_number] = 1

    if not desired_counts:
        return GeneratePreviewResponse(tasks=[], warnings=[])

    stmt = select(Task).where(
        Task.subject_id == subject.id,
        Task.status == "verified",
        Task.kim_number.in_(list(desired_counts.keys())),
    )
    if req.exclude_task_ids:
        stmt = stmt.where(Task.id.not_in(req.exclude_task_ids))

    candidates = list(db.scalars(stmt).all())
    solve_map = get_user_solve_map(
        db,
        current_user.id if current_user is not None else None,
        [t.id for t in candidates],
    )

    by_kim: dict[int, list[Task]] = defaultdict(list)
    for t in candidates:
        by_kim[t.kim_number].append(t)

    chosen_tasks: list[Task] = []
    warnings: list[str] = []

    for kim_num in sorted(desired_counts.keys()):
        needed = desired_counts[kim_num]
        pool = list(by_kim.get(kim_num, []))
        random.shuffle(pool)
        if req.prefer_unsolved and current_user is not None:
            pool.sort(key=lambda t: 1 if solve_map.get(t.id) == "solved" else 0)

        picked = pool[:needed]
        chosen_tasks.extend(picked)
        if len(picked) < needed:
            warnings.append(
                f"Для задания №{kim_num} найдено {len(picked)} из {needed} запрошенных задач."
            )

    topic_ids = [t.topic_id for t in chosen_tasks if t.topic_id is not None]
    topics_by_id: dict[int, Topic] = {}
    if topic_ids:
        for tp in db.scalars(select(Topic).where(Topic.id.in_(topic_ids))).all():
            topics_by_id[tp.id] = tp

    items = [
        serialize_task_bank_item(
            task=t,
            subject_slug=subject.slug,
            topic=topics_by_id.get(t.topic_id) if t.topic_id is not None else None,
            solve_status=solve_map.get(t.id, "unsolved"),
        )
        for t in chosen_tasks
    ]
    return GeneratePreviewResponse(tasks=items, warnings=warnings)


def swap_variant_task(
    db: Session,
    req: SwapTaskRequest,
    current_user: User | None,
) -> TaskBankItem:
    subject = _get_subject_or_404(db, req.subject_slug)
    stmt = select(Task).where(
        Task.subject_id == subject.id,
        Task.status == "verified",
        Task.kim_number == req.kim_number,
    )
    if req.exclude_task_ids:
        stmt = stmt.where(Task.id.not_in(req.exclude_task_ids))

    pool = list(db.scalars(stmt).all())
    if not pool:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Нет других доступных задач для №{req.kim_number}",
        )

    solve_map = get_user_solve_map(
        db,
        current_user.id if current_user is not None else None,
        [t.id for t in pool],
    )
    random.shuffle(pool)
    if req.prefer_unsolved and current_user is not None:
        pool.sort(key=lambda t: 1 if solve_map.get(t.id) == "solved" else 0)

    picked = pool[0]
    topic = (
        db.scalar(select(Topic).where(Topic.id == picked.topic_id))
        if picked.topic_id is not None
        else None
    )
    return serialize_task_bank_item(
        task=picked,
        subject_slug=subject.slug,
        topic=topic,
        solve_status=solve_map.get(picked.id, "unsolved"),
    )


def create_variant(
    db: Session,
    req: VariantCreateRequest,
    current_user: User | None,
) -> VariantCreatedResponse:
    subject = _get_subject_or_404(db, req.subject_slug)
    spec = SUBJECT_SPECS[req.subject_slug]

    unique_ids = list(dict.fromkeys(req.task_ids))
    db_tasks = db.scalars(
        select(Task).where(
            Task.id.in_(unique_ids),
            Task.subject_id == subject.id,
            Task.status == "verified",
        )
    ).all()
    tasks_by_id = {t.id: t for t in db_tasks}

    if len(tasks_by_id) != len(unique_ids):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Некоторые выбранные задания не найдены или принадлежат другому предмету",
        )

    ordered_tasks = [tasks_by_id[tid] for tid in unique_ids]
    expected_kims = [slot.kim_number for slot in spec.kim_structure]
    actual_kims = sorted(t.kim_number for t in ordered_tasks)
    is_full_kim = bool(req.is_full_kim and actual_kims == expected_kims)

    share_code = _generate_unique_share_code(db)
    variant = Variant(
        share_code=share_code,
        subject_id=subject.id,
        author_id=current_user.id if current_user is not None else None,
        title=req.title.strip(),
        is_full_kim=is_full_kim,
        time_limit_min=req.time_limit_min,
    )
    db.add(variant)
    db.flush()

    max_primary = 0
    for idx, t in enumerate(ordered_tasks, start=1):
        max_primary += t.max_primary_score
        db.add(
            VariantTask(
                variant_id=variant.id,
                task_id=t.id,
                order_index=idx,
            )
        )

    db.commit()
    db.refresh(variant)

    return VariantCreatedResponse(
        id=variant.id,
        share_code=variant.share_code,
        subject_slug=subject.slug,
        title=variant.title,
        is_full_kim=variant.is_full_kim,
        time_limit_min=variant.time_limit_min,
        task_count=len(ordered_tasks),
        max_primary_score=max_primary,
        created_at=variant.created_at,
    )


def _load_variant_by_code(db: Session, share_code: str) -> Variant:
    norm_code = share_code.strip().upper()
    variant = db.scalar(select(Variant).where(Variant.share_code == norm_code))
    if variant is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Вариант не найден",
        )
    return variant


def _participant_name_for_attempt(attempt: Attempt) -> str:
    if attempt.user is not None:
        return attempt.user.username
    if attempt.guest_name and attempt.guest_name.strip():
        return attempt.guest_name.strip()
    return "Гость"


def get_variant_sheet(
    db: Session,
    share_code: str,
    current_user: User | None,
) -> VariantSheetResponse:
    variant = _load_variant_by_code(db, share_code)
    subject = variant.subject
    author_username = variant.author.username if variant.author is not None else None
    is_author = bool(
        current_user is not None
        and variant.author_id is not None
        and current_user.id == variant.author_id
    )

    exam_tasks: list[VariantExamTaskOut] = []
    max_primary = 0
    for vt in sorted(variant.variant_tasks, key=lambda x: x.order_index):
        t = vt.task
        max_primary += t.max_primary_score
        exam_tasks.append(
            VariantExamTaskOut(
                id=t.id,
                order_index=vt.order_index,
                fipi_id=t.fipi_id,
                kim_number=t.kim_number,
                part=t.part,
                answer_type=t.answer_type,
                max_primary_score=t.max_primary_score,
                difficulty=t.difficulty,
                condition_text=t.condition_text,
                images=parse_images(t.images_json),
                attachments=parse_attachments(t.attachments_json),
                answer_unit=t.answer_unit,
            )
        )

    completed_attempts = list(
        db.scalars(
            select(Attempt)
            .options(selectinload(Attempt.answers))
            .where(
                Attempt.variant_id == variant.id,
                Attempt.status == "completed",
            )
            .order_by(
                Attempt.primary_score.desc(),
                Attempt.finished_at.asc(),
                Attempt.id.asc(),
            )
        ).all()
    )

    submissions = [
        VariantSubmissionSummary(
            attempt_id=att.id,
            participant_name=_participant_name_for_attempt(att),
            is_guest=(att.user_id is None),
            status=att.status,
            primary_score=att.primary_score,
            max_primary_score=att.max_primary_score,
            test_score_100=att.test_score_100,
            finished_at=att.finished_at,
        )
        for att in completed_attempts
    ]

    can_view_class_analytics = is_author or (
        current_user is not None and current_user.role == "admin"
    )
    class_analytics = (
        _compute_variant_class_analytics(variant, completed_attempts)
        if can_view_class_analytics
        else None
    )

    return VariantSheetResponse(
        id=variant.id,
        share_code=variant.share_code,
        subject_slug=subject.slug,
        subject_title=subject.title,
        title=variant.title,
        author_username=author_username,
        is_author=is_author,
        is_full_kim=variant.is_full_kim,
        time_limit_min=variant.time_limit_min,
        max_primary_score=max_primary,
        created_at=variant.created_at,
        tasks=exam_tasks,
        submissions=submissions,
        class_analytics=class_analytics,
    )


def _compute_variant_class_analytics(
    variant: Variant,
    completed_attempts: list[Attempt],
) -> VariantClassAnalyticsOut:
    count = len(completed_attempts)
    primary_pcts = [
        (att.primary_score / att.max_primary_score * 100.0)
        for att in completed_attempts
        if att.max_primary_score > 0
    ]
    test_scores = [
        float(att.test_score_100)
        for att in completed_attempts
        if att.test_score_100 is not None
    ]

    hardest: list[VariantHardestTaskOut] = []
    if count > 0:
        answers_by_attempt = {
            att.id: {a.task_id: a.awarded_primary_score for a in att.answers}
            for att in completed_attempts
        }
        for vt in sorted(variant.variant_tasks, key=lambda item: item.order_index):
            t = vt.task
            awarded_values = [
                max(0, answers_by_attempt[att.id].get(t.id, 0))
                for att in completed_attempts
            ]
            full_cnt = sum(
                1 for val in awarded_values if t.max_primary_score > 0 and val >= t.max_primary_score
            )
            avg_pct = (
                sum(
                    (val / t.max_primary_score * 100.0)
                    for val in awarded_values
                )
                / count
                if t.max_primary_score > 0
                else 0.0
            )
            hardest.append(
                VariantHardestTaskOut(
                    task_id=t.id,
                    order_index=vt.order_index,
                    kim_number=t.kim_number,
                    part=t.part,
                    max_score_rate_pct=round(full_cnt / count * 100.0, 1),
                    avg_score_pct=round(avg_pct, 1),
                )
            )
        hardest.sort(key=lambda item: (item.avg_score_pct, item.kim_number, item.task_id))
        hardest = hardest[:5]

    return VariantClassAnalyticsOut(
        completed_count=count,
        avg_primary_pct=round(sum(primary_pcts) / len(primary_pcts), 1) if primary_pcts else 0.0,
        avg_test_score=round(sum(test_scores) / len(test_scores), 1) if test_scores else None,
        hardest_tasks=hardest,
    )


def start_attempt(
    db: Session,
    share_code: str,
    req: StartAttemptRequest,
    current_user: User | None,
) -> StartAttemptResponse:
    variant = _load_variant_by_code(db, share_code)
    max_primary = sum(vt.task.max_primary_score for vt in variant.variant_tasks)

    guest_name: str | None = None
    if current_user is None:
        raw_guest = (req.guest_name or "").strip()
        guest_name = raw_guest if raw_guest else "Гость"

    attempt_token = secrets.token_urlsafe(24)
    attempt = Attempt(
        variant_id=variant.id,
        user_id=current_user.id if current_user is not None else None,
        guest_name=guest_name,
        access_token=attempt_token,
        status="in_progress",
        primary_score=0,
        max_primary_score=max_primary,
        test_score_100=None,
    )
    db.add(attempt)
    db.commit()
    db.refresh(attempt)

    return StartAttemptResponse(
        attempt_id=attempt.id,
        attempt_token=attempt_token,
        variant_share_code=variant.share_code,
        status="in_progress",
        started_at=attempt.started_at,
        time_limit_min=variant.time_limit_min,
    )


def _build_attempt_result(attempt: Attempt) -> AttemptResult:
    variant = attempt.variant
    subject = variant.subject
    ans_by_task_id = {a.task_id: a for a in attempt.answers}

    items: list[AttemptItemResultOut] = []
    for vt in sorted(variant.variant_tasks, key=lambda x: x.order_index):
        t = vt.task
        ans = ans_by_task_id.get(t.id)
        items.append(
            AttemptItemResultOut(
                task_id=t.id,
                order_index=vt.order_index,
                fipi_id=t.fipi_id,
                kim_number=t.kim_number,
                part=t.part,
                answer_type=t.answer_type,
                condition_text=t.condition_text,
                images=parse_images(t.images_json),
                attachments=parse_attachments(t.attachments_json),
                user_answer=ans.user_answer if ans is not None else "",
                match_status=ans.match_status if ans is not None else "wrong",
                awarded_primary_score=ans.awarded_primary_score if ans is not None else 0,
                max_primary_score=t.max_primary_score,
                correct_answer=t.short_answer,
                answer_unit=t.answer_unit,
                solution_text=t.solution_text,
                grading_criteria=parse_criteria(t.grading_criteria_json),
            )
        )

    return AttemptResult(
        attempt_id=attempt.id,
        variant_share_code=variant.share_code,
        variant_title=variant.title,
        subject_slug=subject.slug,
        participant_name=_participant_name_for_attempt(attempt),
        status=attempt.status,
        primary_score=attempt.primary_score,
        max_primary_score=attempt.max_primary_score,
        test_score_100=attempt.test_score_100,
        started_at=attempt.started_at,
        finished_at=attempt.finished_at,
        items=items,
    )


def _record_user_solves_from_attempt(db: Session, attempt: Attempt) -> None:
    if attempt.user_id is None:
        return
    task_max = {vt.task_id: vt.task.max_primary_score for vt in attempt.variant.variant_tasks}
    for ans in attempt.answers:
        max_pts = task_max.get(ans.task_id, 1)
        is_corr = ans.awarded_primary_score == max_pts and max_pts > 0
        upsert_task_solve(
            db,
            user_id=attempt.user_id,
            task_id=ans.task_id,
            is_correct=is_corr,
            last_answer=ans.user_answer,
        )


def _verify_attempt_token(attempt: Attempt, provided_token: str | None) -> bool:
    if not attempt.access_token or not provided_token:
        return False
    return hmac.compare_digest(attempt.access_token, provided_token)


def _require_attempt_token(attempt: Attempt, provided_token: str | None) -> None:
    if not _verify_attempt_token(attempt, provided_token):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Недействительный токен попытки",
        )


def _require_attempt_read_access(
    attempt: Attempt,
    provided_token: str | None,
    current_user: User | None,
) -> None:
    if _verify_attempt_token(attempt, provided_token):
        return
    if current_user is not None:
        if current_user.role == "admin":
            return
        if attempt.user_id is not None and current_user.id == attempt.user_id:
            return
        if attempt.variant.author_id is not None and current_user.id == attempt.variant.author_id:
            return
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Недействительный токен попытки",
    )


def submit_attempt_part1(
    db: Session,
    attempt_id: int,
    req: SubmitPart1Request,
    attempt_token: str | None = None,
) -> SubmitPart1Response:
    attempt = db.scalar(select(Attempt).where(Attempt.id == attempt_id))
    if attempt is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Попытка не найдена",
        )
    _require_attempt_token(attempt, attempt_token)
    if attempt.status == "completed":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Попытка уже завершена",
        )

    variant = attempt.variant
    existing_by_task = {a.task_id: a for a in attempt.answers}

    part1_score = 0
    part2_tasks_out: list[Part2SelfCheckTaskOut] = []

    for vt in sorted(variant.variant_tasks, key=lambda x: x.order_index):
        t = vt.task
        raw_ans = req.answers.get(str(t.id), "")
        if t.part == 1:
            grade = grade_part1_answer(
                answer_type=t.answer_type,
                user_answer=raw_ans,
                expected_answer=t.short_answer,
                max_primary_score=t.max_primary_score,
            )
            part1_score += grade.awarded_primary_score
            if t.id in existing_by_task:
                rec = existing_by_task[t.id]
                rec.user_answer = raw_ans
                rec.match_status = grade.match_status
                rec.awarded_primary_score = grade.awarded_primary_score
            else:
                db.add(
                    AttemptAnswer(
                        attempt_id=attempt.id,
                        task_id=t.id,
                        user_answer=raw_ans,
                        match_status=grade.match_status,
                        awarded_primary_score=grade.awarded_primary_score,
                    )
                )
        else:
            if t.id in existing_by_task:
                rec = existing_by_task[t.id]
                rec.user_answer = raw_ans
            else:
                db.add(
                    AttemptAnswer(
                        attempt_id=attempt.id,
                        task_id=t.id,
                        user_answer=raw_ans,
                        match_status="self_checked",
                        awarded_primary_score=0,
                    )
                )
            part2_tasks_out.append(
                Part2SelfCheckTaskOut(
                    task_id=t.id,
                    kim_number=t.kim_number,
                    max_primary_score=t.max_primary_score,
                    condition_text=t.condition_text,
                    images=parse_images(t.images_json),
                    user_answer=raw_ans,
                    solution_text=t.solution_text,
                    grading_criteria=parse_criteria(t.grading_criteria_json),
                )
            )

    db.flush()

    if part2_tasks_out:
        attempt.status = "awaiting_self_check"
        attempt.primary_score = part1_score
        db.commit()
        return SubmitPart1Response(
            attempt_id=attempt.id,
            status="awaiting_self_check",
            part2_tasks=part2_tasks_out,
            result=None,
        )

    attempt.status = "completed"
    attempt.primary_score = part1_score
    attempt.finished_at = datetime.now(UTC)
    attempt.test_score_100 = convert_primary_to_test_score(
        subject_slug=variant.subject.slug,
        primary_score=part1_score,
        is_full_kim=variant.is_full_kim,
    )
    db.flush()
    db.refresh(attempt)
    _record_user_solves_from_attempt(db, attempt)
    db.commit()
    db.refresh(attempt)

    return SubmitPart1Response(
        attempt_id=attempt.id,
        status="completed",
        part2_tasks=[],
        result=_build_attempt_result(attempt),
    )


def finalize_attempt(
    db: Session,
    attempt_id: int,
    req: FinalizeAttemptRequest,
    attempt_token: str | None = None,
) -> AttemptResult:
    attempt = db.scalar(select(Attempt).where(Attempt.id == attempt_id))
    if attempt is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Попытка не найдена",
        )
    _require_attempt_token(attempt, attempt_token)
    if attempt.status == "completed":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Попытка уже завершена",
        )

    variant = attempt.variant
    existing_by_task = {a.task_id: a for a in attempt.answers}
    total_primary = 0

    for vt in sorted(variant.variant_tasks, key=lambda x: x.order_index):
        t = vt.task
        if t.part == 1:
            ans = existing_by_task.get(t.id)
            if ans is not None:
                total_primary += ans.awarded_primary_score
            else:
                db.add(
                    AttemptAnswer(
                        attempt_id=attempt.id,
                        task_id=t.id,
                        user_answer="",
                        match_status="wrong",
                        awarded_primary_score=0,
                    )
                )
        else:
            raw_self = req.self_scores.get(str(t.id), 0)
            grade = grade_extended_self_check(raw_self, t.max_primary_score)
            total_primary += grade.awarded_primary_score
            if t.id in existing_by_task:
                ans = existing_by_task[t.id]
                ans.match_status = grade.match_status
                ans.awarded_primary_score = grade.awarded_primary_score
            else:
                db.add(
                    AttemptAnswer(
                        attempt_id=attempt.id,
                        task_id=t.id,
                        user_answer="",
                        match_status=grade.match_status,
                        awarded_primary_score=grade.awarded_primary_score,
                    )
                )

    attempt.primary_score = total_primary
    attempt.status = "completed"
    attempt.finished_at = datetime.now(UTC)
    attempt.test_score_100 = convert_primary_to_test_score(
        subject_slug=variant.subject.slug,
        primary_score=total_primary,
        is_full_kim=variant.is_full_kim,
    )
    db.flush()
    db.refresh(attempt)
    _record_user_solves_from_attempt(db, attempt)
    db.commit()
    db.refresh(attempt)

    return _build_attempt_result(attempt)


def get_completed_attempt_result(
    db: Session,
    attempt_id: int,
    attempt_token: str | None = None,
    current_user: User | None = None,
) -> AttemptResult:
    attempt = db.scalar(select(Attempt).where(Attempt.id == attempt_id))
    if attempt is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Попытка не найдена",
        )
    _require_attempt_read_access(attempt, attempt_token, current_user)
    if attempt.status != "completed":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Протокол доступен только после завершения попытки",
        )
    return _build_attempt_result(attempt)


def _get_attempt_or_404(db: Session, attempt_id: int) -> Attempt:
    attempt = db.scalar(select(Attempt).where(Attempt.id == attempt_id))
    if attempt is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Попытка не найдена",
        )
    return attempt


def _require_attempt_draft_access(
    attempt: Attempt,
    provided_token: str | None,
    current_user: User | None,
) -> None:
    if _verify_attempt_token(attempt, provided_token):
        return
    if (
        current_user is not None
        and attempt.user_id is not None
        and current_user.id == attempt.user_id
    ):
        return
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Недействительный токен попытки",
    )


def _parse_task_key(raw_key: str) -> int | None:
    try:
        return int(raw_key)
    except (TypeError, ValueError):
        return None


def list_user_attempt_history(
    db: Session,
    *,
    user: User,
    subject_slug: str | None,
    status_filter: str,
    page: int,
    page_size: int,
) -> AttemptHistoryResponse:
    if subject_slug is not None:
        subject = db.scalar(select(Subject).where(Subject.slug == subject_slug))
        if subject is None or subject_slug not in SUBJECT_SPECS:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Предмет '{subject_slug}' не найден",
            )

    stmt = (
        select(Attempt, Variant, Subject.slug)
        .join(Variant, Attempt.variant_id == Variant.id)
        .join(Subject, Variant.subject_id == Subject.id)
        .where(Attempt.user_id == user.id)
    )
    if subject_slug:
        stmt = stmt.where(Subject.slug == subject_slug)
    if status_filter == "completed":
        stmt = stmt.where(Attempt.status == "completed")
    elif status_filter == "unfinished":
        stmt = stmt.where(Attempt.status.in_(("in_progress", "awaiting_self_check")))

    total = int(db.scalar(select(func.count()).select_from(stmt.subquery())) or 0)
    rows = db.execute(
        stmt.order_by(Attempt.started_at.desc(), Attempt.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()

    items = [
        AttemptHistoryItem(
            attempt_id=att.id,
            variant_share_code=var.share_code,
            variant_title=var.title,
            subject_slug=slug,
            is_full_kim=var.is_full_kim,
            status=att.status,
            primary_score=att.primary_score,
            max_primary_score=att.max_primary_score,
            test_score_100=att.test_score_100,
            started_at=att.started_at,
            finished_at=att.finished_at,
            duration_min=compute_duration_minutes(att.started_at, att.finished_at),
        )
        for att, var, slug in rows
    ]
    return AttemptHistoryResponse(
        items=items,
        total=total,
        page=page,
        page_size=page_size,
    )


def save_attempt_draft(
    db: Session,
    attempt_id: int,
    req: SaveAttemptDraftRequest,
    *,
    attempt_token: str | None,
    current_user: User | None,
) -> SaveAttemptDraftResponse:
    attempt = _get_attempt_or_404(db, attempt_id)
    _require_attempt_draft_access(attempt, attempt_token, current_user)

    if attempt.status == "completed":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Попытка уже завершена, черновик больше не сохраняется",
        )

    variant = attempt.variant
    existing_by_task = {a.task_id: a for a in attempt.answers}

    if attempt.status == "in_progress":
        part1_by_id = {
            vt.task_id: vt.task
            for vt in variant.variant_tasks
            if vt.task.part == 1
        }
        for raw_key, raw_answer in req.answers.items():
            task_id = _parse_task_key(raw_key)
            task = part1_by_id.get(task_id) if task_id is not None else None
            if task is None:
                continue
            rec = existing_by_task.get(task.id)
            if rec is not None:
                rec.user_answer = raw_answer
                rec.match_status = "wrong"
                rec.awarded_primary_score = 0
            else:
                new_rec = AttemptAnswer(
                    attempt_id=attempt.id,
                    task_id=task.id,
                    user_answer=raw_answer,
                    match_status="wrong",
                    awarded_primary_score=0,
                )
                db.add(new_rec)
                existing_by_task[task.id] = new_rec

    elif attempt.status == "awaiting_self_check":
        part2_by_id = {
            vt.task_id: vt.task
            for vt in variant.variant_tasks
            if vt.task.part == 2
        }
        for raw_key, raw_score in req.self_scores.items():
            task_id = _parse_task_key(raw_key)
            task = part2_by_id.get(task_id) if task_id is not None else None
            if task is None:
                continue
            grade = grade_extended_self_check(raw_score, task.max_primary_score)
            rec = existing_by_task.get(task.id)
            if rec is not None:
                rec.match_status = "self_checked"
                rec.awarded_primary_score = grade.awarded_primary_score
            else:
                new_rec = AttemptAnswer(
                    attempt_id=attempt.id,
                    task_id=task.id,
                    user_answer="",
                    match_status="self_checked",
                    awarded_primary_score=grade.awarded_primary_score,
                )
                db.add(new_rec)
                existing_by_task[task.id] = new_rec

    current_status = attempt.status
    saved_at = datetime.now(UTC)
    db.commit()
    return SaveAttemptDraftResponse(
        attempt_id=attempt.id,
        status=current_status,
        saved_at=saved_at,
    )


def get_attempt_session(
    db: Session,
    attempt_id: int,
    *,
    attempt_token: str | None,
    current_user: User | None,
) -> AttemptSessionResponse:
    attempt = _get_attempt_or_404(db, attempt_id)
    _require_attempt_draft_access(attempt, attempt_token, current_user)

    variant = attempt.variant
    answers_by_task = {a.task_id: a for a in attempt.answers}
    part1_ids = {vt.task_id for vt in variant.variant_tasks if vt.task.part == 1}
    answers = {
        str(task_id): ans.user_answer
        for task_id, ans in answers_by_task.items()
        if task_id in part1_ids
    }

    part2_tasks: list[Part2SelfCheckTaskOut] = []
    self_scores: dict[str, int] = {}
    result: AttemptResult | None = None

    if attempt.status == "awaiting_self_check":
        for vt in sorted(variant.variant_tasks, key=lambda item: item.order_index):
            t = vt.task
            if t.part != 2:
                continue
            rec = answers_by_task.get(t.id)
            part2_tasks.append(
                Part2SelfCheckTaskOut(
                    task_id=t.id,
                    kim_number=t.kim_number,
                    max_primary_score=t.max_primary_score,
                    condition_text=t.condition_text,
                    images=parse_images(t.images_json),
                    user_answer=rec.user_answer if rec is not None else "",
                    solution_text=t.solution_text,
                    grading_criteria=parse_criteria(t.grading_criteria_json),
                )
            )
            self_scores[str(t.id)] = rec.awarded_primary_score if rec is not None else 0
    elif attempt.status == "completed":
        result = _build_attempt_result(attempt)

    return AttemptSessionResponse(
        attempt_id=attempt.id,
        variant_share_code=variant.share_code,
        status=attempt.status,
        started_at=attempt.started_at,
        time_limit_min=variant.time_limit_min,
        attempt_token=attempt.access_token,
        answers=answers,
        part2_tasks=part2_tasks,
        self_scores=self_scores,
        result=result,
    )
