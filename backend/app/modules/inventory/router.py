"""FastAPI Router for Domain 3: Inventory, 3-Tier Unit Conversions, Recipes (BOM), Sub-Recipes & Purchasing."""

from __future__ import annotations

import uuid
from decimal import Decimal
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import CurrentContext, get_current_context
from app.modules.inventory import service
from app.modules.inventory.models import (
    BranchStock,
    InventoryItem,
    MeasurementUnit,
    ModifierInventoryRule,
    PrepBatch,
    PurchaseOrder,
    PurchaseOrderItem,
    Recipe,
    StockCount,
    StockCountItem,
    StockMovement,
    StockTransfer,
    StockTransferItem,
    Supplier,
    UnitConversion,
    WasteLog,
)
from app.modules.inventory.schemas import (
    AutoSuggestPORequest,
    BranchStockSummaryOut,
    DishCostingReportOut,
    InventoryItemCreate,
    InventoryItemOut,
    InventoryItemUpdate,
    MeasurementUnitCreate,
    MeasurementUnitOut,
    ModifierInventoryRuleCreate,
    ModifierInventoryRuleOut,
    OpeningStockSetRequest,
    PrepBatchCreate,
    PrepBatchOut,
    PurchaseOrderCreate,
    PurchaseOrderItemOut,
    PurchaseOrderOut,
    PurchaseOrderReceiveRequest,
    RecipeCreate,
    RecipeOut,
    StockCountBlindItemOut,
    StockCountCreate,
    StockCountItemOut,
    StockCountOut,
    StockMovementOut,
    StockTransferCreate,
    StockTransferItemOut,
    StockTransferOut,
    StockTransferReceiveRequest,
    SupplierCreate,
    SupplierOut,
    UnitConversionCreate,
    UnitConversionOut,
    UnitConvertRequest,
    UnitConvertResponse,
    WasteLogCreate,
    WasteLogOut,
)

router = APIRouter(prefix="/inventory", tags=["inventory"])


# ============================================================================
# 1. Measurement Units & 3-Tier Conversions
# ============================================================================


