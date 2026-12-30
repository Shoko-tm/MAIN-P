from __future__ import annotations

import math
import secrets
from datetime import UTC, datetime, timedelta

from fastapi import Request
from sqlalchemy import CursorResult, func, select, update
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.rate_limit import resolve_client_ip
from app.core.security import hash_opaque_token, hash_password
from app.models import LoginEvent, PasswordResetToken, User
from app.schemas.auth import (
    AdminSecurityUserItem,
    LoginEventOut,
    SecuritySummaryResponse,
    UserOut,
)


def utcnow() -> datetime:
    return datetime.now(UTC)


def ensure_utc(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=UTC)
    return dt.astimezone(UTC)


def serialize_user(user: User) -> UserOut:
    return UserOut(
        id=user.id,
        email=user.email,
        username=user.username,
        role=user.role,
        has_google=bool(user.google_sub),
    )


def serialize_login_event(ev: LoginEvent) -> LoginEventOut:
    return LoginEventOut(
        id=ev.id,
        user_id=ev.user_id,
        identifier_tried=ev.identifier_tried,
        event_type=ev.event_type,
        success=bool(ev.success),
        failure_reason=ev.failure_reason,
        ip_address=ev.ip_address,
        user_agent=ev.user_agent,
        created_at=ensure_utc(ev.created_at) or utcnow(),
        acknowledged_at=ensure_utc(ev.acknowledged_at),
    )


def serialize_admin_security_user(user: User) -> AdminSecurityUserItem:
    now = utcnow()
    locked_until = ensure_utc(user.locked_until)
    if locked_until is not None and locked_until <= now:
        locked_until = None
    return AdminSecurityUserItem(
        id=user.id,
        username=user.username,
        email=user.email,
        role=user.role,
        failed_login_count=int(user.failed_login_count or 0),
        locked_until=locked_until,
        google_linked=bool(user.google_sub),
        created_at=ensure_utc(user.created_at) or now,
    )


def extract_request_meta(request: Request, cfg: Settings) -> tuple[str, str]:
    peer_host = request.client.host if request.client is not None else None
    client_ip = resolve_client_ip(
        peer_host,
        request.headers,
        trust_cloudflare_headers=cfg.trust_cloudflare_headers,
    )
    user_agent = (request.headers.get("user-agent") or "unknown").strip()[:300]
    return client_ip[:64], user_agent


def record_login_event(
    db: Session,
    *,
    user_id: int | None,
    identifier_tried: str,
    event_type: str,
    success: bool,
    failure_reason: str | None,
    ip_address: str,
    user_agent: str,
    now: datetime | None = None,
) -> LoginEvent:
    ts = now or utcnow()
    event = LoginEvent(
        user_id=user_id,
        identifier_tried=identifier_tried[:255],
        event_type=event_type,
        success=success,
        failure_reason=failure_reason,
        ip_address=ip_address[:64],
        user_agent=user_agent[:300],
        created_at=ts,
        acknowledged_at=None,
    )
    db.add(event)
    db.commit()
    db.refresh(event)
    return event


def check_account_lockout(user: User, now: datetime | None = None) -> int | None:
    """Return remaining lockout seconds if user is locked, else None."""
    current = now or utcnow()
    locked_until = ensure_utc(user.locked_until)
    if locked_until is None:
        return None
    if locked_until <= current:
        return None
    remaining = (locked_until - current).total_seconds()
    return max(1, int(math.ceil(remaining)))


def register_failed_login(
    db: Session,
    user: User,
    cfg: Settings,
    now: datetime | None = None,
) -> int | None:
    """Increment failure count; lock account when threshold reached. Return Retry-After if locked."""
    current = now or utcnow()
    prev_locked = ensure_utc(user.locked_until)
    if prev_locked is not None and prev_locked <= current:
        user.failed_login_count = 0
        user.locked_until = None

    user.failed_login_count = int(user.failed_login_count or 0) + 1
    retry_after: int | None = None
    if user.failed_login_count >= max(1, cfg.login_max_attempts):
        lockout_seconds = max(60, int(cfg.login_lockout_minutes) * 60)
        user.locked_until = current + timedelta(seconds=lockout_seconds)
        retry_after = lockout_seconds
    db.commit()
    return retry_after


