from __future__ import annotations

from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import APIRouter, FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import Engine, text
from starlette.responses import Response
from starlette.types import Scope

from app import models as _models  # noqa: F401
from app.api.admin import router as admin_router
from app.api.admin_security import router as admin_security_router
from app.api.auth import router as auth_router
from app.api.subjects import router as subjects_router
from app.api.tasks import router as tasks_router
from app.api.variants import router as variants_router
from app.core.config import Settings, settings, validate_production_settings
from app.core.middleware import (
    RateLimitMiddleware,
    RequestSizeLimitMiddleware,
    SecurityHeadersMiddleware,
)
from app.core.rate_limit import SlidingWindowRateLimiter
from app.core.seed import seed_database
from app.db.base import Base
from app.db.session import SessionLocal, engine

_BACKEND_DIR = Path(__file__).resolve().parents[1]
_STATIC_DIR = _BACKEND_DIR / "static"
_FRONTEND_DIST_DIR = _BACKEND_DIR.parent / "frontend" / "dist"


class ImmutableAssetsStaticFiles(StaticFiles):
    """Serve Vite fingerprinted /assets/* bundles with long-lived immutable caching."""

    async def get_response(self, path: str, scope: Scope) -> Response:
        response = await super().get_response(path, scope)
        if response.status_code == 200:
            response.headers["Cache-Control"] = "public, max-age=31536000, immutable"
        return response


def _ensure_sqlite_schema_upgrades(target_engine: Engine | None = None) -> None:
    """Apply safe additive column migrations for existing SQLite databases."""
    active_engine = target_engine if target_engine is not None else engine
    if not str(active_engine.url).startswith("sqlite"):
        return
    with active_engine.begin() as conn:
        task_cols = {
            str(row[1])
            for row in conn.execute(text("PRAGMA table_info(tasks)")).fetchall()
        }
        if task_cols and "answer_unit" not in task_cols:
            conn.execute(text("ALTER TABLE tasks ADD COLUMN answer_unit VARCHAR(32)"))
        if task_cols and "attachments_json" not in task_cols:
            conn.execute(
                text("ALTER TABLE tasks ADD COLUMN attachments_json TEXT NOT NULL DEFAULT '[]'")
            )

        attempt_cols = {
            str(row[1])
            for row in conn.execute(text("PRAGMA table_info(attempts)")).fetchall()
        }
        if attempt_cols and "access_token" not in attempt_cols:
            conn.execute(text("ALTER TABLE attempts ADD COLUMN access_token VARCHAR(64)"))

        user_cols = {
            str(row[1])
            for row in conn.execute(text("PRAGMA table_info(users)")).fetchall()
        }
        if user_cols:
            if "failed_login_count" not in user_cols:
                conn.execute(
                    text(
                        "ALTER TABLE users ADD COLUMN failed_login_count INTEGER NOT NULL DEFAULT 0"
                    )
                )
            if "locked_until" not in user_cols:
                conn.execute(text("ALTER TABLE users ADD COLUMN locked_until DATETIME"))
            if "token_version" not in user_cols:
                conn.execute(
                    text("ALTER TABLE users ADD COLUMN token_version INTEGER NOT NULL DEFAULT 1")
                )
            if "google_sub" not in user_cols:
                conn.execute(text("ALTER TABLE users ADD COLUMN google_sub VARCHAR(128)"))
            conn.execute(
                text(
                    "CREATE UNIQUE INDEX IF NOT EXISTS ix_users_google_sub_unique "
                    "ON users(google_sub) WHERE google_sub IS NOT NULL"
                )
            )


def create_app(
    run_seed_on_startup: bool = True,
    app_settings: Settings | None = None,
) -> FastAPI:
    active_settings = app_settings if app_settings is not None else settings
    validate_production_settings(active_settings)

    @asynccontextmanager
    async def lifespan(_app: FastAPI) -> AsyncGenerator[None, None]:
        if run_seed_on_startup:
            Base.metadata.create_all(bind=engine)
            _ensure_sqlite_schema_upgrades()
            with SessionLocal() as db:
                seed_database(db)
        yield

    fastapi_app = FastAPI(
        title="ЕГЭ-2026 Банк ФИПИ API",
        version="1.0.0",
        lifespan=lifespan,
        docs_url="/docs" if active_settings.enable_docs else None,
        redoc_url="/redoc" if active_settings.enable_docs else None,
        openapi_url="/openapi.json" if active_settings.enable_docs else None,
    )
    fastapi_app.state.settings = active_settings

    # Middleware execution order (outermost added last):
    # SecurityHeaders -> RequestSizeLimit -> RateLimit -> CORS -> GZip -> Router
    limiter = SlidingWindowRateLimiter()
    fastapi_app.add_middleware(GZipMiddleware, minimum_size=500)
    fastapi_app.add_middleware(
        CORSMiddleware,
        allow_origins=active_settings.cors_origin_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    fastapi_app.add_middleware(
        RateLimitMiddleware,
        limiter=limiter,
        app_settings=active_settings,
    )
    fastapi_app.add_middleware(
        RequestSizeLimitMiddleware,
        max_body_bytes=active_settings.max_request_body_bytes,
    )
    fastapi_app.add_middleware(
        SecurityHeadersMiddleware,
        app_settings=active_settings,
    )

    api_v1 = APIRouter(prefix="/api/v1")
    api_v1.include_router(subjects_router)
    api_v1.include_router(auth_router)
    api_v1.include_router(admin_router)
    api_v1.include_router(admin_security_router)
    api_v1.include_router(tasks_router)
    api_v1.include_router(variants_router)
    fastapi_app.include_router(api_v1)

    _STATIC_DIR.mkdir(parents=True, exist_ok=True)
    fastapi_app.mount("/static", StaticFiles(directory=str(_STATIC_DIR)), name="static")

    index_html = _FRONTEND_DIST_DIR / "index.html"
    if index_html.is_file():
        assets_dir = _FRONTEND_DIST_DIR / "assets"
        if assets_dir.is_dir():
            fastapi_app.mount(
                "/assets",
                ImmutableAssetsStaticFiles(directory=str(assets_dir)),
                name="frontend_assets",
            )

        @fastapi_app.get("/{full_path:path}", include_in_schema=False)
        def serve_spa(full_path: str) -> FileResponse:
            from fastapi import HTTPException

            if full_path == "api" or full_path.startswith("api/"):
                raise HTTPException(status_code=404, detail="Not Found")
            if not active_settings.enable_docs and full_path.rstrip("/") in (
                "docs",
                "redoc",
                "openapi.json",
            ):
                raise HTTPException(status_code=404, detail="Not Found")
            candidate = (_FRONTEND_DIST_DIR / full_path).resolve()
            if (
                full_path
                and candidate.is_file()
                and _FRONTEND_DIST_DIR.resolve() in candidate.parents
            ):
                return FileResponse(str(candidate))
            return FileResponse(str(index_html))

    return fastapi_app


app = create_app(run_seed_on_startup=True)
