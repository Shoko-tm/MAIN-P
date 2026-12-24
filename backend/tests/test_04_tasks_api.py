from __future__ import annotations

from fastapi.testclient import TestClient


def test_ac01_public_task_bank_filters(client: TestClient) -> None:
    resp = client.get("/api/v1/tasks?subject=math_prof&page=1&page_size=10")
    assert resp.status_code == 200
    body = resp.json()
    assert body["total"] >= 38
    assert len(body["items"]) == 10
    first = body["items"][0]
    for key in (
        "id",
        "fipi_id",
        "subject_slug",
        "topic",
        "kim_number",
        "part",
        "answer_type",
        "max_primary_score",
        "difficulty",
        "condition_text",
        "images",
        "short_answer",
        "solution_text",
        "grading_criteria",
        "user_solve_status",
    ):
        assert key in first

    # Multi-KIM filter
    multi_kim = client.get("/api/v1/tasks?subject=math_prof&kim_numbers=1,5&page_size=50")
    assert multi_kim.status_code == 200
    items_1_5 = multi_kim.json()["items"]
    assert len(items_1_5) >= 4
    assert all(item["kim_number"] in (1, 5) for item in items_1_5)

    # Hierarchical parent topic filter (root topic with children)
    topics = client.get("/api/v1/subjects/math_prof/topics").json()
    geom_root = next(t for t in topics if t["kes_code"] == "4")
    by_parent_topic = client.get(
        f"/api/v1/tasks?subject=math_prof&topic_id={geom_root['id']}&page_size=50"
    )
    assert by_parent_topic.status_code == 200
    topic_items = by_parent_topic.json()["items"]
    assert len(topic_items) >= 6
    child_ids = {c["id"] for c in geom_root["children"]} | {geom_root["id"]}
    assert all(item["topic"]["id"] in child_ids for item in topic_items)

    # Difficulty & search query filter
    by_q = client.get("/api/v1/tasks?subject=physics&q=PHYS26_05_A")
    assert by_q.status_code == 200
    assert by_q.json()["total"] == 1
    assert by_q.json()["items"][0]["fipi_id"] == "PHYS26_05_A"


def test_ac02_standalone_check_and_solve_status_tracking(client: TestClient) -> None:
    # Physics partial credit check (guest)
    phys_q = client.get("/api/v1/tasks?subject=physics&q=PHYS26_05_A").json()["items"][0]
    partial_resp = client.post(
        f"/api/v1/tasks/{phys_q['id']}/check",
        json={"answer": "1"},
    )
    assert partial_resp.status_code == 200
    p_data = partial_resp.json()
    assert p_data["match_status"] == "partial"
    assert p_data["awarded_primary_score"] == 1
    assert p_data["max_primary_score"] == 2
    assert p_data["is_correct"] is False

    # Authenticated student solve status lifecycle + comma decimal normalization
    reg = client.post(
        "/api/v1/auth/register",
        json={
            "email": "solver@example.com",
            "username": "solver_student",
            "password": "password123",
        },
    )
    token = reg.json()["access_token"]
    headers = {"Authorization": f"Bearer {token}"}

    math_dec = client.get("/api/v1/tasks?subject=math_prof&q=MATH26_04_A").json()["items"][0]
    task_id = math_dec["id"]

    # First check with wrong answer
    wrong_res = client.post(
        f"/api/v1/tasks/{task_id}/check",
        headers=headers,
        json={"answer": "0,5"},
    )
    assert wrong_res.status_code == 200
    assert wrong_res.json()["is_correct"] is False

    wrong_list = client.get(
        "/api/v1/tasks?subject=math_prof&solve_status=wrong",
        headers=headers,
    ).json()
    assert any(t["id"] == task_id and t["user_solve_status"] == "wrong" for t in wrong_list["items"])

    # Second check with comma-formatted right answer " 0,26 "
    right_res = client.post(
        f"/api/v1/tasks/{task_id}/check",
        headers=headers,
        json={"answer": " 0,26 "},
    )
    assert right_res.status_code == 200
    assert right_res.json()["is_correct"] is True
    assert right_res.json()["match_status"] == "correct"
    assert right_res.json()["awarded_primary_score"] == 1

    solved_list = client.get(
        "/api/v1/tasks?subject=math_prof&solve_status=solved",
        headers=headers,
    ).json()
    assert any(t["id"] == task_id and t["user_solve_status"] == "solved" for t in solved_list["items"])


