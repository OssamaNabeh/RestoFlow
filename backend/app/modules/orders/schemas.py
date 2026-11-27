"""Pydantic v2 Schemas for RestoFlow Orders, Call Center, QR, KDS & Delivery."""

from __future__ import annotations

from datetime import datetime
from decimal import Decimal
from typing import Any, Literal, Optional
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, model_validator


SalesChannel = Literal[
    "dine_in",
    "takeaway_pos",
    "call_center",
    "qr_table",
    "direct_web",
    "whatsapp_ai",
    "talabat",
    "elmenus",
    "mrsool",
    "other_aggregator",
]
OrderType = Literal["dine_in", "takeaway", "delivery"]


# ---------------------------------------------------------------------------
# 1. Customers & Call Center Instant Lookup
# ---------------------------------------------------------------------------
class CustomerAddressCreate(BaseModel):
    label: str = Field(default="المنزل", max_length=60)
    city: str = Field(default="Cairo", max_length=80)
    area: Optional[str] = Field(default=None, max_length=100)
    street: str = Field(..., min_length=1, max_length=200)
    building: Optional[str] = Field(default=None, max_length=60)
    floor: Optional[str] = Field(default=None, max_length=30)
    apartment: Optional[str] = Field(default=None, max_length=30)
    landmark: Optional[str] = None
    delivery_zone_id: Optional[UUID] = None
    latitude: Optional[Decimal] = None
    longitude: Optional[Decimal] = None
    is_default: bool = False


class CustomerAddressOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    customer_id: UUID
    delivery_zone_id: Optional[UUID] = None
    delivery_fee_minor: Optional[int] = None
    label: str
    city: str
    area: Optional[str] = None
    street: str
    building: Optional[str] = None
    floor: Optional[str] = None
    apartment: Optional[str] = None
    landmark: Optional[str] = None
    latitude: Optional[Decimal] = None
    longitude: Optional[Decimal] = None
    is_default: bool


class CustomerCreate(BaseModel):
    phone: str = Field(..., min_length=6, max_length=30)
    full_name: Optional[str] = Field(default=None, max_length=160)
    email: Optional[str] = Field(default=None, max_length=160)
    preferred_locale: Literal["ar", "en"] = "ar"
    marketing_opt_in: bool = True
    notes: Optional[str] = None
    initial_address: Optional[CustomerAddressCreate] = None


class CustomerOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    tenant_id: UUID
    phone: str
    full_name: Optional[str] = None
    email: Optional[str] = None
    loyalty_points_balance: int
    loyalty_tier: str
    total_orders_count: int
    total_spent_minor: int
    currency: str
    preferred_locale: str
    marketing_opt_in: bool
    last_order_at: Optional[datetime] = None
    notes: Optional[str] = None
    created_at: datetime


class RepeatOrderItemPreview(BaseModel):
    product_id: UUID
    variant_id: Optional[UUID] = None
    item_name_ar: str
    item_name_en: str
    variant_name_ar: Optional[str] = None
    variant_name_en: Optional[str] = None
    quantity: Decimal
    original_unit_price_minor: int
    current_unit_price_minor: int
    current_modifiers_unit_minor: int = 0
    current_line_total_minor: int
    price_changed: bool
    is_available: bool
    unavailable_reason: Optional[str] = None
    modifiers: list[dict[str, Any]] = Field(default_factory=list)
    special_instructions: Optional[str] = None


class RepeatLastOrderOut(BaseModel):
    customer_id: UUID
    source_order_id: UUID
    source_order_number: str
    source_placed_at: datetime
    channel: str
    items: list[RepeatOrderItemPreview]
    ready_cart_items: list[dict[str, Any]]
    estimated_subtotal_minor: int
    has_out_of_stock: bool
    has_price_changes: bool
    warnings: list[str] = Field(default_factory=list)


class CallerLookupOut(BaseModel):
    found: bool
    query_phone: str
    lookup_ms: float
    customer: Optional[CustomerOut] = None
    addresses: list[CustomerAddressOut] = Field(default_factory=list)
    recent_orders: list[dict[str, Any]] = Field(default_factory=list)
    repeat_last_order: Optional[RepeatLastOrderOut] = None


