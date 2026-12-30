from __future__ import annotations

import re
import secrets
from dataclasses import dataclass
from urllib.parse import urlencode

import httpx
from fastapi import Request
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.security import hash_password
from app.models import User

GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token"
GOOGLE_USERINFO_URL = "https://openidconnect.googleapis.com/userinfo"


class GoogleOAuthError(Exception):
    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


@dataclass(frozen=True)
class GoogleProfile:
    sub: str
    email: str
    email_verified: bool
    name: str


def resolve_redirect_uri(cfg: Settings, request: Request) -> str:
    if cfg.google_redirect_uri.strip():
        return cfg.google_redirect_uri.strip()
    base = cfg.public_base_url.strip().rstrip("/") or str(request.base_url).rstrip("/")
    return f"{base}/api/v1/auth/google/callback"


def build_google_authorize_url(cfg: Settings, request: Request, state: str) -> str:
    params = {
        "client_id": cfg.google_client_id.strip(),
        "redirect_uri": resolve_redirect_uri(cfg, request),
        "response_type": "code",
        "scope": "openid email profile",
        "state": state,
        "access_type": "online",
        "prompt": "select_account",
    }
    return f"{GOOGLE_AUTH_URL}?{urlencode(params)}"


def exchange_google_code_for_profile(
    cfg: Settings,
    request: Request,
    code: str,
) -> GoogleProfile:
    redirect_uri = resolve_redirect_uri(cfg, request)
    try:
        with httpx.Client(timeout=10.0) as client:
            token_resp = client.post(
                GOOGLE_TOKEN_URL,
                data={
                    "code": code,
                    "client_id": cfg.google_client_id.strip(),
                    "client_secret": cfg.google_client_secret.strip(),
                    "redirect_uri": redirect_uri,
                    "grant_type": "authorization_code",
                },
            )
            token_resp.raise_for_status()
            token_data = token_resp.json()
            access_token = str(token_data.get("access_token") or "").strip()
            if not access_token:
                raise GoogleOAuthError("token_exchange_failed")

            info_resp = client.get(
                GOOGLE_USERINFO_URL,
                headers={"Authorization": f"Bearer {access_token}"},
            )
            info_resp.raise_for_status()
            info = info_resp.json()
    except GoogleOAuthError:
        raise
    except Exception as exc:
        raise GoogleOAuthError("oauth_provider_error") from exc

    sub = str(info.get("sub") or "").strip()
    email = str(info.get("email") or "").strip().lower()
    email_verified = bool(info.get("email_verified"))
    name = str(info.get("name") or "").strip()
    if not sub or not email:
        raise GoogleOAuthError("oauth_profile_incomplete")
    if not email_verified:
        raise GoogleOAuthError("email_not_verified")
    return GoogleProfile(sub=sub, email=email, email_verified=email_verified, name=name)


def _generate_unique_username(db: Session, email: str) -> str:
    local = email.split("@", 1)[0]
    cleaned = re.sub(r"[^a-zA-Z0-9_]", "_", local).strip("_")
    base = (cleaned[:36] if cleaned else "student")
    if len(base) < 3:
        base = f"{base}_ege"

    candidate = base
    suffix = 1
    while db.scalar(select(User.id).where(func.lower(User.username) == candidate.lower())) is not None:
        candidate = f"{base[:34]}_{suffix}"
        suffix += 1
    return candidate


def find_or_create_google_user(db: Session, profile: GoogleProfile) -> User:
    by_sub = db.scalar(select(User).where(User.google_sub == profile.sub))
    if by_sub is not None:
        return by_sub

    by_email = db.scalar(select(User).where(func.lower(User.email) == profile.email))
    if by_email is not None:
        if by_email.role == "admin":
            raise GoogleOAuthError("admin_link_required")
        if by_email.google_sub and by_email.google_sub != profile.sub:
            raise GoogleOAuthError("email_linked_other_google")
        by_email.google_sub = profile.sub
        db.commit()
        db.refresh(by_email)
        return by_email

    user = User(
        email=profile.email,
        username=_generate_unique_username(db, profile.email),
        password_hash=hash_password(secrets.token_urlsafe(32)),
        role="student",
        google_sub=profile.sub,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return user
