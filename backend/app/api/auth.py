from __future__ import annotations

import secrets
from urllib.parse import urlencode

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from fastapi.responses import RedirectResponse
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import COOKIE_NAME, get_current_user
from app.core.config import Settings, settings
from app.core.rate_limit import is_trusted_https
from app.core.security import (
    create_access_token,
    hash_password,
    sign_oauth_state,
    verify_oauth_state,
    verify_password,
)
from app.db.session import get_db
from app.models import User
from app.schemas.auth import (
    AcknowledgeSecurityResponse,
    AuthProvidersResponse,
    AuthTokenResponse,
    ChangePasswordRequest,
    ForgotPasswordRequest,
    ForgotPasswordResponse,
    LoginRequest,
    RegisterRequest,
    ResetPasswordRequest,
    SecuritySummaryResponse,
    UserOut,
)
from app.services.auth_security import (
    acknowledge_failed_logins,
    build_reset_url,
    check_account_lockout,
    clear_login_failures,
    consume_password_reset_token,
    create_password_reset_token,
    extract_request_meta,
    get_user_security_summary,
    record_login_event,
    register_failed_login,
    serialize_user,
)
from app.services.google_oauth import (
    GoogleOAuthError,
    build_google_authorize_url,
    exchange_google_code_for_profile,
    find_or_create_google_user,
)
from app.services.mailer import send_password_reset_email

router = APIRouter(prefix="/auth", tags=["auth"])

OAUTH_STATE_COOKIE = "oauth_google_state"
_FORGOT_PASSWORD_UNIFORM_MSG = (
    "Если аккаунт с таким email существует, мы отправили инструкцию по сбросу пароля."
)


def _get_settings(request: Request) -> Settings:
    return getattr(request.app.state, "settings", settings)


def _is_secure_cookie(request: Request, active_settings: Settings) -> bool:
    peer_host = request.client.host if request.client is not None else None
    return active_settings.app_env == "production" or is_trusted_https(
        request.url.scheme,
        peer_host,
        request.headers,
        trust_cloudflare_headers=active_settings.trust_cloudflare_headers,
    )


def _set_auth_cookie(request: Request, response: Response, token: str) -> None:
    active_settings = _get_settings(request)
    response.set_cookie(
        key=COOKIE_NAME,
        value=token,
        httponly=True,
        secure=_is_secure_cookie(request, active_settings),
        samesite="lax",
        max_age=active_settings.jwt_expire_minutes * 60,
        path="/",
    )


@router.get("/providers", response_model=AuthProvidersResponse)
def get_auth_providers(request: Request) -> AuthProvidersResponse:
    cfg = _get_settings(request)
    return AuthProvidersResponse(
        google_enabled=cfg.google_oauth_enabled,
        smtp_enabled=cfg.smtp_configured,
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

    token = create_access_token(
        subject=user.id,
        role=user.role,
        token_version=int(user.token_version or 1),
    )
    _set_auth_cookie(request, response, token)
    return AuthTokenResponse(
        access_token=token,
        token_type="bearer",
        user=serialize_user(user),
    )


@router.post("/login", response_model=AuthTokenResponse)
def login(
    payload: LoginRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
) -> AuthTokenResponse:
    cfg = _get_settings(request)
    ip_address, user_agent = extract_request_meta(request, cfg)
    raw_login = payload.login.strip()
    lower_login = raw_login.lower()

    user = db.scalar(
        select(User).where(
            (func.lower(User.email) == lower_login)
            | (func.lower(User.username) == lower_login)
        )
    )
    if user is None:
        record_login_event(
            db,
            user_id=None,
            identifier_tried=raw_login,
            event_type="password_login",
            success=False,
            failure_reason="invalid_credentials",
            ip_address=ip_address,
            user_agent=user_agent,
        )
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Неверный логин или пароль",
        )

    retry_after = check_account_lockout(user)
    if retry_after is not None:
        record_login_event(
            db,
            user_id=user.id,
            identifier_tried=raw_login,
            event_type="password_login",
            success=False,
            failure_reason="account_locked",
            ip_address=ip_address,
            user_agent=user_agent,
        )
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Аккаунт временно заблокирован после нескольких неудачных попыток входа. Попробуйте позже.",
            headers={"Retry-After": str(retry_after)},
        )

    if not verify_password(payload.password, user.password_hash):
        lock_retry = register_failed_login(db, user, cfg)
        record_login_event(
            db,
            user_id=user.id,
            identifier_tried=raw_login,
            event_type="password_login",
            success=False,
            failure_reason="invalid_credentials",
            ip_address=ip_address,
            user_agent=user_agent,
        )
        if lock_retry is not None:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Слишком много неудачных попыток. Аккаунт временно заблокирован.",
                headers={"Retry-After": str(lock_retry)},
            )
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Неверный логин или пароль",
        )

    clear_login_failures(user)
    db.commit()
    record_login_event(
        db,
        user_id=user.id,
        identifier_tried=raw_login,
        event_type="password_login",
        success=True,
        failure_reason=None,
        ip_address=ip_address,
        user_agent=user_agent,
    )

    token = create_access_token(
        subject=user.id,
        role=user.role,
        token_version=int(user.token_version or 1),
    )
    _set_auth_cookie(request, response, token)
    return AuthTokenResponse(
        access_token=token,
        token_type="bearer",
        user=serialize_user(user),
    )