# ---------------------------------------------------------------------------
# 2. Coupons & Aggregator-to-Direct Conversion Engine
# ---------------------------------------------------------------------------
class CouponCreate(BaseModel):
    code: str = Field(..., min_length=2, max_length=50)
    name_ar: str = Field(..., min_length=1, max_length=160)
    name_en: Optional[str] = Field(default=None, max_length=160)
    discount_type: Literal["percentage", "fixed_minor", "free_delivery"]
    discount_pct: Optional[Decimal] = Field(default=None, gt=0, le=100)
    discount_amount_minor: Optional[int] = Field(default=None, gt=0)
    min_order_minor: int = Field(default=0, ge=0)
    max_discount_minor: Optional[int] = Field(default=None, gt=0)
    is_aggregator_converter: bool = False
    source_aggregator: Optional[SalesChannel] = None
    aggregator_commission_pct_saved: Optional[Decimal] = Field(default=None, ge=0, le=100)
    target_customer_id: Optional[UUID] = None
    allowed_channels: list[str] = Field(
        default_factory=lambda: ["direct_web", "whatsapp_ai", "call_center"]
    )
    first_direct_order_only: bool = False
    usage_limit_total: Optional[int] = Field(default=None, ge=1)
    usage_limit_per_customer: int = Field(default=1, ge=1)
    valid_from: Optional[datetime] = None
    valid_until: Optional[datetime] = None
    is_active: bool = True

    @model_validator(mode="after")
    def validate_coupon_fields(self) -> "CouponCreate":
        if self.discount_type == "percentage" and self.discount_pct is None:
            raise ValueError("discount_pct is required for percentage coupons")
        if self.discount_type == "fixed_minor" and self.discount_amount_minor is None:
            raise ValueError("discount_amount_minor is required for fixed_minor coupons")
        if self.is_aggregator_converter and not self.source_aggregator:
            raise ValueError("source_aggregator is required when is_aggregator_converter=True")
        if self.is_aggregator_converter and self.aggregator_commission_pct_saved is None:
            self.aggregator_commission_pct_saved = Decimal("25.00")
        return self


class CouponOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    tenant_id: UUID
    code: str
    name_ar: str
    name_en: Optional[str] = None
    discount_type: str
    discount_pct: Optional[Decimal] = None
    discount_amount_minor: Optional[int] = None
    min_order_minor: int
    max_discount_minor: Optional[int] = None
    currency: str
    is_aggregator_converter: bool
    source_aggregator: Optional[str] = None
    aggregator_commission_pct_saved: Optional[Decimal] = None
    allowed_channels: list[str]
    first_direct_order_only: bool
    usage_limit_total: Optional[int] = None
    usage_limit_per_customer: int
    used_count: int
    is_active: bool
    promo_qr_url: Optional[str] = None
    created_at: datetime


class CouponValidateRequest(BaseModel):
    code: str
    channel: SalesChannel = "direct_web"
    subtotal_minor: int = Field(..., ge=0)
    delivery_fee_minor: int = Field(default=0, ge=0)
    customer_id: Optional[UUID] = None


class CouponValidateOut(BaseModel):
    valid: bool
    reason: Optional[str] = None
    coupon: Optional[CouponOut] = None
    discount_minor: int = 0
    adjusted_delivery_fee_minor: int = 0
    estimated_commission_saved_minor: int = 0


class AggregatorRoiOut(BaseModel):
    converted_orders_count: int
    converted_customers_count: int
    converted_gmv_minor: int
    total_promo_discounts_minor: int
    estimated_commission_saved_minor: int
    net_savings_after_discounts_minor: int
    currency: str = "EGP"
    by_source_aggregator: dict[str, dict[str, int]]
    headline_ar: str
    headline_en: str


# ---------------------------------------------------------------------------
# 3. Orders, Tax Waterfall, Snapshotting & Offline Sync
# ---------------------------------------------------------------------------
class OrderItemModifierInput(BaseModel):
    modifier_id: Optional[UUID] = None
    name_ar: Optional[str] = None
    name_en: Optional[str] = None
    price_minor: Optional[int] = Field(default=None, ge=0)
    quantity: int = Field(default=1, ge=1)


