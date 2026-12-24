from __future__ import annotations

from fastapi.testclient import TestClient


def test_ac01_generate_preview_and_swap_task(client: TestClient) -> None:
    math_prev = client.post(
        "/api/v1/variants/generate-preview",
        json={"subject_slug": "math_prof", "full_kim": True},
    )
    assert math_prev.status_code == 200
    math_tasks = math_prev.json()["tasks"]
    assert len(math_tasks) == 19
    assert [t["kim_number"] for t in math_tasks] == list(range(1, 20))
    assert math_prev.json()["warnings"] == []

    phys_prev = client.post(
        "/api/v1/variants/generate-preview",
        json={"subject_slug": "physics", "full_kim": True},
    )
    assert phys_prev.status_code == 200
    assert len(phys_prev.json()["tasks"]) == 26

    # Swap KIM #5 task
    original_kim5 = next(t for t in math_tasks if t["kim_number"] == 5)
    swapped = client.post(
        "/api/v1/variants/swap-task",
        json={
            "subject_slug": "math_prof",
            "kim_number": 5,
            "exclude_task_ids": [original_kim5["id"]],
        },
    )
    assert swapped.status_code == 200
    assert swapped.json()["kim_number"] == 5
    assert swapped.json()["id"] != original_kim5["id"]

    # Requesting more tasks than exist produces warning
    warn_prev = client.post(
        "/api/v1/variants/generate-preview",
        json={
            "subject_slug": "math_prof",
            "full_kim": False,
            "counts_by_kim": {"1": 10},
        },
    )
    assert warn_prev.status_code == 200
    assert len(warn_prev.json()["warnings"]) >= 1


def test_ac02_create_variant_and_zero_answer_leakage(client: TestClient) -> None:
    prev = client.post(
        "/api/v1/variants/generate-preview",
        json={"subject_slug": "math_prof", "full_kim": True},
    ).json()["tasks"]
    task_ids = [t["id"] for t in prev]

    created = client.post(
        "/api/v1/variants",
        json={
            "subject_slug": "math_prof",
            "title": "Полный вариант ЕГЭ-2026 Профиль",
            "task_ids": task_ids,
            "is_full_kim": True,
            "time_limit_min": 235,
        },
    )
    assert created.status_code == 201
    c_body = created.json()
    assert c_body["created_at"].endswith(("Z", "+00:00"))
    share_code = c_body["share_code"]
    assert len(share_code) == 6
    assert share_code.isalnum() and share_code.isupper()
    assert c_body["is_full_kim"] is True
    assert c_body["task_count"] == 19
    assert c_body["max_primary_score"] == 32

    sheet = client.get(f"/api/v1/variants/{share_code}")
    assert sheet.status_code == 200
    sheet_data = sheet.json()
    assert sheet_data["created_at"].endswith(("Z", "+00:00"))
    assert len(sheet_data["tasks"]) == 19

    # CRITICAL SECURITY CHECK: Zero leakage of answers/solutions/criteria
    forbidden_keys = {"short_answer", "solution_text", "grading_criteria"}
    for task_item in sheet_data["tasks"]:
        assert forbidden_keys.isdisjoint(task_item.keys())


def test_ac03_part1_only_immediate_completion(client: TestClient) -> None:
    prev = client.post(
        "/api/v1/variants/generate-preview",
        json={
            "subject_slug": "physics",
            "full_kim": False,
            "counts_by_kim": {"1": 1, "5": 1, "6": 1},
        },
    ).json()["tasks"]
    answers_by_id = {str(t["id"]): t["short_answer"] for t in prev}

    variant = client.post(
        "/api/v1/variants",
        json={
            "subject_slug": "physics",
            "title": "Мини-тренировка 1 части",
            "task_ids": [t["id"] for t in prev],
            "is_full_kim": False,
            "time_limit_min": 30,
        },
    ).json()

    att = client.post(
        f"/api/v1/variants/{variant['share_code']}/attempts",
        json={"guest_name": "Мария"},
    )
    assert att.status_code == 201
    attempt_id = att.json()["attempt_id"]
    attempt_headers = {"X-Attempt-Token": att.json()["attempt_token"]}

    sub = client.post(
        f"/api/v1/attempts/{attempt_id}/submit-part1",
        headers=attempt_headers,
        json={"answers": answers_by_id},
    )
    assert sub.status_code == 200
    sub_body = sub.json()
    assert sub_body["status"] == "completed"
    assert sub_body["part2_tasks"] == []
    assert sub_body["result"] is not None
    assert sub_body["result"]["primary_score"] == 5
    assert sub_body["result"]["max_primary_score"] == 5
    assert sub_body["result"]["test_score_100"] is None


