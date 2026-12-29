from __future__ import annotations

import json

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.api.deps import get_admin_user
from app.core.ege_specs import SUBJECT_SPECS
from app.db.session import get_db
from app.models import Subject, Task, Topic, User
from app.schemas.tasks import (
    AdminTaskCreateRequest,
    AdminTaskItem,
    AdminTaskListResponse,
    AdminTaskUpdateRequest,
)
from app.services.task_bank import serialize_admin_task_item

router = APIRouter(prefix="/admin/tasks", tags=["admin"])


@router.get("", response_model=AdminTaskListResponse)
def list_admin_tasks(
    subject: str | None = None,
    status_filter: str | None = Query(default=None, alias="status"),
    kim_number: int | None = None,
    q: str | None = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    _admin: User = Depends(get_admin_user),
    db: Session = Depends(get_db),
) -> AdminTaskListResponse:
    stmt = select(Task, Subject.slug).join(Subject, Task.subject_id == Subject.id)

    if subject:
        stmt = stmt.where(Subject.slug == subject)
    if status_filter:
        stmt = stmt.where(Task.status == status_filter)
    if kim_number is not None:
        stmt = stmt.where(Task.kim_number == kim_number)
    if q and q.strip():
        needle = q.strip()
        stmt = stmt.where(
            or_(
                Task.fipi_id.ilike(f"%{needle}%"),
                Task.condition_text.ilike(f"%{needle}%"),
            )
        )

    total = int(db.scalar(select(func.count()).select_from(stmt.subquery())) or 0)
    rows = db.execute(
        stmt.order_by(Task.created_at.desc(), Task.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()

    tasks = [r[0] for r in rows]
    topic_ids = [t.topic_id for t in tasks if t.topic_id is not None]
    topics_by_id: dict[int, Topic] = {}
    if topic_ids:
        for tp in db.scalars(select(Topic).where(Topic.id.in_(topic_ids))).all():
            topics_by_id[tp.id] = tp

    items = [
        serialize_admin_task_item(
            task=t,
            subject_slug=slug,
            topic=topics_by_id.get(t.topic_id) if t.topic_id is not None else None,
        )
        for t, slug in rows
    ]
    return AdminTaskListResponse(items=items, total=total, page=page, page_size=page_size)


@router.post("", response_model=AdminTaskItem, status_code=status.HTTP_201_CREATED)
def create_admin_task(
    payload: AdminTaskCreateRequest,
    _admin: User = Depends(get_admin_user),
    db: Session = Depends(get_db),
) -> AdminTaskItem:
    subject = db.scalar(select(Subject).where(Subject.slug == payload.subject_slug))
    if subject is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Предмет '{payload.subject_slug}' не найден",
        )

    dup = db.scalar(select(Task.id).where(Task.fipi_id == payload.fipi_id))
    if dup is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Задание с fipi_id '{payload.fipi_id}' уже существует",
        )

    topic: Topic | None = None
    if payload.topic_id is not None:
        topic = db.scalar(
            select(Topic).where(
                Topic.id == payload.topic_id,
                Topic.subject_id == subject.id,
            )
        )
        if topic is None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Тема не найдена в выбранном предмете",
            )

    spec = SUBJECT_SPECS.get(subject.slug)
    slot = spec.slot_by_kim(payload.kim_number) if spec is not None else None
    part_val = payload.part if payload.part is not None else (slot.part if slot else 1)
    ans_type_val = (
        payload.answer_type
        if payload.answer_type is not None
        else (slot.answer_type if slot else "number")
    )
    max_pts_val = (
        payload.max_primary_score
        if payload.max_primary_score is not None
        else (slot.max_primary_score if slot else 1)
    )

    task = Task(
        fipi_id=payload.fipi_id.strip(),
        subject_id=subject.id,
        topic_id=payload.topic_id,
        kim_number=payload.kim_number,
        part=part_val,
        answer_type=ans_type_val,
        max_primary_score=max_pts_val,
        difficulty=payload.difficulty,
        condition_text=payload.condition_text,
        images_json=json.dumps(payload.images, ensure_ascii=False),
        attachments_json=json.dumps(
            [a.model_dump() for a in payload.attachments],
            ensure_ascii=False,
        ),
        short_answer=payload.short_answer,
        answer_unit=payload.answer_unit.strip() if payload.answer_unit else None,
        solution_text=payload.solution_text,
        grading_criteria_json=json.dumps(
            [c.model_dump() for c in payload.grading_criteria],
            ensure_ascii=False,
        ),
        status=payload.status,
    )
    db.add(task)
    db.commit()
    db.refresh(task)
    return serialize_admin_task_item(task, subject.slug, topic)


