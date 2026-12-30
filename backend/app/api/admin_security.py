from __future__ import annotations

from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.api.deps import get_admin_user
from app.core.config import Settings, settings
from app.db.session import get_db
from app.models import LoginEvent, User
from app.schemas.auth import (
    AdminLoginEventsResponse,
    AdminResetLinkResponse,
    AdminSecurityUsersResponse,
)
from app.services.auth_security import (
    build_reset_url,
    clear_login_failures,
    create_password_reset_token,
    ensure_utc,
    serialize_admin_security_user,
    serialize_login_event,
    utcnow,
)

router = APIRouter(prefix="/admin/security", tags=["admin-security"])


def _get_settings(request: Request) -> Settings:
    return getattr(request.app.state, "settings", settings)


@router.get("/login-events", response_model=AdminLoginEventsResponse)
def list_login_events(
    success: bool | None = Query(default=None),
    q: str | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    _admin: User = Depends(get_admin_user),
    db: Session = Depends(get_db),
) -> AdminLoginEventsResponse:
    stmt = select(LoginEvent)
    if success is not None:
        stmt = stmt.where(LoginEvent.success.is_(success))
    if q and q.strip():
        needle = q.strip()
        stmt = stmt.where(
            or_(
                LoginEvent.identifier_tried.ilike(f"%{needle}%"),
                LoginEvent.ip_address.ilike(f"%{needle}%"),
                LoginEvent.user_agent.ilike(f"%{needle}%"),
            )
        )

    total = int(db.scalar(select(func.count()).select_from(stmt.subquery())) or 0)
    rows = db.scalars(
        stmt.order_by(LoginEvent.created_at.desc(), LoginEvent.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()

    now = utcnow()
    since_24h = now - timedelta(hours=24)
    total_failed_24h = int(
        db.scalar(
            select(func.count(LoginEvent.id)).where(
                LoginEvent.success.is_(False),
                LoginEvent.created_at >= since_24h,
            )
        )
        or 0
    )
    locked_users_count = int(
        db.scalar(
            select(func.count(User.id)).where(
                User.locked_until.is_not(None),
                User.locked_until > now,
            )
        )
        or 0
    )

    return AdminLoginEventsResponse(
        items=[serialize_login_event(ev) for ev in rows],
        total=total,
        page=page,
        page_size=page_size,
        total_failed_24h=total_failed_24h,
        locked_users_count=locked_users_count,
    )


@router.get("/users", response_model=AdminSecurityUsersResponse)
def list_security_users(
    q: str | None = Query(default=None),
    _admin: User = Depends(get_admin_user),
    db: Session = Depends(get_db),
) -> AdminSecurityUsersResponse:
    stmt = select(User)
    if q and q.strip():
        needle = q.strip()
        stmt = stmt.where(
            or_(
                User.username.ilike(f"%{needle}%"),
                User.email.ilike(f"%{needle}%"),
            )
        )
    users = db.scalars(stmt.order_by(User.created_at.desc(), User.id.desc())).all()
    return AdminSecurityUsersResponse(
        items=[serialize_admin_security_user(u) for u in users],
        total=len(users),
    )


@router.post("/users/{user_id}/unlock")
def unlock_security_user(
    user_id: int,
    _admin: User = Depends(get_admin_user),
    db: Session = Depends(get_db),
) -> dict[str, bool]:
    user = db.scalar(select(User).where(User.id == user_id))
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Пользователь не найден",
        )
    clear_login_failures(user)
    db.commit()
    return {"ok": True}


@router.post("/users/{user_id}/reset-link", response_model=AdminResetLinkResponse)
def create_admin_reset_link(
    user_id: int,
    request: Request,
    _admin: User = Depends(get_admin_user),
    db: Session = Depends(get_db),
) -> AdminResetLinkResponse:
    cfg = _get_settings(request)
    user = db.scalar(select(User).where(User.id == user_id))
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Пользователь не найден",
        )
    raw_token, token_row = create_password_reset_token(db, user, cfg, created_by="admin")
    return AdminResetLinkResponse(
        reset_url=build_reset_url(cfg, request, raw_token),
        expires_at=ensure_utc(token_row.expires_at) or utcnow(),
    )
