from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

AnswerType = Literal[
    "number",
    "seq_ordered",
    "seq_unordered",
    "text",
    "multi_number",
    "extended",
]
ScaleType = Literal["test_100", "grade_5"]


@dataclass(frozen=True)
class KimSlotSpec:
    kim_number: int
    part: Literal[1, 2]
    answer_type: AnswerType
    max_primary_score: int

    def to_dict(self) -> dict[str, int | str]:
        return {
            "kim_number": self.kim_number,
            "part": self.part,
            "answer_type": self.answer_type,
            "max_primary_score": self.max_primary_score,
        }


@dataclass(frozen=True)
class SubjectSpec:
    slug: str
    title: str
    total_kim_tasks: int
    max_primary_score: int
    default_duration_min: int
    kim_structure: tuple[KimSlotSpec, ...]
    score_scale: dict[int, int]
    scale_type: ScaleType = "test_100"
    fipi_project_id: str | None = None
    labeler_kim_guide: str = ""

    def slot_by_kim(self, kim_number: int) -> KimSlotSpec | None:
        for slot in self.kim_structure:
            if slot.kim_number == kim_number:
                return slot
        return None


MATH_PROF_SCALE_2026: dict[int, int] = {
    0: 0,
    1: 6,
    2: 11,
    3: 17,
    4: 22,
    5: 27,
    6: 34,
    7: 40,
    8: 46,
    9: 52,
    10: 58,
    11: 64,
    12: 70,
    13: 72,
    14: 74,
    15: 76,
    16: 78,
    17: 80,
    18: 82,
    19: 84,
    20: 86,
    21: 88,
    22: 90,
    23: 92,
    24: 94,
    25: 95,
    26: 96,
    27: 97,
    28: 98,
    29: 99,
    30: 100,
    31: 100,
    32: 100,
}

PHYSICS_SCALE_2026: dict[int, int] = {
    0: 0,
    1: 5,
    2: 9,
    3: 14,
    4: 18,
    5: 23,
    6: 27,
    7: 32,
    8: 36,
    9: 39,
    10: 41,
    11: 44,
    12: 46,
    13: 48,
    14: 51,
    15: 53,
    16: 55,
    17: 57,
    18: 59,
    19: 61,
    20: 62,
    21: 64,
    22: 66,
    23: 68,
    24: 70,
    25: 71,
    26: 73,
    27: 74,
    28: 76,
    29: 77,
    30: 79,
    31: 80,
    32: 82,
    33: 83,
    34: 85,
    35: 86,
    36: 88,
    37: 89,
    38: 91,
    39: 92,
    40: 94,
    41: 95,
    42: 97,
    43: 98,
    44: 99,
    45: 100,
}

MATH_BASE_SCALE_2026: dict[int, int] = {
    **{p: 2 for p in range(0, 7)},
    **{p: 3 for p in range(7, 12)},
    **{p: 4 for p in range(12, 17)},
    **{p: 5 for p in range(17, 22)},
}

RUSSIAN_SCALE_2026: dict[int, int] = {
    0: 0,
    1: 3,
    2: 5,
    3: 8,
    4: 10,
    5: 12,
    6: 15,
    7: 17,
    8: 20,
    9: 22,
    10: 24,
    11: 27,
    12: 29,
    13: 32,
    14: 34,
    15: 36,
    16: 37,
    17: 39,
    18: 40,
    19: 42,
    20: 43,
    21: 45,
    22: 46,
    23: 48,
    24: 49,
    25: 51,
    26: 52,
    27: 54,
    28: 55,
    29: 57,
    30: 58,
    31: 60,
    32: 61,
    33: 63,
    34: 64,
    35: 66,
    36: 67,
    37: 69,
    38: 70,
    39: 72,
    40: 73,
    41: 75,
    42: 78,
    43: 81,
    44: 83,
    45: 86,
    46: 89,
    47: 91,
    48: 94,
    49: 97,
    50: 100,
}

INFORMATICS_SCALE_2026: dict[int, int] = {
    0: 0,
    1: 7,
    2: 14,
    3: 20,
    4: 27,
    5: 34,
    6: 40,
    7: 43,
    8: 46,
    9: 48,
    10: 51,
    11: 54,
    12: 56,
    13: 59,
    14: 62,
    15: 64,
    16: 67,
    17: 70,
    18: 72,
    19: 75,
    20: 78,
    21: 80,
    22: 83,
    23: 85,
    24: 88,
    25: 90,
    26: 93,
    27: 95,
    28: 98,
    29: 100,
}


