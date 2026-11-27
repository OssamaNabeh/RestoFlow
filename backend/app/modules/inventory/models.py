"""SQLAlchemy 2.0 portable models for Domain 3: Inventory, Unit Conversions, BOM Recipes, Sub-Recipes & Purchasing."""

from __future__ import annotations

import uuid
from datetime import date, datetime, timezone
from decimal import Decimal
from typing import Optional

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    Computed,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    Uuid,
     event,
    DDL,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class MeasurementUnit(Base):
    """4.1 Hybrid Measurement Units (tenant_id IS NULL for global standard units: kg, g, L, ml, pcs)."""

    __tablename__ = "measurement_units"
    __table_args__ = (
        Index("idx_measurement_units_tenant_code", "tenant_id", "code"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    tenant_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("tenants.id", ondelete="CASCADE"), nullable=True
    )
    code: Mapped[str] = mapped_column(String(30), nullable=False)
    name_ar: Mapped[str] = mapped_column(String(80), nullable=False)
    name_en: Mapped[str] = mapped_column(String(80), nullable=False)
    dimension: Mapped[str] = mapped_column(String(30), nullable=False)  # weight | volume | count | packaging
    is_base_unit: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)


class UnitConversion(Base):
    """4.2 Unit Conversions (Purchase -> Stock -> Recipe, optional tenant_id for custom conversions)."""

    __tablename__ = "unit_conversions"
    __table_args__ = (
        CheckConstraint("factor > 0", name="chk_unit_conversion_positive_factor"),
        CheckConstraint("from_unit_id <> to_unit_id", name="chk_unit_conversion_distinct"),
        Index("idx_unit_conversions_lookup", "from_unit_id", "to_unit_id", "tenant_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    tenant_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("tenants.id", ondelete="CASCADE"), nullable=True
    )
    from_unit_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("measurement_units.id", ondelete="CASCADE"), nullable=False
    )
    to_unit_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("measurement_units.id", ondelete="CASCADE"), nullable=False
    )
    factor: Mapped[Decimal] = mapped_column(Numeric(14, 6), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)


class InventoryItem(Base):
    """4.3 Inventory Items (Raw Materials AND Prepared Sub-Recipes via is_prep_item)."""

    __tablename__ = "inventory_items"
    __table_args__ = (
        UniqueConstraint("tenant_id", "sku", name="uq_inventory_items_tenant_sku"),
        CheckConstraint("purchase_to_stock_factor > 0", name="chk_inv_purchase_to_stock_pos"),
        CheckConstraint("stock_to_recipe_factor > 0", name="chk_inv_stock_to_recipe_pos"),
        CheckConstraint("current_avg_cost_minor >= 0", name="chk_inv_avg_cost_nonneg"),
        CheckConstraint("last_purchase_cost_minor >= 0", name="chk_inv_last_cost_nonneg"),
        CheckConstraint("reorder_level >= 0", name="chk_inv_reorder_nonneg"),
        Index("idx_inventory_items_tenant_prep", "tenant_id", "is_prep_item", "is_active"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    tenant_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False
    )
    sku: Mapped[Optional[str]] = mapped_column(String(80), nullable=True)
    name_ar: Mapped[str] = mapped_column(String(180), nullable=False)
    name_en: Mapped[str] = mapped_column(String(180), nullable=False)
    category_name: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    is_prep_item: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    purchase_unit_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("measurement_units.id", ondelete="RESTRICT"), nullable=False
    )
    stock_unit_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("measurement_units.id", ondelete="RESTRICT"), nullable=False
    )
    recipe_unit_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("measurement_units.id", ondelete="RESTRICT"), nullable=False
    )
    purchase_to_stock_factor: Mapped[Decimal] = mapped_column(
        Numeric(14, 6), nullable=False, default=Decimal("1.000000")
    )
    stock_to_recipe_factor: Mapped[Decimal] = mapped_column(
        Numeric(14, 6), nullable=False, default=Decimal("1.000000")
    )
    current_avg_cost_minor: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    last_purchase_cost_minor: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    currency: Mapped[str] = mapped_column(String(3), nullable=False, default="EGP")
    cost_spike_alert_pct: Mapped[Decimal] = mapped_column(
        Numeric(5, 2), nullable=False, default=Decimal("10.00")
    )
    reorder_level: Mapped[Decimal] = mapped_column(
        Numeric(14, 4), nullable=False, default=Decimal("0.0000")
    )
    par_level: Mapped[Optional[Decimal]] = mapped_column(Numeric(14, 4), nullable=True)
    shelf_life_hours: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )


