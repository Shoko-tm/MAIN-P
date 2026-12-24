from __future__ import annotations

from fastapi.testclient import TestClient


def _login_admin(client: TestClient) -> str:
    from app.core.config import settings

    resp = client.post(
        "/api/v1/auth/login",
        json={
            "login": settings.admin_init_email,
            "password": settings.effective_admin_password,
        },
    )
    assert resp.status_code == 200
    token: str = resp.json()["access_token"]
    return token


def test_ac01_register_login_me_logout(client: TestClient) -> None:
    reg = client.post(
        "/api/v1/auth/register",
        json={
            "email": "Ivan@Example.com",
            "username": "ivan_2026",
            "password": "password123",
        },
    )
    assert reg.status_code == 201
    body = reg.json()
    assert body["token_type"] == "bearer"
    assert body["access_token"]
    assert body["user"]["email"] == "ivan@example.com"
    assert body["user"]["username"] == "ivan_2026"
    assert body["user"]["role"] == "student"

    # Duplicate email & duplicate username -> 409
    dup_email = client.post(
        "/api/v1/auth/register",
        json={
            "email": "ivan@example.com",
            "username": "another_name",
            "password": "password123",
        },
    )
    assert dup_email.status_code == 409

    dup_user = client.post(
        "/api/v1/auth/register",
        json={
            "email": "other@example.com",
            "username": "ivan_2026",
            "password": "password123",
        },
    )
    assert dup_user.status_code == 409

    # Login by username and by case-insensitive email
    login_u = client.post(
        "/api/v1/auth/login",
        json={"login": "ivan_2026", "password": "password123"},
    )
    assert login_u.status_code == 200
    token = login_u.json()["access_token"]

    login_e = client.post(
        "/api/v1/auth/login",
        json={"login": "IVAN@EXAMPLE.COM", "password": "password123"},
    )
    assert login_e.status_code == 200

    bad_pw = client.post(
        "/api/v1/auth/login",
        json={"login": "ivan_2026", "password": "wrongpassword"},
    )
    assert bad_pw.status_code == 401

    # /me via cookie (set by login)
    me_cookie = client.get("/api/v1/auth/me")
    assert me_cookie.status_code == 200
    assert me_cookie.json()["username"] == "ivan_2026"

    # Logout clears cookie
    logout = client.post("/api/v1/auth/logout")
    assert logout.status_code == 200
    assert logout.json() == {"ok": True}

    me_after_logout = client.get("/api/v1/auth/me")
    assert me_after_logout.status_code == 401

    # /me via Authorization Bearer header still works with valid JWT
    me_bearer = client.get(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert me_bearer.status_code == 200
    assert me_bearer.json()["email"] == "ivan@example.com"


def test_ac02_admin_rbac_enforcement(client: TestClient) -> None:
    client.cookies.clear()
    unauth = client.get("/api/v1/admin/tasks")
    assert unauth.status_code == 401

    reg = client.post(
        "/api/v1/auth/register",
        json={
            "email": "regular@example.com",
            "username": "regular_student",
            "password": "password123",
        },
    )
    student_token = reg.json()["access_token"]
    client.cookies.clear()

    forbidden = client.get(
        "/api/v1/admin/tasks",
        headers={"Authorization": f"Bearer {student_token}"},
    )
    assert forbidden.status_code == 403


def test_ac03_admin_task_crud_and_verify_lifecycle(client: TestClient) -> None:
    admin_token = _login_admin(client)
    headers = {"Authorization": f"Bearer {admin_token}"}

    created = client.post(
        "/api/v1/admin/tasks",
        headers=headers,
        json={
            "fipi_id": "ADMIN_DRAFT_001",
            "subject_slug": "math_prof",
            "topic_id": None,
            "kim_number": 6,
            "part": 1,
            "answer_type": "number",
            "max_primary_score": 1,
            "difficulty": "basic",
            "condition_text": "Найдите корень уравнения $3x = 15$.",
            "images": [],
            "short_answer": "4",
            "solution_text": "Черновое решение",
            "grading_criteria": [],
            "status": "draft",
        },
    )
    assert created.status_code == 201
    task_id = created.json()["id"]
    assert created.json()["status"] == "draft"

    # Visible in admin draft list, invisible in public bank
    drafts = client.get("/api/v1/admin/tasks?status=draft&q=ADMIN_DRAFT_001", headers=headers)
    assert drafts.status_code == 200
    assert drafts.json()["total"] == 1

    public_before = client.get("/api/v1/tasks?q=ADMIN_DRAFT_001")
    assert public_before.status_code == 200
    assert public_before.json()["total"] == 0

    # Patch answer & solution
    patched = client.patch(
        f"/api/v1/admin/tasks/{task_id}",
        headers=headers,
        json={
            "short_answer": "5",
            "solution_text": "Разделим на $3$: $x = 5$.",
        },
    )
    assert patched.status_code == 200
    assert patched.json()["short_answer"] == "5"

    # Verify task
    verified = client.post(f"/api/v1/admin/tasks/{task_id}/verify", headers=headers)
    assert verified.status_code == 200
    assert verified.json()["status"] == "verified"

    public_after = client.get("/api/v1/tasks?q=ADMIN_DRAFT_001")
    assert public_after.status_code == 200
    assert public_after.json()["total"] == 1

    # Delete task
    deleted = client.delete(f"/api/v1/admin/tasks/{task_id}", headers=headers)
    assert deleted.status_code == 200
    assert deleted.json() == {"ok": True}

    missing = client.patch(
        f"/api/v1/admin/tasks/{task_id}",
        headers=headers,
        json={"short_answer": "6"},
    )
    assert missing.status_code == 404
