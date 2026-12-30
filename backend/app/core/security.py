from __future__ import annotations

import hashlib
import hmac
from datetime import UTC, datetime, timedelta
from typing import Any

import bcrypt
import jwt

from app.core.config import settings

ALGORITHM = "HS256"


def hash_password(password: str) -> str:
    salt = bcrypt.gensalt(rounds=10)
    hashed = bcrypt.hashpw(password.encode("utf-8"), salt)
    return hashed.decode("utf-8")


def verify_password(plain_password: str, password_hash: str) -> bool:
    try:
        return bcrypt.checkpw(
            plain_password.encode("utf-8"),
            password_hash.encode("utf-8"),
        )
    except ValueError:
        return False


def hash_opaque_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def sign_oauth_state(state: str, secret: str) -> str:
    sig = hmac.new(
        secret.encode("utf-8"),
        state.encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()
    return f"{state}.{sig}"


def verify_oauth_state(signed_cookie: str, expected_state: str, secret: str) -> bool:
    if not signed_cookie or not expected_state or "." not in signed_cookie:
        return False
    cookie_state, cookie_sig = signed_cookie.rsplit(".", 1)
    if not hmac.compare_digest(cookie_state, expected_state):
        return False
    expected_sig = hmac.new(
        secret.encode("utf-8"),
        cookie_state.encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()
    return hmac.compare_digest(cookie_sig, expected_sig)


def create_access_token(
    subject: str | int,
    role: str,
    expires_delta: timedelta | None = None,
    *,
    token_version: int = 1,
) -> str:
    expire = datetime.now(UTC) + (
        expires_delta
        if expires_delta is not None
        else timedelta(minutes=settings.jwt_expire_minutes)
    )
    payload: dict[str, Any] = {
        "sub": str(subject),
        "role": role,
        "tv": int(token_version),
        "exp": expire,
    }
    return jwt.encode(payload, settings.jwt_secret_key, algorithm=ALGORITHM)


def decode_access_token(token: str) -> dict[str, Any] | None:
    try:
        payload = jwt.decode(
            token,
            settings.jwt_secret_key,
            algorithms=[ALGORITHM],
        )
        if not isinstance(payload, dict) or "sub" not in payload:
            return None
        return payload
    except jwt.PyJWTError:
        return None
