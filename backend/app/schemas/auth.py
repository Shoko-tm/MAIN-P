from __future__ import annotations

from datetime import datetime

from pydantic import BaseModel, EmailStr, Field


class RegisterRequest(BaseModel):
    email: EmailStr
    username: str = Field(min_length=3, max_length=50)
    password: str = Field(min_length=6, max_length=128)


class LoginRequest(BaseModel):
    login: str = Field(min_length=1, max_length=255)
    password: str = Field(min_length=1, max_length=128)


class UserOut(BaseModel):
    id: int
    email: str
    username: str
    role: str
    has_google: bool = False


class AuthTokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


class AuthProvidersResponse(BaseModel):
    google_enabled: bool
    smtp_enabled: bool


class LoginEventOut(BaseModel):
    id: int
    user_id: int | None = None
    identifier_tried: str
    event_type: str
    success: bool
    failure_reason: str | None = None
    ip_address: str
    user_agent: str
    created_at: datetime
    acknowledged_at: datetime | None = None


class SecuritySummaryResponse(BaseModel):
    unacknowledged_failed_count: int
    recent_failed_events: list[LoginEventOut]
    recent_events: list[LoginEventOut]
    google_linked: bool
    locked_until: datetime | None = None


class AcknowledgeSecurityResponse(BaseModel):
    ok: bool = True
    acknowledged_count: int


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=8, max_length=128)


class ForgotPasswordRequest(BaseModel):
    email: EmailStr


class ForgotPasswordResponse(BaseModel):
    message: str


class ResetPasswordRequest(BaseModel):
    token: str = Field(min_length=16, max_length=256)
    new_password: str = Field(min_length=8, max_length=128)


class AdminLoginEventsResponse(BaseModel):
    items: list[LoginEventOut]
    total: int
    page: int
    page_size: int
    total_failed_24h: int
    locked_users_count: int


class AdminSecurityUserItem(BaseModel):
    id: int
    username: str
    email: str
    role: str
    failed_login_count: int
    locked_until: datetime | None = None
    google_linked: bool
    created_at: datetime


class AdminSecurityUsersResponse(BaseModel):
    items: list[AdminSecurityUserItem]
    total: int


class AdminResetLinkResponse(BaseModel):
    reset_url: str
    expires_at: datetime
