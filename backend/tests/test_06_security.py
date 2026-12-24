from __future__ import annotations

import json
import sqlite3
from collections.abc import Generator
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.orm import Session, sessionmaker


def _make_client_with_settings(
    db_engine: Any,
    *,
    enable_docs: bool = True,
    rate_limit_enabled: bool = True,
    trust_cloudflare_headers: bool = False,
    app_env: str = "development",
    max_request_body_bytes: int = 262_144,
    client_host: tuple[str, int] = ("127.0.0.1", 50000),
) -> TestClient:
    from app.core.config import Settings
    from app.db.session import get_db
    from app.main import create_app

    cfg = Settings(
        app_env=app_env,  # type: ignore[arg-type]
        enable_docs=enable_docs,
        rate_limit_enabled=rate_limit_enabled,
        trust_cloudflare_headers=trust_cloudflare_headers,
        max_request_body_bytes=max_request_body_bytes,
        jwt_secret_key="s" * 40 if app_env == "production" else "dev-secret-key-for-tests-only-123456",
        admin_init_password="StrongAdminPassword!2026" if app_env == "production" else "admin123",
    )

    testing_session_local = sessionmaker(
        autocommit=False,
        autoflush=False,
        bind=db_engine,
    )

    def override_get_db() -> Generator[Session, None, None]:
        db = testing_session_local()
        try:
            yield db
        finally:
            db.close()

    app = create_app(run_seed_on_startup=False, app_settings=cfg)
    app.dependency_overrides[get_db] = override_get_db
    return TestClient(app, client=client_host)


def test_ac10_1_production_secret_guard_and_docs_toggle(
    db_engine: Any, seeded_db: Session
) -> None:
    from app.core.config import Settings, validate_production_settings

    # Default dev secret in production -> fail
    with pytest.raises(RuntimeError):
        validate_production_settings(
            Settings(
                app_env="production",
                jwt_secret_key="ege-fipi-dev-secret-key-change-in-production-2026",
                admin_init_password="StrongPassword!123",
            )
        )

    # Placeholder secret -> fail
    with pytest.raises(RuntimeError):
        validate_production_settings(
            Settings(
                app_env="production",
                jwt_secret_key="replace-with-a-very-long-random-secret-value-12345",
                admin_init_password="StrongPassword!123",
            )
        )

    # Short secret -> fail
    with pytest.raises(RuntimeError):
        validate_production_settings(
            Settings(
                app_env="production",
                jwt_secret_key="too-short-secret",
                admin_init_password="StrongPassword!123",
            )
        )

    # Default admin123 password -> fail
    with pytest.raises(RuntimeError):
        validate_production_settings(
            Settings(
                app_env="production",
                jwt_secret_key="a" * 40,
                admin_init_password="admin123",
            )
        )

    # Placeholder admin password falls back to admin123 -> fail
    with pytest.raises(RuntimeError):
        validate_production_settings(
            Settings(
                app_env="production",
                jwt_secret_key="a" * 40,
                admin_init_password="replace-with-admin-password",
            )
        )

    # Strong production settings -> pass
    validate_production_settings(
        Settings(
            app_env="production",
            jwt_secret_key="x" * 48,
            admin_init_password="StrongAdminPassword!2026",
        )
    )

    # enable_docs=False disables /docs, /redoc, /openapi.json
    with _make_client_with_settings(db_engine, enable_docs=False, rate_limit_enabled=False) as c:
        assert c.get("/docs").status_code == 404
        assert c.get("/redoc").status_code == 404
        assert c.get("/openapi.json").status_code == 404