class OrderItemInput(BaseModel):
    product_id: UUID
    variant_id: Optional[UUID] = None
    quantity: Decimal = Field(default=Decimal("1"), gt=0)
    modifiers: list[OrderItemModifierInput] = Field(default_factory=list)
    modifier_ids: list[UUID] = Field(default_factory=list)
    combo_selections: list[dict[str, Any]] = Field(default_factory=list)
    guest_seat_label: Optional[str] = Field(default=None, max_length=60)
    special_instructions: Optional[str] = None
    discount_minor: int = Field(default=0, ge=0)


class OrderCreate(BaseModel):
    branch_id: Optional[UUID] = None
    channel: SalesChannel = "takeaway_pos"
    order_type: OrderType = "takeaway"
    items: list[OrderItemInput] = Field(..., min_length=1)
    customer_id: Optional[UUID] = None
    customer_phone: Optional[str] = None
    customer_name: Optional[str] = None
    delivery_address_id: Optional[UUID] = None
    delivery_address: Optional[CustomerAddressCreate] = None
    delivery_zone_id: Optional[UUID] = None
    table_id: Optional[UUID] = None
    table_session_id: Optional[UUID] = None
    shift_id: Optional[UUID] = None
    cash_drawer_session_id: Optional[UUID] = None
    coupon_code: Optional[str] = None
    manual_discount_minor: int = Field(default=0, ge=0)
    delivery_fee_minor: Optional[int] = Field(default=None, ge=0)
    packaging_fee_minor: int = Field(default=0, ge=0)
    tip_minor: int = Field(default=0, ge=0)
    tax_inclusive: Optional[bool] = None
    external_aggregator_order_ref: Optional[str] = None
    customer_notes: Optional[str] = None
    kitchen_notes: Optional[str] = None
    payment_method: Optional[str] = None
    mark_paid: bool = False
    is_cod: bool = True
    # Offline sync fields
    pos_terminal_id: Optional[str] = None
    local_offline_seq: Optional[int] = None
    client_idempotency_key: Optional[str] = None
    created_offline: bool = False
    offline_created_at: Optional[datetime] = None


class OrderItemOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    order_id: UUID
    product_id: UUID
    variant_id: Optional[UUID] = None
    station_id: Optional[UUID] = None
    item_name_ar_snapshot: str
    item_name_en_snapshot: str
    variant_name_ar_snapshot: Optional[str] = None
    variant_name_en_snapshot: Optional[str] = None
    sku_snapshot: Optional[str] = None
    quantity: Decimal
    unit_price_minor: int
    modifiers_unit_minor: int
    discount_minor: int
    line_total_minor: int
    unit_cost_snapshot_minor: int
    currency: str
    modifiers_snapshot: list[dict[str, Any]]
    combo_selections_snapshot: list[dict[str, Any]]
    kitchen_status: str
    guest_seat_label: Optional[str] = None
    special_instructions: Optional[str] = None
    sent_to_kitchen_at: Optional[datetime] = None
    ready_at: Optional[datetime] = None


class OrderOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    tenant_id: UUID
    branch_id: UUID
    order_number: str
    display_queue_number: Optional[int] = None
    pos_terminal_id: Optional[str] = None
    local_offline_seq: Optional[int] = None
    client_idempotency_key: Optional[str] = None
    created_offline: bool
    channel: str
    order_type: str
    status: str
    payment_status: str
    customer_id: Optional[UUID] = None
    table_id: Optional[UUID] = None
    table_session_id: Optional[UUID] = None
    coupon_id: Optional[UUID] = None
    subtotal_minor: int
    discount_minor: int
    service_charge_rate_pct_snapshot: Decimal
    service_charge_minor: int
    vat_rate_pct_snapshot: Decimal
    vat_minor: int
    tax_inclusive_snapshot: bool
    delivery_fee_minor: int
    packaging_fee_minor: int
    tip_minor: int
    total_minor: int
    estimated_commission_saved_minor: int
    currency: str
    loyalty_points_earned: int
    ereceipt_uuid: Optional[str] = None
    ereceipt_status: str
    customer_notes: Optional[str] = None
    kitchen_notes: Optional[str] = None
    cancel_reason: Optional[str] = None
    placed_at: datetime
    ready_at: Optional[datetime] = None
    completed_at: Optional[datetime] = None
    items: list[OrderItemOut] = Field(default_factory=list)


