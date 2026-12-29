from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field, field_validator

from app.schemas.common import UtcDatetime
from app.schemas.tasks import GradingCriterionItem, TaskAttachmentItem, TaskBankItem


def _validate_answers_map(value: dict[str, str]) -> dict[str, str]:
    if len(value) > 60:
        raise ValueError("Слишком много ответов (максимум 60)")
    for key, ans in value.items():
        if len(ans) > 120:
            raise ValueError(f"Ответ для задания '{key}' превышает 120 символов")
    return value


def _validate_self_scores_map(value: dict[str, int]) -> dict[str, int]:
    if len(value) > 60:
        raise ValueError("Слишком много записей самопроверки (максимум 60)")
    return value


class GeneratePreviewRequest(BaseModel):
    subject_slug: str
    full_kim: bool | None = None
    counts_by_kim: dict[str, int] | None = None
    prefer_unsolved: bool = True
    exclude_task_ids: list[int] = Field(default_factory=list, max_length=100)

    @field_validator("counts_by_kim")
    @classmethod
    def validate_counts_by_kim(cls, value: dict[str, int] | None) -> dict[str, int] | None:
        if value is None:
            return None
        if len(value) > 35:
            raise ValueError("counts_by_kim не может содержать более 35 ключей")
        total = 0
        for key, count in value.items():
            if count < 0 or count > 10:
                raise ValueError(f"Количество для задания '{key}' должно быть от 0 до 10")
            total += count
        if total > 60:
            raise ValueError("Суммарное количество заданий не может превышать 60")
        return value


class GeneratePreviewResponse(BaseModel):
    tasks: list[TaskBankItem]
    warnings: list[str]


class SwapTaskRequest(BaseModel):
    subject_slug: str
    kim_number: int = Field(ge=1, le=35)
    exclude_task_ids: list[int] = Field(default_factory=list)
    prefer_unsolved: bool = True


class VariantCreateRequest(BaseModel):
    subject_slug: str
    title: str = Field(min_length=1, max_length=255)
    task_ids: list[int] = Field(min_length=1, max_length=60)
    is_full_kim: bool = False
    time_limit_min: int | None = 235


class VariantCreatedResponse(BaseModel):
    id: int
    share_code: str
    subject_slug: str
    title: str
    is_full_kim: bool
    time_limit_min: int | None
    task_count: int
    max_primary_score: int
    created_at: UtcDatetime


class VariantExamTaskOut(BaseModel):
    id: int
    order_index: int
    fipi_id: str
    kim_number: int
    part: int
    answer_type: str
    max_primary_score: int
    difficulty: str
    condition_text: str
    images: list[str]
    attachments: list[TaskAttachmentItem] = Field(default_factory=list)
    answer_unit: str | None = None


class VariantSubmissionSummary(BaseModel):
    attempt_id: int
    participant_name: str
    is_guest: bool
    status: str
    primary_score: int
    max_primary_score: int
    test_score_100: int | None
    finished_at: UtcDatetime | None


class VariantHardestTaskOut(BaseModel):
    task_id: int
    order_index: int
    kim_number: int
    part: int
    max_score_rate_pct: float
    avg_score_pct: float


class VariantClassAnalyticsOut(BaseModel):
    completed_count: int
    avg_primary_pct: float
    avg_test_score: float | None
    hardest_tasks: list[VariantHardestTaskOut] = Field(default_factory=list)


class VariantSheetResponse(BaseModel):
    id: int
    share_code: str
    subject_slug: str
    subject_title: str
    title: str
    author_username: str | None
    is_author: bool
    is_full_kim: bool
    time_limit_min: int | None
    max_primary_score: int
    created_at: UtcDatetime
    tasks: list[VariantExamTaskOut]
    submissions: list[VariantSubmissionSummary]
    class_analytics: VariantClassAnalyticsOut | None = None


class StartAttemptRequest(BaseModel):
    guest_name: str | None = Field(default=None, max_length=80)


class StartAttemptResponse(BaseModel):
    attempt_id: int
    attempt_token: str
    variant_share_code: str
    status: Literal["in_progress"] = "in_progress"
    started_at: UtcDatetime
    time_limit_min: int | None


class SubmitPart1Request(BaseModel):
    answers: dict[str, str] = Field(default_factory=dict)

    @field_validator("answers")
    @classmethod
    def validate_answers(cls, value: dict[str, str]) -> dict[str, str]:
        return _validate_answers_map(value)


class Part2SelfCheckTaskOut(BaseModel):
    task_id: int
    kim_number: int
    max_primary_score: int
    condition_text: str
    images: list[str]
    user_answer: str
    solution_text: str | None
    grading_criteria: list[GradingCriterionItem]


class AttemptItemResultOut(BaseModel):
    task_id: int
    order_index: int
    fipi_id: str
    kim_number: int
    part: int
    answer_type: str
    condition_text: str
    images: list[str]
    attachments: list[TaskAttachmentItem] = Field(default_factory=list)
    user_answer: str
    match_status: str
    awarded_primary_score: int
    max_primary_score: int
    correct_answer: str | None
    answer_unit: str | None = None
    solution_text: str | None
    grading_criteria: list[GradingCriterionItem]


class AttemptResult(BaseModel):
    attempt_id: int
    variant_share_code: str
    variant_title: str
    subject_slug: str
    participant_name: str
    status: str
    primary_score: int
    max_primary_score: int
    test_score_100: int | None
    started_at: UtcDatetime
    finished_at: UtcDatetime | None
    items: list[AttemptItemResultOut]


class SubmitPart1Response(BaseModel):
    attempt_id: int
    status: Literal["awaiting_self_check", "completed"]
    part2_tasks: list[Part2SelfCheckTaskOut]
    result: AttemptResult | None


class FinalizeAttemptRequest(BaseModel):
    self_scores: dict[str, int] = Field(default_factory=dict)

    @field_validator("self_scores")
    @classmethod
    def validate_self_scores(cls, value: dict[str, int]) -> dict[str, int]:
        return _validate_self_scores_map(value)


class SaveAttemptDraftRequest(BaseModel):
    answers: dict[str, str] = Field(default_factory=dict)
    self_scores: dict[str, int] = Field(default_factory=dict)

    @field_validator("answers")
    @classmethod
    def validate_answers(cls, value: dict[str, str]) -> dict[str, str]:
        return _validate_answers_map(value)

    @field_validator("self_scores")
    @classmethod
    def validate_self_scores(cls, value: dict[str, int]) -> dict[str, int]:
        return _validate_self_scores_map(value)


class SaveAttemptDraftResponse(BaseModel):
    attempt_id: int
    status: str
    saved_at: UtcDatetime


class AttemptSessionResponse(BaseModel):
    attempt_id: int
    variant_share_code: str
    status: str
    started_at: UtcDatetime
    time_limit_min: int | None
    attempt_token: str | None
    answers: dict[str, str]
    part2_tasks: list[Part2SelfCheckTaskOut]
    self_scores: dict[str, int]
    result: AttemptResult | None


class AttemptHistoryItem(BaseModel):
    attempt_id: int
    variant_share_code: str
    variant_title: str
    subject_slug: str
    is_full_kim: bool
    status: str
    primary_score: int
    max_primary_score: int
    test_score_100: int | None
    started_at: UtcDatetime
    finished_at: UtcDatetime | None
    duration_min: float | None


class AttemptHistoryResponse(BaseModel):
    items: list[AttemptHistoryItem]
    total: int
    page: int
    page_size: int
