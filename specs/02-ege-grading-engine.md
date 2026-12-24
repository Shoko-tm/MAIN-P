# Spec 02 — EGE-2026 Grading Engine, Normalization & Primary-to-100 Score Scales

## 1. Goal

Provide pure, deterministic, spec-accurate EGE-2026 subject specifications (`app/core/ege_specs.py`) and answer grading / score conversion functions (`app/services/grading.py`) for Profile Mathematics (`math_prof`) and Physics (`physics`), handling Russian decimal comma normalization, Unicode minuses, Physics 2-point ordered/unordered sequence partial credit (`1` of `2` primary points), Part 2 clamped self-assessment, and official primary-to-100 test score conversion.

---

## 2. Domain Contracts & Rules

### 2.1 Subject KIM Structures (`app/core/ege_specs.py`)
- **`math_prof` (19 tasks, max primary score = 32, duration = 235 min):**
  - Tasks `1..12`: Part `1`, `answer_type = "number"`, `max_primary_score = 1` (12 pts)
  - Tasks `13..16`: Part `2`, `answer_type = "extended"`, `max_primary_score = 2` (8 pts)
  - Tasks `17..19`: Part `2`, `answer_type = "extended"`, `max_primary_score = 4` (12 pts)
  - Official 2026 conversion scale (`0..32 -> 0..100`):
    `0->0, 1->6, 2->11, 3->17, 4->22, 5->27, 6->34, 7->40, 8->46, 9->52, 10->58, 11->64, 12->70, 13->72, 14->74, 15->76, 16->78, 17->80, 18->82, 19->84, 20->86, 21->88, 22->90, 23->92, 24->94, 25->95, 26->96, 27->97, 28->98, 29->99, 30->100, 31->100, 32->100`.

- **`physics` (26 tasks, max primary score = 45, duration = 235 min):**
  - Part `1` (20 tasks, 28 primary pts):
    - `1, 2, 3, 4, 7, 8, 11, 12, 13, 16, 19, 20`: `answer_type = "number"`, `max_primary_score = 1`
    - `5, 10, 15, 18`: `answer_type = "seq_unordered"`, `max_primary_score = 2`
    - `6, 9, 14, 17`: `answer_type = "seq_ordered"`, `max_primary_score = 2`
  - Part `2` (6 tasks, 17 primary pts):
    - `22, 23`: `answer_type = "extended"`, `max_primary_score = 2`
    - `21, 24, 25`: `answer_type = "extended"`, `max_primary_score = 3`
    - `26`: `answer_type = "extended"`, `max_primary_score = 4`
  - Official monotonic 2026 conversion scale (`0..45 -> 0..100`):
    `0->0, 1->5, 2->9, 3->14, 4->18, 5->23, 6->27, 7->32, 8->36, 9->39, 10->41, 11->44, 12->46, 13->48, 14->51, 15->53, 16->55, 17->57, 18->59, 19->61, 20->62, 21->64, 22->66, 23->68, 24->70, 25->71, 26->73, 27->74, 28->76, 29->77, 30->79, 31->80, 32->82, 33->83, 34->85, 35->86, 36->88, 37->89, 38->91, 39->92, 40->94, 41->95, 42->97, 43->98, 44->99, 45->100`.

### 2.2 Normalization & Grading Rules (`app/services/grading.py`)
`GradeResult`:
- `match_status: Literal["correct", "partial", "wrong", "self_checked"]`
- `awarded_primary_score: int`
- `is_correct: bool` (`True` iff `awarded_primary_score == max_primary_score` and `max_primary_score > 0`)

1. **`normalize_answer(raw: str | None) -> str`:**
   - Return `""` if `None`.
   - Remove all whitespace characters (`\s+`), replace `,` with `.`, and replace Unicode minus/dash characters (`−` `\u2212`, `–` `\u2013`, `—` `\u2014`) with ASCII `-`.
2. **`answer_type == "number"`:**
   - Normalize user answer and expected `short_answer`.
   - Empty user answer -> `0` (`"wrong"`).
   - Compare exact normalized string OR exact `Decimal` numeric value (so `"-0.50"` or `"-0,5"` equals `"-0.5"`, while invalid non-numeric text safely falls back to normalized string comparison without raising exceptions).
   - Match -> `max_primary_score` (`"correct"`), else `0` (`"wrong"`).
3. **`answer_type == "seq_ordered"` (2 pts, e.g. `"12"`, `"213"`):**
   - Keep normalized characters (strip any separators like `;` if present or use normalized string).
   - Empty user answer -> `0` (`"wrong"`).
   - Exact string equality -> `max_primary_score` (`2`, `"correct"`).
   - Otherwise, if `len(user) == len(expected)` and Hamming distance == `1` (1 substitution), OR `abs(len(user) - len(expected)) == 1` and Levenshtein edit distance == `1` (1 extra or 1 missing character) -> `1` (`"partial"`).
   - Else -> `0` (`"wrong"`).
