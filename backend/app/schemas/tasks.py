from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

from app.schemas.common import UtcDatetime

AnswerTypeLiteral = Literal[
    "number",
    "seq_ordered",
    "seq_unordered",
    "text",
    "multi_number",
    "extended",
]


class GradingCriterionItem(BaseModel):
    score: int
    description: str


class TaskAttachmentItem(BaseModel):
    name: str
    url: str
    size_bytes: int | None = None


class TopicBriefOut(BaseModel):
    id: int
    kes_code: str
    title: str


class TaskBankItem(BaseModel):
    id: int
    fipi_id: str
    subject_slug: str
    topic: TopicBriefOut | None
    kim_number: int
    part: int
    answer_type: str
    max_primary_score: int
    difficulty: str
    condition_text: str
    images: list[str]
    attachments: list[TaskAttachmentItem] = Field(default_factory=list)
    short_answer: str | None
    answer_unit: str | None = None
    solution_text: str | None
    grading_criteria: list[GradingCriterionItem]
    user_solve_status: Literal["unsolved", "solved", "wrong"] = "unsolved"


class TaskListResponse(BaseModel):
    items: list[TaskBankItem]
    total: int
    page: int
    page_size: int


class TaskCheckRequest(BaseModel):
    answer: str = Field(default="", max_length=120)


class TaskCheckResponse(BaseModel):
    is_correct: bool
    match_status: str
    awarded_primary_score: int
    max_primary_score: int
    correct_answer: str | None
    solution_text: str | None


class AdminTaskItem(TaskBankItem):
    status: str
    created_at: UtcDatetime


class AdminTaskListResponse(BaseModel):
    items: list[AdminTaskItem]
    total: int
    page: int
    page_size: int


class AdminTaskCreateRequest(BaseModel):
    fipi_id: str = Field(min_length=1, max_length=64)
    subject_slug: str
    topic_id: int | None = None
    kim_number: int = Field(ge=1, le=35)
    part: Literal[1, 2] | None = None
    answer_type: AnswerTypeLiteral | None = None
    max_primary_score: int | None = Field(default=None, ge=1, le=25)
    difficulty: Literal["basic", "medium", "high"] = "basic"
    condition_text: str = Field(min_length=1)
    images: list[str] = Field(default_factory=list)
    attachments: list[TaskAttachmentItem] = Field(default_factory=list)
    short_answer: str | None = None
    answer_unit: str | None = Field(default=None, max_length=32)
    solution_text: str | None = None
    grading_criteria: list[GradingCriterionItem] = Field(default_factory=list)
    status: Literal["draft", "verified"] = "draft"


class AdminTaskUpdateRequest(BaseModel):
    topic_id: int | None = None
    kim_number: int | None = Field(default=None, ge=1, le=35)
    part: Literal[1, 2] | None = None
    answer_type: AnswerTypeLiteral | None = None
    max_primary_score: int | None = Field(default=None, ge=1, le=25)
    difficulty: Literal["basic", "medium", "high"] | None = None
    condition_text: str | None = None
    images: list[str] | None = None
    attachments: list[TaskAttachmentItem] | None = None
    short_answer: str | None = None
    answer_unit: str | None = Field(default=None, max_length=32)
    solution_text: str | None = None
    grading_criteria: list[GradingCriterionItem] | None = None
    status: Literal["draft", "verified"] | None = None


class KimMasteryItem(BaseModel):
    kim_number: int
    part: int
    attempted: int
    correct: int
    accuracy_pct: float


class RecentAttemptItem(BaseModel):
    attempt_id: int
    variant_share_code: str
    variant_title: str
    subject_slug: str
    status: str
    primary_score: int
    max_primary_score: int
    test_score_100: int | None
    started_at: UtcDatetime
    finished_at: UtcDatetime | None


class MyVariantSummaryItem(BaseModel):
    id: int
    share_code: str
    subject_slug: str
    title: str
    is_full_kim: bool
    task_count: int
    submissions_count: int
    created_at: UtcDatetime


class ExamSummaryOut(BaseModel):
    completed_attempts: int
    unfinished_attempts: int
    full_kim_completed: int
    avg_test_score: float | None
    best_test_score: int | None
    last_test_score: int | None
    test_score_delta: int | None
    avg_primary_pct: float | None
    avg_duration_min: float | None


class ScoreHistoryPointOut(BaseModel):
    attempt_id: int
    variant_share_code: str
    variant_title: str
    is_full_kim: bool
    primary_score: int
    max_primary_score: int
    test_score_100: int | None
    finished_at: UtcDatetime | None
    duration_min: float | None


class TopicMasteryItemOut(BaseModel):
    topic_id: int
    kes_code: str
    title: str
    attempted: int
    correct: int
    accuracy_pct: float


class UserStatsResponse(BaseModel):
    subject_slug: str
    total_solved: int
    total_correct: int
    accuracy_pct: float
    by_kim: list[KimMasteryItem]
    recent_attempts: list[RecentAttemptItem]
    my_variants: list[MyVariantSummaryItem]
    exam_summary: ExamSummaryOut
    score_history: list[ScoreHistoryPointOut] = Field(default_factory=list)
    by_topic: list[TopicMasteryItemOut] = Field(default_factory=list)