def test_ac04_full_kim_two_stage_guest_attempt_and_leaderboard(client: TestClient) -> None:
    prev = client.post(
        "/api/v1/variants/generate-preview",
        json={"subject_slug": "math_prof", "full_kim": True},
    ).json()["tasks"]

    part1_answers = {
        str(t["id"]): t["short_answer"]
        for t in prev
        if t["part"] == 1
    }
    part2_tasks_src = [t for t in prev if t["part"] == 2]

    variant = client.post(
        "/api/v1/variants",
        json={
            "subject_slug": "math_prof",
            "title": "Демонстрационный КИМ ЕГЭ-2026",
            "task_ids": [t["id"] for t in prev],
            "is_full_kim": True,
            "time_limit_min": 235,
        },
    ).json()
    share_code = variant["share_code"]

    start = client.post(
        f"/api/v1/variants/{share_code}/attempts",
        json={"guest_name": "Алексей"},
    )
    assert start.status_code == 201
    assert start.json()["started_at"].endswith(("Z", "+00:00"))
    attempt_id = start.json()["attempt_id"]
    attempt_headers = {"X-Attempt-Token": start.json()["attempt_token"]}

    # Mid-attempt protocol fetch must NOT leak answers
    premature = client.get(f"/api/v1/attempts/{attempt_id}", headers=attempt_headers)
    assert premature.status_code in (400, 403)

    # Stage 1: Submit Part 1 (all 12 correct = 12 primary pts)
    stage1 = client.post(
        f"/api/v1/attempts/{attempt_id}/submit-part1",
        headers=attempt_headers,
        json={"answers": part1_answers},
    )
    assert stage1.status_code == 200
    s1_data = stage1.json()
    assert s1_data["status"] == "awaiting_self_check"
    assert s1_data["result"] is None
    assert len(s1_data["part2_tasks"]) == 7
    for p2 in s1_data["part2_tasks"]:
        assert p2["solution_text"]
        assert len(p2["grading_criteria"]) >= 1

    # Stage 2: Finalize Part 2 self-scores (2 pts on KIM #13 -> 12 + 2 = 14 primary -> 74 test pts)
    kim13_task = next(t for t in part2_tasks_src if t["kim_number"] == 13)
    fin = client.post(
        f"/api/v1/attempts/{attempt_id}/finalize",
        headers=attempt_headers,
        json={"self_scores": {str(kim13_task["id"]): 2}},
    )
    assert fin.status_code == 200
    result = fin.json()
    assert result["status"] == "completed"
    assert result["started_at"].endswith(("Z", "+00:00"))
    assert result["finished_at"].endswith(("Z", "+00:00"))
    assert result["participant_name"] == "Алексей"
    assert result["primary_score"] == 14
    assert result["max_primary_score"] == 32
    assert result["test_score_100"] == 74
    assert len(result["items"]) == 19

    # GET /api/v1/attempts/{id} now succeeds with valid X-Attempt-Token
    fetched = client.get(f"/api/v1/attempts/{attempt_id}", headers=attempt_headers)
    assert fetched.status_code == 200
    assert fetched.json()["started_at"].endswith(("Z", "+00:00"))
    assert fetched.json()["finished_at"].endswith(("Z", "+00:00"))
    assert fetched.json()["test_score_100"] == 74

    # Leaderboard on GET /api/v1/variants/{share_code}
    sheet = client.get(f"/api/v1/variants/{share_code.lower()}")
    assert sheet.status_code == 200
    subs = sheet.json()["submissions"]
    assert len(subs) == 1
    assert subs[0]["finished_at"].endswith(("Z", "+00:00"))
    assert subs[0]["participant_name"] == "Алексей"
    assert subs[0]["is_guest"] is True
    assert subs[0]["primary_score"] == 14
    assert subs[0]["test_score_100"] == 74


def test_docs_and_unknown_api_404(client: TestClient) -> None:
    docs = client.get("/docs")
    assert docs.status_code == 200

    unknown_api = client.get("/api/v1/does-not-exist")
    assert unknown_api.status_code == 404

