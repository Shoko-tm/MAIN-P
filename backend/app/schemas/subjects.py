from __future__ import annotations

from typing import Literal

from pydantic import BaseModel


class KimStructureItem(BaseModel):
    kim_number: int
    part: int
    answer_type: str
    max_primary_score: int


class SubjectOut(BaseModel):
    id: int
    slug: str
    title: str
    total_kim_tasks: int
    max_primary_score: int
    default_duration_min: int
    scale_type: Literal["test_100", "grade_5"] = "test_100"
    kim_structure: list[KimStructureItem]
    score_scale: dict[str, int]


class TopicTreeNode(BaseModel):
    id: int
    kes_code: str
    title: str
    parent_id: int | None
    children: list[TopicTreeNode]


TopicTreeNode.model_rebuild()