class BranchStock(Base):
    """4.4 Branch Stock Balances (Per-Branch On-Hand & Reserved Quantities in stock_unit)."""

    __tablename__ = "branch_stock"
    __table_args__ = (
        UniqueConstraint("branch_id", "inventory_item_id", name="uq_branch_stock_pair"),
        CheckConstraint("reserved_qty >= 0", name="chk_branch_stock_reserved_nonneg"),
        Index("idx_branch_stock_low_alert", "tenant_id", "branch_id", "inventory_item_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    tenant_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False
    )
    branch_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("branches.id", ondelete="CASCADE"), nullable=False
    )
    inventory_item_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("inventory_items.id", ondelete="CASCADE"), nullable=False
    )
    qty_on_hand: Mapped[Decimal] = mapped_column(
        Numeric(14, 4), nullable=False, default=Decimal("0.0000")
    )
    reserved_qty: Mapped[Decimal] = mapped_column(
        Numeric(14, 4), nullable=False, default=Decimal("0.0000")
    )
    reorder_level_override: Mapped[Optional[Decimal]] = mapped_column(Numeric(14, 4), nullable=True)
    last_counted_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )


class Recipe(Base):
    """4.5 Recipes / Bill of Materials (Menu Item/Variant OR Prepared Sub-Recipe)."""

    __tablename__ = "recipes"
    __table_args__ = (
        CheckConstraint("yield_qty > 0", name="chk_recipe_yield_pos"),
        CheckConstraint("theoretical_cost_minor >= 0", name="chk_recipe_cost_nonneg"),
        CheckConstraint(
            "(recipe_type = 'menu_item' AND product_id IS NOT NULL AND output_inventory_item_id IS NULL) "
            "OR (recipe_type = 'sub_recipe_prep' AND output_inventory_item_id IS NOT NULL AND product_id IS NULL AND variant_id IS NULL)",
            name="chk_recipe_target_exclusivity",
        ),
        Index("idx_recipes_tenant_product", "tenant_id", "product_id", "variant_id"),
        Index("idx_recipes_tenant_output_item", "tenant_id", "output_inventory_item_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    tenant_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False
    )
    name_ar: Mapped[str] = mapped_column(String(180), nullable=False)
    name_en: Mapped[Optional[str]] = mapped_column(String(180), nullable=True)
    recipe_type: Mapped[str] = mapped_column(String(30), nullable=False)  # menu_item | sub_recipe_prep
    product_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("products.id", ondelete="CASCADE"), nullable=True
    )
    variant_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("product_variants.id", ondelete="CASCADE"), nullable=True
    )
    output_inventory_item_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("inventory_items.id", ondelete="CASCADE"), nullable=True
    )
    yield_qty: Mapped[Decimal] = mapped_column(
        Numeric(14, 4), nullable=False, default=Decimal("1.0000")
    )
    yield_unit_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("measurement_units.id", ondelete="RESTRICT"), nullable=False
    )
    theoretical_cost_minor: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    currency: Mapped[str] = mapped_column(String(3), nullable=False, default="EGP")
    target_food_cost_pct: Mapped[Optional[Decimal]] = mapped_column(
        Numeric(5, 2), nullable=True, default=Decimal("35.00")
    )
    prep_instructions: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )


