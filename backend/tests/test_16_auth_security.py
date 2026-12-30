from __future__ import annotations

import re
import sqlite3
from collections.abc import Generator
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlparse

from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select, text
from sqlalchemy.orm import Session, sessionmaker


def _make_app_client(
    db_engine: Any,
    **setting_overrides: Any,
) -> tuple[TestClient, sessionmaker[Session]]:
    from app.core.config import Settings
    from app.db.session import get_db
    from app.main import create_app

    defaults: dict[str, Any] = {
        "app_env": "development",
        "rate_limit_enabled": False,
        "enable_docs": True,
        "jwt_secret_key": "test-jwt-secret-key-for-spec-16-at-least-32-chars",
        "admin_init_password": "StrongAdminPassword!2026",
        "public_base_url": "https://test.example.com",
    }
    defaults.update(setting_overrides)
    cfg = Settings(**defaults)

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
    return TestClient(app, follow_redirects=False), testing_session_local


def _register_user(
    client: TestClient,
    *,
    email: str = "student@example.com",
    username: str = "student_sec",
    password: str = "initialPass123",
) -> dict[str, Any]:
    resp = client.post(
        "/api/v1/auth/register",
        json={"email": email, "username": username, "password": password},
    )
    assert resp.status_code == 201, resp.text
    data: dict[str, Any] = resp.json()
    return data


def _login_admin(client: TestClient) -> str:
    from app.core.config import settings

    resp = client.post(
        "/api/v1/auth/login",
        json={
            "login": settings.admin_init_email,
            "password": settings.effective_admin_password,
        },
    )
    assert resp.status_code == 200, resp.text
    token: str = resp.json()["access_token"]
    return token


def test_ac16_1_account_lockout_and_unknown_login_preservation(
    db_engine: Any, seeded_db: Session
) -> None:
    client, _sl = _make_app_client(
        db_engine,
        login_max_attempts=5,
        login_lockout_minutes=15,
    )
    with client:
        _register_user(client)

        # Non-existent accounts must still return 401 (Spec 10 compatibility)
        for _ in range(6):
            miss = client.post(
                "/api/v1/auth/login",
                json={"login": "nobody_here", "password": "wrongpassword"},
            )
            assert miss.status_code == 401

        # 2 wrong attempts then success resets failure counter
        for _ in range(2):
            bad = client.post(
                "/api/v1/auth/login",
                json={"login": "student_sec", "password": "wrongpassword"},
            )
            assert bad.status_code == 401
        ok = client.post(
            "/api/v1/auth/login",
            json={"login": "student_sec", "password": "initialPass123"},
        )
        assert ok.status_code == 200

        # Now 4 wrong attempts -> 401; 5th wrong attempt -> 429 + Retry-After
        for _ in range(4):
            bad = client.post(
                "/api/v1/auth/login",
                json={"login": "student_sec", "password": "wrongpassword"},
            )
            assert bad.status_code == 401

        locked = client.post(
            "/api/v1/auth/login",
            json={"login": "student_sec", "password": "wrongpassword"},
        )
        assert locked.status_code == 429
        assert "Retry-After" in locked.headers
        assert int(locked.headers["Retry-After"]) >= 1

        # Even the CORRECT password is blocked while locked
        still_locked = client.post(
            "/api/v1/auth/login",
            json={"login": "student_sec", "password": "initialPass123"},
        )
        assert still_locked.status_code == 429
        assert int(still_locked.headers["Retry-After"]) >= 1


def test_ac16_2_login_audit_unread_alerts_and_acknowledge(
    db_engine: Any, seeded_db: Session
) -> None:
    client, _sl = _make_app_client(db_engine)
    with client:
        reg = _register_user(client)
        token = reg["access_token"]
        headers = {"Authorization": f"Bearer {token}"}

        # Trigger 2 failed password attempts with custom User-Agent
        for _ in range(2):
            r = client.post(
                "/api/v1/auth/login",
                json={"login": "student_sec", "password": "bad_password"},
                headers={"User-Agent": "TestBrowser/1.0"},
            )
            assert r.status_code == 401

        summary = client.get("/api/v1/auth/security/summary", headers=headers)
        assert summary.status_code == 200
        data = summary.json()
        assert data["unacknowledged_failed_count"] == 2
        assert len(data["recent_failed_events"]) == 2
        assert data["recent_failed_events"][0]["user_agent"] == "TestBrowser/1.0"
        assert data["recent_failed_events"][0]["ip_address"]
        assert data["google_linked"] is False

        ack = client.post("/api/v1/auth/security/acknowledge", headers=headers)
        assert ack.status_code == 200
        assert ack.json()["ok"] is True
        assert ack.json()["acknowledged_count"] == 2

        summary_after = client.get("/api/v1/auth/security/summary", headers=headers)
        assert summary_after.status_code == 200
        assert summary_after.json()["unacknowledged_failed_count"] == 0


