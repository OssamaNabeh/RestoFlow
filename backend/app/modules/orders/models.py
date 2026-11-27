"""SQLAlchemy 2.0 ORM Models for RestoFlow Operations & Orders (Domain 4 + Cash Settlements).

Strictly aligned 1-to-1 with `docs/schema.sql` using portable column types
compatible with both PostgreSQL 16 (RLS + asyncpg) and SQLite (aiosqlite).
Avoids cross-module Python `relationship()` imports to prevent circular mappers.
"""

from __future__ import annotations

import uuid
from datetime import datetime, timezone
from decimal import Decimal
from typing import Any, Optional

from sqlalchemy import (
    BigInteger,
    Boolean,
    Computed,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    JSON,
    Numeric,
    SmallInteger,
    String,
    Text,
    UniqueConstraint,
    Uuid,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class DiningZone(Base):
    __tablename__ = "dining_zones"
    __table_args__ = (
        Index("idx_dining_zones_branch", "tenant_id", "branch_id", "is_active"),
        {"extend_existing": True},
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    tenant_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False, index=True
    )
    branch_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("branches.id", ondelete="CASCADE"), nullable=False, index=True
    )
    name_ar: Mapped[str] = mapped_column(String(120), nullable=False)
    name_en: Mapped[str] = mapped_column(String(120), nullable=False)
    is_smoking: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )


class DiningTable(Base):
    __tablename__ = "dining_tables"
    __table_args__ = (
        UniqueConstraint("branch_id", "table_number", name="uq_dining_tables_branch_number"),
        Index("idx_dining_tables_branch_status", "tenant_id", "branch_id", "status"),
        {"extend_existing": True},
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    tenant_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False, index=True
    )
    branch_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("branches.id", ondelete="CASCADE"), nullable=False, index=True
    )
    zone_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("dining_zones.id", ondelete="RESTRICT"), nullable=False
    )
    table_number: Mapped[str] = mapped_column(String(30), nullable=False)
    capacity: Mapped[int] = mapped_column(SmallInteger, nullable=False, default=4)
    qr_static_code: Mapped[str] = mapped_column(String(80), nullable=False, unique=True, index=True)
    status: Mapped[str] = mapped_column(String(30), nullable=False, default="available")
    merged_into_table_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        Uuid, ForeignKey("dining_tables.id", ondelete="SET NULL"), nullable=True
    )
    pos_x: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    pos_y: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    shape: Mapped[str] = mapped_column(String(20), nullable=False, default="rect")
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )


class TableSession(Base):
    __tablename__ = "table_sessions"
    __table_args__ = (
        Index("idx_table_sessions_table_status", "tenant_id", "table_id", "status"),
        {"extend_existing": True},
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    tenant_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False, index=True
    )
    branch_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("branches.id", ondelete="CASCADE"), nullable=False, index=True
    )
    table_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("dining_tables.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    session_pin: Mapped[str] = mapped_column(String(8), nullable=False)
    dynamic_token: Mapped[str] = mapped_column(String(128), nullable=False, unique=True, index=True)
    status: Mapped[str] = mapped_column(String(30), nullable=False, default="pending_approval")
    requires_staff_approval: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    approved_by_user_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        Uuid, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    approved_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    geofence_verified: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    client_latitude: Mapped[Optional[Decimal]] = mapped_column(Numeric(10, 7), nullable=True)
    client_longitude: Mapped[Optional[Decimal]] = mapped_column(Numeric(10, 7), nullable=True)
    guest_count: Mapped[int] = mapped_column(SmallInteger, nullable=False, default=1)
    shared_participants: Mapped[list[dict[str, Any]]] = mapped_column(
        JSON, nullable=False, default=list
    )
    opened_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow
    )
    expires_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    closed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )


class TableServiceRequest(Base):
    __tablename__ = "table_service_requests"
    __table_args__ = (
        Index("idx_table_service_req_branch_status", "tenant_id", "branch_id", "status"),
        {"extend_existing": True},
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    tenant_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False, index=True
    )
    branch_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("branches.id", ondelete="CASCADE"), nullable=False, index=True
    )
    table_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("dining_tables.id", ondelete="CASCADE"), nullable=False
    )
    table_session_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        Uuid, ForeignKey("table_sessions.id", ondelete="CASCADE"), nullable=True
    )
    request_type: Mapped[str] = mapped_column(String(30), nullable=False)
    status: Mapped[str] = mapped_column(String(30), nullable=False, default="pending")
    acknowledged_by_user_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        Uuid, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    acknowledged_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    resolved_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    notes: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow
    )