class RecipeIngredient(Base):
    """4.6 Recipe Ingredients (Consumes Raw Inventory Items OR Prepared Sub-Recipes)."""

    __tablename__ = "recipe_ingredients"
    __table_args__ = (
        UniqueConstraint("recipe_id", "inventory_item_id", name="uq_recipe_ingredient_item"),
        CheckConstraint("quantity > 0", name="chk_recipe_ing_qty_pos"),
        CheckConstraint("waste_pct >= 0 AND waste_pct < 100", name="chk_recipe_ing_waste_bounds"),
        Index("idx_recipe_ingredients_recipe", "tenant_id", "recipe_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    tenant_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False
    )
    recipe_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("recipes.id", ondelete="CASCADE"), nullable=False
    )
    inventory_item_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("inventory_items.id", ondelete="RESTRICT"), nullable=False
    )
    quantity: Mapped[Decimal] = mapped_column(Numeric(14, 6), nullable=False)
    unit_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("measurement_units.id", ondelete="RESTRICT"), nullable=False
    )
    waste_pct: Mapped[Decimal] = mapped_column(Numeric(5, 2), nullable=False, default=Decimal("0.00"))
    notes: Mapped[Optional[str]] = mapped_column(String(200), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)


class ModifierInventoryRule(Base):
    """4.7 Modifier Inventory Rules: add (+30g cheddar), remove (-20g onion), multiply (x2 patty)."""

    __tablename__ = "modifier_inventory_rules"
    __table_args__ = (
        CheckConstraint(
            "(action_type IN ('add', 'remove') AND qty_delta IS NOT NULL AND unit_id IS NOT NULL) "
            "OR (action_type = 'multiply' AND multiplier_factor IS NOT NULL)",
            name="chk_modifier_rule_params",
        ),
        Index("idx_modifier_inv_rules_modifier", "tenant_id", "modifier_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    tenant_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False
    )
    modifier_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("modifiers.id", ondelete="CASCADE"), nullable=False
    )
    product_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("products.id", ondelete="CASCADE"), nullable=True
    )
    inventory_item_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("inventory_items.id", ondelete="RESTRICT"), nullable=False
    )
    action_type: Mapped[str] = mapped_column(String(20), nullable=False)  # add | remove | multiply
    qty_delta: Mapped[Optional[Decimal]] = mapped_column(Numeric(14, 6), nullable=True)
    multiplier_factor: Mapped[Optional[Decimal]] = mapped_column(Numeric(14, 6), nullable=True)
    unit_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("measurement_units.id", ondelete="RESTRICT"), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)


class PrepBatch(Base):
    """4.8 Morning Kitchen Sub-Recipe Production Runs (e.g. 10L Signature Sauce)."""

    __tablename__ = "prep_batches"
    __table_args__ = (
        UniqueConstraint("branch_id", "batch_code", name="uq_prep_batches_branch_code"),
        CheckConstraint("planned_yield_qty > 0", name="chk_prep_planned_pos"),
        CheckConstraint("actual_yield_qty > 0", name="chk_prep_actual_pos"),
        Index("idx_prep_batches_branch_date", "tenant_id", "branch_id", "prepared_at"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    tenant_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False
    )
    branch_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("branches.id", ondelete="CASCADE"), nullable=False
    )
    recipe_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("recipes.id", ondelete="RESTRICT"), nullable=False
    )
    output_inventory_item_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("inventory_items.id", ondelete="RESTRICT"), nullable=False
    )
    batch_code: Mapped[str] = mapped_column(String(60), nullable=False)
    planned_yield_qty: Mapped[Decimal] = mapped_column(Numeric(14, 4), nullable=False)
    actual_yield_qty: Mapped[Decimal] = mapped_column(Numeric(14, 4), nullable=False)
    unit_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("measurement_units.id", ondelete="RESTRICT"), nullable=False
    )
    total_batch_cost_minor: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    unit_cost_minor: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    currency: Mapped[str] = mapped_column(String(3), nullable=False, default="EGP")
    prepared_by_user_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    expires_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    prepared_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)


