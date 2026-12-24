from __future__ import annotations

from datetime import UTC, datetime, timedelta

from fastapi.testclient import TestClient
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.models import Attempt, AttemptAnswer, TaskSolve


def _register(client: TestClient, email: str, username: str) -> dict[str, str]:
    resp = client.post(
        "/api/v1/auth/register",
        json={"email": email, "username": username, "password": "password123"},
    )
    assert resp.status_code == 201, resp.text
    client.cookies.clear()
    return {"Authorization": f"Bearer {resp.json()['access_token']}"}


def _preview_tasks(
    client: TestClient,
    subject_slug: str,
    counts_by_kim: dict[str, int],
) -> list[dict]:
    resp = client.post(
        "/api/v1/variants/generate-preview",
        json={
            "subject_slug": subject_slug,
            "full_kim": False,
            "counts_by_kim": counts_by_kim,
        },
    )
    assert resp.status_code == 200
    return list(resp.json()["tasks"])


def _create_variant(
    client: TestClient,
    *,
    subject_slug: str,
    tasks: list[dict],
    title: str,
    is_full_kim: bool = False,
    headers: dict[str, str] | None = None,
) -> dict:
    if headers is None:
        client.cookies.clear()
    resp = client.post(
        "/api/v1/variants",
        headers=headers or {},
        json={
            "subject_slug": subject_slug,
            "title": title,
            "task_ids": [t["id"] for t in tasks],
            "is_full_kim": is_full_kim,
            "time_limit_min": 120,
        },
    )
    assert resp.status_code == 201, resp.text
    return resp.json()


def _start(client: TestClient, code: str, headers: dict[str, str] | None = None) -> dict:
    if headers is None:
        client.cookies.clear()
    resp = client.post(
        f"/api/v1/variants/{code}/attempts",
        headers=headers or {},
        json={} if headers else {"guest_name": "Участник"},
    )
    assert resp.status_code == 201, resp.text
    return resp.json()


def _finish_attempt(
    client: TestClient,
    code: str,
    tasks: list[dict],
    *,
    full_credit: bool,
    headers: dict[str, str] | None = None,
) -> dict:
    started = _start(client, code, headers=headers)
    attempt_id = started["attempt_id"]
    token_headers = {"X-Attempt-Token": started["attempt_token"]}
    answers = {
        str(t["id"]): (str(t["short_answer"]) if full_credit else "__wrong__")
        for t in tasks
        if t["part"] == 1
    }
    sub = client.post(
        f"/api/v1/attempts/{attempt_id}/submit-part1",
        headers=token_headers,
        json={"answers": answers},
    )
    assert sub.status_code == 200, sub.text
    if sub.json()["status"] == "awaiting_self_check":
        self_scores = {
            str(item["task_id"]): (item["max_primary_score"] if full_credit else 0)
            for item in sub.json()["part2_tasks"]
        }
        fin = client.post(
            f"/api/v1/attempts/{attempt_id}/finalize",
            headers=token_headers,
            json={"self_scores": self_scores},
        )
        assert fin.status_code == 200, fin.text
        return fin.json()
    result = sub.json()["result"]
    assert result is not None
    return result