def test_ac10_2_tiered_rate_limiter_and_safe_ip_extraction(
    db_engine: Any, seeded_db: Session
) -> None:
    from app.core.rate_limit import SlidingWindowRateLimiter

    # Bounded max_keys eviction check
    limiter = SlidingWindowRateLimiter(max_keys=5)
    for i in range(20):
        allowed, _retry = limiter.check(f"key-{i}", limit=10, window_seconds=60)
        assert allowed is True
    assert limiter.tracked_keys_count() <= 5

    # Auth tier: 10 req / 60s -> 11th returns 429 with Retry-After and Russian detail
    with _make_client_with_settings(
        db_engine,
        rate_limit_enabled=True,
        trust_cloudflare_headers=False,
    ) as c:
        for _i in range(10):
            resp = c.post(
                "/api/v1/auth/login",
                json={"login": "nobody", "password": "wrongpassword"},
                headers={"CF-Connecting-IP": "198.51.100.1"},
            )
            assert resp.status_code == 401
        blocked = c.post(
            "/api/v1/auth/login",
            json={"login": "nobody", "password": "wrongpassword"},
            # Attempt spoofing CF-Connecting-IP when trust_cloudflare_headers=False
            headers={"CF-Connecting-IP": "198.51.100.2"},
        )
        assert blocked.status_code == 429
        assert "Retry-After" in blocked.headers
        assert int(blocked.headers["Retry-After"]) >= 1
        assert blocked.json()["detail"] == "Слишком много запросов. Повторите попытку позже."

    # Non-loopback peer cannot spoof CF-Connecting-IP even if trust_cloudflare_headers=True
    with _make_client_with_settings(
        db_engine,
        rate_limit_enabled=True,
        trust_cloudflare_headers=True,
        client_host=("203.0.113.5", 50000),
    ) as c:
        for i in range(10):
            resp = c.post(
                "/api/v1/auth/login",
                json={"login": "nobody", "password": "wrongpassword"},
                headers={"CF-Connecting-IP": f"198.51.100.{i + 10}"},
            )
            assert resp.status_code == 401
        blocked = c.post(
            "/api/v1/auth/login",
            json={"login": "nobody", "password": "wrongpassword"},
            headers={"CF-Connecting-IP": "198.51.100.99"},
        )
        assert blocked.status_code == 429

    # Loopback peer with trust_cloudflare_headers=True DOES separate buckets by CF-Connecting-IP
    with _make_client_with_settings(
        db_engine,
        rate_limit_enabled=True,
        trust_cloudflare_headers=True,
        client_host=("127.0.0.1", 50000),
    ) as c:
        for _i in range(10):
            resp = c.post(
                "/api/v1/auth/login",
                json={"login": "nobody", "password": "wrongpassword"},
                headers={"CF-Connecting-IP": "198.51.100.50"},
            )
            assert resp.status_code == 401
        blocked_same = c.post(
            "/api/v1/auth/login",
            json={"login": "nobody", "password": "wrongpassword"},
            headers={"CF-Connecting-IP": "198.51.100.50"},
        )
        assert blocked_same.status_code == 429

        other_ip = c.post(
            "/api/v1/auth/login",
            json={"login": "nobody", "password": "wrongpassword"},
            headers={"CF-Connecting-IP": "198.51.100.51"},
        )
        assert other_ip.status_code == 401


