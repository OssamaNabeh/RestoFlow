"""Pydantic v2 schemas for Domain 3: Inventory, 3-Tier Unit Conversions, Recipes (BOM), Sub-Recipes & Purchasing."""

from __future__ import annotations

import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Any, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field


# ============================================================================
# 1. Measurement Units & 3-Tier Unit Conversions
# ============================================================================


class MeasurementUnitCreate(BaseModel):
    code: str = Field(..., min_length=1, max_length=30)
    name_ar: str = Field(..., min_length=1, max_length=80)
    name_en: str = Field(..., min_length=1, max_length=80)
    dimension: Literal["weight", "volume", "count", "packaging"]
    is_base_unit: bool = False
    is_global: bool = False


class MeasurementUnitOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    tenant_id: Optional[uuid.UUID] = None
    code: str
    name_ar: str
    name_en: str
    dimension: str
    is_base_unit: bool
    created_at: datetime


class UnitConversionCreate(BaseModel):
    from_unit_id: uuid.UUID
    to_unit_id: uuid.UUID
    factor: Decimal = Field(..., gt=0)
    is_global: bool = False


class UnitConversionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    tenant_id: Optional[uuid.UUID] = None
    from_unit_id: uuid.UUID
    to_unit_id: uuid.UUID
    factor: Decimal
    created_at: datetime


class UnitConvertRequest(BaseModel):
    quantity: Decimal = Field(..., gt=0)
    from_unit_id: uuid.UUID
    to_unit_id: uuid.UUID
    inventory_item_id: Optional[uuid.UUID] = None


class UnitConvertResponse(BaseModel):
    input_quantity: Decimal
    from_unit_id: uuid.UUID
    to_unit_id: uuid.UUID
    converted_quantity: Decimal
    effective_factor: Decimal
    tier_path: list[str] = Field(default_factory=list)


# ============================================================================
# 2. Inventory Items & Branch Stock
# ============================================================================


class InventoryItemCreate(BaseModel):
    sku: Optional[str] = Field(default=None, max_length=80)
    name_ar: str = Field(..., min_length=1, max_length=180)
    name_en: str = Field(..., min_length=1, max_length=180)
    category_name: Optional[str] = Field(default=None, max_length=100)
    is_prep_item: bool = False
    purchase_unit_id: uuid.UUID
    stock_unit_id: uuid.UUID
    recipe_unit_id: uuid.UUID
    purchase_to_stock_factor: Decimal = Field(default=Decimal("1.000000"), gt=0)
    stock_to_recipe_factor: Decimal = Field(default=Decimal("1.000000"), gt=0)
    current_avg_cost_minor: int = Field(default=0, ge=0)
    last_purchase_cost_minor: int = Field(default=0, ge=0)
    cost_spike_alert_pct: Decimal = Field(default=Decimal("10.00"), ge=0)
    reorder_level: Decimal = Field(default=Decimal("0.0000"), ge=0)
    par_level: Optional[Decimal] = Field(default=None, ge=0)
    shelf_life_hours: Optional[int] = Field(default=None, gt=0)
    initial_branch_id: Optional[uuid.UUID] = None
    initial_qty_on_hand: Optional[Decimal] = Field(default=None, ge=0)


class InventoryItemUpdate(BaseModel):
    name_ar: Optional[str] = Field(default=None, max_length=180)
    name_en: Optional[str] = Field(default=None, max_length=180)
    category_name: Optional[str] = Field(default=None, max_length=100)
    purchase_to_stock_factor: Optional[Decimal] = Field(default=None, gt=0)
    stock_to_recipe_factor: Optional[Decimal] = Field(default=None, gt=0)
    current_avg_cost_minor: Optional[int] = Field(default=None, ge=0)
    cost_spike_alert_pct: Optional[Decimal] = Field(default=None, ge=0)
    reorder_level: Optional[Decimal] = Field(default=None, ge=0)
    par_level: Optional[Decimal] = Field(default=None, ge=0)
    is_active: Optional[bool] = None


class BranchStockSummaryOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    branch_id: uuid.UUID
    inventory_item_id: uuid.UUID
    qty_on_hand: Decimal
    reserved_qty: Decimal
    reorder_level_override: Optional[Decimal] = None
    below_reorder_level: bool = False
    updated_at: datetime


class InventoryItemOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    tenant_id: uuid.UUID
    sku: Optional[str] = None
    name_ar: str
    name_en: str
    category_name: Optional[str] = None
    is_prep_item: bool
    purchase_unit_id: uuid.UUID
    stock_unit_id: uuid.UUID
    recipe_unit_id: uuid.UUID
    purchase_to_stock_factor: Decimal
    stock_to_recipe_factor: Decimal
    current_avg_cost_minor: int
    last_purchase_cost_minor: int
    currency: str
    cost_spike_alert_pct: Decimal
    reorder_level: Decimal
    par_level: Optional[Decimal] = None
    shelf_life_hours: Optional[int] = None
    is_active: bool
    qty_on_hand: Optional[Decimal] = None
    below_reorder_level: bool = False
    created_at: datetime
    updated_at: datetime


class OpeningStockSetRequest(BaseModel):
    branch_id: uuid.UUID
    inventory_item_id: uuid.UUID
    qty_on_hand: Decimal = Field(..., ge=0)
    unit_cost_minor: Optional[int] = Field(default=None, ge=0)
    notes: Optional[str] = None


# ============================================================================
# 3. Recipes (BOM), Sub-Recipes & Modifier Inventory Rules
# ============================================================================


class RecipeIngredientInput(BaseModel):
    inventory_item_id: uuid.UUID
    quantity: Decimal = Field(..., gt=0)
    unit_id: uuid.UUID
    waste_pct: Decimal = Field(default=Decimal("0.00"), ge=0, lt=100)
    notes: Optional[str] = Field(default=None, max_length=200)


class RecipeIngredientOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    recipe_id: uuid.UUID
    inventory_item_id: uuid.UUID
    item_name_ar: Optional[str] = None
    item_name_en: Optional[str] = None
    is_prep_item: bool = False
    quantity: Decimal
    unit_id: uuid.UUID
    waste_pct: Decimal
    effective_qty_with_waste: Optional[Decimal] = None
    line_cost_minor: int = 0
    notes: Optional[str] = None


class RecipeCreate(BaseModel):
    name_ar: str = Field(..., min_length=1, max_length=180)
    name_en: Optional[str] = Field(default=None, max_length=180)
    recipe_type: Literal["menu_item", "sub_recipe_prep"]
    product_id: Optional[uuid.UUID] = None
    variant_id: Optional[uuid.UUID] = None
    output_inventory_item_id: Optional[uuid.UUID] = None
    yield_qty: Decimal = Field(default=Decimal("1.0000"), gt=0)
    yield_unit_id: uuid.UUID
    target_food_cost_pct: Optional[Decimal] = Field(default=Decimal("35.00"), gt=0, le=100)
    prep_instructions: Optional[str] = None
    ingredients: list[RecipeIngredientInput] = Field(..., min_length=1)


class RecipeOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    tenant_id: uuid.UUID
    name_ar: str
    name_en: Optional[str] = None
    recipe_type: str
    product_id: Optional[uuid.UUID] = None
    variant_id: Optional[uuid.UUID] = None
    output_inventory_item_id: Optional[uuid.UUID] = None
    yield_qty: Decimal
    yield_unit_id: uuid.UUID
    theoretical_cost_minor: int
    currency: str
    target_food_cost_pct: Optional[Decimal] = None
    prep_instructions: Optional[str] = None
    is_active: bool
    ingredients: list[RecipeIngredientOut] = Field(default_factory=list)
    created_at: datetime
    updated_at: datetime


class ModifierInventoryRuleCreate(BaseModel):
    modifier_id: uuid.UUID
    product_id: Optional[uuid.UUID] = None
    inventory_item_id: uuid.UUID
    action_type: Literal["add", "remove", "multiply"]
    qty_delta: Optional[Decimal] = Field(default=None, ge=0)
    multiplier_factor: Optional[Decimal] = Field(default=None, gt=0)
    unit_id: Optional[uuid.UUID] = None


class ModifierInventoryRuleOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    tenant_id: uuid.UUID
    modifier_id: uuid.UUID
    product_id: Optional[uuid.UUID] = None
    inventory_item_id: uuid.UUID
    action_type: str
    qty_delta: Optional[Decimal] = None
    multiplier_factor: Optional[Decimal] = None
    unit_id: Optional[uuid.UUID] = None
    created_at: datetime


# ============================================================================
# 4. Morning Prep Batches & Dish Costing / Margin Alerts
# ============================================================================