@router.patch("/{task_id}", response_model=AdminTaskItem)
def update_admin_task(
    task_id: int,
    payload: AdminTaskUpdateRequest,
    _admin: User = Depends(get_admin_user),
    db: Session = Depends(get_db),
) -> AdminTaskItem:
    task = db.scalar(select(Task).where(Task.id == task_id))
    if task is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Задание не найдено",
        )

    updates = payload.model_dump(exclude_unset=True)
    if "topic_id" in updates:
        task.topic_id = updates["topic_id"]
    if "kim_number" in updates and updates["kim_number"] is not None:
        task.kim_number = updates["kim_number"]
    if "part" in updates and updates["part"] is not None:
        task.part = updates["part"]
    if "answer_type" in updates and updates["answer_type"] is not None:
        task.answer_type = updates["answer_type"]
    if "max_primary_score" in updates and updates["max_primary_score"] is not None:
        task.max_primary_score = updates["max_primary_score"]
    if "difficulty" in updates and updates["difficulty"] is not None:
        task.difficulty = updates["difficulty"]
    if "condition_text" in updates and updates["condition_text"] is not None:
        task.condition_text = updates["condition_text"]
    if "images" in updates and updates["images"] is not None:
        task.images_json = json.dumps(updates["images"], ensure_ascii=False)
    if "attachments" in updates and updates["attachments"] is not None:
        task.attachments_json = json.dumps(updates["attachments"], ensure_ascii=False)
    if "short_answer" in updates:
        task.short_answer = updates["short_answer"]
    if "answer_unit" in updates:
        raw_unit = updates["answer_unit"]
        task.answer_unit = raw_unit.strip() if isinstance(raw_unit, str) and raw_unit.strip() else None
    if "solution_text" in updates:
        task.solution_text = updates["solution_text"]
    if "grading_criteria" in updates and updates["grading_criteria"] is not None:
        task.grading_criteria_json = json.dumps(
            updates["grading_criteria"],
            ensure_ascii=False,
        )
    if "status" in updates and updates["status"] is not None:
        task.status = updates["status"]

    db.commit()
    db.refresh(task)
    topic = (
        db.scalar(select(Topic).where(Topic.id == task.topic_id))
        if task.topic_id is not None
        else None
    )
    return serialize_admin_task_item(task, task.subject.slug, topic)


@router.post("/{task_id}/verify", response_model=AdminTaskItem)
def verify_admin_task(
    task_id: int,
    _admin: User = Depends(get_admin_user),
    db: Session = Depends(get_db),
) -> AdminTaskItem:
    task = db.scalar(select(Task).where(Task.id == task_id))
    if task is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Задание не найдено",
        )
    task.status = "verified"
    db.commit()
    db.refresh(task)
    topic = (
        db.scalar(select(Topic).where(Topic.id == task.topic_id))
        if task.topic_id is not None
        else None
    )
    return serialize_admin_task_item(task, task.subject.slug, topic)


@router.delete("/{task_id}")
def delete_admin_task(
    task_id: int,
    _admin: User = Depends(get_admin_user),
    db: Session = Depends(get_db),
) -> dict[str, bool]:
    task = db.scalar(select(Task).where(Task.id == task_id))
    if task is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Задание не найдено",
        )
    db.delete(task)
    db.commit()
    return {"ok": True}
