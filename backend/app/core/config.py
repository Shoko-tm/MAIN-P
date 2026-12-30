from __future__ import annotations

from pathlib import Path
from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict

_BACKEND_DIR = Path(__file__).resolve().parents[2]
_ROOT_DIR = _BACKEND_DIR.parent

DEFAULT_DEV_JWT_SECRET = "ege-fipi-dev-secret-key-change-in-production-2026"
MIN_PROD_JWT_SECRET_LENGTH = 32


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(str(_ROOT_DIR / ".env"), str(_BACKEND_DIR / ".env")),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_env: Literal["development", "production"] = "development"
    trust_cloudflare_headers: bool = False
    enable_docs: bool = True
    rate_limit_enabled: bool = True
    max_request_body_bytes: int = 262_144

    database_url: str = "sqlite:///./data/app.db"
    jwt_secret_key: str = DEFAULT_DEV_JWT_SECRET
    jwt_expire_minutes: int = 10080

    admin_init_email: str = "admin@example.com"
    admin_init_username: str = "admin"
    admin_init_password: str = "admin123"

    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"

    # Account security / lockout / password reset (Spec 16)
    login_max_attempts: int = 5
    login_lockout_minutes: int = 15
    password_reset_ttl_minutes: int = 30
    public_base_url: str = "http://localhost:5173"

    smtp_host: str = ""
    smtp_port: int = 587
    smtp_username: str = ""
    smtp_password: str = ""
    smtp_from_email: str = ""
    smtp_use_tls: bool = True

    google_client_id: str = ""
    google_client_secret: str = ""
    google_redirect_uri: str = ""

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def effective_admin_password(self) -> str:
        if not self.admin_init_password or self.admin_init_password == "replace-with-admin-password":
            return "admin123"
        return self.admin_init_password

    @property
    def smtp_configured(self) -> bool:
        return bool(self.smtp_host.strip() and self.smtp_from_email.strip())

    @property
    def google_oauth_enabled(self) -> bool:
        return bool(self.google_client_id.strip() and self.google_client_secret.strip())


def validate_production_settings(cfg: Settings) -> None:
    """Fail fast on insecure default/placeholder secrets when APP_ENV=production."""
    if cfg.app_env != "production":
        return

    secret = cfg.jwt_secret_key.strip()
    if (
        len(secret) < MIN_PROD_JWT_SECRET_LENGTH
        or secret == DEFAULT_DEV_JWT_SECRET
        or secret.startswith("replace-with-")
    ):
        raise RuntimeError(
            "Production JWT_SECRET_KEY must be a strong non-default secret "
            f"of at least {MIN_PROD_JWT_SECRET_LENGTH} characters."
        )

    if cfg.effective_admin_password == "admin123":
        raise RuntimeError(
            "Production ADMIN_INIT_PASSWORD must not be the default 'admin123' password."
        )


settings = Settings()