class OfflineSyncBatchRequest(BaseModel):
    pos_terminal_id: str = Field(default="POS-OFFLINE-1", max_length=64)
    orders: list[OrderCreate] = Field(..., min_length=1)


class OfflineSyncResultItem(BaseModel):
    client_idempotency_key: str
    local_offline_seq: Optional[int] = None
    order_id: UUID
    order_number: str
    total_minor: int
    deduplicated: bool


class OfflineSyncBatchOut(BaseModel):
    synced_count: int
    duplicate_count: int
    results: list[OfflineSyncResultItem]


class VoidRequest(BaseModel):
    reason: str = Field(..., min_length=2, max_length=300)
    supervisor_pin: str = Field(..., min_length=4, max_length=12)


class OrderStatusUpdate(BaseModel):
    status: Literal[
        "confirmed",
        "in_kitchen",
        "ready",
        "out_for_delivery",
        "completed",
        "cancelled",
    ]
    reason: Optional[str] = None


class OrderPaymentMarkRequest(BaseModel):
    method: str = "cash"
    amount_minor: Optional[int] = None


# ---------------------------------------------------------------------------
# 4. Dining Floor, Anti-Spam QR Sessions & Split Bills
# ---------------------------------------------------------------------------
class DiningZoneCreate(BaseModel):
    branch_id: Optional[UUID] = None
    name_ar: str = Field(..., min_length=1, max_length=120)
    name_en: str = Field(..., min_length=1, max_length=120)
    is_smoking: bool = False
    sort_order: int = 0


class DiningZoneOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    tenant_id: UUID
    branch_id: UUID
    name_ar: str
    name_en: str
    is_smoking: bool
    sort_order: int
    is_active: bool


class DiningTableCreate(BaseModel):
    branch_id: Optional[UUID] = None
    zone_id: UUID
    table_number: str = Field(..., min_length=1, max_length=30)
    capacity: int = Field(default=4, ge=1)
    qr_static_code: Optional[str] = None
    pos_x: int = 0
    pos_y: int = 0
    shape: Literal["rect", "round", "booth"] = "rect"


class DiningTableOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    tenant_id: UUID
    branch_id: UUID
    zone_id: UUID
    table_number: str
    capacity: int
    qr_static_code: str
    status: str
    merged_into_table_id: Optional[UUID] = None
    pos_x: int
    pos_y: int
    shape: str
    is_active: bool
    active_session: Optional[dict[str, Any]] = None
    open_bill_minor: int = 0
    pending_requests_count: int = 0


class TableMergeRequest(BaseModel):
    primary_table_id: UUID
    secondary_table_ids: list[UUID] = Field(..., min_length=1)


class TableTransferRequest(BaseModel):
    target_table_id: UUID


class TableReserveRequest(BaseModel):
    guest_name: str
    guest_phone: Optional[str] = None
    guest_count: int = Field(default=2, ge=1)
    reserved_for: Optional[str] = None
    notes: Optional[str] = None


class QrJoinSessionRequest(BaseModel):
    session_pin: Optional[str] = Field(default=None, max_length=8)
    guest_name: str = Field(default="ضيف", max_length=80)
    guest_count: int = Field(default=2, ge=1)
    device_id: Optional[str] = Field(default=None, max_length=80)
    client_latitude: Optional[Decimal] = None
    client_longitude: Optional[Decimal] = None


class QrSharedCartUpdateRequest(BaseModel):
    dynamic_token: str
    guest_name: str = Field(default="ضيف", max_length=80)
    product_id: UUID
    variant_id: Optional[UUID] = None
    item_name_ar: Optional[str] = None
    quantity: Decimal = Field(default=Decimal("1"), gt=0)
    unit_price_minor: Optional[int] = None
    modifiers: list[dict[str, Any]] = Field(default_factory=list)
    special_instructions: Optional[str] = None


