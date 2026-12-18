from datetime import datetime
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, EmailStr, Field


# --- Auth & Users ---
class UserLoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=4)


class UserRegisterRequest(BaseModel):
    email: EmailStr
    full_name: str = Field(min_length=2, max_length=150)
    campus_id: str = Field(min_length=3, max_length=64)
    department: str = Field(default="Computer Science & Engineering", max_length=120)
    password: str = Field(min_length=6, max_length=128)


class UserResponse(BaseModel):
    id: int
    email: str
    full_name: str
    campus_id: str
    role: str
    department: str
    is_active: bool
    created_at: datetime

    model_config = {"from_attributes": True}


class AuthTokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserResponse


class UserQRPassResponse(BaseModel):
    user_qr_token: str
    issued_at: int
    expires_at: int
    ttl_seconds: int
    user_id: int
    campus_id: str


class AdminUpdateRoleRequest(BaseModel):
    role: str = Field(pattern="^(student|lab_assistant|admin)$")


# --- Categories ---
class CategoryCreateRequest(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    description: str = ""
    loan_duration_hours: int = Field(ge=1, le=2160)
    daily_fine_rate: float = Field(ge=0.0, le=10000.0)
    max_active_loans: int = Field(ge=1, le=20, default=3)


class CategoryUpdateRequest(BaseModel):
    name: Optional[str] = Field(default=None, min_length=2, max_length=120)
    description: Optional[str] = None
    loan_duration_hours: Optional[int] = Field(default=None, ge=1, le=2160)
    daily_fine_rate: Optional[float] = Field(default=None, ge=0.0, le=10000.0)
    max_active_loans: Optional[int] = Field(default=None, ge=1, le=20)


class CategoryResponse(BaseModel):
    id: int
    name: str
    slug: str
    description: str
    loan_duration_hours: int
    daily_fine_rate: float
    max_active_loans: int
    created_at: datetime

    model_config = {"from_attributes": True}


# --- Assets & Composite Kits ---
class KitComponentInput(BaseModel):
    name: str = Field(min_length=1, max_length=160)
    part_code: str = Field(min_length=1, max_length=64)
    quantity: int = Field(ge=1, le=100, default=1)
    is_critical: bool = True


class KitComponentResponse(BaseModel):
    id: int
    parent_asset_id: int
    name: str
    part_code: str
    quantity: int
    is_critical: bool

    model_config = {"from_attributes": True}


class AssetCreateRequest(BaseModel):
    asset_code: str = Field(min_length=2, max_length=64)
    name: str = Field(min_length=2, max_length=200)
    description: str = ""
    category_id: int
    location: str = Field(min_length=2, max_length=150)
    serial_number: Optional[str] = None
    total_qty: int = Field(ge=1, le=500, default=1)
    is_composite: bool = False
    kit_components: List[KitComponentInput] = Field(default_factory=list)


class AssetUpdateRequest(BaseModel):
    name: Optional[str] = Field(default=None, min_length=2, max_length=200)
    description: Optional[str] = None
    category_id: Optional[int] = None
    location: Optional[str] = Field(default=None, min_length=2, max_length=150)
    serial_number: Optional[str] = None
    total_qty: Optional[int] = Field(default=None, ge=0, le=500)
    available_qty: Optional[int] = Field(default=None, ge=0, le=500)
    maintenance_qty: Optional[int] = Field(default=None, ge=0, le=500)
    is_composite: Optional[bool] = None
    is_retired: Optional[bool] = None
    kit_components: Optional[List[KitComponentInput]] = None


class AssetResponse(BaseModel):
    id: int
    asset_code: str
    name: str
    description: str
    category_id: int
    category_name: str
    loan_duration_hours: int
    daily_fine_rate: float
    location: str
    serial_number: Optional[str]
    total_qty: int
    available_qty: int
    maintenance_qty: int
    is_composite: bool
    is_retired: bool
    asset_qr_token: str
    waitlist_count: int = 0
    active_reservations_count: int = 0
    kit_components: List[KitComponentResponse] = Field(default_factory=list)
    created_at: datetime
    updated_at: datetime


# --- Reservations & Waitlist ---
class ReservationCreateRequest(BaseModel):
    asset_id: int


class ReservationResponse(BaseModel):
    id: int
    asset_id: int
    asset_code: str
    asset_name: str
    asset_location: str
    user_id: int
    user_name: str
    campus_id: str
    status: str
    source: str
    created_at: datetime
    expires_at: datetime
    fulfilled_at: Optional[datetime]


class WaitlistJoinRequest(BaseModel):
    asset_id: int


class WaitlistResponse(BaseModel):
    id: int
    asset_id: int
    asset_code: str
    asset_name: str
    user_id: int
    user_name: str
    campus_id: str
    status: str
    position: int
    created_at: datetime
    promoted_at: Optional[datetime]


# --- Loans & Dual-QR Handover ---
class CheckoutRequest(BaseModel):
    user_qr_token: str
    asset_qr_token: str
    checkout_photo_url: Optional[str] = None
    checkout_notes: str = ""


class ComponentCheckItem(BaseModel):
    component_id: int
    part_code: str
    name: str
    status: str = Field(pattern="^(OK|MISSING|DAMAGED)$")
    note: str = ""


class ReturnRequest(BaseModel):
    asset_qr_token: str
    loan_id: Optional[int] = None
    user_qr_token: Optional[str] = None
    checkin_photo_url: Optional[str] = None
    return_notes: str = ""
    has_damage: bool = False
    damage_fee: float = Field(ge=0.0, le=50000.0, default=0.0)
    component_checklist: List[ComponentCheckItem] = Field(default_factory=list)


class LoanResponse(BaseModel):
    id: int
    asset_id: int
    asset_code: str
    asset_name: str
    asset_qr_token: str
    is_composite: bool
    category_name: str
    daily_fine_rate: float
    user_id: int
    user_name: str
    campus_id: str
    issued_by_name: str
    returned_to_name: Optional[str]
    status: str
    issued_at: datetime
    due_at: datetime
    returned_at: Optional[datetime]
    checkout_photo_url: Optional[str]
    checkin_photo_url: Optional[str]
    checkout_notes: str
    return_notes: str
    component_checklist_json: Optional[List[Dict[str, Any]]]
    has_damage: bool
    is_overdue: bool
    overdue_days: int
    accrued_fine: float


# --- Fines ---
class FineResponse(BaseModel):
    id: int
    loan_id: int
    asset_name: str
    asset_code: str
    user_id: int
    user_name: str
    campus_id: str
    amount: float
    currency: str
    reason: str
    status: str
    waiver_request_reason: Optional[str]
    waived_by_name: Optional[str]
    waiver_decision_note: Optional[str]
    created_at: datetime
    resolved_at: Optional[datetime]


class FineWaiverRequestBody(BaseModel):
    reason: str = Field(min_length=4, max_length=500)


class FineWaiverDecisionBody(BaseModel):
    note: str = Field(default="", max_length=500)


# --- Presigned Uploads ---
class PresignUploadRequest(BaseModel):
    content_type: str
    folder: str = "conditions"


# --- Audit Logs ---
class AuditLogResponse(BaseModel):
    id: int
    action: str
    entity_type: str
    entity_id: int
    actor_id: Optional[int]
    actor_name: str
    actor_role: str
    before_snapshot: Optional[Dict[str, Any]]
    after_snapshot: Optional[Dict[str, Any]]
    metadata_json: Optional[Dict[str, Any]]
    created_at: datetime

    model_config = {"from_attributes": True}