def test_ac10_3_body_size_cap_and_pydantic_input_bounds(
    db_engine: Any, seeded_db: Session
) -> None:
    with _make_client_with_settings(db_engine, rate_limit_enabled=False) as c:
        # 1. Declared Content-Length > 256 KB -> 413
        huge_payload = json.dumps({"answer": "x" * 270_000}).encode("utf-8")
        res_413 = c.post(
            "/api/v1/tasks/1/check",
            content=huge_payload,
            headers={"Content-Type": "application/json"},
        )
        assert res_413.status_code == 413
        assert "256 КБ" in res_413.json()["detail"]

        # 2. Streamed body without Content-Length header > 256 KB -> 413
        def _chunk_gen() -> Generator[bytes, None, None]:
            chunk = b"a" * 32_768
            for _ in range(10):  # 320 KB
                yield chunk

        res_stream_413 = c.post(
            "/api/v1/tasks/1/check",
            content=_chunk_gen(),
            headers={"Content-Type": "application/json"},
        )
        assert res_stream_413.status_code == 413

        # 3. Pydantic bounds -> 422
        assert (
            c.post(
                "/api/v1/variants",
                json={
                    "subject_slug": "math_prof",
                    "title": "Too big",
                    "task_ids": list(range(1, 62)),
                },
            ).status_code
            == 422
        )
        assert (
            c.post(
                "/api/v1/variants/generate-preview",
                json={
                    "subject_slug": "math_prof",
                    "full_kim": False,
                    "counts_by_kim": {"1": 11},
                },
            ).status_code
            == 422
        )
        assert (
            c.post(
                "/api/v1/variants/generate-preview",
                json={
                    "subject_slug": "math_prof",
                    "full_kim": False,
                    "counts_by_kim": {str(i): 10 for i in range(1, 8)},  # sum=70 > 60
                },
            ).status_code
            == 422
        )
        assert (
            c.post(
                "/api/v1/variants/generate-preview",
                json={
                    "subject_slug": "math_prof",
                    "full_kim": True,
                    "exclude_task_ids": list(range(1, 102)),
                },
            ).status_code
            == 422
        )
        assert (
            c.post(
                "/api/v1/variants/ABCDEF/attempts",
                json={"guest_name": "А" * 81},
            ).status_code
            == 422
        )
        assert (
            c.post(
                "/api/v1/attempts/1/submit-part1",
                json={"answers": {"1": "x" * 121}},
                headers={"X-Attempt-Token": "dummy"},
            ).status_code
            == 422
        )
        assert (
            c.post(
                "/api/v1/attempts/1/submit-part1",
                json={"answers": {str(i): "1" for i in range(61)}},
                headers={"X-Attempt-Token": "dummy"},
            ).status_code
            == 422
        )
        assert (
            c.post(
                "/api/v1/attempts/1/finalize",
                json={"self_scores": {str(i): 1 for i in range(61)}},
                headers={"X-Attempt-Token": "dummy"},
            ).status_code
            == 422
        )
        assert (
            c.post(
                "/api/v1/tasks/1/check",
                json={"answer": "1" * 121},
            ).status_code
            == 422
        )
        assert c.get("/api/v1/tasks", params={"q": "x" * 121}).status_code == 422