class PrepBatchCreate(BaseModel):
    branch_id: uuid.UUID
    recipe_id: uuid.UUID
    planned_yield_qty: Optional[Decimal] = Field(default=None, gt=0)
    actual_yield_qty: Decimal = Field(..., gt=0)
    unit_id: Optional[uuid.UUID] = None
    batch_code: Optional[str] = Field(default=None, max_length=60)
    expires_at: Optional[datetime] = None
    notes: Optional[str] = None


class PrepBatchOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    tenant_id: uuid.UUID
    branch_id: uuid.UUID
    recipe_id: uuid.UUID
    output_inventory_item_id: uuid.UUID
    batch_code: str
    planned_yield_qty: Decimal
    actual_yield_qty: Decimal
    unit_id: uuid.UUID
    total_batch_cost_minor: int
    unit_cost_minor: int
    currency: str
    prepared_by_user_id: Optional[uuid.UUID] = None
    expires_at: Optional[datetime] = None
    notes: Optional[str] = None
    prepared_at: datetime
    consumed_movements_count: int = 0


class DishCostingItemOut(BaseModel):
    recipe_id: uuid.UUID
    recipe_name_ar: str
    product_id: Optional[uuid.UUID] = None
    variant_id: Optional[uuid.UUID] = None
    product_name_ar: str
    product_name_en: str
    selling_price_minor: int
    theoretical_cost_minor: int
    gross_profit_minor: int
    food_cost_pct: Decimal
    target_food_cost_pct: Decimal
    margin_erosion_alert: bool
    alert_reason_ar: Optional[str] = None
    suggested_selling_price_minor: int
    channel_breakdown: list[dict[str, Any]] = Field(default_factory=list)


class DishCostingReportOut(BaseModel):
    items: list[DishCostingItemOut]
    alerts_count: int
    avg_food_cost_pct: Decimal


# ============================================================================
# 5. Suppliers, Purchase Orders, Transfers, Waste, Stocktaking & Ledger
# ============================================================================


class SupplierCreate(BaseModel):
    code: str = Field(..., min_length=1, max_length=40)
    name_ar: str = Field(..., min_length=1, max_length=160)
    name_en: Optional[str] = Field(default=None, max_length=160)
    contact_person: Optional[str] = Field(default=None, max_length=120)
    phone: Optional[str] = Field(default=None, max_length=30)
    email: Optional[str] = Field(default=None, max_length=160)
    tax_registration_number: Optional[str] = Field(default=None, max_length=30)
    payment_terms_days: int = Field(default=0, ge=0)


class SupplierOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    tenant_id: uuid.UUID
    code: str
    name_ar: str
    name_en: Optional[str] = None
    contact_person: Optional[str] = None
    phone: Optional[str] = None
    email: Optional[str] = None
    tax_registration_number: Optional[str] = None
    payment_terms_days: int
    current_balance_minor: int
    currency: str
    is_active: bool
    created_at: datetime


class PurchaseOrderItemInput(BaseModel):
    inventory_item_id: uuid.UUID
    ordered_qty: Decimal = Field(..., gt=0)
    purchase_unit_id: Optional[uuid.UUID] = None
    unit_cost_minor: int = Field(..., ge=0)
    expiry_date: Optional[date] = None


class PurchaseOrderCreate(BaseModel):
    branch_id: uuid.UUID
    supplier_id: uuid.UUID
    po_number: Optional[str] = None
    supplier_invoice_number: Optional[str] = None
    discount_minor: int = Field(default=0, ge=0)
    vat_minor: int = Field(default=0, ge=0)
    expected_delivery_at: Optional[datetime] = None
    notes: Optional[str] = None
    items: list[PurchaseOrderItemInput] = Field(..., min_length=1)


class AutoSuggestPORequest(BaseModel):
    branch_id: uuid.UUID
    supplier_id: Optional[uuid.UUID] = None


class GoodsReceiptLineInput(BaseModel):
    purchase_order_item_id: Optional[uuid.UUID] = None
    inventory_item_id: Optional[uuid.UUID] = None
    received_qty: Decimal = Field(..., gt=0)
    unit_cost_minor: Optional[int] = Field(default=None, ge=0)
    expiry_date: Optional[date] = None


class PurchaseOrderReceiveRequest(BaseModel):
    supplier_invoice_number: Optional[str] = None
    supplier_invoice_image_url: Optional[str] = None
    items: Optional[list[GoodsReceiptLineInput]] = None
    notes: Optional[str] = None


class PurchaseOrderItemOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    inventory_item_id: uuid.UUID
    ordered_qty: Decimal
    received_qty: Decimal
    purchase_unit_id: uuid.UUID
    conversion_to_stock_factor: Decimal
    unit_cost_minor: int
    line_total_minor: int
    expiry_date: Optional[date] = None


class PurchaseOrderOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    tenant_id: uuid.UUID
    branch_id: uuid.UUID
    supplier_id: uuid.UUID
    po_number: str
    status: str
    supplier_invoice_number: Optional[str] = None
    subtotal_minor: int
    discount_minor: int
    vat_minor: int
    total_minor: int
    currency: str
    received_at: Optional[datetime] = None
    notes: Optional[str] = None
    items: list[PurchaseOrderItemOut] = Field(default_factory=list)
    cost_spike_alerts: list[dict[str, Any]] = Field(default_factory=list)
    created_at: datetime


class StockTransferItemInput(BaseModel):
    inventory_item_id: uuid.UUID
    sent_qty: Decimal = Field(..., gt=0)
    unit_id: Optional[uuid.UUID] = None


class StockTransferCreate(BaseModel):
    from_branch_id: uuid.UUID
    to_branch_id: uuid.UUID
    transfer_number: Optional[str] = None
    notes: Optional[str] = None
    items: list[StockTransferItemInput] = Field(..., min_length=1)


class StockTransferReceiveLineInput(BaseModel):
    inventory_item_id: uuid.UUID
    received_qty: Decimal = Field(..., ge=0)


class StockTransferReceiveRequest(BaseModel):
    items: Optional[list[StockTransferReceiveLineInput]] = None
    notes: Optional[str] = None


class StockTransferItemOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    inventory_item_id: uuid.UUID
    unit_id: uuid.UUID
    sent_qty: Decimal
    received_qty: Decimal
    unit_cost_snapshot_minor: int


class StockTransferOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    tenant_id: uuid.UUID
    transfer_number: str
    from_branch_id: uuid.UUID
    to_branch_id: uuid.UUID
    status: str
    dispatched_at: Optional[datetime] = None
    received_at: Optional[datetime] = None
    notes: Optional[str] = None
    items: list[StockTransferItemOut] = Field(default_factory=list)
    created_at: datetime


class WasteLogCreate(BaseModel):
    branch_id: uuid.UUID
    inventory_item_id: uuid.UUID
    quantity: Decimal = Field(..., gt=0)
    unit_id: Optional[uuid.UUID] = None
    reason: Literal["expired", "spoiled", "kitchen_mistake", "customer_return", "spillage", "other"]
    notes: Optional[str] = None


class WasteLogOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    tenant_id: uuid.UUID
    branch_id: uuid.UUID
    inventory_item_id: uuid.UUID
    quantity: Decimal
    unit_id: uuid.UUID
    reason: str
    cost_loss_minor: int
    currency: str
    notes: Optional[str] = None
    logged_at: datetime


class StockCountItemInput(BaseModel):
    inventory_item_id: uuid.UUID
    actual_qty: Decimal = Field(..., ge=0)


class StockCountCreate(BaseModel):
    branch_id: uuid.UUID
    count_number: Optional[str] = None
    notes: Optional[str] = None
    auto_finalize: bool = True
    items: list[StockCountItemInput] = Field(..., min_length=1)


class StockCountItemOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    inventory_item_id: uuid.UUID
    unit_id: uuid.UUID
    theoretical_qty: Decimal
    actual_qty: Decimal
    variance_qty: Decimal
    unit_cost_snapshot_minor: int
    variance_cost_minor: int


class StockCountBlindItemOut(BaseModel):
    inventory_item_id: uuid.UUID
    sku: Optional[str] = None
    name_ar: str
    name_en: str
    stock_unit_id: uuid.UUID
    is_prep_item: bool


class StockCountOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    tenant_id: uuid.UUID
    branch_id: uuid.UUID
    count_number: str
    status: str
    total_variance_cost_minor: int
    currency: str
    started_at: datetime
    completed_at: Optional[datetime] = None
    notes: Optional[str] = None
    items: list[StockCountItemOut] = Field(default_factory=list)


class StockMovementOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    tenant_id: uuid.UUID
    branch_id: uuid.UUID
    inventory_item_id: uuid.UUID
    movement_type: str
    qty_change: Decimal
    balance_after: Decimal
    unit_id: uuid.UUID
    unit_cost_minor: int
    total_cost_minor: int
    currency: str
    reference_type: str
    reference_id: uuid.UUID
    actor_user_id: Optional[uuid.UUID] = None
    notes: Optional[str] = None
    created_at: datetime