def test_ac03_personal_mastery_stats_me(client: TestClient) -> None:
    client.cookies.clear()
    assert client.get("/api/v1/stats/me?subject=math_prof").status_code == 401

    reg = client.post(
        "/api/v1/auth/register",
        json={
            "email": "stats@example.com",
            "username": "stats_user",
            "password": "password123",
        },
    )
    token = reg.json()["access_token"]
    headers = {"Authorization": f"Bearer {token}"}

    t1 = client.get("/api/v1/tasks?subject=math_prof&q=MATH26_01_A").json()["items"][0]
    t2 = client.get("/api/v1/tasks?subject=math_prof&q=MATH26_02_A").json()["items"][0]

    client.post(f"/api/v1/tasks/{t1['id']}/check", headers=headers, json={"answer": "24"})
    client.post(f"/api/v1/tasks/{t2['id']}/check", headers=headers, json={"answer": "0"})

    stats_resp = client.get("/api/v1/stats/me?subject=math_prof", headers=headers)
    assert stats_resp.status_code == 200
    stats = stats_resp.json()
    assert stats["subject_slug"] == "math_prof"
    assert stats["total_solved"] == 2
    assert stats["total_correct"] == 1
    assert stats["accuracy_pct"] == 50.0
    assert len(stats["by_kim"]) == 19
    kim1 = next(k for k in stats["by_kim"] if k["kim_number"] == 1)
    assert kim1["attempted"] == 1
    assert kim1["correct"] == 1
    assert kim1["accuracy_pct"] == 100.0


def test_answer_unit_persists_and_exposes_across_admin_bank_variant_and_attempt(
    client: TestClient,
) -> None:
    admin_login = client.post(
        "/api/v1/auth/login",
        json={"login": "admin@example.com", "password": "admin123"},
    )
    assert admin_login.status_code == 200
    admin_headers = {"Authorization": f"Bearer {admin_login.json()['access_token']}"}

    created = client.post(
        "/api/v1/admin/tasks",
        headers=admin_headers,
        json={
            "fipi_id": "PHYS_UNIT_01",
            "subject_slug": "physics",
            "kim_number": 8,
            "difficulty": "basic",
            "condition_text": "Найдите давление газа.",
            "short_answer": "1.8",
            "answer_unit": "кПа",
            "solution_text": "$p = 1.8$ кПа.",
            "status": "verified",
        },
    )
    assert created.status_code == 201
    created_data = created.json()
    assert created_data["answer_unit"] == "кПа"
    task_id = created_data["id"]

    bank_resp = client.get("/api/v1/tasks?subject=physics&q=PHYS_UNIT_01")
    assert bank_resp.status_code == 200
    assert bank_resp.json()["items"][0]["answer_unit"] == "кПа"

    var_resp = client.post(
        "/api/v1/variants",
        json={
            "subject_slug": "physics",
            "title": "Вариант с единицами",
            "task_ids": [task_id],
            "is_full_kim": False,
            "time_limit_min": 60,
        },
    )
    assert var_resp.status_code == 201
    share_code = var_resp.json()["share_code"]

    sheet = client.get(f"/api/v1/variants/{share_code}").json()
    assert sheet["tasks"][0]["answer_unit"] == "кПа"
    assert "short_answer" not in sheet["tasks"][0]

    attempt = client.post(f"/api/v1/variants/{share_code}/attempts", json={"guest_name": "Иван"})
    attempt_id = attempt.json()["attempt_id"]
    attempt_headers = {"X-Attempt-Token": attempt.json()["attempt_token"]}
    submit = client.post(
        f"/api/v1/attempts/{attempt_id}/submit-part1",
        headers=attempt_headers,
        json={"answers": {str(task_id): "1,8"}},
    )
    assert submit.status_code == 200
    assert submit.json()["result"]["items"][0]["answer_unit"] == "кПа"

    patched = client.patch(
        f"/api/v1/admin/tasks/{task_id}",
        headers=admin_headers,
        json={"answer_unit": "Па", "short_answer": "1800"},
    )
    assert patched.status_code == 200
    assert patched.json()["answer_unit"] == "Па"