def _build_math_structure() -> tuple[KimSlotSpec, ...]:
    slots: list[KimSlotSpec] = []
    for k in range(1, 13):
        slots.append(KimSlotSpec(k, 1, "number", 1))
    for k in range(13, 17):
        slots.append(KimSlotSpec(k, 2, "extended", 2))
    for k in range(17, 20):
        slots.append(KimSlotSpec(k, 2, "extended", 4))
    return tuple(slots)


def _build_physics_structure() -> tuple[KimSlotSpec, ...]:
    number_1pt = {1, 2, 3, 4, 7, 8, 11, 12, 13, 16, 19, 20}
    seq_unordered_2pt = {5, 10, 15, 18}
    seq_ordered_2pt = {6, 9, 14, 17}
    ext_2pt = {22, 23}
    ext_3pt = {21, 24, 25}
    ext_4pt = {26}

    slots: list[KimSlotSpec] = []
    for k in range(1, 27):
        if k in number_1pt:
            slots.append(KimSlotSpec(k, 1, "number", 1))
        elif k in seq_unordered_2pt:
            slots.append(KimSlotSpec(k, 1, "seq_unordered", 2))
        elif k in seq_ordered_2pt:
            slots.append(KimSlotSpec(k, 1, "seq_ordered", 2))
        elif k in ext_2pt:
            slots.append(KimSlotSpec(k, 2, "extended", 2))
        elif k in ext_3pt:
            slots.append(KimSlotSpec(k, 2, "extended", 3))
        elif k in ext_4pt:
            slots.append(KimSlotSpec(k, 2, "extended", 4))
    return tuple(slots)


def _build_math_base_structure() -> tuple[KimSlotSpec, ...]:
    seq_ordered_1pt = {2, 7, 14, 17}
    seq_unordered_1pt = {18}
    slots: list[KimSlotSpec] = []
    for k in range(1, 22):
        if k in seq_ordered_1pt:
            slots.append(KimSlotSpec(k, 1, "seq_ordered", 1))
        elif k in seq_unordered_1pt:
            slots.append(KimSlotSpec(k, 1, "seq_unordered", 1))
        else:
            slots.append(KimSlotSpec(k, 1, "number", 1))
    return tuple(slots)


def _build_russian_structure() -> tuple[KimSlotSpec, ...]:
    text_1pt = {1, 5, 6, 7, 24, 25}
    seq_ordered_2pt = {8, 22}
    slots: list[KimSlotSpec] = []
    for k in range(1, 27):
        if k in text_1pt:
            slots.append(KimSlotSpec(k, 1, "text", 1))
        elif k in seq_ordered_2pt:
            slots.append(KimSlotSpec(k, 1, "seq_ordered", 2))
        else:
            slots.append(KimSlotSpec(k, 1, "seq_unordered", 1))
    slots.append(KimSlotSpec(27, 2, "extended", 22))
    return tuple(slots)


def _build_informatics_structure() -> tuple[KimSlotSpec, ...]:
    text_1pt = {2}
    multi_1pt = {17, 18, 20, 25}
    multi_2pt = {26, 27}
    slots: list[KimSlotSpec] = []
    for k in range(1, 28):
        if k in text_1pt:
            slots.append(KimSlotSpec(k, 1, "text", 1))
        elif k in multi_1pt:
            slots.append(KimSlotSpec(k, 1, "multi_number", 1))
        elif k in multi_2pt:
            slots.append(KimSlotSpec(k, 1, "multi_number", 2))
        else:
            slots.append(KimSlotSpec(k, 1, "number", 1))
    return tuple(slots)