@router.get("/units", response_model=list[MeasurementUnitOut])
async def list_units(
    seed_defaults: bool = Query(default=True),
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> list[MeasurementUnitOut]:
    if seed_defaults:
        await service.ensure_standard_units(db, ctx.tenant_id)
        await db.commit()
    stmt = (
        select(MeasurementUnit)
        .where(or_(MeasurementUnit.tenant_id == ctx.tenant_id, MeasurementUnit.tenant_id.is_(None)))
        .order_by(MeasurementUnit.dimension, MeasurementUnit.code)
    )
    rows = (await db.execute(stmt)).scalars().all()
    return [MeasurementUnitOut.model_validate(r) for r in rows]


@router.post("/units", response_model=MeasurementUnitOut, status_code=status.HTTP_201_CREATED)
async def create_unit(
    payload: MeasurementUnitCreate,
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> MeasurementUnitOut:
    unit = await service.create_measurement_unit(db, ctx.tenant_id, payload)
    await db.commit()
    await db.refresh(unit)
    return MeasurementUnitOut.model_validate(unit)


@router.get("/unit-conversions", response_model=list[UnitConversionOut])
async def list_unit_conversions(
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> list[UnitConversionOut]:
    stmt = select(UnitConversion).where(
        or_(UnitConversion.tenant_id == ctx.tenant_id, UnitConversion.tenant_id.is_(None))
    )
    rows = (await db.execute(stmt)).scalars().all()
    return [UnitConversionOut.model_validate(r) for r in rows]


@router.post(
    "/unit-conversions", response_model=UnitConversionOut, status_code=status.HTTP_201_CREATED
)
async def create_conversion(
    payload: UnitConversionCreate,
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> UnitConversionOut:
    conv = await service.create_unit_conversion(db, ctx.tenant_id, payload)
    await db.commit()
    await db.refresh(conv)
    return UnitConversionOut.model_validate(conv)


@router.post("/unit-conversions/convert", response_model=UnitConvertResponse)
async def convert_units(
    payload: UnitConvertRequest,
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> UnitConvertResponse:
    return await service.run_unit_conversion_api(db, ctx.tenant_id, payload)


# ============================================================================
# 2. Inventory Items & Branch Stock
# ============================================================================


@router.get("/items", response_model=list[InventoryItemOut])
async def list_inventory_items(
    branch_id: Optional[uuid.UUID] = Query(default=None),
    is_prep_item: Optional[bool] = Query(default=None),
    low_stock_only: bool = Query(default=False),
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> list[InventoryItemOut]:
    stmt = select(InventoryItem).where(InventoryItem.tenant_id == ctx.tenant_id)
    if is_prep_item is not None:
        stmt = stmt.where(InventoryItem.is_prep_item == is_prep_item)
    stmt = stmt.order_by(InventoryItem.name_ar)
    items = (await db.execute(stmt)).scalars().all()

    eff_branch = branch_id or ctx.branch_id
    stocks_by_item: dict[uuid.UUID, BranchStock] = {}
    if eff_branch is not None:
        bs_rows = (
            await db.execute(
                select(BranchStock).where(
                    BranchStock.tenant_id == ctx.tenant_id,
                    BranchStock.branch_id == eff_branch,
                )
            )
        ).scalars().all()
        stocks_by_item = {b.inventory_item_id: b for b in bs_rows}

    result: list[InventoryItemOut] = []
    for item in items:
        bs = stocks_by_item.get(item.id)
        on_hand = Decimal(str(bs.qty_on_hand)) if bs is not None else Decimal("0.0000")
        reorder_lvl = (
            Decimal(str(bs.reorder_level_override))
            if (bs and bs.reorder_level_override is not None)
            else Decimal(str(item.reorder_level))
        )
        below = reorder_lvl > 0 and on_hand <= reorder_lvl
        if low_stock_only and not below:
            continue
        out = InventoryItemOut.model_validate(item)
        out.qty_on_hand = on_hand
        out.below_reorder_level = below
        result.append(out)
    return result


@router.post("/items", response_model=InventoryItemOut, status_code=status.HTTP_201_CREATED)
async def create_item(
    payload: InventoryItemCreate,
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> InventoryItemOut:
    item = await service.create_inventory_item(db, ctx.tenant_id, payload, actor_user_id=ctx.user_id)
    await db.commit()
    await db.refresh(item)
    out = InventoryItemOut.model_validate(item)
    out.qty_on_hand = payload.initial_qty_on_hand or Decimal("0.0000")
    out.below_reorder_level = item.reorder_level > 0 and out.qty_on_hand <= item.reorder_level
    return out


@router.patch("/items/{item_id}", response_model=InventoryItemOut)
async def patch_item(
    item_id: uuid.UUID,
    payload: InventoryItemUpdate,
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> InventoryItemOut:
    item = await service.update_inventory_item(db, ctx.tenant_id, item_id, payload)
    await db.commit()
    await db.refresh(item)
    return InventoryItemOut.model_validate(item)


@router.get("/stock", response_model=list[BranchStockSummaryOut])
async def list_branch_stock(
    branch_id: Optional[uuid.UUID] = Query(default=None),
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> list[BranchStockSummaryOut]:
    stmt = select(BranchStock, InventoryItem).join(
        InventoryItem, InventoryItem.id == BranchStock.inventory_item_id
    ).where(BranchStock.tenant_id == ctx.tenant_id)
    eff_branch = branch_id or ctx.branch_id
    if eff_branch is not None:
        stmt = stmt.where(BranchStock.branch_id == eff_branch)

    rows = (await db.execute(stmt)).all()
    out_list: list[BranchStockSummaryOut] = []
    for bs, item in rows:
        reorder_lvl = (
            bs.reorder_level_override if bs.reorder_level_override is not None else item.reorder_level
        )
        entry = BranchStockSummaryOut.model_validate(bs)
        entry.below_reorder_level = reorder_lvl > 0 and bs.qty_on_hand <= reorder_lvl
        out_list.append(entry)
    return out_list


@router.post("/stock/opening-balance", response_model=BranchStockSummaryOut)
async def set_opening_balance(
    payload: OpeningStockSetRequest,
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> BranchStockSummaryOut:
    bs = await service.set_opening_or_manual_stock(
        db, ctx.tenant_id, payload, actor_user_id=ctx.user_id
    )
    await db.commit()
    await db.refresh(bs)
    return BranchStockSummaryOut.model_validate(bs)


# ============================================================================
# 3. BOM Recipes, Modifier Rules, Prep Batches & Dish Costing
# ============================================================================


@router.get("/recipes", response_model=list[RecipeOut])
async def list_recipes(
    recipe_type: Optional[str] = Query(default=None),
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> list[RecipeOut]:
    stmt = select(Recipe).where(Recipe.tenant_id == ctx.tenant_id)
    if recipe_type:
        stmt = stmt.where(Recipe.recipe_type == recipe_type)
    recipes = (await db.execute(stmt)).scalars().all()
    out = [await service.build_recipe_out(db, ctx.tenant_id, r) for r in recipes]
    await db.commit()
    return out


@router.post("/recipes", response_model=RecipeOut, status_code=status.HTTP_201_CREATED)
async def create_recipe_endpoint(
    payload: RecipeCreate,
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> RecipeOut:
    res = await service.create_recipe(db, ctx.tenant_id, payload, actor_user_id=ctx.user_id)
    await db.commit()
    return res


@router.get("/modifier-rules", response_model=list[ModifierInventoryRuleOut])
async def list_modifier_rules(
    modifier_id: Optional[uuid.UUID] = Query(default=None),
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> list[ModifierInventoryRuleOut]:
    stmt = select(ModifierInventoryRule).where(ModifierInventoryRule.tenant_id == ctx.tenant_id)
    if modifier_id:
        stmt = stmt.where(ModifierInventoryRule.modifier_id == modifier_id)
    rows = (await db.execute(stmt)).scalars().all()
    return [ModifierInventoryRuleOut.model_validate(r) for r in rows]


@router.post(
    "/modifier-rules", response_model=ModifierInventoryRuleOut, status_code=status.HTTP_201_CREATED
)
async def create_modifier_rule_endpoint(
    payload: ModifierInventoryRuleCreate,
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> ModifierInventoryRuleOut:
    rule = await service.create_modifier_inventory_rule(db, ctx.tenant_id, payload)
    await db.commit()
    await db.refresh(rule)
    return ModifierInventoryRuleOut.model_validate(rule)


@router.get("/prep-batches", response_model=list[PrepBatchOut])
async def list_prep_batches(
    branch_id: Optional[uuid.UUID] = Query(default=None),
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> list[PrepBatchOut]:
    stmt = select(PrepBatch).where(PrepBatch.tenant_id == ctx.tenant_id)
    if branch_id:
        stmt = stmt.where(PrepBatch.branch_id == branch_id)
    stmt = stmt.order_by(PrepBatch.prepared_at.desc())
    rows = (await db.execute(stmt)).scalars().all()
    return [PrepBatchOut.model_validate(r) for r in rows]


@router.post("/prep-batches", response_model=PrepBatchOut, status_code=status.HTTP_201_CREATED)
async def create_prep_batch_endpoint(
    payload: PrepBatchCreate,
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> PrepBatchOut:
    batch = await service.record_prep_batch(db, ctx.tenant_id, payload, actor_user_id=ctx.user_id)
    consumed_cnt = getattr(batch, "_consumed_movements_count", 0)
    await db.commit()
    await db.refresh(batch)
    out = PrepBatchOut.model_validate(batch)
    out.consumed_movements_count = consumed_cnt
    return out


@router.get("/dish-costing", response_model=DishCostingReportOut)
async def get_dish_costing(
    target_food_cost_pct: Decimal = Query(default=Decimal("35.00"), gt=0, le=100),
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> DishCostingReportOut:
    report = await service.get_dish_costing_report(db, ctx.tenant_id, target_food_cost_pct)
    await db.commit()
    return report


# ============================================================================
# 4. Suppliers, Purchase Orders (Auto-Suggest & Goods Receipt) & Transfers
# ============================================================================


@router.get("/suppliers", response_model=list[SupplierOut])
async def list_suppliers(
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> list[SupplierOut]:
    rows = (
        await db.execute(select(Supplier).where(Supplier.tenant_id == ctx.tenant_id).order_by(Supplier.name_ar))
    ).scalars().all()
    return [SupplierOut.model_validate(r) for r in rows]


@router.post("/suppliers", response_model=SupplierOut, status_code=status.HTTP_201_CREATED)
async def create_supplier_endpoint(
    payload: SupplierCreate,
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> SupplierOut:
    sup = await service.create_supplier(db, ctx.tenant_id, payload)
    await db.commit()
    await db.refresh(sup)
    return SupplierOut.model_validate(sup)


@router.get("/purchase-orders", response_model=list[PurchaseOrderOut])
async def list_purchase_orders(
    branch_id: Optional[uuid.UUID] = Query(default=None),
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> list[PurchaseOrderOut]:
    stmt = select(PurchaseOrder).where(PurchaseOrder.tenant_id == ctx.tenant_id)
    if branch_id:
        stmt = stmt.where(PurchaseOrder.branch_id == branch_id)
    stmt = stmt.order_by(PurchaseOrder.created_at.desc())
    pos = (await db.execute(stmt)).scalars().all()

    result: list[PurchaseOrderOut] = []
    for po in pos:
        lines = (
            await db.execute(
                select(PurchaseOrderItem).where(PurchaseOrderItem.purchase_order_id == po.id)
            )
        ).scalars().all()
        out = PurchaseOrderOut.model_validate(po)
        out.items = [PurchaseOrderItemOut.model_validate(l) for l in lines]
        result.append(out)
    return result


@router.post(
    "/purchase-orders", response_model=PurchaseOrderOut, status_code=status.HTTP_201_CREATED
)
async def create_po_endpoint(
    payload: PurchaseOrderCreate,
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> PurchaseOrderOut:
    po, lines = await service.create_purchase_order(
        db, ctx.tenant_id, payload, actor_user_id=ctx.user_id
    )
    await db.commit()
    await db.refresh(po)
    out = PurchaseOrderOut.model_validate(po)
    out.items = [PurchaseOrderItemOut.model_validate(l) for l in lines]
    return out


@router.post("/purchase-orders/auto-suggest", response_model=Optional[PurchaseOrderOut])
async def auto_suggest_po_endpoint(
    payload: AutoSuggestPORequest,
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> Optional[PurchaseOrderOut]:
    suggested = await service.auto_suggest_purchase_order(
        db, ctx.tenant_id, payload, actor_user_id=ctx.user_id
    )
    if suggested is None:
        return None
    po, lines = suggested
    await db.commit()
    await db.refresh(po)
    out = PurchaseOrderOut.model_validate(po)
    out.items = [PurchaseOrderItemOut.model_validate(l) for l in lines]
    return out


@router.post("/purchase-orders/{po_id}/receive", response_model=PurchaseOrderOut)
async def receive_po_endpoint(
    po_id: uuid.UUID,
    payload: PurchaseOrderReceiveRequest,
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> PurchaseOrderOut:
    po, lines, alerts = await service.receive_purchase_order(
        db, ctx.tenant_id, po_id, payload, actor_user_id=ctx.user_id
    )
    await db.commit()
    await db.refresh(po)
    out = PurchaseOrderOut.model_validate(po)
    out.items = [PurchaseOrderItemOut.model_validate(l) for l in lines]
    out.cost_spike_alerts = alerts
    return out


@router.get("/transfers", response_model=list[StockTransferOut])
async def list_transfers(
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> list[StockTransferOut]:
    transfers = (
        await db.execute(
            select(StockTransfer)
            .where(StockTransfer.tenant_id == ctx.tenant_id)
            .order_by(StockTransfer.created_at.desc())
        )
    ).scalars().all()
    res: list[StockTransferOut] = []
    for t in transfers:
        lines = (
            await db.execute(
                select(StockTransferItem).where(StockTransferItem.stock_transfer_id == t.id)
            )
        ).scalars().all()
        out = StockTransferOut.model_validate(t)
        out.items = [StockTransferItemOut.model_validate(l) for l in lines]
        res.append(out)
    return res


@router.post("/transfers", response_model=StockTransferOut, status_code=status.HTTP_201_CREATED)
async def create_transfer_endpoint(
    payload: StockTransferCreate,
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> StockTransferOut:
    t, lines = await service.create_stock_transfer(
        db, ctx.tenant_id, payload, actor_user_id=ctx.user_id
    )
    await db.commit()
    await db.refresh(t)
    out = StockTransferOut.model_validate(t)
    out.items = [StockTransferItemOut.model_validate(l) for l in lines]
    return out


@router.post("/transfers/{transfer_id}/dispatch", response_model=StockTransferOut)
async def dispatch_transfer_endpoint(
    transfer_id: uuid.UUID,
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> StockTransferOut:
    t, lines = await service.dispatch_stock_transfer(
        db, ctx.tenant_id, transfer_id, actor_user_id=ctx.user_id
    )
    await db.commit()
    await db.refresh(t)
    out = StockTransferOut.model_validate(t)
    out.items = [StockTransferItemOut.model_validate(l) for l in lines]
    return out


@router.post("/transfers/{transfer_id}/receive", response_model=StockTransferOut)
async def receive_transfer_endpoint(
    transfer_id: uuid.UUID,
    payload: StockTransferReceiveRequest,
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> StockTransferOut:
    t, lines = await service.receive_stock_transfer(
        db, ctx.tenant_id, transfer_id, payload, actor_user_id=ctx.user_id
    )
    await db.commit()
    await db.refresh(t)
    out = StockTransferOut.model_validate(t)
    out.items = [StockTransferItemOut.model_validate(l) for l in lines]
    return out


# ============================================================================
# 5. Waste Logs, Blind Stocktaking & Immutable Stock Movements Ledger
# ============================================================================


@router.get("/waste-logs", response_model=list[WasteLogOut])
async def list_waste_logs(
    branch_id: Optional[uuid.UUID] = Query(default=None),
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> list[WasteLogOut]:
    stmt = select(WasteLog).where(WasteLog.tenant_id == ctx.tenant_id)
    if branch_id:
        stmt = stmt.where(WasteLog.branch_id == branch_id)
    stmt = stmt.order_by(WasteLog.logged_at.desc())
    rows = (await db.execute(stmt)).scalars().all()
    return [WasteLogOut.model_validate(r) for r in rows]


@router.post("/waste-logs", response_model=WasteLogOut, status_code=status.HTTP_201_CREATED)
async def create_waste_log_endpoint(
    payload: WasteLogCreate,
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> WasteLogOut:
    w = await service.log_waste(db, ctx.tenant_id, payload, actor_user_id=ctx.user_id)
    await db.commit()
    await db.refresh(w)
    return WasteLogOut.model_validate(w)


@router.get("/stock-counts/blind-sheet", response_model=list[StockCountBlindItemOut])
async def get_blind_stock_count_sheet(
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> list[StockCountBlindItemOut]:
    """Returns active inventory items WITHOUT theoretical qty_on_hand for blind counting."""
    items = (
        await db.execute(
            select(InventoryItem)
            .where(InventoryItem.tenant_id == ctx.tenant_id, InventoryItem.is_active.is_(True))
            .order_by(InventoryItem.name_ar)
        )
    ).scalars().all()
    return [
        StockCountBlindItemOut(
            inventory_item_id=i.id,
            sku=i.sku,
            name_ar=i.name_ar,
            name_en=i.name_en,
            stock_unit_id=i.stock_unit_id,
            is_prep_item=i.is_prep_item,
        )
        for i in items
    ]


@router.get("/stock-counts", response_model=list[StockCountOut])
async def list_stock_counts(
    branch_id: Optional[uuid.UUID] = Query(default=None),
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> list[StockCountOut]:
    stmt = select(StockCount).where(StockCount.tenant_id == ctx.tenant_id)
    if branch_id:
        stmt = stmt.where(StockCount.branch_id == branch_id)
    stmt = stmt.order_by(StockCount.started_at.desc())
    counts = (await db.execute(stmt)).scalars().all()

    out_list: list[StockCountOut] = []
    for c in counts:
        lines = (
            await db.execute(select(StockCountItem).where(StockCountItem.stock_count_id == c.id))
        ).scalars().all()
        out = StockCountOut.model_validate(c)
        out.items = [StockCountItemOut.model_validate(l) for l in lines]
        out_list.append(out)
    return out_list


@router.post("/stock-counts", response_model=StockCountOut, status_code=status.HTTP_201_CREATED)
async def create_stock_count_endpoint(
    payload: StockCountCreate,
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> StockCountOut:
    sc, lines = await service.submit_blind_stock_count(
        db, ctx.tenant_id, payload, actor_user_id=ctx.user_id
    )
    await db.commit()
    await db.refresh(sc)
    out = StockCountOut.model_validate(sc)
    out.items = [StockCountItemOut.model_validate(l) for l in lines]
    return out


@router.get("/movements", response_model=list[StockMovementOut])
async def list_stock_movements(
    branch_id: Optional[uuid.UUID] = Query(default=None),
    inventory_item_id: Optional[uuid.UUID] = Query(default=None),
    limit: int = Query(default=100, ge=1, le=500),
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> list[StockMovementOut]:
    stmt = select(StockMovement).where(StockMovement.tenant_id == ctx.tenant_id)
    if branch_id:
        stmt = stmt.where(StockMovement.branch_id == branch_id)
    if inventory_item_id:
        stmt = stmt.where(StockMovement.inventory_item_id == inventory_item_id)
    stmt = stmt.order_by(StockMovement.created_at.desc()).limit(limit)
    rows = (await db.execute(stmt)).scalars().all()
    return [StockMovementOut.model_validate(r) for r in rows]


@router.delete("/movements/{movement_id}")
@router.patch("/movements/{movement_id}")
async def block_stock_movement_mutation(movement_id: uuid.UUID) -> None:
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="RestoFlow Security Policy: stock_movements is an immutable append-only ledger; mutations are prohibited.",
    )
