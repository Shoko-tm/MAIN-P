from __future__ import annotations

import re
from dataclasses import dataclass
from decimal import Decimal, InvalidOperation
from typing import Literal

from app.core.ege_specs import SUBJECT_SPECS

MatchStatus = Literal["correct", "partial", "wrong", "self_checked"]

_WHITESPACE_RE = re.compile(r"\s+")
_UNICODE_MINUSES = ("\u2212", "\u2013", "\u2014", "−", "–", "—")


@dataclass(frozen=True)
class GradeResult:
    match_status: MatchStatus
    awarded_primary_score: int
    is_correct: bool


def normalize_answer(raw: str | None) -> str:
    if raw is None:
        return ""
    cleaned = _WHITESPACE_RE.sub("", raw)
    cleaned = cleaned.replace(",", ".")
    for ch in _UNICODE_MINUSES:
        cleaned = cleaned.replace(ch, "-")
    return cleaned


def _edit_distance(a: str, b: str) -> int:
    if a == b:
        return 0
    la, lb = len(a), len(b)
    dp = list(range(lb + 1))
    for i in range(1, la + 1):
        prev = dp[0]
        dp[0] = i
        for j in range(1, lb + 1):
            temp = dp[j]
            cost = 0 if a[i - 1] == b[j - 1] else 1
            dp[j] = min(
                dp[j] + 1,      # deletion
                dp[j - 1] + 1,  # insertion
                prev + cost,    # substitution
            )
            prev = temp
    return dp[lb]


def _hamming_distance(a: str, b: str) -> int:
    return sum(1 for ca, cb in zip(a, b, strict=True) if ca != cb)


def grade_part1_answer(
    answer_type: str,
    user_answer: str | None,
    expected_answer: str | None,
    max_primary_score: int,
) -> GradeResult:
    norm_user = normalize_answer(user_answer)
    norm_exp = normalize_answer(expected_answer)

    if not norm_user or not norm_exp:
        return GradeResult("wrong", 0, False)

    if answer_type == "number":
        if norm_user == norm_exp:
            return GradeResult("correct", max_primary_score, True)
        try:
            if Decimal(norm_user) == Decimal(norm_exp):
                return GradeResult("correct", max_primary_score, True)
        except InvalidOperation:
            pass
        return GradeResult("wrong", 0, False)

    if answer_type == "seq_ordered":
        seq_user = norm_user.replace(";", "").replace(".", "")
        seq_exp = norm_exp.replace(";", "").replace(".", "")
        if not seq_user or not seq_exp:
            return GradeResult("wrong", 0, False)
        if seq_user == seq_exp:
            return GradeResult("correct", max_primary_score, True)
        if max_primary_score >= 2:
            if len(seq_user) == len(seq_exp) and _hamming_distance(seq_user, seq_exp) == 1:
                return GradeResult("partial", 1, False)
            if abs(len(seq_user) - len(seq_exp)) == 1 and _edit_distance(seq_user, seq_exp) == 1:
                return GradeResult("partial", 1, False)
        return GradeResult("wrong", 0, False)

    if answer_type == "seq_unordered":
        digits_user = [c for c in norm_user if c.isdigit()]
        digits_exp = [c for c in norm_exp if c.isdigit()]
        if not digits_user or not digits_exp:
            return GradeResult("wrong", 0, False)
        set_user = set(digits_user)
        set_exp = set(digits_exp)
        if set_user == set_exp:
            return GradeResult("correct", max_primary_score, True)
        if max_primary_score >= 2 and len(set_user) >= 1 and len(set_user ^ set_exp) == 1:
            return GradeResult("partial", 1, False)
        return GradeResult("wrong", 0, False)

    # Fallback if called on extended task
    if norm_user == norm_exp:
        return GradeResult("correct", max_primary_score, True)
    return GradeResult("wrong", 0, False)


def grade_extended_self_check(raw_score: int, max_primary_score: int) -> GradeResult:
    clamped = max(0, min(int(raw_score), max_primary_score))
    return GradeResult(
        match_status="self_checked",
        awarded_primary_score=clamped,
        is_correct=(clamped == max_primary_score and max_primary_score > 0),
    )


def convert_primary_to_test_score(
    subject_slug: str,
    primary_score: int,
    is_full_kim: bool,
) -> int | None:
    if not is_full_kim:
        return None
    spec = SUBJECT_SPECS.get(subject_slug)
    if spec is None:
        return None
    clamped = max(0, min(int(primary_score), spec.max_primary_score))
    return spec.score_scale.get(clamped, 0)
