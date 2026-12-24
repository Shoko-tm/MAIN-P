from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_optional_user
from app.db.session import get_db
from app.models import User
from app.schemas.tasks import (
    TaskCheckRequest,
    TaskCheckResponse,
    TaskListResponse,
    UserStatsResponse,
)
from app.services.task_bank import check_single_task, compute_user_stats, query_public_tasks

router = APIRouter(tags=["tasks"])


@router.get("/tasks", response_model=TaskListResponse)
def list_tasks(
    subject: str | None = None,
    kim_numbers: str | None = None,
    topic_id: int | None = None,
    difficulty: str | None = None,
    solve_status: str | None = None,
    q: str | None = Query(default=None, max_length=120),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    current_user: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
) -> TaskListResponse:
    return query_public_tasks(
        db,
        subject_slug=subject,
        kim_numbers_raw=kim_numbers,
        topic_id=topic_id,
        difficulty_raw=difficulty,
        solve_status=solve_status,
        q=q,
        page=page,
        page_size=page_size,
        current_user=current_user,
    )


@router.post("/tasks/{task_id}/check", response_model=TaskCheckResponse)
def check_task(
    task_id: int,
    payload: TaskCheckRequest,
    current_user: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
) -> TaskCheckResponse:
    return check_single_task(
        db,
        task_id=task_id,
        answer=payload.answer,
        current_user=current_user,
    )


@router.get("/stats/me", response_model=UserStatsResponse)
def get_my_stats(
    subject: str = Query(default="math_prof"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> UserStatsResponse:
    return compute_user_stats(db, user=current_user, subject_slug=subject)
