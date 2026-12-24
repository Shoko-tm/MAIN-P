from __future__ import annotations

import pytest


def test_ac01_normalization_and_number_grading() -> None:
    from app.services.grading import grade_part1_answer, normalize_answer

    assert normalize_answer("  − 0,5 ") == "-0.5"
    assert normalize_answer("–12,25") == "-12.25"
    assert normalize_answer(None) == ""

    res_exact = grade_part1_answer(
        answer_type="number",
        user_answer=" −0,5 ",
        expected_answer="-0.5",
        max_primary_score=1,
    )
    assert res_exact.awarded_primary_score == 1
    assert res_exact.match_status == "correct"
    assert res_exact.is_correct is True

    res_trailing_zero = grade_part1_answer(
        answer_type="number",
        user_answer="-0,50",
        expected_answer="-0.5",
        max_primary_score=1,
    )
    assert res_trailing_zero.awarded_primary_score == 1
    assert res_trailing_zero.match_status == "correct"

    res_wrong = grade_part1_answer(
        answer_type="number",
        user_answer="0,5",
        expected_answer="-0.5",
        max_primary_score=1,
    )
    assert res_wrong.awarded_primary_score == 0
    assert res_wrong.match_status == "wrong"
    assert res_wrong.is_correct is False

    res_empty = grade_part1_answer(
        answer_type="number",
        user_answer="   ",
        expected_answer="5",
        max_primary_score=1,
    )
    assert res_empty.awarded_primary_score == 0
    assert res_empty.match_status == "wrong"

    res_garbage = grade_part1_answer(
        answer_type="number",
        user_answer="не знаю",
        expected_answer="5",
        max_primary_score=1,
    )
    assert res_garbage.awarded_primary_score == 0
    assert res_garbage.match_status == "wrong"


def test_ac02_seq_ordered_partial_credit() -> None:
    from app.services.grading import grade_part1_answer

    # Exact match -> 2
    r_full = grade_part1_answer("seq_ordered", "2 1 3", "213", 2)
    assert r_full.awarded_primary_score == 2
    assert r_full.match_status == "correct"
    assert r_full.is_correct is True

    # Hamming distance 1 (same length, 1 wrong digit) -> 1 partial
    r_hamming1 = grade_part1_answer("seq_ordered", "211", "213", 2)
    assert r_hamming1.awarded_primary_score == 1
    assert r_hamming1.match_status == "partial"
    assert r_hamming1.is_correct is False

    # Edit distance 1 (1 missing digit) -> 1 partial
    r_missing1 = grade_part1_answer("seq_ordered", "21", "213", 2)
    assert r_missing1.awarded_primary_score == 1
    assert r_missing1.match_status == "partial"

    # Edit distance 1 (1 extra digit) -> 1 partial
    r_extra1 = grade_part1_answer("seq_ordered", "2134", "213", 2)
    assert r_extra1.awarded_primary_score == 1
    assert r_extra1.match_status == "partial"

    # Hamming >= 2 (swapped digits) -> 0 wrong
    r_swapped = grade_part1_answer("seq_ordered", "312", "213", 2)
    assert r_swapped.awarded_primary_score == 0
    assert r_swapped.match_status == "wrong"


def test_ac03_seq_unordered_partial_credit() -> None:
    from app.services.grading import grade_part1_answer

    # Any order -> 2
    r_reordered = grade_part1_answer("seq_unordered", "41", "14", 2)
    assert r_reordered.awarded_primary_score == 2
    assert r_reordered.match_status == "correct"
    assert r_reordered.is_correct is True

    # 1 missing digit -> 1 partial
    r_missing = grade_part1_answer("seq_unordered", "1", "14", 2)
    assert r_missing.awarded_primary_score == 1
    assert r_missing.match_status == "partial"
    assert r_missing.is_correct is False

    # 1 extra digit -> 1 partial
    r_extra = grade_part1_answer("seq_unordered", "145", "14", 2)
    assert r_extra.awarded_primary_score == 1
    assert r_extra.match_status == "partial"

    # 1 missing + 1 extra (sym diff == 2) -> 0 wrong
    r_sym2 = grade_part1_answer("seq_unordered", "15", "14", 2)
    assert r_sym2.awarded_primary_score == 0
    assert r_sym2.match_status == "wrong"

    # Empty -> 0 wrong
    r_empty = grade_part1_answer("seq_unordered", "", "14", 2)
    assert r_empty.awarded_primary_score == 0
    assert r_empty.match_status == "wrong"


@pytest.mark.parametrize(
    ("primary", "expected_100"),
    [
        (0, 0),
        (1, 6),
        (6, 34),
        (11, 64),
        (12, 70),
        (13, 72),
        (24, 94),
        (29, 99),
        (30, 100),
        (31, 100),
        (32, 100),
    ],
)
def test_ac04_math_prof_2026_scale(primary: int, expected_100: int) -> None:
    from app.services.grading import convert_primary_to_test_score

    assert convert_primary_to_test_score("math_prof", primary, is_full_kim=True) == expected_100


def test_ac04_physics_scale_and_extended_clamping() -> None:
    from app.core.ege_specs import SUBJECT_SPECS
    from app.services.grading import (
        convert_primary_to_test_score,
        grade_extended_self_check,
    )

    phys = SUBJECT_SPECS["physics"]
    assert phys.total_kim_tasks == 26
    assert phys.max_primary_score == 45
    assert sum(item.max_primary_score for item in phys.kim_structure) == 45

    math = SUBJECT_SPECS["math_prof"]
    assert math.total_kim_tasks == 19
    assert math.max_primary_score == 32
    assert sum(item.max_primary_score for item in math.kim_structure) == 32

    assert convert_primary_to_test_score("physics", 0, is_full_kim=True) == 0
    assert convert_primary_to_test_score("physics", 8, is_full_kim=True) == 36
    assert convert_primary_to_test_score("physics", 9, is_full_kim=True) == 39
    assert convert_primary_to_test_score("physics", 45, is_full_kim=True) == 100
    assert convert_primary_to_test_score("physics", 20, is_full_kim=False) is None

    # Monotonicity check for physics scale 0..45
    scores = [
        convert_primary_to_test_score("physics", p, is_full_kim=True)
        for p in range(46)
    ]
    assert all(s is not None for s in scores)
    for i in range(45):
        assert scores[i] <= scores[i + 1]  # type: ignore[operator]

    # Extended clamping
    low = grade_extended_self_check(-5, max_primary_score=2)
    assert low.awarded_primary_score == 0
    assert low.match_status == "self_checked"
    assert low.is_correct is False

    high = grade_extended_self_check(10, max_primary_score=4)
    assert high.awarded_primary_score == 4
    assert high.match_status == "self_checked"
    assert high.is_correct is True