def test_ac10_4_attempt_token_anti_enumeration(client: TestClient) -> None:
    # Register author and another student
    author_reg = client.post(
        "/api/v1/auth/register",
        json={
            "email": "author_sec@example.com",
            "username": "author_sec",
            "password": "password123",
        },
    )
    assert author_reg.status_code == 201
    author_token = author_reg.json()["access_token"]
    author_headers = {"Authorization": f"Bearer {author_token}"}

    other_reg = client.post(
        "/api/v1/auth/register",
        json={
            "email": "snooper@example.com",
            "username": "snooper_user",
            "password": "password123",
        },
    )
    assert other_reg.status_code == 201
    other_token = other_reg.json()["access_token"]
    other_headers = {"Authorization": f"Bearer {other_token}"}

    prev = client.post(
        "/api/v1/variants/generate-preview",
        json={
            "subject_slug": "math_prof",
            "full_kim": False,
            "counts_by_kim": {"1": 1, "13": 1},
        },
    ).json()["tasks"]
    p1 = next(t for t in prev if t["part"] == 1)
    p2 = next(t for t in prev if t["part"] == 2)

    client.cookies.clear()
    var_resp = client.post(
        "/api/v1/variants",
        headers=author_headers,
        json={
            "subject_slug": "math_prof",
            "title": "Вариант для проверки токена",
            "task_ids": [p1["id"], p2["id"]],
            "is_full_kim": False,
            "time_limit_min": 60,
        },
    )
    assert var_resp.status_code == 201
    share_code = var_resp.json()["share_code"]

    # Guest starts attempt -> gets attempt_token
    start = client.post(
        f"/api/v1/variants/{share_code}/attempts",
        json={"guest_name": "Гость"},
    )
    assert start.status_code == 201
    s_body = start.json()
    attempt_id = s_body["attempt_id"]
    attempt_token = s_body["attempt_token"]
    assert isinstance(attempt_token, str) and len(attempt_token) >= 24

    # Missing or wrong token on submit-part1 -> 403
    assert (
        client.post(
            f"/api/v1/attempts/{attempt_id}/submit-part1",
            json={"answers": {str(p1["id"]): p1["short_answer"]}},
        ).status_code
        == 403
    )
    assert (
        client.post(
            f"/api/v1/attempts/{attempt_id}/submit-part1",
            headers={"X-Attempt-Token": "wrong-token"},
            json={"answers": {str(p1["id"]): p1["short_answer"]}},
        ).status_code
        == 403
    )

    # Valid token on submit-part1 -> 200
    tok_headers = {"X-Attempt-Token": attempt_token}
    s1 = client.post(
        f"/api/v1/attempts/{attempt_id}/submit-part1",
        headers=tok_headers,
        json={"answers": {str(p1["id"]): p1["short_answer"]}},
    )
    assert s1.status_code == 200
    assert s1.json()["status"] == "awaiting_self_check"

    # Missing or wrong token on finalize -> 403
    assert (
        client.post(
            f"/api/v1/attempts/{attempt_id}/finalize",
            json={"self_scores": {str(p2["id"]): 2}},
        ).status_code
        == 403
    )
    assert (
        client.post(
            f"/api/v1/attempts/{attempt_id}/finalize",
            headers={"X-Attempt-Token": "wrong-token"},
            json={"self_scores": {str(p2["id"]): 2}},
        ).status_code
        == 403
    )

    # Valid token on finalize -> 200
    fin = client.post(
        f"/api/v1/attempts/{attempt_id}/finalize",
        headers=tok_headers,
        json={"self_scores": {str(p2["id"]): 2}},
    )
    assert fin.status_code == 200

    # GET /api/v1/attempts/{id}: unauthorized anonymous or other student -> 403
    assert client.get(f"/api/v1/attempts/{attempt_id}").status_code == 403
    assert (
        client.get(
            f"/api/v1/attempts/{attempt_id}",
            headers={"X-Attempt-Token": "bad-token"},
        ).status_code
        == 403
    )
    assert (
        client.get(f"/api/v1/attempts/{attempt_id}", headers=other_headers).status_code
        == 403
    )

    # Valid token -> 200
    assert client.get(f"/api/v1/attempts/{attempt_id}", headers=tok_headers).status_code == 200
    # Variant author -> 200
    assert client.get(f"/api/v1/attempts/{attempt_id}", headers=author_headers).status_code == 200

    # Authenticated student owns their own attempt -> can read without X-Attempt-Token
    own_start = client.post(
        f"/api/v1/variants/{share_code}/attempts",
        headers=other_headers,
        json={},
    )
    assert own_start.status_code == 201
    own_id = own_start.json()["attempt_id"]
    own_tok = {"X-Attempt-Token": own_start.json()["attempt_token"]}
    client.post(
        f"/api/v1/attempts/{own_id}/submit-part1",
        headers=own_tok,
        json={"answers": {str(p1["id"]): p1["short_answer"]}},
    )
    client.post(
        f"/api/v1/attempts/{own_id}/finalize",
        headers=own_tok,
        json={"self_scores": {str(p2["id"]): 1}},
    )
    assert client.get(f"/api/v1/attempts/{own_id}", headers=other_headers).status_code == 200

    # Admin can also read without X-Attempt-Token
    from app.core.config import settings

    admin_login = client.post(
        "/api/v1/auth/login",
        json={
            "login": settings.admin_init_email,
            "password": settings.effective_admin_password,
        },
    )
    admin_headers = {"Authorization": f"Bearer {admin_login.json()['access_token']}"}
    client.cookies.clear()
    assert client.get(f"/api/v1/attempts/{attempt_id}", headers=admin_headers).status_code == 200