def test_ac11_1_attempt_history_private_filtered_and_paginated(client: TestClient) -> None:
    headers_a = _register(client, "a11@example.com", "student_a11")
    math_tasks = _preview_tasks(client, "math_prof", {"1": 1, "13": 1})
    math_var = _create_variant(
        client,
        subject_slug="math_prof",
        tasks=math_tasks,
        title="Математика: мини-пробник",
        headers=headers_a,
    )
    code = math_var["share_code"]

    completed = _finish_attempt(client, code, math_tasks, full_credit=True, headers=headers_a)

    started_unfinished = _start(client, code, headers=headers_a)
    assert started_unfinished["status"] == "in_progress"

    started_self_check = _start(client, code, headers=headers_a)
    sub = client.post(
        f"/api/v1/attempts/{started_self_check['attempt_id']}/submit-part1",
        headers={"X-Attempt-Token": started_self_check["attempt_token"]},
        json={"answers": {str(t["id"]): "1" for t in math_tasks if t["part"] == 1}},
    )
    assert sub.status_code == 200
    assert sub.json()["status"] == "awaiting_self_check"

    phys_tasks = _preview_tasks(client, "physics", {"1": 1})
    phys_var = _create_variant(
        client,
        subject_slug="physics",
        tasks=phys_tasks,
        title="Физика: отдельная работа",
        headers=headers_a,
    )
    phys_completed = _finish_attempt(
        client, phys_var["share_code"], phys_tasks, full_credit=True, headers=headers_a
    )

    headers_b = _register(client, "b11@example.com", "student_b11")
    completed_b = _finish_attempt(client, code, math_tasks, full_credit=False, headers=headers_b)

    # Guest deliberately uses student A's username — must never appear in A's history.
    guest_start = client.post(
        f"/api/v1/variants/{code}/attempts",
        json={"guest_name": "student_a11"},
    )
    assert guest_start.status_code == 201

    client.cookies.clear()
    anon = client.get("/api/v1/attempts/me")
    assert anon.status_code == 401

    all_math = client.get(
        "/api/v1/attempts/me?subject=math_prof",
        headers=headers_a,
    )
    assert all_math.status_code == 200, all_math.text
    body = all_math.json()
    assert body["total"] == 3
    assert body["page"] == 1 and body["page_size"] == 10
    ids = [row["attempt_id"] for row in body["items"]]
    expected_ids = sorted(
        [
            completed["attempt_id"],
            started_unfinished["attempt_id"],
            started_self_check["attempt_id"],
        ],
        reverse=True,
    )
    assert ids == expected_ids
    for item in body["items"]:
        for forbidden in (
            "condition_text",
            "user_answer",
            "correct_answer",
            "short_answer",
            "solution_text",
            "grading_criteria",
        ):
            assert forbidden not in item

    only_completed = client.get(
        "/api/v1/attempts/me",
        params={"subject": "math_prof", "status": "completed"},
        headers=headers_a,
    ).json()
    assert only_completed["total"] == 1
    only_item = only_completed["items"][0]
    assert only_item["attempt_id"] == completed["attempt_id"]
    assert only_item["status"] == "completed"
    assert only_item["variant_share_code"] == code
    assert only_item["is_full_kim"] is False
    assert isinstance(only_item["duration_min"], (int, float))

    unfinished = client.get(
        "/api/v1/attempts/me",
        params={"subject": "math_prof", "status": "unfinished"},
        headers=headers_a,
    ).json()
    assert unfinished["total"] == 2
    assert {i["status"] for i in unfinished["items"]} == {
        "in_progress",
        "awaiting_self_check",
    }

    page1 = client.get(
        "/api/v1/attempts/me",
        params={"subject": "math_prof", "page": 1, "page_size": 1},
        headers=headers_a,
    ).json()
    page2 = client.get(
        "/api/v1/attempts/me",
        params={"subject": "math_prof", "page": 2, "page_size": 1},
        headers=headers_a,
    ).json()
    assert page1["total"] == 3 and len(page1["items"]) == 1
    assert page2["total"] == 3 and len(page2["items"]) == 1
    assert page1["items"][0]["attempt_id"] != page2["items"][0]["attempt_id"]

    phys_for_a = client.get(
        "/api/v1/attempts/me",
        params={"subject": "physics"},
        headers=headers_a,
    ).json()
    assert [i["attempt_id"] for i in phys_for_a["items"]] == [
        phys_completed["attempt_id"]
    ]

    math_for_b = client.get(
        "/api/v1/attempts/me",
        params={"subject": "math_prof"},
        headers=headers_b,
    ).json()
    assert [i["attempt_id"] for i in math_for_b["items"]] == [completed_b["attempt_id"]]

    assert (
        client.get(
            "/api/v1/attempts/me", params={"status": "bogus"}, headers=headers_a
        ).status_code
        == 422
    )
    assert (
        client.get(
            "/api/v1/attempts/me", params={"page": 0}, headers=headers_a
        ).status_code
        == 422
    )
    assert (
        client.get(
            "/api/v1/attempts/me", params={"page_size": 51}, headers=headers_a
        ).status_code
        == 422
    )
    assert (
        client.get(
            "/api/v1/attempts/me", params={"subject": "history"}, headers=headers_a
        ).status_code
        == 404
    )