def test_ac16_3_change_password_revokes_previous_jwt(
    db_engine: Any, seeded_db: Session
) -> None:
    client, _sl = _make_app_client(db_engine)
    with client:
        reg = _register_user(client)
        old_token = reg["access_token"]

        wrong = client.post(
            "/api/v1/auth/change-password",
            json={"current_password": "wrongPassword", "new_password": "newStrongPassword!1"},
            headers={"Authorization": f"Bearer {old_token}"},
        )
        assert wrong.status_code == 400

        changed = client.post(
            "/api/v1/auth/change-password",
            json={"current_password": "initialPass123", "new_password": "newStrongPassword!1"},
            headers={"Authorization": f"Bearer {old_token}"},
        )
        assert changed.status_code == 200
        new_token = changed.json()["access_token"]
        assert new_token != old_token

        # Old JWT is immediately revoked via token_version
        old_me = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {old_token}"})
        assert old_me.status_code == 401

        # New JWT works
        new_me = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {new_token}"})
        assert new_me.status_code == 200

        # Old password rejected, new password accepted
        assert (
            client.post(
                "/api/v1/auth/login",
                json={"login": "student_sec", "password": "initialPass123"},
            ).status_code
            == 401
        )
        assert (
            client.post(
                "/api/v1/auth/login",
                json={"login": "student_sec", "password": "newStrongPassword!1"},
            ).status_code
            == 200
        )


def test_ac16_4_forgot_and_reset_password_with_smtp_and_rate_limit(
    db_engine: Any, seeded_db: Session, monkeypatch: Any
) -> None:
    from app.core.rate_limit import classify_rate_limit_tier
    from app.models import PasswordResetToken

    assert classify_rate_limit_tier("POST", "/api/v1/auth/forgot-password") == "auth"
    assert classify_rate_limit_tier("POST", "/api/v1/auth/reset-password") == "auth"

    sent_messages: list[Any] = []

    class FakeSMTP:
        def __init__(self, host: str, port: int, timeout: float = 10.0) -> None:
            self.host = host
            self.port = port

        def __enter__(self) -> FakeSMTP:
            return self

        def __exit__(self, *_args: Any) -> None:
            return None

        def starttls(self) -> None:
            return None

        def login(self, user: str, password: str) -> None:
            return None

        def send_message(self, msg: Any) -> None:
            sent_messages.append(msg)

    monkeypatch.setattr("smtplib.SMTP", FakeSMTP)

    client, sl = _make_app_client(
        db_engine,
        smtp_host="smtp.example.com",
        smtp_port=587,
        smtp_username="mailer@example.com",
        smtp_password="secret",
        smtp_from_email="noreply@example.com",
        smtp_use_tls=True,
    )
    with client:
        reg = _register_user(client, email="resetme@example.com", username="reset_user")
        old_token = reg["access_token"]

        # Non-existing email returns identical 200 message
        miss = client.post(
            "/api/v1/auth/forgot-password",
            json={"email": "doesnotexist@example.com"},
        )
        hit = client.post(
            "/api/v1/auth/forgot-password",
            json={"email": "resetme@example.com"},
        )
        assert miss.status_code == 200
        assert hit.status_code == 200
        assert miss.json() == hit.json()
        assert "token" not in hit.text.lower()
        assert len(sent_messages) == 1

        body = sent_messages[0].get_body(preferencelist=("plain",)).get_content()
        match = re.search(r"token=([A-Za-z0-9_\-]+)", body)
        assert match is not None, f"Reset token URL not found in email body: {body}"
        raw_token = match.group(1)

        # Stored token in DB is hashed, never raw
        with sl() as db:
            row = db.scalar(select(PasswordResetToken))
            assert row is not None
            assert row.token_hash != raw_token
            assert len(row.token_hash) == 64

        # Reset succeeds and revokes old JWT
        res = client.post(
            "/api/v1/auth/reset-password",
            json={"token": raw_token, "new_password": "afterResetPassword!9"},
        )
        assert res.status_code == 200
        assert res.json() == {"ok": True}

        assert (
            client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {old_token}"}).status_code
            == 401
        )
        assert (
            client.post(
                "/api/v1/auth/login",
                json={"login": "resetme@example.com", "password": "afterResetPassword!9"},
            ).status_code
            == 200
        )

        # Reusing the same token fails with 400
        reused = client.post(
            "/api/v1/auth/reset-password",
            json={"token": raw_token, "new_password": "anotherPassword!1"},
        )
        assert reused.status_code == 400

        # Expired token fails with 400
        client.post("/api/v1/auth/forgot-password", json={"email": "resetme@example.com"})
        body2 = sent_messages[1].get_body(preferencelist=("plain",)).get_content()
        raw_token2 = re.search(r"token=([A-Za-z0-9_\-]+)", body2)
        assert raw_token2 is not None
        with sl() as db:
            row2 = db.scalar(
                select(PasswordResetToken).where(PasswordResetToken.used_at.is_(None))
            )
            assert row2 is not None
            row2.expires_at = datetime.now(UTC) - timedelta(minutes=5)
            db.commit()

        expired = client.post(
            "/api/v1/auth/reset-password",
            json={"token": raw_token2.group(1), "new_password": "expiredPassword!1"},
        )
        assert expired.status_code == 400