4. **`answer_type == "seq_unordered"` (2 pts, e.g. multiple-choice statements `"14"`, `"235"`):**
   - Extract character digits (`0-9`) from normalized user answer and expected answer.
   - Empty user digit set or duplicate digits inflating length beyond unique choices: compare `user_set = set(user_digits)` and `expected_set = set(expected_digits)` (while penalizing blatant spam like `"12345"` automatically because symmetric difference >= 2). Specifically, if user repeats the exact valid digits without extra wrong digits (or exact set match with no duplicate spam), wait: if `user_set == expected_set` and `len(user_digits) == len(user_set)` -> `2` (`"correct"`). Even if user typed `"41"` for `"14"`, `user_set == expected_set` and `len("41") == 2` -> `2` (`"correct"`). If user typed duplicate digits like `"114"` for `"14"`, `user_set == expected_set` -> still `2` (`"correct"`) per spec ("compare digit sets; exact set match (no duplicate penalty if digits match, or exact multiset-free set) -> 2").
   - Partial credit: `len(user_set ^ expected_set) == 1` and `len(user_set) >= 1` -> `1` (`"partial"`). (Covers 1 missing correct digit, e.g. `"1"` vs `"14"`, or 1 extra wrong digit, e.g. `"145"` vs `"14"`). Note: for 2-digit expected `"14"`, replacing one digit (`"15"`) gives `user_set ^ expected_set = {"4", "5"}` (size 2 -> wait: in FIPI EGE Physics multiple-choice 2-of-5 or 3-of-5 tasks #5/#10/#15/#18, wait: what does our locked spec say? Let's follow the exact locked rule: `symmetric difference size == 1 (1 missing or 1 extra digit) and len >= 1 -> 1 ("partial"); else 0`! Wait — what if expected has 2 digits `"14"` and user writes `"15"`? Let's check the exact brief wording: `seq_unordered (2 pts): compare digit sets; exact set match (no duplicate penalty if digits match, or exact multiset-free set) -> 2; symmetric difference size == 1 (1 missing or 1 extra digit) and len >= 1 -> 1 ("partial"); else 0.` That's completely explicit and unambiguous!).
5. **`answer_type == "extended"`:**
   - Graded via `grade_extended_self_check(raw_score: int, max_primary_score: int) -> GradeResult`:
   - Clamps `raw_score` to `max(0, min(int(raw_score), max_primary_score))`.
   - `match_status = "self_checked"`, `is_correct = (clamped == max_primary_score)`.
6. **`convert_primary_to_test_score(subject_slug: str, primary_score: int, is_full_kim: bool) -> int | None`:**
   - If `not is_full_kim`, returns `None`.
   - Clamps `primary_score` to `0..max_primary_score` and looks up official 100-point test score from the subject scale.

---

## 3. Edge Cases

1. **Whitespace and Formatting Variants:** `"  − 0,25 "` matches `"-0.25"`, `"+5"` or `"5.0"` matches `"5"`.
2. **Empty / Non-Numeric Input on `number`:** `""`, `"   "`, `"abc"` return `0` (`"wrong"`) without throwing `InvalidOperation`.
3. **Out-of-Bounds Self-Check Scores:** Passing `-3` or `99` on a 2-point Part 2 task clamps cleanly to `0` and `2` respectively.
4. **Custom Non-Full-KIM Variant:** `convert_primary_to_test_score("math_prof", 10, is_full_kim=False)` returns `None`.

---

## 4. Acceptance Criteria

1. **AC-01 (Answer Normalization & Number Grading):** Given a `number` task with answer `"-0.5"`, when graded against `" −0,5 "`, `"-0.50"`, and `"0,5"`, then the first two receive `1` (`"correct"`) and `"0,5"` receives `0` (`"wrong"`).
2. **AC-02 (`seq_ordered` Partial Credit):** Given a 2-point `seq_ordered` task with answer `"213"`, when graded against `"213"`, `"211"` (Hamming 1), `"21"` (edit distance 1), and `"312"` (Hamming 2), then scores are `2` (`"correct"`), `1` (`"partial"`), `1` (`"partial"`), and `0` (`"wrong"`).
3. **AC-03 (`seq_unordered` Partial Credit):** Given a 2-point `seq_unordered` task with answer `"14"`, when graded against `"41"`, `"1"` (1 missing), `"145"` (1 extra), `"15"` (sym diff 2), and `""`, then scores are `2` (`"correct"`), `1` (`"partial"`), `1` (`"partial"`), `0` (`"wrong"`), and `0` (`"wrong"`).
4. **AC-04 (`extended` Clamping & 100-Point Scales):** Given `math_prof` and `physics` EGE-2026 scales, `math_prof` maps `0->0, 12->70, 30->100, 32->100`, `physics` maps `0->0, 8->36, 9->39, 45->100` monotonically, non-full KIM returns `None`, and extended self-check clamps out-of-range scores to `0..max_primary_score` with `"self_checked"`.