class Supplier(Base):
    """4.9 Suppliers Directory."""

    __tablename__ = "suppliers"
    __table_args__ = (
        UniqueConstraint("tenant_id", "code", name="uq_suppliers_tenant_code"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    tenant_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False
    )
    code: Mapped[str] = mapped_column(String(40), nullable=False)
    name_ar: Mapped[str] = mapped_column(String(160), nullable=False)
    name_en: Mapped[Optional[str]] = mapped_column(String(160), nullable=True)
    contact_person: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    phone: Mapped[Optional[str]] = mapped_column(String(30), nullable=True)
    email: Mapped[Optional[str]] = mapped_column(String(160), nullable=True)
    tax_registration_number: Mapped[Optional[str]] = mapped_column(String(30), nullable=True)
    payment_terms_days: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    current_balance_minor: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    currency: Mapped[str] = mapped_column(String(3), nullable=False, default="EGP")
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )


class PurchaseOrder(Base):
    """4.10 Purchase Orders & Goods Receipts."""

    __tablename__ = "purchase_orders"
    __table_args__ = (
        UniqueConstraint("tenant_id", "po_number", name="uq_purchase_orders_number"),
        Index("idx_purchase_orders_branch_status", "tenant_id", "branch_id", "status", "created_at"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    tenant_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False
    )
    branch_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("branches.id", ondelete="RESTRICT"), nullable=False
    )
    supplier_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("suppliers.id", ondelete="RESTRICT"), nullable=False
    )
    po_number: Mapped[str] = mapped_column(String(50), nullable=False)
    status: Mapped[str] = mapped_column(String(30), nullable=False, default="draft")
    supplier_invoice_number: Mapped[Optional[str]] = mapped_column(String(80), nullable=True)
    supplier_invoice_image_url: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    subtotal_minor: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    discount_minor: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    vat_minor: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    total_minor: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    currency: Mapped[str] = mapped_column(String(3), nullable=False, default="EGP")
    created_by_user_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    received_by_user_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    expected_delivery_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    received_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )


class PurchaseOrderItem(Base):
    """4.11 Purchase Order Line Items."""

    __tablename__ = "purchase_order_items"
    __table_args__ = (
        CheckConstraint("ordered_qty > 0", name="chk_poi_ordered_pos"),
        CheckConstraint("received_qty >= 0", name="chk_poi_received_nonneg"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    tenant_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False
    )
    purchase_order_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("purchase_orders.id", ondelete="CASCADE"), nullable=False
    )
    inventory_item_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("inventory_items.id", ondelete="RESTRICT"), nullable=False
    )
    ordered_qty: Mapped[Decimal] = mapped_column(Numeric(14, 4), nullable=False)
    received_qty: Mapped[Decimal] = mapped_column(
        Numeric(14, 4), nullable=False, default=Decimal("0.0000")
    )
    purchase_unit_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("measurement_units.id", ondelete="RESTRICT"), nullable=False
    )
    conversion_to_stock_factor: Mapped[Decimal] = mapped_column(
        Numeric(14, 6), nullable=False, default=Decimal("1.000000")
    )
    unit_cost_minor: Mapped[int] = mapped_column(BigInteger, nullable=False)
    line_total_minor: Mapped[int] = mapped_column(BigInteger, nullable=False)
    currency: Mapped[str] = mapped_column(String(3), nullable=False, default="EGP")
    expiry_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)


class StockTransfer(Base):
    """4.12 Inter-Branch Stock Transfers (draft -> in_transit -> received)."""

    __tablename__ = "stock_transfers"
    __table_args__ = (
        UniqueConstraint("tenant_id", "transfer_number", name="uq_stock_transfers_number"),
        CheckConstraint("from_branch_id <> to_branch_id", name="chk_stock_transfer_branches"),
        Index("idx_stock_transfers_branches", "tenant_id", "from_branch_id", "to_branch_id", "status"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    tenant_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False
    )
    transfer_number: Mapped[str] = mapped_column(String(50), nullable=False)
    from_branch_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("branches.id", ondelete="RESTRICT"), nullable=False
    )
    to_branch_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("branches.id", ondelete="RESTRICT"), nullable=False
    )
    status: Mapped[str] = mapped_column(String(30), nullable=False, default="draft")
    requested_by_user_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    dispatched_by_user_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    received_by_user_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    dispatched_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    received_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )


class StockTransferItem(Base):
    """4.13 Inter-Branch Stock Transfer Items."""

    __tablename__ = "stock_transfer_items"
    __table_args__ = (
        CheckConstraint("sent_qty > 0", name="chk_sti_sent_pos"),
        CheckConstraint("received_qty >= 0", name="chk_sti_received_nonneg"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    tenant_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False
    )
    stock_transfer_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("stock_transfers.id", ondelete="CASCADE"), nullable=False
    )
    inventory_item_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("inventory_items.id", ondelete="RESTRICT"), nullable=False
    )
    unit_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("measurement_units.id", ondelete="RESTRICT"), nullable=False
    )
    sent_qty: Mapped[Decimal] = mapped_column(Numeric(14, 4), nullable=False)
    received_qty: Mapped[Decimal] = mapped_column(
        Numeric(14, 4), nullable=False, default=Decimal("0.0000")
    )
    unit_cost_snapshot_minor: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    currency: Mapped[str] = mapped_column(String(3), nullable=False, default="EGP")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)


class WasteLog(Base):
    """4.14 Waste & Spoilage Logs."""

    __tablename__ = "waste_logs"
    __table_args__ = (
        CheckConstraint("quantity > 0", name="chk_waste_qty_pos"),
        Index("idx_waste_logs_branch_date", "tenant_id", "branch_id", "logged_at"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    tenant_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False
    )
    branch_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("branches.id", ondelete="CASCADE"), nullable=False
    )
    inventory_item_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("inventory_items.id", ondelete="RESTRICT"), nullable=False
    )
    quantity: Mapped[Decimal] = mapped_column(Numeric(14, 4), nullable=False)
    unit_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("measurement_units.id", ondelete="RESTRICT"), nullable=False
    )
    reason: Mapped[str] = mapped_column(String(40), nullable=False)
    cost_loss_minor: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    currency: Mapped[str] = mapped_column(String(3), nullable=False, default="EGP")
    reported_by_user_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    approved_by_user_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    logged_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)


class StockCount(Base):
    """4.15 Periodic Blind Stocktaking Sessions."""

    __tablename__ = "stock_counts"
    __table_args__ = (
        UniqueConstraint("tenant_id", "count_number", name="uq_stock_counts_number"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    tenant_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False
    )
    branch_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("branches.id", ondelete="CASCADE"), nullable=False
    )
    count_number: Mapped[str] = mapped_column(String(50), nullable=False)
    status: Mapped[str] = mapped_column(String(30), nullable=False, default="in_progress")
    counted_by_user_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    approved_by_user_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    total_variance_cost_minor: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    currency: Mapped[str] = mapped_column(String(3), nullable=False, default="EGP")
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)
    completed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )


class StockCountItem(Base):
    """4.16 Periodic Stocktaking Line Items (Theoretical vs Actual Variance)."""

    __tablename__ = "stock_count_items"
    __table_args__ = (
        UniqueConstraint("stock_count_id", "inventory_item_id", name="uq_stock_count_item_pair"),
        CheckConstraint("actual_qty >= 0", name="chk_sci_actual_nonneg"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    tenant_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False
    )
    stock_count_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("stock_counts.id", ondelete="CASCADE"), nullable=False
    )
    inventory_item_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("inventory_items.id", ondelete="RESTRICT"), nullable=False
    )
    unit_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("measurement_units.id", ondelete="RESTRICT"), nullable=False
    )
    theoretical_qty: Mapped[Decimal] = mapped_column(Numeric(14, 4), nullable=False)
    actual_qty: Mapped[Decimal] = mapped_column(Numeric(14, 4), nullable=False)
    variance_qty: Mapped[Decimal] = mapped_column(
        Numeric(14, 4), Computed("actual_qty - theoretical_qty", persisted=True)
    )
    unit_cost_snapshot_minor: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    variance_cost_minor: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    currency: Mapped[str] = mapped_column(String(3), nullable=False, default="EGP")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)