SUBJECT_SPECS: dict[str, SubjectSpec] = {
    "math_prof": SubjectSpec(
        slug="math_prof",
        title="Профильная математика",
        total_kim_tasks=19,
        max_primary_score=32,
        default_duration_min=235,
        kim_structure=_build_math_structure(),
        score_scale=MATH_PROF_SCALE_2026,
        scale_type="test_100",
        fipi_project_id="AC437B34557F88EA4115D2F374B0A07B",
        labeler_kim_guide=(
            "math_prof (1..19): Часть 1 (number, 1 б.): №1 планиметрия; №2 векторы; "
            "№3 стереометрия; №4 начала теорвера; №5 сложные вероятности; №6 уравнения; "
            "№7 преобразования; №8 производная/графики; №9 прикладные; №10 текстовые; "
            "№11 графики функций; №12 экстремумы. Часть 2 (extended): №13-№16 (2 б.), №17-№19 (4 б.)."
        ),
    ),
    "physics": SubjectSpec(
        slug="physics",
        title="Физика",
        total_kim_tasks=26,
        max_primary_score=45,
        default_duration_min=235,
        kim_structure=_build_physics_structure(),
        score_scale=PHYSICS_SCALE_2026,
        scale_type="test_100",
        fipi_project_id="BA1F39653304A5B041B656915DC36B38",
        labeler_kim_guide=(
            "physics (1..26): Часть 1: №1-4,7-8,11-13,16,19-20 (number, 1 б.); "
            "№5,10,15,18 (seq_unordered, 2 б.); №6,9,14,17 (seq_ordered, 2 б.). "
            "Часть 2 (extended): №21 (3 б.), №22-23 (2 б.), №24-25 (3 б.), №26 (4 б.)."
        ),
    ),
    "math_base": SubjectSpec(
        slug="math_base",
        title="Математика (база)",
        total_kim_tasks=21,
        max_primary_score=21,
        default_duration_min=180,
        kim_structure=_build_math_base_structure(),
        score_scale=MATH_BASE_SCALE_2026,
        scale_type="grade_5",
        fipi_project_id="E040A72A1A3DABA14C90C97E0B6EE7DC",
        labeler_kim_guide=(
            "math_base (1..21): все задания — Часть 1 по 1 баллу. "
            "№1 вычисления/текстовая; №2 соответствие величин (seq_ordered); №3 графики/таблицы; "
            "№4 формулы; №5 вероятность; №6 практический выбор; №7 соответствие графиков/производной (seq_ordered); "
            "№8 анализ утверждений; №9 площадь на клетках; №10 прикладная геометрия; №11 стереометрия; "
            "№12 планиметрия; №13 объёмы/площади тел; №14 соответствие точек/неравенств (seq_ordered); "
            "№15 проценты/смеси; №16 вычисление выражений; №17 неравенства/уравнения (seq_ordered); "
            "№18 логические утверждения (seq_unordered); №19 свойства чисел; №20 текстовая задача; №21 смекалка."
        ),
    ),
    "russian": SubjectSpec(
        slug="russian",
        title="Русский язык",
        total_kim_tasks=27,
        max_primary_score=50,
        default_duration_min=210,
        kim_structure=_build_russian_structure(),
        score_scale=RUSSIAN_SCALE_2026,
        scale_type="test_100",
        fipi_project_id="AF0ED3F2557F8FFC4C06F80B6803FD26",
        labeler_kim_guide=(
            "russian (1..27): Часть 1 (1..26): №1,5,6,7,24,25 (text, 1 б. — слово/словосочетание без пробелов, "
            "допустимые синонимы через '|'); №8 синтаксические нормы (seq_ordered, 2 б., 5 цифр); "
            "№22 изобразительно-выразительные средства/соответствие (seq_ordered, 2 б., 5 цифр); "
            "№2,3,4,9-21,23,26 (seq_unordered, 1 б., последовательность цифр). "
            "Часть 2: №27 сочинение-рассуждение (extended, 22 б., критерии К1-К10)."
        ),
    ),
    "informatics": SubjectSpec(
        slug="informatics",
        title="Информатика",
        total_kim_tasks=27,
        max_primary_score=29,
        default_duration_min=235,
        kim_structure=_build_informatics_structure(),
        score_scale=INFORMATICS_SCALE_2026,
        scale_type="test_100",
        fipi_project_id="B9ACA5BBB2E19E434CD6BEC25284C67F",
        labeler_kim_guide=(
            "informatics (1..27): все задания — Часть 1 (КЕГЭ автопроверка). "
            "№2 таблицы истинности (text, 1 б., строка букв вида wxyz); "
            "№17,18,20,25 (multi_number, 1 б., два/несколько чисел через пробел); "
            "№26 сортировка/обработка файлов (multi_number, 2 б., два числа через пробел); "
            "№27 анализ данных/кластеризация (multi_number, 2 б., пары чисел через пробел); "
            "остальные №1,3-16,19,21-24 (number, 1 б.)."
        ),
    ),
}
