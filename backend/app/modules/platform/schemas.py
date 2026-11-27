from __future__ import annotations

from datetime import datetime
from decimal import Decimal
from typing import Any, Optional
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class OnboardRequest(BaseModel):
    brand_name_ar: str = Field(..., min_length=2, max_length=160)
    brand_name_en: str = Field(..., min_length=2, max_length=160)
    slug: Optional[str] = Field(default=None, max_length=80)
    owner_full_name_ar: str = Field(..., min_length=2, max_length=160)
    owner_full_name_en: Optional[str] = Field(default=None, max_length=160)
    owner_email: Optional[str] = Field(default=None, max_length=160)
    owner_phone: str = Field(..., min_length=8, max_length=30)
    owner_password: str = Field(..., min_length=6, max_length=128)
    owner_pos_pin: Optional[str] = Field(default="1234", min_length=4, max_length=8)
    branch_name_ar: str = Field(default="الفرع الرئيسي")
    branch_name_en: str = Field(default="Main Branch")
    city: str = Field(default="Cairo")
    area: Optional[str] = Field(default="Maadi")
    address_ar: str = Field(default="القاهرة - المعادي")
    dine_in_service_charge_pct: Decimal = Field(default=Decimal("12.00"))
    default_vat_rate_pct: Decimal = Field(default=Decimal("14.00"))
    prices_tax_inclusive: bool = Field(default=True)
    tax_registration_number: Optional[str] = None
    plan_code: str = Field(default="pro")


class LoginRequest(BaseModel):
    identifier: Optional[str] = None  # email or phone
    email: Optional[str] = None
    phone: Optional[str] = None
    password: str
    tenant_slug: Optional[str] = None
    totp_code: Optional[str] = None


class PinLoginRequest(BaseModel):
    pin: str = Field(..., min_length=4, max_length=8)
    tenant_slug: Optional[str] = None
    tenant_id: Optional[UUID] = None
    branch_id: Optional[UUID] = None


class RefreshTokenRequest(BaseModel):
    refresh_token: str


class TotpVerifyRequest(BaseModel):
    code: str = Field(..., min_length=6, max_length=8)


class TenantOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    slug: str
    name_ar: str
    name_en: str
    legal_company_name: Optional[str] = None
    tax_registration_number: Optional[str] = None
    status: str
    default_locale: str
    timezone: str
    currency: str
    logo_url: Optional[str] = None
    branding_theme: dict[str, Any] = Field(default_factory=dict)
    settings: dict[str, Any] = Field(default_factory=dict)
    created_at: datetime


class TenantUpdate(BaseModel):
    name_ar: Optional[str] = None
    name_en: Optional[str] = None
    legal_company_name: Optional[str] = None
    tax_registration_number: Optional[str] = None
    default_locale: Optional[str] = None
    logo_url: Optional[str] = None
    branding_theme: Optional[dict[str, Any]] = None
    settings: Optional[dict[str, Any]] = None


class BranchCreate(BaseModel):
    code: str = Field(..., min_length=1, max_length=40)
    name_ar: str = Field(..., min_length=2, max_length=160)
    name_en: str = Field(..., min_length=2, max_length=160)
    phone: Optional[str] = None
    whatsapp_number: Optional[str] = None
    city: str = "Cairo"
    area: Optional[str] = None
    address_ar: str = ""
    address_en: Optional[str] = None
    latitude: Optional[Decimal] = None
    longitude: Optional[Decimal] = None
    qr_geofence_radius_meters: int = 150
    vat_enabled: bool = True
    dine_in_service_charge_pct: Decimal = Decimal("12.00")
    default_vat_rate_pct: Decimal = Decimal("14.00")
    vat_applies_to_service_charge: bool = True
    prices_tax_inclusive: bool = True
    eta_branch_code: Optional[str] = None
    is_main_branch: bool = False
    accepts_online_orders: bool = True


class BranchUpdate(BaseModel):
    name_ar: Optional[str] = None
    name_en: Optional[str] = None
    phone: Optional[str] = None
    whatsapp_number: Optional[str] = None
    city: Optional[str] = None
    area: Optional[str] = None
    address_ar: Optional[str] = None
    address_en: Optional[str] = None
    latitude: Optional[Decimal] = None
    longitude: Optional[Decimal] = None
    qr_geofence_radius_meters: Optional[int] = None
    vat_enabled: Optional[bool] = None
    dine_in_service_charge_pct: Optional[Decimal] = None
    default_vat_rate_pct: Optional[Decimal] = None
    vat_applies_to_service_charge: Optional[bool] = None
    prices_tax_inclusive: Optional[bool] = None
    eta_branch_code: Optional[str] = None
    receipt_settings: Optional[dict[str, Any]] = None
    print_bridge_config: Optional[dict[str, Any]] = None
    accepts_online_orders: Optional[bool] = None
    is_active: Optional[bool] = None


class BranchOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    tenant_id: UUID
    code: str
    name_ar: str
    name_en: str
    phone: Optional[str] = None
    whatsapp_number: Optional[str] = None
    city: str
    area: Optional[str] = None
    address_ar: str
    address_en: Optional[str] = None
    latitude: Optional[Decimal] = None
    longitude: Optional[Decimal] = None
    qr_geofence_radius_meters: int
    vat_enabled: bool
    dine_in_service_charge_pct: Decimal
    default_vat_rate_pct: Decimal
    vat_applies_to_service_charge: bool
    prices_tax_inclusive: bool
    eta_branch_code: Optional[str] = None
    is_main_branch: bool
    accepts_online_orders: bool
    is_active: bool
    created_at: datetime


class StaffCreate(BaseModel):
    full_name_ar: str = Field(..., min_length=2, max_length=160)
    full_name_en: Optional[str] = None
    phone: str = Field(..., min_length=8, max_length=30)
    email: Optional[str] = None
    password: Optional[str] = None
    pos_pin: Optional[str] = Field(default=None, min_length=4, max_length=8)
    role_code: str = Field(default="cashier")
    branch_id: Optional[UUID] = None
    is_driver: bool = False
    vehicle_info: Optional[str] = None


class StaffUpdate(BaseModel):
    full_name_ar: Optional[str] = None
    full_name_en: Optional[str] = None
    phone: Optional[str] = None
    email: Optional[str] = None
    password: Optional[str] = None
    pos_pin: Optional[str] = Field(default=None, min_length=4, max_length=8)
    role_code: Optional[str] = None
    branch_id: Optional[UUID] = None
    is_driver: Optional[bool] = None
    vehicle_info: Optional[str] = None
    status: Optional[str] = None


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    tenant_id: UUID
    email: Optional[str] = None
    phone: str
    full_name_ar: str
    full_name_en: Optional[str] = None
    is_tenant_owner: bool
    is_driver: bool
    vehicle_info: Optional[str] = None
    totp_enabled: bool = False
    status: str
    preferred_locale: str
    created_at: datetime


class RoleCreate(BaseModel):
    code: str = Field(..., min_length=2, max_length=50)
    name_ar: str = Field(..., min_length=2, max_length=100)
    name_en: str = Field(..., min_length=2, max_length=100)
    description_ar: Optional[str] = None
    permission_codes: list[str] = Field(default_factory=list)


class RoleOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    tenant_id: UUID
    code: str
    name_ar: str
    name_en: str
    description_ar: Optional[str] = None
    is_system_role: bool


class ShiftOpenRequest(BaseModel):
    branch_id: Optional[UUID] = None
    opening_cash_minor: int = Field(default=0, ge=0)
    terminal_code: str = Field(default="POS-MAIN", max_length=64)
    notes: Optional[str] = None


class CashMovementRequest(BaseModel):
    movement_type: str = Field(..., description="paid_in | paid_out | cash_sale")
    amount_minor: int = Field(..., gt=0)
    reason: Optional[str] = None


class ShiftCloseRequest(BaseModel):
    actual_cash_minor: int = Field(..., ge=0)
    notes: Optional[str] = None


class PlanOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    code: str
    name_ar: str
    name_en: str
    monthly_price_minor: int
    annual_price_minor: int
    currency: str
    trial_days: int
    max_branches: int
    max_staff_users: int
    monthly_orders_limit: Optional[int] = None
    monthly_ai_tokens_quota: int
    monthly_ai_jobs_quota: int
    feature_flags: dict[str, Any]


class SubscriptionUpgradeRequest(BaseModel):
    plan_code: str
    billing_cycle: str = "monthly"


class AuditLogOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    tenant_id: UUID
    branch_id: Optional[UUID] = None
    actor_user_id: Optional[UUID] = None
    actor_role_snapshot: Optional[str] = None
    action: str
    entity_type: str
    entity_id: Optional[UUID] = None
    reason: Optional[str] = None
    old_values: Optional[dict[str, Any]] = None
    new_values: Optional[dict[str, Any]] = None
    ip_address: Optional[str] = None
    created_at: datetime
