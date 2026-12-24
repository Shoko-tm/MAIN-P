from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import COOKIE_NAME, get_current_user
from app.core.config import Settings, settings
from app.core.rate_limit import is_trusted_https
from app.core.security import create_access_token, hash_password, verify_password
from app.db.session import get_db
from app.models import User
from app.schemas.auth import AuthTokenResponse, LoginRequest, RegisterRequest, UserOut

router = APIRouter(prefix="/auth", tags=["auth"])


def _set_auth_cookie(request: Request, response: Response, token: str) -> None:
    active_settings: Settings = getattr(request.app.state, "settings", settings)
    peer_host = request.client.host if request.client is not None else None
    secure_cookie = active_settings.app_env == "production" or is_trusted_https(
        request.url.scheme,
        peer_host,
        request.headers,
        trust_cloudflare_headers=active_settings.trust_cloudflare_headers,
    )
    response.set_cookie(
        key=COOKIE_NAME,
        value=token,
        httponly=True,
        secure=secure_cookie,
        samesite="lax",
        max_age=active_settings.jwt_expire_minutes * 60,
        path="/",
    )


@router.post("/register", response_model=AuthTokenResponse, status_code=status.HTTP_201_CREATED)
def register(
    payload: RegisterRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
) -> AuthTokenResponse:
    norm_email = str(payload.email).strip().lower()
    norm_username = payload.username.strip()

    existing = db.scalar(
        select(User).where(
            (func.lower(User.email) == norm_email)
            | (func.lower(User.username) == norm_username.lower())
        )
    )
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Пользователь с таким email или именем уже существует",
        )

    user = User(
        email=norm_email,
        username=norm_username,
        password_hash=hash_password(payload.password),
        role="student",
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    token = create_access_token(subject=user.id, role=user.role)
    _set_auth_cookie(request, response, token)
    return AuthTokenResponse(
        access_token=token,
        token_type="bearer",
        user=UserOut(
            id=user.id,
            email=user.email,
            username=user.username,
            role=user.role,
        ),
    )


@router.post("/login", response_model=AuthTokenResponse)
def login(
    payload: LoginRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
) -> AuthTokenResponse:
    raw_login = payload.login.strip()
    lower_login = raw_login.lower()

    user = db.scalar(
        select(User).where(
            (func.lower(User.email) == lower_login)
            | (func.lower(User.username) == lower_login)
        )
    )
    if user is None or not verify_password(payload.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Неверный логин или пароль",
        )

    token = create_access_token(subject=user.id, role=user.role)
    _set_auth_cookie(request, response, token)
    return AuthTokenResponse(
        access_token=token,
        token_type="bearer",
        user=UserOut(
            id=user.id,
            email=user.email,
            username=user.username,
            role=user.role,
        ),
    )


@router.post("/logout")
def logout(response: Response) -> dict[str, bool]:
    response.delete_cookie(key=COOKIE_NAME, path="/")
    return {"ok": True}


@router.get("/me", response_model=UserOut)
def get_me(current_user: User = Depends(get_current_user)) -> UserOut:
    return UserOut(
        id=current_user.id,
        email=current_user.email,
        username=current_user.username,
        role=current_user.role,
    )