def test_ac10_5_security_headers_and_secure_cookie(
    db_engine: Any, seeded_db: Session
) -> None:
    # Development HTTP: strict headers present, no HSTS, cookie NOT Secure
    with _make_client_with_settings(db_engine, app_env="development", rate_limit_enabled=False) as c:
        resp = c.get("/api/v1/subjects")
        assert resp.status_code == 200
        assert resp.headers.get("X-Content-Type-Options") == "nosniff"
        assert resp.headers.get("X-Frame-Options") == "DENY"
        assert resp.headers.get("Referrer-Policy") == "strict-origin-when-cross-origin"
        assert "camera=()" in resp.headers.get("Permissions-Policy", "")
        csp = resp.headers.get("Content-Security-Policy", "")
        assert "script-src 'self'" in csp
        assert "unsafe-eval" not in csp
        assert "frame-ancestors 'none'" in csp
        assert "Strict-Transport-Security" not in resp.headers

        login_resp = c.post(
            "/api/v1/auth/login",
            json={"login": "admin@example.com", "password": "admin123"},
        )
        assert login_resp.status_code == 200
        set_cookie = login_resp.headers.get("set-cookie", "")
        assert "httponly" in set_cookie.lower()
        assert "secure" not in set_cookie.lower()

    # Production mode: HSTS + Secure cookie enabled
    with _make_client_with_settings(db_engine, app_env="production", rate_limit_enabled=False) as c:
        resp = c.get("/api/v1/subjects")
        assert resp.status_code == 200
        assert "max-age=31536000" in resp.headers.get("Strict-Transport-Security", "")

        reg = c.post(
            "/api/v1/auth/register",
            json={
                "email": "prod_cookie@example.com",
                "username": "prod_cookie_user",
                "password": "password123",
            },
        )
        assert reg.status_code == 201
        set_cookie = reg.headers.get("set-cookie", "")
        assert "httponly" in set_cookie.lower()
        assert "secure" in set_cookie.lower()


def test_ac10_6_sqlite_wal_pragmas_and_schema_upgrade(tmp_path: Path) -> None:
    from app.db.session import create_sqlite_engine_with_pragmas
    from app.main import _ensure_sqlite_schema_upgrades

    # 1. File-backed SQLite pragmas
    db_file = tmp_path / "wal_check.db"
    wal_engine = create_sqlite_engine_with_pragmas(f"sqlite:///{db_file.as_posix()}")
    try:
        with wal_engine.connect() as conn:
            journal_mode = str(conn.execute(text("PRAGMA journal_mode")).scalar()).lower()
            busy_timeout = int(conn.execute(text("PRAGMA busy_timeout")).scalar() or 0)
            synchronous = int(conn.execute(text("PRAGMA synchronous")).scalar() or 0)
            foreign_keys = int(conn.execute(text("PRAGMA foreign_keys")).scalar() or 0)
        assert journal_mode == "wal"
        assert busy_timeout >= 5000
        assert synchronous == 1  # NORMAL
        assert foreign_keys == 1
    finally:
        wal_engine.dispose()

    # 2. Additive upgrade adds attempts.access_token to legacy table
    legacy_db = tmp_path / "legacy.db"
    raw_conn = sqlite3.connect(legacy_db)
    raw_conn.execute(
        "CREATE TABLE tasks (id INTEGER PRIMARY KEY, fipi_id TEXT)"
    )
    raw_conn.execute(
        "CREATE TABLE attempts (id INTEGER PRIMARY KEY, variant_id INTEGER, status TEXT)"
    )
    raw_conn.commit()
    raw_conn.close()

    legacy_engine = create_engine(f"sqlite:///{legacy_db.as_posix()}")
    try:
        _ensure_sqlite_schema_upgrades(target_engine=legacy_engine)
        with legacy_engine.connect() as conn:
            attempt_cols = {
                str(r[1]) for r in conn.execute(text("PRAGMA table_info(attempts)")).fetchall()
            }
            task_cols = {
                str(r[1]) for r in conn.execute(text("PRAGMA table_info(tasks)")).fetchall()
            }
        assert "access_token" in attempt_cols
        assert "answer_unit" in task_cols
    finally:
        legacy_engine.dispose()