@router.post("/logout")
def logout(response: Response) -> dict[str, bool]:
    response.delete_cookie(key=COOKIE_NAME, path="/")
    response.delete_cookie(key=OAUTH_STATE_COOKIE, path="/")
    return {"ok": True}


@router.get("/me", response_model=UserOut)
def get_me(user: User = Depends(get_current_user)) -> UserOut:
    return serialize_user(user)


@router.get("/security/summary", response_model=SecuritySummaryResponse)
def security_summary(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> SecuritySummaryResponse:
    return get_user_security_summary(db, user)


@router.post("/security/acknowledge", response_model=AcknowledgeSecurityResponse)
def security_acknowledge(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> AcknowledgeSecurityResponse:
    count = acknowledge_failed_logins(db, user)
    return AcknowledgeSecurityResponse(ok=True, acknowledged_count=count)


@router.post("/change-password", response_model=AuthTokenResponse)
def change_password(
    payload: ChangePasswordRequest,
    request: Request,
    response: Response,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> AuthTokenResponse:
    cfg = _get_settings(request)
    ip_address, user_agent = extract_request_meta(request, cfg)
    if not verify_password(payload.current_password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Текущий пароль указан неверно",
        )

    user.password_hash = hash_password(payload.new_password)
    user.token_version = int(user.token_version or 1) + 1
    clear_login_failures(user)
    db.commit()
    db.refresh(user)

    record_login_event(
        db,
        user_id=user.id,
        identifier_tried=user.email,
        event_type="password_change",
        success=True,
        failure_reason=None,
        ip_address=ip_address,
        user_agent=user_agent,
    )

    token = create_access_token(
        subject=user.id,
        role=user.role,
        token_version=int(user.token_version or 1),
    )
    _set_auth_cookie(request, response, token)
    return AuthTokenResponse(
        access_token=token,
        token_type="bearer",
        user=serialize_user(user),
    )


@router.post("/forgot-password", response_model=ForgotPasswordResponse)
def forgot_password(
    payload: ForgotPasswordRequest,
    request: Request,
    db: Session = Depends(get_db),
) -> ForgotPasswordResponse:
    cfg = _get_settings(request)
    norm_email = str(payload.email).strip().lower()
    user = db.scalar(select(User).where(func.lower(User.email) == norm_email))
    if user is not None and cfg.smtp_configured:
        raw_token, _row = create_password_reset_token(db, user, cfg, created_by="self")
        reset_url = build_reset_url(cfg, request, raw_token)
        send_password_reset_email(
            cfg,
            to_email=user.email,
            username=user.username,
            reset_url=reset_url,
            ttl_minutes=cfg.password_reset_ttl_minutes,
        )
    return ForgotPasswordResponse(message=_FORGOT_PASSWORD_UNIFORM_MSG)


@router.post("/reset-password")
def reset_password(
    payload: ResetPasswordRequest,
    request: Request,
    db: Session = Depends(get_db),
) -> dict[str, bool]:
    cfg = _get_settings(request)
    ip_address, user_agent = extract_request_meta(request, cfg)
    user = consume_password_reset_token(
        db,
        raw_token=payload.token,
        new_password=payload.new_password,
        ip_address=ip_address,
        user_agent=user_agent,
    )
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Ссылка для сброса пароля недействительна или срок её действия истёк",
        )
    return {"ok": True}


@router.get("/google/start")
def google_oauth_start(request: Request) -> RedirectResponse:
    cfg = _get_settings(request)
    if not cfg.google_oauth_enabled:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Вход через Google не настроен",
        )

    state = secrets.token_urlsafe(24)
    signed_state = sign_oauth_state(state, cfg.jwt_secret_key)
    auth_url = build_google_authorize_url(cfg, request, state)
    redirect = RedirectResponse(url=auth_url, status_code=status.HTTP_302_FOUND)
    redirect.set_cookie(
        key=OAUTH_STATE_COOKIE,
        value=signed_state,
        httponly=True,
        secure=_is_secure_cookie(request, cfg),
        samesite="lax",
        max_age=600,
        path="/",
    )
    return redirect


def _oauth_error_redirect(error_code: str) -> RedirectResponse:
    qs = urlencode({"oauth_error": error_code})
    redirect = RedirectResponse(url=f"/login?{qs}", status_code=status.HTTP_302_FOUND)
    redirect.delete_cookie(key=OAUTH_STATE_COOKIE, path="/")
    return redirect


@router.get("/google/callback")
def google_oauth_callback(
    request: Request,
    code: str | None = Query(default=None),
    state: str | None = Query(default=None),
    error: str | None = Query(default=None),
    db: Session = Depends(get_db),
) -> RedirectResponse:
    cfg = _get_settings(request)
    ip_address, user_agent = extract_request_meta(request, cfg)
    if not cfg.google_oauth_enabled:
        return _oauth_error_redirect("oauth_disabled")
    if error or not code or not state:
        return _oauth_error_redirect("oauth_cancelled")

    signed_cookie = request.cookies.get(OAUTH_STATE_COOKIE) or ""
    if not verify_oauth_state(signed_cookie, state, cfg.jwt_secret_key):
        record_login_event(
            db,
            user_id=None,
            identifier_tried="google_oauth",
            event_type="google_login",
            success=False,
            failure_reason="oauth_error",
            ip_address=ip_address,
            user_agent=user_agent,
        )
        return _oauth_error_redirect("invalid_state")

    try:
        profile = exchange_google_code_for_profile(cfg, request, code)
        user = find_or_create_google_user(db, profile)
    except GoogleOAuthError as exc:
        record_login_event(
            db,
            user_id=None,
            identifier_tried="google_oauth",
            event_type="google_login",
            success=False,
            failure_reason="oauth_error",
            ip_address=ip_address,
            user_agent=user_agent,
        )
        return _oauth_error_redirect(exc.code)

    if check_account_lockout(user) is not None:
        record_login_event(
            db,
            user_id=user.id,
            identifier_tried=user.email,
            event_type="google_login",
            success=False,
            failure_reason="account_locked",
            ip_address=ip_address,
            user_agent=user_agent,
        )
        return _oauth_error_redirect("account_locked")

    clear_login_failures(user)
    db.commit()
    record_login_event(
        db,
        user_id=user.id,
        identifier_tried=user.email,
        event_type="google_login",
        success=True,
        failure_reason=None,
        ip_address=ip_address,
        user_agent=user_agent,
    )

    token = create_access_token(
        subject=user.id,
        role=user.role,
        token_version=int(user.token_version or 1),
    )
    target = "/admin" if user.role == "admin" else "/profile?auth=google"
    redirect = RedirectResponse(url=target, status_code=status.HTTP_302_FOUND)
    redirect.delete_cookie(key=OAUTH_STATE_COOKIE, path="/")
    _set_auth_cookie(request, redirect, token)
    return redirect
