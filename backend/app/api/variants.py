from __future__ import annotations

from fastapi import APIRouter, Body, Depends, Header, status
from sqlalchemy.orm import Session

from app.api.deps import get_optional_user
from app.db.session import get_db
from app.models import User
from app.schemas.tasks import TaskBankItem
from app.schemas.variants import (
    AttemptResult,
    FinalizeAttemptRequest,
    GeneratePreviewRequest,
    GeneratePreviewResponse,
    StartAttemptRequest,
    StartAttemptResponse,
    SubmitPart1Request,
    SubmitPart1Response,
    SwapTaskRequest,
    VariantCreatedResponse,
    VariantCreateRequest,
    VariantSheetResponse,
)
from app.services.variants import (
    create_variant,
    finalize_attempt,
    generate_variant_preview,
    get_completed_attempt_result,
    get_variant_sheet,
    start_attempt,
    submit_attempt_part1,
    swap_variant_task,
)

router = APIRouter(tags=["variants", "attempts"])


@router.post("/variants/generate-preview", response_model=GeneratePreviewResponse)
def generate_preview_endpoint(
    payload: GeneratePreviewRequest,
    current_user: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
) -> GeneratePreviewResponse:
    return generate_variant_preview(db, payload, current_user)


@router.post("/variants/swap-task", response_model=TaskBankItem)
def swap_task_endpoint(
    payload: SwapTaskRequest,
    current_user: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
) -> TaskBankItem:
    return swap_variant_task(db, payload, current_user)


@router.post(
    "/variants",
    response_model=VariantCreatedResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_variant_endpoint(
    payload: VariantCreateRequest,
    current_user: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
) -> VariantCreatedResponse:
    return create_variant(db, payload, current_user)


@router.get("/variants/{share_code}", response_model=VariantSheetResponse)
def get_variant_endpoint(
    share_code: str,
    current_user: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
) -> VariantSheetResponse:
    return get_variant_sheet(db, share_code, current_user)


@router.post(
    "/variants/{share_code}/attempts",
    response_model=StartAttemptResponse,
    status_code=status.HTTP_201_CREATED,
)
def start_attempt_endpoint(
    share_code: str,
    payload: StartAttemptRequest | None = Body(default=None),
    current_user: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
) -> StartAttemptResponse:
    effective_payload = payload if payload is not None else StartAttemptRequest()
    return start_attempt(db, share_code, effective_payload, current_user)


@router.post("/attempts/{attempt_id}/submit-part1", response_model=SubmitPart1Response)
def submit_part1_endpoint(
    attempt_id: int,
    payload: SubmitPart1Request,
    x_attempt_token: str | None = Header(default=None, alias="X-Attempt-Token"),
    db: Session = Depends(get_db),
) -> SubmitPart1Response:
    return submit_attempt_part1(db, attempt_id, payload, attempt_token=x_attempt_token)


@router.post("/attempts/{attempt_id}/finalize", response_model=AttemptResult)
def finalize_attempt_endpoint(
    attempt_id: int,
    payload: FinalizeAttemptRequest,
    x_attempt_token: str | None = Header(default=None, alias="X-Attempt-Token"),
    db: Session = Depends(get_db),
) -> AttemptResult:
    return finalize_attempt(db, attempt_id, payload, attempt_token=x_attempt_token)


@router.get("/attempts/{attempt_id}", response_model=AttemptResult)
def get_attempt_endpoint(
    attempt_id: int,
    x_attempt_token: str | None = Header(default=None, alias="X-Attempt-Token"),
    current_user: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
) -> AttemptResult:
    return get_completed_attempt_result(
        db,
        attempt_id,
        attempt_token=x_attempt_token,
        current_user=current_user,
    )