class StockMovement(Base):
    """4.17 Immutable Stock Movements Ledger (Every Stock Change Appends Here)."""

    __tablename__ = "stock_movements"
    __table_args__ = (
        CheckConstraint("qty_change <> 0", name="chk_stock_movement_nonzero"),
        Index("idx_stock_movements_item_ledger", "tenant_id", "branch_id", "inventory_item_id", "created_at"),
        Index("idx_stock_movements_ref", "tenant_id", "reference_type", "reference_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    tenant_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False
    )
    branch_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("branches.id", ondelete="CASCADE"), nullable=False
    )
    inventory_item_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("inventory_items.id", ondelete="RESTRICT"), nullable=False
    )
    movement_type: Mapped[str] = mapped_column(String(40), nullable=False)
    qty_change: Mapped[Decimal] = mapped_column(Numeric(14, 6), nullable=False)
    balance_after: Mapped[Decimal] = mapped_column(Numeric(14, 4), nullable=False)
    unit_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("measurement_units.id", ondelete="RESTRICT"), nullable=False
    )
    unit_cost_minor: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    total_cost_minor: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    currency: Mapped[str] = mapped_column(String(3), nullable=False, default="EGP")
    reference_type: Mapped[str] = mapped_column(String(50), nullable=False)
    reference_id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), nullable=False)
    actor_user_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    notes: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)


# ORM-level immutability guard
@event.listens_for(StockMovement, "before_update")
def _prevent_stock_movement_update(mapper, connection, target) -> None:
    raise ValueError("RestoFlow Security Policy: stock_movements is an immutable append-only ledger; UPDATE is prohibited.")


@event.listens_for(StockMovement, "before_delete")
def _prevent_stock_movement_delete(mapper, connection, target) -> None:
    raise ValueError("RestoFlow Security Policy: stock_movements is an immutable append-only ledger; DELETE is prohibited.")


# Database-level trigger immutability guard (SQLite + PostgreSQL)
event.listen(
    StockMovement.__table__,
    "after_create",
    DDL(
        "CREATE TRIGGER IF NOT EXISTS trg_stock_movements_no_update "
        "BEFORE UPDATE ON stock_movements "
        "BEGIN SELECT RAISE(ABORT, 'RestoFlow Security Policy: stock_movements is immutable; UPDATE prohibited.'); END;"
    ).execute_if(dialect="sqlite"),
)
event.listen(
    StockMovement.__table__,
    "after_create",
    DDL(
        "CREATE TRIGGER IF NOT EXISTS trg_stock_movements_no_delete "
        "BEFORE DELETE ON stock_movements "
        "BEGIN SELECT RAISE(ABORT, 'RestoFlow Security Policy: stock_movements is immutable; DELETE prohibited.'); END;"
    ).execute_if(dialect="sqlite"),
)
event.listen(
    StockMovement.__table__,
    "after_create",
    DDL(
        "CREATE OR REPLACE FUNCTION trigger_prevent_stock_movement_mutation() RETURNS TRIGGER AS $$ "
        "BEGIN RAISE EXCEPTION 'RestoFlow Security Policy: stock_movements is immutable; % prohibited.', TG_OP; END; "
        "$$ LANGUAGE plpgsql; "
        "DROP TRIGGER IF EXISTS trg_stock_movements_immutable ON stock_movements; "
        "CREATE TRIGGER trg_stock_movements_immutable BEFORE UPDATE OR DELETE ON stock_movements "
        "FOR EACH ROW EXECUTE FUNCTION trigger_prevent_stock_movement_mutation();"
    ).execute_if(dialect="postgresql"),
)