def test_ac16_5_admin_security_console_unlock_and_reset_link(
    db_engine: Any, seeded_db: Session
) -> None:
    client, _sl = _make_app_client(db_engine, login_max_attempts=5)
    with client:
        student = _register_user(client, email="victim@example.com", username="victim_user")
        student_id = student["user"]["id"]
        student_headers = {"Authorization": f"Bearer {student['access_token']}"}
        admin_token = _login_admin(client)
        admin_headers = {"Authorization": f"Bearer {admin_token}"}

        # Non-admin receives 403
        assert (
            client.get("/api/v1/admin/security/login-events", headers=student_headers).status_code
            == 403
        )
        assert (
            client.get("/api/v1/admin/security/users", headers=student_headers).status_code == 403
        )
        assert (
            client.post(
                f"/api/v1/admin/security/users/{student_id}/unlock",
                headers=student_headers,
            ).status_code
            == 403
        )

        # Lock student account via 5 failed logins
        for _ in range(5):
            client.post(
                "/api/v1/auth/login",
                json={"login": "victim_user", "password": "wrongpassword"},
            )
        assert (
            client.post(
                "/api/v1/auth/login",
                json={"login": "victim_user", "password": "initialPass123"},
            ).status_code
            == 429
        )

        # Admin sees events and locked user count
        events = client.get(
            "/api/v1/admin/security/login-events?success=false",
            headers=admin_headers,
        )
        assert events.status_code == 200
        ev_json = events.json()
        assert ev_json["total"] >= 5
        assert ev_json["total_failed_24h"] >= 5
        assert ev_json["locked_users_count"] == 1

        users = client.get(
            "/api/v1/admin/security/users?q=victim",
            headers=admin_headers,
        )
        assert users.status_code == 200
        assert users.json()["items"][0]["locked_until"] is not None

        # Admin unlocks user -> login works again
        unlock = client.post(
            f"/api/v1/admin/security/users/{student_id}/unlock",
            headers=admin_headers,
        )
        assert unlock.status_code == 200
        assert unlock.json() == {"ok": True}
        assert (
            client.post(
                "/api/v1/auth/login",
                json={"login": "victim_user", "password": "initialPass123"},
            ).status_code
            == 200
        )

        # Admin generates one-time reset link -> student can reset password
        link_resp = client.post(
            f"/api/v1/admin/security/users/{student_id}/reset-link",
            headers=admin_headers,
        )
        assert link_resp.status_code == 200
        reset_url = link_resp.json()["reset_url"]
        token_qs = parse_qs(urlparse(reset_url).query).get("token", [])
        assert len(token_qs) == 1

        reset_ok = client.post(
            "/api/v1/auth/reset-password",
            json={"token": token_qs[0], "new_password": "adminResetPassword!1"},
        )
        assert reset_ok.status_code == 200
        assert (
            client.post(
                "/api/v1/auth/login",
                json={"login": "victim_user", "password": "adminResetPassword!1"},
            ).status_code
            == 200
        )


