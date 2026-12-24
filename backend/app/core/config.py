from __future__ import annotations

from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

_BACKEND_DIR = Path(__file__).resolve().parents[2]
_ROOT_DIR = _BACKEND_DIR.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(str(_ROOT_DIR / ".env"), str(_BACKEND_DIR / ".env")),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    database_url: str = "sqlite:///./data/app.db"
    jwt_secret_key: str = "ege-fipi-dev-secret-key-change-in-production-2026"
    jwt_expire_minutes: int = 10080

    admin_init_email: str = "admin@example.com"
    admin_init_username: str = "admin"
    admin_init_password: str = "admin123"

    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def effective_admin_password(self) -> str:
        if not self.admin_init_password or self.admin_init_password == "replace-with-admin-password":
            return "admin123"
        return self.admin_init_password


settings = Settings()
