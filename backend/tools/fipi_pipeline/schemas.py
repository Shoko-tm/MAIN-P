from __future__ import annotations

import os
import re
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, Field, field_validator, model_validator

from app.core.ege_specs import SUBJECT_SPECS

SubjectSlug = Literal["math_prof", "physics", "math_base", "russian", "informatics"]
AnswerType = Literal[
    "number",
    "seq_ordered",
    "seq_unordered",
    "text",
    "multi_number",
    "extended",
]
DifficultyLevel = Literal["basic", "medium", "high"]

SUBJECT_SLUGS: tuple[SubjectSlug, ...] = (
    "math_prof",
    "physics",
    "math_base",
    "russian",
    "informatics",
)

MAX_KIM_BY_SUBJECT: dict[str, int] = {
    slug: spec.total_kim_tasks for slug, spec in SUBJECT_SPECS.items()
}

_MULTI_SPACE_RE = re.compile(r"\s+")


def normalize_part1_answer(
    value: str | None,
    answer_type: str = "number",
) -> str | None:
    """Normalize Part 1 short answer per EGE domain rules and answer_type."""
    if value is None:
        return None
    stripped = value.strip()
    if not stripped:
        return None

    if answer_type == "multi_number":
        cleaned = stripped.replace(",", ".").replace(";", " ")
        cleaned = cleaned.replace("\u2212", "-").replace("\u2013", "-").replace("\u2014", "-")
        cleaned = _MULTI_SPACE_RE.sub(" ", cleaned).strip()
        return cleaned or None

    if answer_type == "text":
        parts = [
            _MULTI_SPACE_RE.sub("", part).lower()
            for part in stripped.split("|")
            if part.strip()
        ]
        return "|".join(parts) or None

    cleaned = _MULTI_SPACE_RE.sub("", stripped)
    cleaned = cleaned.replace(",", ".")
    cleaned = cleaned.replace("\u2212", "-").replace("\u2013", "-").replace("\u2014", "-")
    return cleaned or None


class TaskAttachmentRecord(BaseModel):
    name: str = Field(min_length=1)
    url: str = Field(min_length=1)
    size_bytes: int | None = None


class ScrapedTaskRecord(BaseModel):
    fipi_id: str = Field(min_length=1)
    subject_slug: SubjectSlug
    kes_code: str = ""
    topic_title: str = ""
    condition_text: str = Field(min_length=1)
    images: list[str] = Field(default_factory=list)
    attachments: list[TaskAttachmentRecord] = Field(default_factory=list)
    answer_unit: str | None = None
    source_url: str | None = None

    @field_validator("fipi_id", "kes_code", "topic_title", "condition_text")
    @classmethod
    def _strip_text(cls, value: str) -> str:
        return value.strip()


class ScrapeResult(BaseModel):
    new_records: list[ScrapedTaskRecord] = Field(default_factory=list)
    skipped_existing: int = 0
    halted_by_antibot: bool = False
    halt_reason: str | None = None


class GradingCriterion(BaseModel):
    score: int = Field(ge=0, le=25)
    description: str = Field(min_length=1)


class LabeledTaskRecord(BaseModel):
    fipi_id: str = Field(min_length=1)
    subject_slug: SubjectSlug
    kes_code: str = Field(min_length=1)
    topic_title: str = Field(min_length=1)
    kim_number: int = Field(ge=1, le=35)
    part: Literal[1, 2]
    answer_type: AnswerType
    max_primary_score: int = Field(ge=1, le=25)
    difficulty: DifficultyLevel
    condition_text: str = Field(min_length=1)
    images: list[str] = Field(default_factory=list)
    attachments: list[TaskAttachmentRecord] = Field(default_factory=list)
    short_answer: str | None = None
    answer_unit: str | None = None
    solution_text: str | None = None
    grading_criteria: list[GradingCriterion] = Field(default_factory=list)
    confidence: float = Field(ge=0.0, le=1.0)

    @field_validator("short_answer", mode="before")
    @classmethod
    def _coerce_numeric_short_answer(cls, value: object) -> object:
        if isinstance(value, bool):
            return value
        if isinstance(value, (int, float)):
            return str(value)
        return value

    @model_validator(mode="after")
    def _validate_domain_invariants(self) -> LabeledTaskRecord:
        max_kim = MAX_KIM_BY_SUBJECT[self.subject_slug]
        if not (1 <= self.kim_number <= max_kim):
            raise ValueError(
                f"kim_number={self.kim_number} out of range 1..{max_kim} for {self.subject_slug}"
            )
        if self.part == 1 and self.short_answer is not None:
            self.short_answer = normalize_part1_answer(
                self.short_answer,
                answer_type=self.answer_type,
            )
        return self


def _parse_dotenv_file(env_file: Path) -> dict[str, str]:
    parsed: dict[str, str] = {}
    if not env_file.exists():
        return parsed
    for raw_line in env_file.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, val = line.split("=", 1)
        key = key.strip()
        val = val.strip().strip('"').strip("'")
        if key:
            parsed[key] = val
    return parsed


class LabelerConfig(BaseModel):
    llm_base_url: str = "https://api.openai.com/v1"
    llm_api_key: str = ""
    llm_model: str = "deepseek-v4-pro"
    llm_vision_model: str = "gemini-3.8-flash"
    llm_hard_model: str = "gpt-6.1-sol"
    llm_disable_thinking: bool = False

    @classmethod
    def from_env(cls, env_file: Path | None = None) -> LabelerConfig:
        dotenv_values: dict[str, str] = {}
        if env_file is not None:
            dotenv_values.update(_parse_dotenv_file(env_file))
        else:
            for candidate in (Path(".env"), Path("../.env")):
                if candidate.exists():
                    dotenv_values.update(_parse_dotenv_file(candidate))
                    break

        def _get(name: str, default: str) -> str:
            env_val = os.environ.get(name)
            if env_val:
                return env_val
            return dotenv_values.get(name, default)

        disable_raw = _get("LLM_DISABLE_THINKING", "false").strip().lower()
        return cls(
            llm_base_url=_get("LLM_BASE_URL", "https://api.openai.com/v1"),
            llm_api_key=_get("LLM_API_KEY", ""),
            llm_model=_get("LLM_MODEL", "deepseek-v4-pro"),
            llm_vision_model=_get("LLM_VISION_MODEL", "gemini-3.8-flash"),
            llm_hard_model=_get("LLM_HARD_MODEL", "gpt-6.1-sol"),
            llm_disable_thinking=disable_raw in {"1", "true", "yes", "on"},
        )


class ImportSummary(BaseModel):
    inserted_tasks: int = 0
    updated_tasks: int = 0
    upserted_topics: int = 0
    verified_tasks: int = 0
    draft_tasks: int = 0