class QrOrderSubmitRequest(BaseModel):
    dynamic_token: str
    session_pin: Optional[str] = None
    guest_name: str = Field(default="ضيف", max_length=80)
    items: list[OrderItemInput] = Field(..., min_length=1)
    customer_notes: Optional[str] = None
    client_latitude: Optional[Decimal] = None
    client_longitude: Optional[Decimal] = None


class QrServiceRequestCreate(BaseModel):
    dynamic_token: Optional[str] = None
    request_type: Literal["call_waiter", "ask_bill", "water_napkins", "other"]
    notes: Optional[str] = Field(default=None, max_length=255)


class SplitItemShareInput(BaseModel):
    guest_label: str = Field(default="ضيف", max_length=80)
    order_item_ids: list[UUID] = Field(..., min_length=1)
    tip_minor: int = Field(default=0, ge=0)


class SplitBillCreateRequest(BaseModel):
    split_mode: Literal["equal", "by_item"]
    parts: Optional[int] = Field(default=None, ge=2, le=50)
    item_shares: list[SplitItemShareInput] = Field(default_factory=list)

    @model_validator(mode="after")
    def check_split_params(self) -> "SplitBillCreateRequest":
        if self.split_mode == "equal" and not self.parts:
            raise ValueError("parts (>=2) is required when split_mode='equal'")
        if self.split_mode == "by_item" and not self.item_shares:
            raise ValueError("item_shares is required when split_mode='by_item'")
        return self


class OrderSplitOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    order_id: UUID
    split_index: int
    split_mode: str
    guest_label: Optional[str] = None
    allocated_items: list[dict[str, Any]]
    subtotal_minor: int
    tax_and_service_minor: int
    tip_minor: int
    amount_due_minor: int
    amount_paid_minor: int
    currency: str
    status: str


# ---------------------------------------------------------------------------
# 5. Delivery Zones, Driver Mini-PWA, External Fleet & Cash Settlements
# ---------------------------------------------------------------------------
class DeliveryZoneCreate(BaseModel):
    branch_id: Optional[UUID] = None
    name_ar: str = Field(..., min_length=1, max_length=120)
    name_en: str = Field(..., min_length=1, max_length=120)
    polygon_geojson: Optional[dict[str, Any]] = None
    delivery_fee_minor: int = Field(default=0, ge=0)
    min_order_minor: int = Field(default=0, ge=0)
    free_delivery_threshold_minor: Optional[int] = Field(default=None, ge=0)
    estimated_minutes: int = Field(default=45, gt=0)


class DeliveryZoneOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    tenant_id: UUID
    branch_id: UUID
    name_ar: str
    name_en: str
    polygon_geojson: Optional[dict[str, Any]] = None
    delivery_fee_minor: int
    min_order_minor: int
    free_delivery_threshold_minor: Optional[int] = None
    currency: str
    estimated_minutes: int
    is_active: bool


class DriverAssignRequest(BaseModel):
    driver_user_id: UUID


class DeliveryStatusUpdateRequest(BaseModel):
    status: Literal["picked_up", "en_route", "arrived", "delivered", "failed", "returned"]
    cod_collected_minor: Optional[int] = Field(default=None, ge=0)
    failure_reason: Optional[str] = None


class ExternalDispatchRequest(BaseModel):
    provider: Literal["bosta", "mylerz", "halan", "talabat_go", "custom_webhook"] = "bosta"
    dispatch_cost_minor: int = Field(default=3500, ge=0)
    notes: Optional[str] = None


class CashSettlementCreateRequest(BaseModel):
    branch_id: Optional[UUID] = None
    driver_user_id: UUID
    actual_amount_minor: int = Field(..., ge=0)
    delivery_ids: Optional[list[UUID]] = None
    cash_drawer_session_id: Optional[UUID] = None
    notes: Optional[str] = None


class CashSettlementOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    tenant_id: UUID
    branch_id: UUID
    settlement_number: str
    settlement_type: str
    driver_user_id: Optional[UUID] = None
    expected_amount_minor: int
    actual_amount_minor: int
    variance_minor: int
    currency: str
    orders_count: int
    received_by_user_id: UUID
    notes: Optional[str] = None
    settled_at: datetime
