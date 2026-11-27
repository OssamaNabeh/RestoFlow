from __future__ import annotations

from datetime import datetime
from decimal import Decimal
from typing import Any, Optional
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class StationCreate(BaseModel):
    branch_id: Optional[UUID] = None
    code: str = Field(..., min_length=1, max_length=40)
    name_ar: str = Field(..., min_length=2, max_length=120)
    name_en: str = Field(..., min_length=2, max_length=120)
    printer_connection_type: str = Field(default="lan_bridge")
    printer_ip: Optional[str] = None
    printer_port: int = Field(default=9100, ge=1, le=65535)
    paper_width_mm: int = Field(default=80)
    sla_warning_seconds: int = Field(default=420, gt=0)
    sla_critical_seconds: int = Field(default=600, gt=0)


class StationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    tenant_id: UUID
    branch_id: Optional[UUID] = None
    code: str
    name_ar: str
    name_en: str
    printer_connection_type: str
    printer_ip: Optional[str] = None
    printer_port: int
    paper_width_mm: int
    sla_warning_seconds: int
    sla_critical_seconds: int
    is_active: bool


class CategoryCreate(BaseModel):
    parent_id: Optional[UUID] = None
    name_ar: str = Field(..., min_length=1, max_length=140)
    name_en: str = Field(..., min_length=1, max_length=140)
    description_ar: Optional[str] = None
    description_en: Optional[str] = None
    image_url: Optional[str] = None
    sort_order: int = 0
    daypart_schedule: dict[str, Any] = Field(
        default_factory=lambda: {"enabled": False, "windows": []}
    )
    is_active: bool = True


class CategoryUpdate(BaseModel):
    name_ar: Optional[str] = None
    name_en: Optional[str] = None
    description_ar: Optional[str] = None
    description_en: Optional[str] = None
    image_url: Optional[str] = None
    sort_order: Optional[int] = None
    daypart_schedule: Optional[dict[str, Any]] = None
    is_active: Optional[bool] = None


class CategoryOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    tenant_id: UUID
    parent_id: Optional[UUID] = None
    name_ar: str
    name_en: str
    description_ar: Optional[str] = None
    description_en: Optional[str] = None
    image_url: Optional[str] = None
    sort_order: int
    daypart_schedule: dict[str, Any]
    is_active: bool


class VariantCreate(BaseModel):
    sku: Optional[str] = None
    name_ar: str = Field(..., min_length=1, max_length=120)
    name_en: str = Field(..., min_length=1, max_length=120)
    price_minor: int = Field(..., ge=0)
    calories: Optional[int] = Field(default=None, ge=0)
    is_default: bool = False
    is_available: bool = True
    sort_order: int = 0


class VariantOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    product_id: UUID
    sku: Optional[str] = None
    name_ar: str
    name_en: str
    price_minor: int
    currency: str
    calories: Optional[int] = None
    is_default: bool
    is_available: bool
    sort_order: int


class ComboComponentInput(BaseModel):
    component_product_id: UUID
    component_variant_id: Optional[UUID] = None
    slot_name_ar: str
    slot_name_en: str
    quantity: Decimal = Decimal("1.0000")
    upcharge_minor: int = Field(default=0, ge=0)
    is_default: bool = True
    sort_order: int = 0


class ProductCreate(BaseModel):
    category_id: UUID
    station_id: Optional[UUID] = None
    sku: Optional[str] = None
    barcode: Optional[str] = None
    name_ar: str = Field(..., min_length=1, max_length=200)
    name_en: str = Field(..., min_length=1, max_length=200)
    description_ar: Optional[str] = None
    description_en: Optional[str] = None
    image_url: Optional[str] = None
    base_price_minor: int = Field(..., ge=0)
    calories: Optional[int] = Field(default=None, ge=0)
    prep_time_minutes: Optional[int] = Field(default=None, ge=0)
    tags: list[str] = Field(default_factory=list)
    allergens: list[str] = Field(default_factory=list)
    is_combo: bool = False
    is_available: bool = True
    sort_order: int = 0
    variants: list[VariantCreate] = Field(default_factory=list)
    modifier_group_ids: list[UUID] = Field(default_factory=list)
    combo_items: list[ComboComponentInput] = Field(default_factory=list)


class ProductUpdate(BaseModel):
    category_id: Optional[UUID] = None
    station_id: Optional[UUID] = None
    sku: Optional[str] = None
    name_ar: Optional[str] = None
    name_en: Optional[str] = None
    description_ar: Optional[str] = None
    description_en: Optional[str] = None
    image_url: Optional[str] = None
    base_price_minor: Optional[int] = Field(default=None, ge=0)
    calories: Optional[int] = Field(default=None, ge=0)
    prep_time_minutes: Optional[int] = Field(default=None, ge=0)
    tags: Optional[list[str]] = None
    allergens: Optional[list[str]] = None
    is_available: Optional[bool] = None
    sort_order: Optional[int] = None


class AvailabilityToggleRequest(BaseModel):
    is_available: bool
    branch_id: Optional[UUID] = None


class ModifierInput(BaseModel):
    name_ar: str = Field(..., min_length=1, max_length=140)
    name_en: str = Field(..., min_length=1, max_length=140)
    price_minor: int = Field(default=0, ge=0)
    calories: Optional[int] = Field(default=None, ge=0)
    is_default: bool = False
    is_available: bool = True
    sort_order: int = 0


class ModifierGroupCreate(BaseModel):
    name_ar: str = Field(..., min_length=1, max_length=140)
    name_en: str = Field(..., min_length=1, max_length=140)
    min_select: int = Field(default=0, ge=0)
    max_select: int = Field(default=1, ge=1)
    is_required: bool = False
    allow_multiple_same_modifier: bool = False
    modifiers: list[ModifierInput] = Field(default_factory=list)


class PriceListItemInput(BaseModel):
    product_id: Optional[UUID] = None
    variant_id: Optional[UUID] = None
    modifier_id: Optional[UUID] = None
    price_minor: int = Field(..., ge=0)


class PriceListCreate(BaseModel):
    branch_id: Optional[UUID] = None
    name_ar: str = Field(..., min_length=2, max_length=140)
    name_en: str = Field(..., min_length=2, max_length=140)
    channel: str = Field(..., description="dine_in | direct_web | talabat | elmenus | ...")
    tax_inclusive: bool = True
    default_markup_pct: Decimal = Decimal("0.00")
    is_active: bool = True
    items: list[PriceListItemInput] = Field(default_factory=list)


class PriceListOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    tenant_id: UUID
    branch_id: Optional[UUID] = None
    name_ar: str
    name_en: str
    channel: str
    tax_inclusive: bool
    default_markup_pct: Decimal
    currency: str
    is_active: bool
    created_at: datetime