def test_ac11_2_extended_stats_history_and_topic_mastery(
    client: TestClient,
    db_session: Session,
) -> None:
    fresh_headers = _register(client, "fresh11@example.com", "fresh_student")
    fresh = client.get(
        "/api/v1/stats/me?subject=math_prof", headers=fresh_headers
    )
    assert fresh.status_code == 200
    fdata = fresh.json()
    assert fdata["exam_summary"] == {
        "completed_attempts": 0,
        "unfinished_attempts": 0,
        "full_kim_completed": 0,
        "avg_test_score": None,
        "best_test_score": None,
        "last_test_score": None,
        "test_score_delta": None,
        "avg_primary_pct": None,
        "avg_duration_min": None,
    }
    assert fdata["score_history"] == []
    assert fdata["by_topic"] == []
    assert fdata["recent_attempts"] == []

    headers = _register(client, "stats11@example.com", "stats_student11")
    preview_resp = client.post(
        "/api/v1/variants/generate-preview",
        json={"subject_slug": "math_prof", "full_kim": True},
    ).json()["tasks"]
    full_var = _create_variant(
        client,
        subject_slug="math_prof",
        tasks=preview_resp,
        title="Полный пробник",
        is_full_kim=True,
        headers=headers,
    )
    assert full_var["is_full_kim"] is True

    unfinished = _start(client, full_var["share_code"], headers=headers)

    first = _finish_attempt(
        client, full_var["share_code"], preview_resp, full_credit=False, headers=headers
    )
    second = _finish_attempt(
        client, full_var["share_code"], preview_resp, full_credit=True, headers=headers
    )
    assert first["test_score_100"] == 0
    assert second["test_score_100"] == 100

    partial_tasks = _preview_tasks(client, "math_prof", {"5": 1, "6": 1})
    if len(partial_tasks) < 2 or any(t["part"] != 1 for t in partial_tasks):
        partial_tasks = [
            t for t in preview_resp if t["part"] == 1
        ][:2]
    partial_var = _create_variant(
        client,
        subject_slug="math_prof",
        tasks=partial_tasks[:2],
        title="Короткая подборка 1 части",
        is_full_kim=False,
        headers=headers,
    )
    partial_attempt = _start(client, partial_var["share_code"], headers=headers)
    answers = {str(t["id"]): "__wrong__" for t in partial_tasks[:2]}
    answers[str(partial_tasks[0]["id"])] = str(partial_tasks[0]["short_answer"])
    sub_partial = client.post(
        f"/api/v1/attempts/{partial_attempt['attempt_id']}/submit-part1",
        headers={"X-Attempt-Token": partial_attempt["attempt_token"]},
        json={"answers": answers},
    )
    assert sub_partial.status_code == 200
    assert sub_partial.json()["status"] == "completed"
    partial_result = sub_partial.json()["result"]

    base = datetime(2026, 12, 1, 8, 0, tzinfo=UTC)
    schedule = [
        (first["attempt_id"], base, base + timedelta(minutes=120)),
        (second["attempt_id"], base + timedelta(hours=4), base + timedelta(hours=6)),
        (
            partial_result["attempt_id"],
            base + timedelta(hours=8),
            base + timedelta(hours=9),
        ),
    ]
    for att_id, st, fin in schedule:
        db_session.execute(
            update(Attempt)
            .where(Attempt.id == att_id)
            .values(started_at=st, finished_at=fin)
        )
    db_session.commit()

    resp = client.get("/api/v1/stats/me?subject=math_prof", headers=headers)
    assert resp.status_code == 200, resp.text
    data = resp.json()
    summary = data["exam_summary"]
    assert summary["completed_attempts"] == 3
    assert summary["unfinished_attempts"] == 1
    assert summary["full_kim_completed"] == 2
    assert summary["avg_test_score"] == 50.0
    assert summary["best_test_score"] == 100
    assert summary["last_test_score"] == 100
    assert summary["test_score_delta"] == 100
    expected_primary_pct = round(
        (
            0.0
            + 100.0
            + (partial_result["primary_score"] / partial_result["max_primary_score"] * 100.0)
        )
        / 3.0,
        1,
    )
    assert summary["avg_primary_pct"] == expected_primary_pct
    assert summary["avg_duration_min"] == 100.0

    recent_ids = [row["attempt_id"] for row in data["recent_attempts"]]
    assert recent_ids == [
        partial_result["attempt_id"],
        second["attempt_id"],
        first["attempt_id"],
    ]
    assert unfinished["attempt_id"] not in recent_ids
    assert all(row["status"] == "completed" for row in data["recent_attempts"])

    history_ids = [row["attempt_id"] for row in data["score_history"]]
    assert history_ids == [
        first["attempt_id"],
        second["attempt_id"],
        partial_result["attempt_id"],
    ]
    assert data["score_history"][0]["test_score_100"] == 0
    assert data["score_history"][2]["test_score_100"] is None
    assert [row["duration_min"] for row in data["score_history"]] == [
        120.0,
        120.0,
        60.0,
    ]

    # Independent topic-mastery scenario on controlled tasks added after exam attempts.
    topic_headers = _register(client, "topic11@example.com", "topic_student11")
    admin_login = client.post(
        "/api/v1/auth/login",
        json={"login": "admin@example.com", "password": "admin123"},
    )
    admin_headers = {
        "Authorization": f"Bearer {admin_login.json()['access_token']}"
    }
    topics = client.get("/api/v1/subjects/math_prof/topics").json()
    weak_topic_id = topics[0]["id"]
    strong_topic_id = topics[1]["id"]

    created_ids: list[int] = []
    for idx, (tid, suffix) in enumerate(
        [(weak_topic_id, "W1"), (weak_topic_id, "W2"), (strong_topic_id, "S1")]
    ):
        created = client.post(
            "/api/v1/admin/tasks",
            headers=admin_headers,
            json={
                "fipi_id": f"TOPIC11_{suffix}",
                "subject_slug": "math_prof",
                "topic_id": tid,
                "kim_number": 1 + idx,
                "difficulty": "basic",
                "condition_text": f"Тестовая задача темы {suffix}: сколько будет 6*7?",
                "short_answer": "42",
                "status": "verified",
            },
        )
        assert created.status_code == 201, created.text
        created_ids.append(created.json()["id"])

    client.post(
        f"/api/v1/tasks/{created_ids[0]}/check",
        headers=topic_headers,
        json={"answer": "41"},
    )
    client.post(
        f"/api/v1/tasks/{created_ids[1]}/check",
        headers=topic_headers,
        json={"answer": "42"},
    )
    client.post(
        f"/api/v1/tasks/{created_ids[2]}/check",
        headers=topic_headers,
        json={"answer": "42"},
    )

    t_stats = client.get(
        "/api/v1/stats/me?subject=math_prof", headers=topic_headers
    ).json()
    by_topic = {row["topic_id"]: row for row in t_stats["by_topic"]}
    assert by_topic[weak_topic_id]["attempted"] == 2
    assert by_topic[weak_topic_id]["correct"] == 1
    assert by_topic[weak_topic_id]["accuracy_pct"] == 50.0
    assert by_topic[strong_topic_id]["accuracy_pct"] == 100.0
    order_ids = [row["topic_id"] for row in t_stats["by_topic"]]
    assert order_ids.index(weak_topic_id) < order_ids.index(strong_topic_id)