def clear_login_failures(user: User) -> None:
    user.failed_login_count = 0
    user.locked_until = None


def create_password_reset_token(
    db: Session,
    user: User,
    cfg: Settings,
    *,
    created_by: str,
    now: datetime | None = None,
) -> tuple[str, PasswordResetToken]:
    current = now or utcnow()
    # Invalidate any previously issued unused tokens for this user
    db.execute(
        update(PasswordResetToken)
        .where(
            PasswordResetToken.user_id == user.id,
            PasswordResetToken.used_at.is_(None),
        )
        .values(used_at=current)
    )
    raw_token = secrets.token_urlsafe(32)
    expires_at = current + timedelta(minutes=max(5, int(cfg.password_reset_ttl_minutes)))
    token_row = PasswordResetToken(
        user_id=user.id,
        token_hash=hash_opaque_token(raw_token),
        created_by=created_by,
        expires_at=expires_at,
        used_at=None,
        created_at=current,
    )
    db.add(token_row)
    db.commit()
    db.refresh(token_row)
    return raw_token, token_row


def build_reset_url(cfg: Settings, request: Request, raw_token: str) -> str:
    base = cfg.public_base_url.strip().rstrip("/")
    if not base:
        base = str(request.base_url).rstrip("/")
    return f"{base}/reset-password?token={raw_token}"


def consume_password_reset_token(
    db: Session,
    *,
    raw_token: str,
    new_password: str,
    ip_address: str,
    user_agent: str,
    now: datetime | None = None,
) -> User | None:
    current = now or utcnow()
    digest = hash_opaque_token(raw_token.strip())
    token_row = db.scalar(
        select(PasswordResetToken).where(PasswordResetToken.token_hash == digest)
    )
    if token_row is None or token_row.used_at is not None:
        return None
    expires_at = ensure_utc(token_row.expires_at)
    if expires_at is None or expires_at <= current:
        return None

    user = db.scalar(select(User).where(User.id == token_row.user_id))
    if user is None:
        return None

    user.password_hash = hash_password(new_password)
    user.token_version = int(user.token_version or 1) + 1
    clear_login_failures(user)
    token_row.used_at = current

    event = LoginEvent(
        user_id=user.id,
        identifier_tried=user.email,
        event_type="password_reset",
        success=True,
        failure_reason=None,
        ip_address=ip_address[:64],
        user_agent=user_agent[:300],
        created_at=current,
        acknowledged_at=None,
    )
    db.add(event)
    db.commit()
    db.refresh(user)
    return user


def get_user_security_summary(db: Session, user: User) -> SecuritySummaryResponse:
    now = utcnow()
    unread_count = int(
        db.scalar(
            select(func.count(LoginEvent.id)).where(
                LoginEvent.user_id == user.id,
                LoginEvent.success.is_(False),
                LoginEvent.acknowledged_at.is_(None),
            )
        )
        or 0
    )
    unread_failed = db.scalars(
        select(LoginEvent)
        .where(
            LoginEvent.user_id == user.id,
            LoginEvent.success.is_(False),
            LoginEvent.acknowledged_at.is_(None),
        )
        .order_by(LoginEvent.created_at.desc(), LoginEvent.id.desc())
        .limit(5)
    ).all()
    recent = db.scalars(
        select(LoginEvent)
        .where(LoginEvent.user_id == user.id)
        .order_by(LoginEvent.created_at.desc(), LoginEvent.id.desc())
        .limit(10)
    ).all()
    locked_until = ensure_utc(user.locked_until)
    if locked_until is not None and locked_until <= now:
        locked_until = None

    return SecuritySummaryResponse(
        unacknowledged_failed_count=unread_count,
        recent_failed_events=[serialize_login_event(ev) for ev in unread_failed],
        recent_events=[serialize_login_event(ev) for ev in recent],
        google_linked=bool(user.google_sub),
        locked_until=locked_until,
    )


def acknowledge_failed_logins(db: Session, user: User) -> int:
    now = utcnow()
    result = db.execute(
        update(LoginEvent)
        .where(
            LoginEvent.user_id == user.id,
            LoginEvent.success.is_(False),
            LoginEvent.acknowledged_at.is_(None),
        )
        .values(acknowledged_at=now)
    )
    db.commit()
    if isinstance(result, CursorResult):
        return int(result.rowcount or 0)
    return 0