def test_ac16_6_google_oauth_disabled_and_enabled_flows(
    db_engine: Any, seeded_db: Session, monkeypatch: Any
) -> None:
    from app.core.config import settings

    # Disabled by default -> providers reports False and /start returns 503
    disabled_client, _ = _make_app_client(db_engine)
    with disabled_client:
        prov = disabled_client.get("/api/v1/auth/providers")
        assert prov.status_code == 200
        assert prov.json()["google_enabled"] is False
        assert disabled_client.get("/api/v1/auth/google/start").status_code == 503

    # Enabled Google OAuth flow with mocked httpx responses
    fake_profile: dict[str, Any] = {
        "sub": "google-sub-student-1",
        "email": "gstudent@gmail.com",
        "email_verified": True,
        "name": "Google Student",
    }

    class FakeResponse:
        def __init__(self, status_code: int, payload: dict[str, Any]) -> None:
            self.status_code = status_code
            self._payload = payload

        def json(self) -> dict[str, Any]:
            return self._payload

        def raise_for_status(self) -> None:
            if self.status_code >= 400:
                raise RuntimeError(f"HTTP {self.status_code}")

    class FakeHttpxClient:
        def __init__(self, timeout: float = 10.0) -> None:
            self.timeout = timeout

        def __enter__(self) -> FakeHttpxClient:
            return self

        def __exit__(self, *_args: Any) -> None:
            return None

        def post(self, url: str, data: dict[str, Any] | None = None) -> FakeResponse:
            assert "oauth2.googleapis.com/token" in url
            return FakeResponse(200, {"access_token": "fake-google-access-token"})

        def get(self, url: str, headers: dict[str, str] | None = None) -> FakeResponse:
            assert "openidconnect.googleapis.com/userinfo" in url
            return FakeResponse(200, fake_profile)

    monkeypatch.setattr("httpx.Client", FakeHttpxClient)

    oauth_client, _ = _make_app_client(
        db_engine,
        google_client_id="fake-client-id.apps.googleusercontent.com",
        google_client_secret="fake-client-secret",
        google_redirect_uri="https://test.example.com/api/v1/auth/google/callback",
    )
    with oauth_client:
        prov2 = oauth_client.get("/api/v1/auth/providers")
        assert prov2.status_code == 200
        assert prov2.json()["google_enabled"] is True

        # Start redirects to Google and sets oauth_google_state cookie
        start = oauth_client.get("/api/v1/auth/google/start")
        assert start.status_code == 302
        location = start.headers["location"]
        assert "accounts.google.com/o/oauth2/v2/auth" in location
        assert parse_qs(urlparse(location).query)["state"][0]
        assert "oauth_google_state" in oauth_client.cookies

        # Bad state -> CSRF rejection redirect
        bad_cb = oauth_client.get("/api/v1/auth/google/callback?code=abc&state=wrong-state")
        assert bad_cb.status_code == 302
        assert "oauth_error=invalid_state" in bad_cb.headers["location"]

        # Valid state creates student account and sets HttpOnly access_token cookie
        start2 = oauth_client.get("/api/v1/auth/google/start")
        state2 = parse_qs(urlparse(start2.headers["location"]).query)["state"][0]
        cb = oauth_client.get(f"/api/v1/auth/google/callback?code=abc&state={state2}")
        assert cb.status_code == 302
        assert cb.headers["location"] == "/profile?auth=google"
        assert "access_token" in oauth_client.cookies

        me = oauth_client.get("/api/v1/auth/me")
        assert me.status_code == 200
        assert me.json()["email"] == "gstudent@gmail.com"
        assert me.json()["role"] == "student"
        assert me.json()["has_google"] is True

        # Admin email MUST NOT auto-link without prior google_sub
        fake_profile["sub"] = "google-sub-attacker"
        fake_profile["email"] = settings.admin_init_email
        start3 = oauth_client.get("/api/v1/auth/google/start")
        state3 = parse_qs(urlparse(start3.headers["location"]).query)["state"][0]
        admin_cb = oauth_client.get(f"/api/v1/auth/google/callback?code=abc&state={state3}")
        assert admin_cb.status_code == 302
        assert "oauth_error=admin_link_required" in admin_cb.headers["location"]


def test_ac16_7_sqlite_additive_users_upgrade(tmp_path: Path) -> None:
    from app.main import _ensure_sqlite_schema_upgrades

    db_file = tmp_path / "legacy.db"
    conn = sqlite3.connect(str(db_file))
    conn.execute(
        """
        CREATE TABLE users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            email VARCHAR(255) NOT NULL UNIQUE,
            username VARCHAR(100) NOT NULL UNIQUE,
            password_hash VARCHAR(255) NOT NULL,
            role VARCHAR(20) NOT NULL DEFAULT 'student',
            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
        """
    )
    conn.execute(
        "INSERT INTO users (email, username, password_hash, role) VALUES (?, ?, ?, ?)",
        ("old@example.com", "old_user", "hash", "student"),
    )
    conn.commit()
    conn.close()

    eng = create_engine(f"sqlite:///{db_file.as_posix()}", future=True)
    _ensure_sqlite_schema_upgrades(eng)
    # Idempotent second run
    _ensure_sqlite_schema_upgrades(eng)

    with eng.connect() as c:
        cols = {str(row[1]) for row in c.execute(text("PRAGMA table_info(users)")).fetchall()}
        assert {"failed_login_count", "locked_until", "token_version", "google_sub"}.issubset(cols)
        idx = {
            str(row[1])
            for row in c.execute(text("PRAGMA index_list(users)")).fetchall()
        }
        assert "ix_users_google_sub_unique" in idx
        row = c.execute(
            text("SELECT email, failed_login_count, token_version FROM users WHERE username='old_user'")
        ).fetchone()
        assert row == ("old@example.com", 0, 1)
    eng.dispose()
