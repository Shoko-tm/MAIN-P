"""FIPI Open Bank scraper, 3-tier OpenAI-compatible auto-labeler, and SQLite importer."""

from tools.fipi_pipeline.importer import import_labeled_jsonl
from tools.fipi_pipeline.labeler import label_tasks, strip_reasoning_and_fences
from tools.fipi_pipeline.schemas import (
    GradingCriterion,
    ImportSummary,
    LabeledTaskRecord,
    LabelerConfig,
    ScrapedTaskRecord,
    ScrapeResult,
    SubjectSlug,
)
from tools.fipi_pipeline.scraper import (
    AntiBotDetectedError,
    check_for_antibot,
    scrape_fipi_tasks,
)

__all__ = [
    "AntiBotDetectedError",
    "GradingCriterion",
    "ImportSummary",
    "LabeledTaskRecord",
    "LabelerConfig",
    "ScrapeResult",
    "ScrapedTaskRecord",
    "SubjectSlug",
    "check_for_antibot",
    "import_labeled_jsonl",
    "label_tasks",
    "scrape_fipi_tasks",
    "strip_reasoning_and_fences",
]