def test_ac11_3_draft_autosave_never_grades_early_or_leaks(
    client: TestClient,
    db_session: Session,
) -> None:
    tasks = _preview_tasks(client, "math_prof", {"1": 1, "13": 1})
    p1 = next(t for t in tasks if t["part"] == 1)
    p2 = next(t for t in tasks if t["part"] == 2)
    foreign = _preview_tasks(client, "physics", {"1": 1})[0]

    var = _create_variant(
        client,
        subject_slug="math_prof",
        tasks=tasks,
        title="Черновики: защита стадий",
    )
    code = var["share_code"]
    started = _start(client, code)
    attempt_id = started["attempt_id"]
    token = started["attempt_token"]
    tok_headers = {"X-Attempt-Token": token}

    client.cookies.clear()
    assert (
        client.post(
            f"/api/v1/attempts/{attempt_id}/draft",
            json={"answers": {str(p1["id"]): "5"}},
        ).status_code
        == 403
    )
    assert (
        client.post(
            f"/api/v1/attempts/{attempt_id}/draft",
            headers={"X-Attempt-Token": "wrong"},
            json={"answers": {str(p1["id"]): "5"}},
        ).status_code
        == 403
    )
    assert client.get(f"/api/v1/attempts/{attempt_id}/session").status_code == 403

    saved = client.post(
        f"/api/v1/attempts/{attempt_id}/draft",
        headers=tok_headers,
        json={
            "answers": {
                str(p1["id"]): "  3,14  ",
                str(p2["id"]): "не должно записаться в часть 2",
                str(foreign["id"]): "77",
            }
        },
    )
    assert saved.status_code == 200, saved.text
    assert saved.json()["status"] == "in_progress"

    session = client.get(f"/api/v1/attempts/{attempt_id}/session", headers=tok_headers)
    assert session.status_code == 200
    sdata = session.json()
    assert sdata["status"] == "in_progress"
    assert sdata["attempt_token"] == token
    assert sdata["answers"] == {str(p1["id"]): "  3,14  "}
    assert sdata["part2_tasks"] == []
    assert sdata["self_scores"] == {}
    assert sdata["result"] is None

    # Only one AttemptAnswer row exists (Part 1 draft), no grading occurred.
    ans_rows = db_session.scalars(
        select(AttemptAnswer).where(AttemptAnswer.attempt_id == attempt_id)
    ).all()
    assert len(ans_rows) == 1
    assert ans_rows[0].task_id == p1["id"]
    assert ans_rows[0].awarded_primary_score == 0
    assert (
        client.get(f"/api/v1/attempts/{attempt_id}", headers=tok_headers).status_code
        == 400
    )

    # Pydantic input bounds mirror Spec 10.
    assert (
        client.post(
            f"/api/v1/attempts/{attempt_id}/draft",
            headers=tok_headers,
            json={"answers": {str(i): "1" for i in range(61)}},
        ).status_code
        == 422
    )
    assert (
        client.post(
            f"/api/v1/attempts/{attempt_id}/draft",
            headers=tok_headers,
            json={"answers": {"1": "x" * 121}},
        ).status_code
        == 422
    )

    sub = client.post(
        f"/api/v1/attempts/{attempt_id}/submit-part1",
        headers=tok_headers,
        json={"answers": {str(p1["id"]): "первоначальный_ответ"}},
    )
    assert sub.status_code == 200
    assert sub.json()["status"] == "awaiting_self_check"

    self_draft = client.post(
        f"/api/v1/attempts/{attempt_id}/draft",
        headers=tok_headers,
        json={
            "answers": {str(p1["id"]): p1["short_answer"]},
            "self_scores": {str(p2["id"]): 99},
        },
    )
    assert self_draft.status_code == 200
    assert self_draft.json()["status"] == "awaiting_self_check"

    sc_session = client.get(f"/api/v1/attempts/{attempt_id}/session", headers=tok_headers).json()
    assert sc_session["status"] == "awaiting_self_check"
    assert sc_session["answers"][str(p1["id"])] == "первоначальный_ответ"
    assert len(sc_session["part2_tasks"]) == 1
    assert sc_session["part2_tasks"][0]["task_id"] == p2["id"]
    assert sc_session["self_scores"][str(p2["id"])] == p2["max_primary_score"]

    fin = client.post(
        f"/api/v1/attempts/{attempt_id}/finalize",
        headers=tok_headers,
        json={"self_scores": {str(p2["id"]): 1}},
    )
    assert fin.status_code == 200
    assert client.post(
        f"/api/v1/attempts/{attempt_id}/draft",
        headers=tok_headers,
        json={"self_scores": {str(p2["id"]): 0}},
    ).status_code == 409

    completed_session = client.get(
        f"/api/v1/attempts/{attempt_id}/session", headers=tok_headers
    )
    assert completed_session.status_code == 200
    cs_data = completed_session.json()
    assert cs_data["status"] == "completed"
    assert cs_data["result"]["attempt_id"] == attempt_id
    assert cs_data["part2_tasks"] == []


