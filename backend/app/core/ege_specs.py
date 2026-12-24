from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

AnswerType = Literal["number", "seq_ordered", "seq_unordered", "extended"]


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


SUBJECT_SPECS: dict[str, SubjectSpec] = {
    "math_prof": SubjectSpec(
        slug="math_prof",
        title="Профильная математика",
        total_kim_tasks=19,
        max_primary_score=32,
        default_duration_min=235,
        kim_structure=_build_math_structure(),
        score_scale=MATH_PROF_SCALE_2026,
    ),
    "physics": SubjectSpec(
        slug="physics",
        title="Физика",
        total_kim_tasks=26,
        max_primary_score=45,
        default_duration_min=235,
        kim_structure=_build_physics_structure(),
        score_scale=PHYSICS_SCALE_2026,
    ),
}