class DeliveryZone(Base):
    __tablename__ = "delivery_zones"
    __table_args__ = (
        Index("idx_delivery_zones_branch", "tenant_id", "branch_id", "is_active"),
        {"extend_existing": True},
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    tenant_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False, index=True
    )
    branch_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("branches.id", ondelete="CASCADE"), nullable=False, index=True
    )
    name_ar: Mapped[str] = mapped_column(String(120), nullable=False)
    name_en: Mapped[str] = mapped_column(String(120), nullable=False)
    polygon_geojson: Mapped[Optional[dict[str, Any]]] = mapped_column(JSON, nullable=True)
    delivery_fee_minor: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    min_order_minor: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    free_delivery_threshold_minor: Mapped[Optional[int]] = mapped_column(BigInteger, nullable=True)
    currency: Mapped[str] = mapped_column(String(3), nullable=False, default="EGP")
    estimated_minutes: Mapped[int] = mapped_column(SmallInteger, nullable=False, default=45)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )


class Customer(Base):
    __tablename__ = "customers"
    __table_args__ = (
        UniqueConstraint("tenant_id", "phone", name="uq_customers_tenant_phone"),
        Index("idx_customers_tenant_phone_lookup", "tenant_id", "phone"),
        {"extend_existing": True},
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    tenant_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False, index=True
    )
    phone: Mapped[str] = mapped_column(String(30), nullable=False)
    full_name: Mapped[Optional[str]] = mapped_column(String(160), nullable=True)
    email: Mapped[Optional[str]] = mapped_column(String(160), nullable=True)
    loyalty_points_balance: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    loyalty_tier: Mapped[str] = mapped_column(String(20), nullable=False, default="bronze")
    total_orders_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    total_spent_minor: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    currency: Mapped[str] = mapped_column(String(3), nullable=False, default="EGP")
    preferred_locale: Mapped[str] = mapped_column(String(5), nullable=False, default="ar")
    marketing_opt_in: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    last_order_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )


class CustomerAddress(Base):
    __tablename__ = "customer_addresses"
    __table_args__ = (
        Index("idx_customer_addresses_customer", "tenant_id", "customer_id"),
        {"extend_existing": True},
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    tenant_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False, index=True
    )
    customer_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("customers.id", ondelete="CASCADE"), nullable=False, index=True
    )
    delivery_zone_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        Uuid, ForeignKey("delivery_zones.id", ondelete="SET NULL"), nullable=True
    )
    label: Mapped[str] = mapped_column(String(60), nullable=False, default="المنزل")
    city: Mapped[str] = mapped_column(String(80), nullable=False, default="Cairo")
    area: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    street: Mapped[str] = mapped_column(String(200), nullable=False)
    building: Mapped[Optional[str]] = mapped_column(String(60), nullable=True)
    floor: Mapped[Optional[str]] = mapped_column(String(30), nullable=True)
    apartment: Mapped[Optional[str]] = mapped_column(String(30), nullable=True)
    landmark: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    latitude: Mapped[Optional[Decimal]] = mapped_column(Numeric(10, 7), nullable=True)
    longitude: Mapped[Optional[Decimal]] = mapped_column(Numeric(10, 7), nullable=True)
    is_default: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )


class Coupon(Base):
    __tablename__ = "coupons"
    __table_args__ = (
        UniqueConstraint("tenant_id", "code", name="uq_coupons_tenant_code"),
        Index("idx_coupons_tenant_converter", "tenant_id", "is_aggregator_converter", "is_active"),
        {"extend_existing": True},
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    tenant_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False, index=True
    )
    code: Mapped[str] = mapped_column(String(50), nullable=False)
    name_ar: Mapped[str] = mapped_column(String(160), nullable=False)
    name_en: Mapped[Optional[str]] = mapped_column(String(160), nullable=True)
    discount_type: Mapped[str] = mapped_column(String(30), nullable=False)
    discount_pct: Mapped[Optional[Decimal]] = mapped_column(Numeric(5, 2), nullable=True)
    discount_amount_minor: Mapped[Optional[int]] = mapped_column(BigInteger, nullable=True)
    min_order_minor: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    max_discount_minor: Mapped[Optional[int]] = mapped_column(BigInteger, nullable=True)
    currency: Mapped[str] = mapped_column(String(3), nullable=False, default="EGP")
    is_aggregator_converter: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    source_aggregator: Mapped[Optional[str]] = mapped_column(String(40), nullable=True)
    aggregator_commission_pct_saved: Mapped[Optional[Decimal]] = mapped_column(
        Numeric(5, 2), nullable=True
    )
    target_customer_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        Uuid, ForeignKey("customers.id", ondelete="SET NULL"), nullable=True
    )
    allowed_channels: Mapped[list[str]] = mapped_column(
        JSON, nullable=False, default=lambda: ["direct_web", "whatsapp_ai", "call_center"]
    )
    first_direct_order_only: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    usage_limit_total: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    usage_limit_per_customer: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    used_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    valid_from: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    valid_until: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )


class Order(Base):
    __tablename__ = "orders"
    __table_args__ = (
        UniqueConstraint("branch_id", "order_number", name="uq_orders_branch_order_number"),
        UniqueConstraint("tenant_id", "client_idempotency_key", name="uq_orders_tenant_idempotency"),
        Index("idx_orders_branch_status_placed", "tenant_id", "branch_id", "status", "placed_at"),
        Index("idx_orders_customer_repeat_last", "tenant_id", "customer_id", "placed_at"),
        {"extend_existing": True},
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    tenant_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False, index=True
    )
    branch_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("branches.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    order_number: Mapped[str] = mapped_column(String(40), nullable=False)
    display_queue_number: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)

    # Offline-First Cashier PWA Outbox Sync & Deduplication
    pos_terminal_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    local_offline_seq: Mapped[Optional[int]] = mapped_column(BigInteger, nullable=True)
    client_idempotency_key: Mapped[Optional[str]] = mapped_column(String(128), nullable=True)
    created_offline: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    offline_created_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    synced_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)

    # Channel, Type & Context References
    channel: Mapped[str] = mapped_column(String(40), nullable=False)
    order_type: Mapped[str] = mapped_column(String(30), nullable=False)
    status: Mapped[str] = mapped_column(String(30), nullable=False, default="confirmed")
    payment_status: Mapped[str] = mapped_column(String(30), nullable=False, default="unpaid")
    price_list_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        Uuid, ForeignKey("price_lists.id", ondelete="SET NULL"), nullable=True
    )
    customer_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        Uuid, ForeignKey("customers.id", ondelete="SET NULL"), nullable=True, index=True
    )
    delivery_address_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        Uuid, ForeignKey("customer_addresses.id", ondelete="SET NULL"), nullable=True
    )
    table_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        Uuid, ForeignKey("dining_tables.id", ondelete="SET NULL"), nullable=True
    )
    table_session_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        Uuid, ForeignKey("table_sessions.id", ondelete="SET NULL"), nullable=True
    )
    shift_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        Uuid, ForeignKey("shifts.id", ondelete="SET NULL"), nullable=True
    )
    cash_drawer_session_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        Uuid, ForeignKey("cash_drawer_sessions.id", ondelete="SET NULL"), nullable=True
    )
    cashier_user_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        Uuid, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    coupon_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        Uuid, ForeignKey("coupons.id", ondelete="SET NULL"), nullable=True
    )

    # Financial Waterfall in Minor Units (Egyptian Piasters)
    subtotal_minor: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    discount_minor: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    service_charge_rate_pct_snapshot: Mapped[Decimal] = mapped_column(
        Numeric(5, 2), nullable=False, default=Decimal("0.00")
    )
    service_charge_minor: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    vat_rate_pct_snapshot: Mapped[Decimal] = mapped_column(
        Numeric(5, 2), nullable=False, default=Decimal("14.00")
    )
    vat_minor: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    tax_inclusive_snapshot: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    delivery_fee_minor: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    packaging_fee_minor: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    tip_minor: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    total_minor: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)

    # Aggregator-to-Direct ROI Counter
    estimated_commission_saved_minor: Mapped[int] = mapped_column(
        BigInteger, nullable=False, default=0
    )
    currency: Mapped[str] = mapped_column(String(3), nullable=False, default="EGP")

    # Loyalty Hooks
    loyalty_points_earned: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    loyalty_points_redeemed: Mapped[int] = mapped_column(Integer, nullable=False, default=0)

    # Egyptian Tax Authority (ETA) E-Receipt Readiness Hooks
    ereceipt_uuid: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    ereceipt_long_id: Mapped[Optional[str]] = mapped_column(String(160), nullable=True)
    ereceipt_status: Mapped[str] = mapped_column(
        String(30), nullable=False, default="not_applicable"
    )
    ereceipt_submitted_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    ereceipt_response_payload: Mapped[Optional[dict[str, Any]]] = mapped_column(JSON, nullable=True)

    # Lifecycle Timestamps & Notes
    external_aggregator_order_ref: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    customer_notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    kitchen_notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    cancel_reason: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    placed_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow
    )
    accepted_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    ready_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    completed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    cancelled_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )


class OrderItem(Base):
    __tablename__ = "order_items"
    __table_args__ = (
        Index("idx_order_items_order", "tenant_id", "order_id"),
        Index("idx_order_items_kds_queue", "tenant_id", "branch_id", "station_id", "kitchen_status"),
        {"extend_existing": True},
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    tenant_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False, index=True
    )
    branch_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("branches.id", ondelete="CASCADE"), nullable=False, index=True
    )
    order_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("orders.id", ondelete="CASCADE"), nullable=False, index=True
    )
    product_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("products.id", ondelete="RESTRICT"), nullable=False
    )
    variant_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        Uuid, ForeignKey("product_variants.id", ondelete="RESTRICT"), nullable=True
    )
    station_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        Uuid, ForeignKey("kitchen_stations.id", ondelete="SET NULL"), nullable=True
    )

    # Frozen Historical Snapshots at Moment of Sale
    item_name_ar_snapshot: Mapped[str] = mapped_column(String(200), nullable=False)
    item_name_en_snapshot: Mapped[str] = mapped_column(String(200), nullable=False)
    variant_name_ar_snapshot: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    variant_name_en_snapshot: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    sku_snapshot: Mapped[Optional[str]] = mapped_column(String(80), nullable=True)
    quantity: Mapped[Decimal] = mapped_column(
        Numeric(14, 4), nullable=False, default=Decimal("1.0000")
    )
    unit_price_minor: Mapped[int] = mapped_column(BigInteger, nullable=False)
    modifiers_unit_minor: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    discount_minor: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    line_total_minor: Mapped[int] = mapped_column(BigInteger, nullable=False)
    unit_cost_snapshot_minor: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    currency: Mapped[str] = mapped_column(String(3), nullable=False, default="EGP")
    modifiers_snapshot: Mapped[list[dict[str, Any]]] = mapped_column(
        JSON, nullable=False, default=list
    )
    combo_selections_snapshot: Mapped[list[dict[str, Any]]] = mapped_column(
        JSON, nullable=False, default=list
    )

    # KDS Lifecycle & SLA Tracking
    kitchen_status: Mapped[str] = mapped_column(String(30), nullable=False, default="queued")
    guest_seat_label: Mapped[Optional[str]] = mapped_column(String(60), nullable=True)
    special_instructions: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    sent_to_kitchen_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    started_preparing_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    ready_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    served_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )


class OrderSplit(Base):
    __tablename__ = "order_splits"
    __table_args__ = (
        UniqueConstraint("order_id", "split_index", name="uq_order_splits_index"),
        {"extend_existing": True},
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    tenant_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False, index=True
    )
    branch_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("branches.id", ondelete="CASCADE"), nullable=False, index=True
    )
    order_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("orders.id", ondelete="CASCADE"), nullable=False, index=True
    )
    table_session_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        Uuid, ForeignKey("table_sessions.id", ondelete="SET NULL"), nullable=True
    )
    split_index: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    split_mode: Mapped[str] = mapped_column(String(30), nullable=False)
    guest_label: Mapped[Optional[str]] = mapped_column(String(80), nullable=True)
    allocated_items: Mapped[list[dict[str, Any]]] = mapped_column(
        JSON, nullable=False, default=list
    )
    subtotal_minor: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    tax_and_service_minor: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    tip_minor: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    amount_due_minor: Mapped[int] = mapped_column(BigInteger, nullable=False)
    amount_paid_minor: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    currency: Mapped[str] = mapped_column(String(3), nullable=False, default="EGP")
    status: Mapped[str] = mapped_column(String(30), nullable=False, default="unpaid")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )


class Delivery(Base):
    __tablename__ = "deliveries"
    __table_args__ = (
        Index("idx_deliveries_driver_active", "tenant_id", "driver_user_id", "status"),
        {"extend_existing": True},
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    tenant_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False, index=True
    )
    branch_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("branches.id", ondelete="CASCADE"), nullable=False, index=True
    )
    order_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("orders.id", ondelete="CASCADE"), nullable=False, unique=True, index=True
    )
    delivery_zone_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        Uuid, ForeignKey("delivery_zones.id", ondelete="SET NULL"), nullable=True
    )
    dispatch_provider: Mapped[str] = mapped_column(String(40), nullable=False, default="in_house")
    external_dispatch_ref: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    external_tracking_url: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    dispatch_cost_minor: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    driver_user_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        Uuid, ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True
    )
    customer_address_snapshot: Mapped[dict[str, Any]] = mapped_column(
        JSON, nullable=False, default=dict
    )
    google_maps_url: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(String(40), nullable=False, default="pending_assignment")
    is_cod: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    cod_expected_minor: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    cod_collected_minor: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    cod_status: Mapped[str] = mapped_column(
        String(40), nullable=False, default="pending_collection"
    )
    currency: Mapped[str] = mapped_column(String(3), nullable=False, default="EGP")
    assigned_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    picked_up_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    delivered_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    failure_reason: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )


class LoyaltyTransaction(Base):
    __tablename__ = "loyalty_transactions"
    __table_args__ = (
        Index("idx_loyalty_tx_customer", "tenant_id", "customer_id"),
        {"extend_existing": True},
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    tenant_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False, index=True
    )
    customer_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("customers.id", ondelete="CASCADE"), nullable=False, index=True
    )
    order_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        Uuid, ForeignKey("orders.id", ondelete="SET NULL"), nullable=True
    )
    points_delta: Mapped[int] = mapped_column(Integer, nullable=False)
    balance_after: Mapped[int] = mapped_column(Integer, nullable=False)
    reason: Mapped[str] = mapped_column(String(100), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow
    )


class CustomerReview(Base):
    __tablename__ = "customer_reviews"
    __table_args__ = (
        Index("idx_customer_reviews_branch", "tenant_id", "branch_id"),
        {"extend_existing": True},
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    tenant_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False, index=True
    )
    branch_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("branches.id", ondelete="CASCADE"), nullable=False, index=True
    )
    order_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("orders.id", ondelete="CASCADE"), nullable=False, unique=True
    )
    customer_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        Uuid, ForeignKey("customers.id", ondelete="SET NULL"), nullable=True
    )
    overall_rating: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    food_rating: Mapped[Optional[int]] = mapped_column(SmallInteger, nullable=True)
    service_rating: Mapped[Optional[int]] = mapped_column(SmallInteger, nullable=True)
    delivery_rating: Mapped[Optional[int]] = mapped_column(SmallInteger, nullable=True)
    comment: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    ai_sentiment_label: Mapped[Optional[str]] = mapped_column(String(20), nullable=True)
    ai_sentiment_score: Mapped[Optional[Decimal]] = mapped_column(Numeric(4, 3), nullable=True)
    public_reply: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    replied_by_user_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        Uuid, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    replied_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    is_published: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )


class CashSettlement(Base):
    __tablename__ = "cash_settlements"
    __table_args__ = (
        UniqueConstraint("branch_id", "settlement_number", name="uq_cash_settlements_branch_num"),
        Index("idx_cash_settlements_driver", "tenant_id", "driver_user_id", "settled_at"),
        {"extend_existing": True},
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    tenant_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False, index=True
    )
    branch_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("branches.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    settlement_number: Mapped[str] = mapped_column(String(50), nullable=False)
    settlement_type: Mapped[str] = mapped_column(String(40), nullable=False, default="driver_cod")
    driver_user_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        Uuid, ForeignKey("users.id", ondelete="RESTRICT"), nullable=True, index=True
    )
    cash_drawer_session_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        Uuid, ForeignKey("cash_drawer_sessions.id", ondelete="SET NULL"), nullable=True
    )
    expected_amount_minor: Mapped[int] = mapped_column(BigInteger, nullable=False)
    actual_amount_minor: Mapped[int] = mapped_column(BigInteger, nullable=False)
    variance_minor: Mapped[int] = mapped_column(
        BigInteger,
        Computed("actual_amount_minor - expected_amount_minor", persisted=True),
        nullable=False,
    )
    currency: Mapped[str] = mapped_column(String(3), nullable=False, default="EGP")
    orders_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    received_by_user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("users.id", ondelete="RESTRICT"), nullable=False
    )
    notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    settled_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow
    )


class CashSettlementOrder(Base):
    __tablename__ = "cash_settlement_orders"
    __table_args__ = (
        UniqueConstraint("settlement_id", "order_id", name="uq_settlement_order_pair"),
        {"extend_existing": True},
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    tenant_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False, index=True
    )
    settlement_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("cash_settlements.id", ondelete="CASCADE"), nullable=False, index=True
    )
    order_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("orders.id", ondelete="RESTRICT"), nullable=False
    )
    delivery_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        Uuid, ForeignKey("deliveries.id", ondelete="RESTRICT"), nullable=True, unique=True
    )
    amount_minor: Mapped[int] = mapped_column(BigInteger, nullable=False)
    currency: Mapped[str] = mapped_column(String(3), nullable=False, default="EGP")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow
    )
