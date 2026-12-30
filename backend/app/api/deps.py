from __future__ import annotations

from fastapi import Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import decode_access_token
from app.db.session import get_db
from app.models import User

COOKIE_NAME = "access_token"


def _resolve_user_from_token(token: str, db: Session) -> User | None:
    payload = decode_access_token(token)
    if payload is None:
        return None
    raw_sub = payload.get("sub")
    if raw_sub is None:
        return None
    try:
        user_id = int(raw_sub)
    except (TypeError, ValueError):
        return None
    user = db.scalar(select(User).where(User.id == user_id))
    if user is None:
        return None
    raw_tv = payload.get("tv", 1)
    try:
        token_version = int(raw_tv)
    except (TypeError, ValueError):
        return None
    if token_version != int(user.token_version):
        return None
    return user


def get_optional_user(
    request: Request,
    db: Session = Depends(get_db),
) -> User | None:
    auth_header = request.headers.get("Authorization")
    if auth_header and auth_header.lower().startswith("bearer "):
        bearer_token = auth_header[7:].strip()
        if bearer_token:
            return _resolve_user_from_token(bearer_token, db)

    cookie_token = request.cookies.get(COOKIE_NAME)
    if cookie_token:
        return _resolve_user_from_token(cookie_token, db)
    return None


def get_current_user(
    user: User | None = Depends(get_optional_user),
) -> User:
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Требуется авторизация",
        )
    return user


def get_admin_user(
    user: User = Depends(get_current_user),
) -> User:
    if user.role != "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Доступ разрешён только администраторам",
        )
    return user