def test_ac11_4_owner_cross_device_session_and_draft_privacy(client: TestClient, db_session: Session) -> None:
    author_headers = _register(client, "author11@example.com", "teacher_author11")
    tasks = _preview_tasks(client, "math_prof", {"1": 1, "13": 1})
    p1 = next(t for t in tasks if t["part"] == 1)
    p2 = next(t for t in tasks if t["part"] == 2)
    var = _create_variant(
        client,
        subject_slug="math_prof",
        tasks=tasks,
        title="Классный пробник с самопроверкой",
        is_full_kim=False,
        headers=author_headers,
    )
    code = var["share_code"]

    owner_headers = _register(client, "owner11@example.com", "owner_student11")
    started = _start(client, code, headers=owner_headers)
    attempt_id = started["attempt_id"]
    token = started["attempt_token"]
    token_headers = {"X-Attempt-Token": token}

    saved = client.post(
        f"/api/v1/attempts/{attempt_id}/draft",
        headers=token_headers,
        json={"answers": {str(p1["id"]): str(p1["short_answer"])}},
    )
    assert saved.status_code == 200
    solves_count = db_session.scalar(
        select(func.count()).select_from(TaskSolve)
    )
    assert solves_count == 0

    other_headers = _register(client, "other11@example.com", "other_student11")
    assert (
        client.post(
            f"/api/v1/attempts/{attempt_id}/draft",
            headers=other_headers,
            json={"answers": {str(p1["id"]): "0"}},
        ).status_code
        == 403
    )
    assert (
        client.get(f"/api/v1/attempts/{attempt_id}/session", headers=other_headers).status_code
        == 403
    )

    # Variant author cannot inspect an in-progress draft without its token.
    assert (
        client.get(f"/api/v1/attempts/{attempt_id}/session", headers=author_headers).status_code
        == 403
    )
    assert (
        client.post(
            f"/api/v1/attempts/{attempt_id}/draft",
            headers=author_headers,
            json={"answers": {str(p1["id"]): "0"}},
        ).status_code
        == 403
    )
    assert (
        client.get(f"/api/v1/attempts/{attempt_id}", headers=author_headers).status_code
        == 400
    )

    # Authenticated owner on another device (JWT only, no X-Attempt-Token) recovers session + token.
    cross_device = client.get(
        f"/api/v1/attempts/{attempt_id}/session", headers=owner_headers
    )
    assert cross_device.status_code == 200
    recovered_token = cross_device.json()["attempt_token"]
    assert recovered_token == token
    assert cross_device.json()["answers"][str(p1["id"])] == str(p1["short_answer"])

    # Spec 10 submit-part1 still requires X-Attempt-Token (JWT alone -> 403).
    assert (
        client.post(
            f"/api/v1/attempts/{attempt_id}/submit-part1",
            headers=owner_headers,
            json={"answers": {str(p1["id"]): str(p1["short_answer"])}},
        ).status_code
        == 403
    )

    submit_headers = {"X-Attempt-Token": recovered_token}
    sub = client.post(
        f"/api/v1/attempts/{attempt_id}/submit-part1",
        headers=submit_headers,
        json={"answers": {str(p1["id"]): str(p1["short_answer"])}},
    )
    assert sub.status_code == 200
    fin = client.post(
        f"/api/v1/attempts/{attempt_id}/finalize",
        headers=submit_headers,
        json={"self_scores": {str(p2["id"]): p2["max_primary_score"]}},
    )
    assert fin.status_code == 200

    # Once completed, author can open the protocol via Spec 10 rules.
    author_review = client.get(f"/api/v1/attempts/{attempt_id}", headers=author_headers)
    assert author_review.status_code == 200


