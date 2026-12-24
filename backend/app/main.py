from __future__ import annotations

from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import APIRouter, FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text

from app import models as _models  # noqa: F401
from app.api.admin import router as admin_router
from app.api.auth import router as auth_router
from app.api.subjects import router as subjects_router
from app.api.tasks import router as tasks_router
from app.api.variants import router as variants_router
from app.core.config import settings
from app.core.seed import seed_database
from app.db.base import Base
from app.db.session import SessionLocal, engine

_BACKEND_DIR = Path(__file__).resolve().parents[1]
_STATIC_DIR = _BACKEND_DIR / "static"
_FRONTEND_DIST_DIR = _BACKEND_DIR.parent / "frontend" / "dist"


def _ensure_sqlite_schema_upgrades() -> None:
    """Apply safe additive column migrations for existing SQLite databases."""
    if not str(engine.url).startswith("sqlite"):
        return
    with engine.begin() as conn:
        cols = {
            str(row[1])
            for row in conn.execute(text("PRAGMA table_info(tasks)")).fetchall()
        }
        if cols and "answer_unit" not in cols:
            conn.execute(text("ALTER TABLE tasks ADD COLUMN answer_unit VARCHAR(32)"))


def create_app(run_seed_on_startup: bool = True) -> FastAPI:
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
    )

    fastapi_app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    api_v1 = APIRouter(prefix="/api/v1")
    api_v1.include_router(subjects_router)
    api_v1.include_router(auth_router)
    api_v1.include_router(admin_router)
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
                StaticFiles(directory=str(assets_dir)),
                name="frontend_assets",
            )

        @fastapi_app.get("/{full_path:path}", include_in_schema=False)
        def serve_spa(full_path: str) -> FileResponse:
            from fastapi import HTTPException

            if full_path == "api" or full_path.startswith("api/"):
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
