from __future__ import annotations

from collections.abc import Generator
from pathlib import Path
from typing import Any

from sqlalchemy import Engine, create_engine, event
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import settings


def _prepare_database_url(db_url: str) -> str:
    if db_url.startswith("sqlite:///"):
        raw_path = db_url.removeprefix("sqlite:///")
        if raw_path != ":memory:":
            path_obj = Path(raw_path)
            path_obj.parent.mkdir(parents=True, exist_ok=True)
    return db_url


def _is_file_sqlite_url(db_url: str) -> bool:
    if not db_url.startswith("sqlite:///"):
        return False
    raw_path = db_url.removeprefix("sqlite:///")
    return raw_path != ":memory:" and raw_path != ""


def create_sqlite_engine_with_pragmas(db_url: str) -> Engine:
    """Create a SQLAlchemy engine with WAL concurrency pragmas for file-backed SQLite."""
    connect_args: dict[str, Any] = {}
    is_sqlite = db_url.startswith("sqlite")
    if is_sqlite:
        connect_args["check_same_thread"] = False

    created_engine = create_engine(
        _prepare_database_url(db_url),
        connect_args=connect_args,
    )

    if is_sqlite:
        is_file_db = _is_file_sqlite_url(db_url)

        @event.listens_for(created_engine, "connect")
        def _set_sqlite_pragma(dbapi_connection: Any, _connection_record: Any) -> None:
            cursor = dbapi_connection.cursor()
            cursor.execute("PRAGMA foreign_keys=ON")
            cursor.execute("PRAGMA busy_timeout=5000")
            if is_file_db:
                cursor.execute("PRAGMA journal_mode=WAL")
                cursor.execute("PRAGMA synchronous=NORMAL")
            cursor.close()

    return created_engine


engine = create_sqlite_engine_with_pragmas(settings.database_url)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