def test_ac11_5_class_analytics_author_admin_only(client: TestClient) -> None:
    author_headers = _register(client, "teacher_ca@example.com", "teacher_ca11")
    tasks = _preview_tasks(client, "math_prof", {"1": 1, "2": 1, "3": 1})
    assert len(tasks) == 3 and all(t["part"] == 1 for t in tasks)
    t1, t2, t3 = tasks
    var = _create_variant(
        client,
        subject_slug="math_prof",
        tasks=tasks,
        title="Диагностика класса",
        headers=author_headers,
    )
    code = var["share_code"]

    author_sheet = client.get(f"/api/v1/variants/{code}", headers=author_headers).json()
    assert author_sheet["class_analytics"] is not None
    assert author_sheet["class_analytics"]["completed_count"] == 0
    assert author_sheet["class_analytics"]["hardest_tasks"] == []

    for mode in ("full", "t3_only"):
        client.cookies.clear()
        st = client.post(
            f"/api/v1/variants/{code}/attempts", json={"guest_name": f"Гость {mode}"}
        ).json()
        answers = {}
        for t in tasks:
            is_right = mode == "full" or t["id"] == t3["id"]
            answers[str(t["id"])] = str(t["short_answer"]) if is_right else "__wrong__"
        sub = client.post(
            f"/api/v1/attempts/{st['attempt_id']}/submit-part1",
            headers={"X-Attempt-Token": st["attempt_token"]},
            json={"answers": answers},
        )
        assert sub.status_code == 200 and sub.json()["status"] == "completed"

    expected_max = sum(t["max_primary_score"] for t in tasks)
    expected_last_primary = t3["max_primary_score"]

    author_sheet = client.get(f"/api/v1/variants/{code}", headers=author_headers).json()
    ca = author_sheet["class_analytics"]
    assert ca is not None
    assert ca["completed_count"] == 2
    expected_avg_pct = round(
        (100.0 + (expected_last_primary / expected_max * 100.0)) / 2.0, 1
    )
    assert ca["avg_primary_pct"] == expected_avg_pct
    assert ca["avg_test_score"] is None

    hardest = ca["hardest_tasks"]
    assert len(hardest) == 3
    by_tid = {row["task_id"]: row for row in hardest}
    for wrong_task in (t1, t2):
        row = by_tid[wrong_task["id"]]
        assert row["avg_score_pct"] == 50.0
        assert row["max_score_rate_pct"] == 50.0
        assert row["kim_number"] == wrong_task["kim_number"]
    assert by_tid[t3["id"]]["avg_score_pct"] == 100.0
    assert by_tid[t3["id"]]["max_score_rate_pct"] == 100.0
    assert hardest[-1]["task_id"] == t3["id"]
    assert hardest[0]["avg_score_pct"] <= hardest[1]["avg_score_pct"] <= hardest[2]["avg_score_pct"]

    admin_login = client.post(
        "/api/v1/auth/login",
        json={"login": "admin@example.com", "password": "admin123"},
    )
    admin_headers = {"Authorization": f"Bearer {admin_login.json()['access_token']}"}
    admin_sheet = client.get(f"/api/v1/variants/{code}", headers=admin_headers).json()
    assert admin_sheet["class_analytics"] is not None

    student_headers = _register(client, "peer_ca@example.com", "peer_student_ca")
    peer_sheet = client.get(f"/api/v1/variants/{code}", headers=student_headers).json()
    assert peer_sheet["class_analytics"] is None

    client.cookies.clear()
    guest_sheet = client.get(f"/api/v1/variants/{code}").json()
    assert guest_sheet["class_analytics"] is None
    for t in guest_sheet["tasks"]:
        assert "short_answer" not in t
        assert "solution_text" not in t
        assert "grading_criteria" not in t
