"""Business Logic Service for RestoFlow Operations, POS, Anti-Spam QR, KDS & Delivery."""

from __future__ import annotations

import math
import secrets
import time
import uuid
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from typing import Any, Optional
from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy import Table, delete, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import log_audit_event
from app.core.database import Base, set_rls_tenant
from app.core.events import event_bus
from app.core.money import calculate_tax_waterfall, round_half_up_minor
from app.core.security import verify_pin
from app.modules.orders.escpos import AGGREGATOR_CHANNELS, build_order_print_payloads
from app.modules.orders.models import (
    CashSettlement,
    CashSettlementOrder,
    Coupon,
    Customer,
    CustomerAddress,
    Delivery,
    DeliveryZone,
    DiningTable,
    DiningZone,
    LoyaltyTransaction,
    Order,
    OrderItem,
    OrderSplit,
    TableServiceRequest,
    TableSession,
)
from app.modules.orders.schemas import (
    AggregatorRoiOut,
    CallerLookupOut,
    CashSettlementCreateRequest,
    CouponCreate,
    CouponOut,
    CouponValidateOut,
    CouponValidateRequest,
    CustomerAddressCreate,
    CustomerAddressOut,
    CustomerCreate,
    CustomerOut,
    DeliveryStatusUpdateRequest,
    DeliveryZoneCreate,
    DiningTableCreate,
    DiningZoneCreate,
    ExternalDispatchRequest,
    OfflineSyncBatchOut,
    OfflineSyncBatchRequest,
    OfflineSyncResultItem,
    OrderCreate,
    OrderItemInput,
    QrJoinSessionRequest,
    QrOrderSubmitRequest,
    QrServiceRequestCreate,
    QrSharedCartUpdateRequest,
    RepeatLastOrderOut,
    RepeatOrderItemPreview,
    SplitBillCreateRequest,
    VoidRequest,
)


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _ensure_tz(dt: Optional[datetime]) -> Optional[datetime]:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt


def normalize_egypt_phone(phone: str) -> list[str]:
    """Returns canonical lookup candidates for an Egyptian phone number."""
    cleaned = "".join(ch for ch in (phone or "").strip() if ch.isdigit() or ch == "+")
    candidates: list[str] = []
    for cand in (phone.strip(), cleaned):
        if cand and cand not in candidates:
            candidates.append(cand)
    digits = "".join(ch for ch in cleaned if ch.isdigit())
    if digits.startswith("20") and len(digits) == 12:
        local = "0" + digits[2:]
        for v in (local, f"+{digits}"):
            if v not in candidates:
                candidates.append(v)
    elif digits.startswith("01") and len(digits) == 11:
        intl = f"+2{digits}"
        if intl not in candidates:
            candidates.append(intl)
    return candidates or [phone.strip()]


def haversine_distance_meters(
    lat1: float | Decimal,
    lon1: float | Decimal,
    lat2: float | Decimal,
    lon2: float | Decimal,
) -> float:
    """Calculates great-circle distance in meters between two GPS coordinates."""
    r_earth = 6_371_000.0
    phi1 = math.radians(float(lat1))
    phi2 = math.radians(float(lat2))
    d_phi = math.radians(float(lat2) - float(lat1))
    d_lambda = math.radians(float(lon2) - float(lon1))
    a = (
        math.sin(d_phi / 2.0) ** 2
        + math.cos(phi1) * math.cos(phi2) * math.sin(d_lambda / 2.0) ** 2
    )
    return 2.0 * r_earth * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))


class StockItemCompat(dict):
    """Dual dict + attribute object so `deduct_order_stock` works regardless of item access style."""

    def __getattr__(self, name: str) -> Any:
        try:
            return self[name]
        except KeyError as exc:
            raise AttributeError(name) from exc

    def __setattr__(self, name: str, value: Any) -> None:
        self[name] = value


def _peer_table(table_name: str) -> Optional[Table]:
    tbl = Base.metadata.tables.get(table_name)
    if tbl is not None:
        return tbl
    # Lazy import peer model modules if not yet imported in test setups
    for mod_path in (
        "app.modules.platform.models",
        "app.modules.catalog.models",
        "app.modules.inventory.models",
        "app.modules.payments_ai.models",
    ):
        try:
            __import__(mod_path)
        except Exception:
            pass
    return Base.metadata.tables.get(table_name)


async def _resolve_tenant_row(db: AsyncSession, tenant_id: UUID) -> dict[str, Any]:
    tenants_tbl = _peer_table("tenants")
    if tenants_tbl is None:
        return {"id": tenant_id, "slug": "demo-grill", "name_ar": "مشويات المحروسة"}
    res = await db.execute(select(tenants_tbl).where(tenants_tbl.c.id == tenant_id))
    row = res.mappings().first()
    if not row:
        raise HTTPException(status_code=404, detail="Tenant not found")
    return dict(row)


async def _resolve_tenant_by_slug(db: AsyncSession, tenant_slug: str) -> dict[str, Any]:
    tenants_tbl = _peer_table("tenants")
    if tenants_tbl is None:
        raise HTTPException(status_code=404, detail="Tenants catalog unavailable")
    res = await db.execute(select(tenants_tbl).where(tenants_tbl.c.slug == tenant_slug))
    row = res.mappings().first()
    if not row:
        raise HTTPException(status_code=404, detail=f"Restaurant '{tenant_slug}' not found")
    await set_rls_tenant(db, row["id"])
    return dict(row)


async def _resolve_branch_row(
    db: AsyncSession, tenant_id: UUID, branch_id: Optional[UUID] = None
) -> dict[str, Any]:
    branches_tbl = _peer_table("branches")
    if branches_tbl is None:
        raise HTTPException(status_code=500, detail="Branches table not registered")

    if branch_id is not None:
        stmt = select(branches_tbl).where(
            branches_tbl.c.id == branch_id,
            branches_tbl.c.tenant_id == tenant_id,
        )
        row = (await db.execute(stmt)).mappings().first()
        if not row:
            raise HTTPException(status_code=404, detail="Branch not found for tenant")
        return dict(row)

    stmt = select(branches_tbl).where(branches_tbl.c.tenant_id == tenant_id)
    if "is_active" in branches_tbl.c:
        stmt = stmt.where(branches_tbl.c.is_active.is_(True))
    if "is_main_branch" in branches_tbl.c:
        stmt = stmt.order_by(branches_tbl.c.is_main_branch.desc())
    row = (await db.execute(stmt.limit(1))).mappings().first()
    if not row:
        raise HTTPException(status_code=404, detail="No active branch found for tenant")
    return dict(row)


async def _resolve_price_list(
    db: AsyncSession, tenant_id: UUID, branch_id: UUID, channel: str
) -> Optional[dict[str, Any]]:
    pl_tbl = _peer_table("price_lists")
    if pl_tbl is None:
        return None

    stmt = select(pl_tbl).where(
        pl_tbl.c.tenant_id == tenant_id,
        pl_tbl.c.channel == channel,
    )
    if "is_active" in pl_tbl.c:
        stmt = stmt.where(pl_tbl.c.is_active.is_(True))

    rows = (await db.execute(stmt)).mappings().all()
    if not rows:
        return None
    # Prefer branch-specific override, then tenant-wide default
    for r in rows:
        if r.get("branch_id") == branch_id:
            return dict(r)
    for r in rows:
        if r.get("branch_id") is None:
            return dict(r)
    return dict(rows[0])


async def _lookup_price_list_item_minor(
    db: AsyncSession,
    price_list_id: Optional[UUID],
    *,
    product_id: Optional[UUID] = None,
    variant_id: Optional[UUID] = None,
    modifier_id: Optional[UUID] = None,
) -> Optional[int]:
    if not price_list_id:
        return None
    pli_tbl = _peer_table("price_list_items")
    if pli_tbl is None:
        return None

    stmt = select(pli_tbl.c.price_minor).where(pli_tbl.c.price_list_id == price_list_id)
    if variant_id is not None and "variant_id" in pli_tbl.c:
        v_row = (await db.execute(stmt.where(pli_tbl.c.variant_id == variant_id))).scalar_one_or_none()
        if v_row is not None:
            return int(v_row)
    if modifier_id is not None and "modifier_id" in pli_tbl.c:
        m_row = (await db.execute(stmt.where(pli_tbl.c.modifier_id == modifier_id))).scalar_one_or_none()
        if m_row is not None:
            return int(m_row)
    if product_id is not None and "product_id" in pli_tbl.c and variant_id is None and modifier_id is None:
        p_row = (await db.execute(stmt.where(pli_tbl.c.product_id == product_id))).scalar_one_or_none()
        if p_row is not None:
            return int(p_row)
    return None


async def _estimate_recipe_unit_cost_minor(
    db: AsyncSession,
    tenant_id: UUID,
    product_id: UUID,
    variant_id: Optional[UUID] = None,
) -> int:
    """Queries `recipes` table (if present) to snapshot theoretical BOM unit cost in piasters."""
    recipes_tbl = _peer_table("recipes")
    if recipes_tbl is None:
        return 0

    stmt = select(recipes_tbl).where(
        recipes_tbl.c.tenant_id == tenant_id,
        recipes_tbl.c.product_id == product_id,
    )
    if "is_active" in recipes_tbl.c:
        stmt = stmt.where(recipes_tbl.c.is_active.is_(True))

    rows = (await db.execute(stmt)).mappings().all()
    if not rows:
        return 0

    chosen = None
    if variant_id is not None:
        for r in rows:
            if r.get("variant_id") == variant_id:
                chosen = r
                break
    if chosen is None:
        for r in rows:
            if r.get("variant_id") is None:
                chosen = r
                break
    if chosen is None:
        chosen = rows[0]

    theo_cost = int(chosen.get("theoretical_cost_minor") or 0)
    yield_qty = Decimal(str(chosen.get("yield_qty") or "1"))
    if theo_cost > 0 and yield_qty > 0:
        return round_half_up_minor(Decimal(theo_cost) / yield_qty)

    # Fallback: sum recipe_ingredients * inventory_items.current_avg_cost_minor if theoretical_cost_minor == 0
    ri_tbl = _peer_table("recipe_ingredients")
    inv_tbl = _peer_table("inventory_items")
    if ri_tbl is not None and inv_tbl is not None:
        ing_rows = (
            await db.execute(
                select(
                    ri_tbl.c.quantity,
                    ri_tbl.c.waste_pct,
                    inv_tbl.c.current_avg_cost_minor,
                    inv_tbl.c.stock_to_recipe_factor,
                )
                .select_from(ri_tbl.join(inv_tbl, ri_tbl.c.inventory_item_id == inv_tbl.c.id))
                .where(ri_tbl.c.recipe_id == chosen["id"])
            )
        ).mappings().all()
        total_cost = Decimal("0")
        for ing in ing_rows:
            qty = Decimal(str(ing.get("quantity") or "0"))
            waste = Decimal(str(ing.get("waste_pct") or "0"))
            waste_div = max(Decimal("0.01"), Decimal("1") - (waste / Decimal("100")))
            gross_recipe_qty = qty / waste_div
            factor = Decimal(str(ing.get("stock_to_recipe_factor") or "1"))
            stock_qty = gross_recipe_qty / (factor if factor > 0 else Decimal("1"))
            avg_cost = Decimal(int(ing.get("current_avg_cost_minor") or 0))
            total_cost += stock_qty * avg_cost
        if total_cost > 0 and yield_qty > 0:
            return round_half_up_minor(total_cost / yield_qty)

    return 0


async def _resolve_catalog_item(
    db: AsyncSession,
    *,
    tenant_id: UUID,
    branch_id: UUID,
    price_list: Optional[dict[str, Any]],
    item_in: OrderItemInput,
    enforce_availability: bool = True,
) -> dict[str, Any]:
    """Resolves live product, variant, modifiers, channel price, station, availability & BOM cost."""
    products_tbl = _peer_table("products")
    if products_tbl is None:
        raise HTTPException(status_code=500, detail="Products table not registered")

    prod_row = (
        await db.execute(
            select(products_tbl).where(
                products_tbl.c.id == item_in.product_id,
                products_tbl.c.tenant_id == tenant_id,
            )
        )
    ).mappings().first()
    if not prod_row or prod_row.get("deleted_at") is not None:
        if enforce_availability:
            raise HTTPException(
                status_code=404, detail=f"Product {item_in.product_id} not found"
            )
        return {"exists": False, "is_available": False, "unavailable_reason": "الصنف لم يعد متاحاً"}

    is_avail = bool(prod_row.get("is_available", True)) and not bool(
        prod_row.get("auto_out_of_stock", False)
    )
    unavailable_reason: Optional[str] = None
    if not is_avail:
        unavailable_reason = f"الصنف '{prod_row['name_ar']}' غير متاح حالياً (Out of Stock)"

    station_id = prod_row.get("station_id")

    # Check branch-specific override (`branch_product_settings`)
    bps_tbl = _peer_table("branch_product_settings")
    if bps_tbl is not None:
        bps = (
            await db.execute(
                select(bps_tbl).where(
                    bps_tbl.c.tenant_id == tenant_id,
                    bps_tbl.c.branch_id == branch_id,
                    bps_tbl.c.product_id == item_in.product_id,
                )
            )
        ).mappings().first()
        if bps:
            if not bool(bps.get("is_available", True)) or bool(
                bps.get("auto_out_of_stock", False)
            ):
                is_avail = False
                unavailable_reason = f"الصنف '{prod_row['name_ar']}' نافد في هذا الفرع (Out of Stock)"
            if bps.get("station_override_id"):
                station_id = bps["station_override_id"]

    variant_name_ar: Optional[str] = None
    variant_name_en: Optional[str] = None
    sku_snapshot = prod_row.get("sku")
    base_unit_minor = int(
        prod_row.get("base_price_minor")
        if prod_row.get("base_price_minor") is not None
        else prod_row.get("price_minor", 0)
    )

    if item_in.variant_id is not None:
        pv_tbl = _peer_table("product_variants")
        if pv_tbl is not None:
            v_row = (
                await db.execute(
                    select(pv_tbl).where(
                        pv_tbl.c.id == item_in.variant_id,
                        pv_tbl.c.product_id == item_in.product_id,
                        pv_tbl.c.tenant_id == tenant_id,
                    )
                )
            ).mappings().first()
            if not v_row:
                if enforce_availability:
                    raise HTTPException(status_code=404, detail="Product variant not found")
                is_avail = False
                unavailable_reason = "الحجم المختار لم يعد متاحاً"
            else:
                variant_name_ar = v_row.get("name_ar")
                variant_name_en = v_row.get("name_en")
                if v_row.get("sku"):
                    sku_snapshot = v_row["sku"]
                base_unit_minor = int(v_row.get("price_minor") or base_unit_minor)
                if not bool(v_row.get("is_available", True)):
                    is_avail = False
                    unavailable_reason = f"الحجم '{variant_name_ar}' غير متاح حالياً"

    if enforce_availability and not is_avail:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=unavailable_reason or "Item is currently out of stock",
        )

    # Resolve channel price list override or markup
    pl_id = price_list["id"] if price_list else None
    custom_price = await _lookup_price_list_item_minor(
        db,
        pl_id,
        product_id=item_in.product_id,
        variant_id=item_in.variant_id,
    )
    if custom_price is not None:
        unit_price_minor = custom_price
    elif price_list and Decimal(str(price_list.get("default_markup_pct") or "0")) != 0:
        markup = Decimal(str(price_list["default_markup_pct"]))
        unit_price_minor = round_half_up_minor(
            Decimal(base_unit_minor) * (Decimal("1") + markup / Decimal("100"))
        )
    else:
        unit_price_minor = base_unit_minor

    # Resolve modifiers
    modifiers_tbl = _peer_table("modifiers")
    merged_mod_inputs = list(item_in.modifiers)
    existing_mod_ids = {m.modifier_id for m in merged_mod_inputs if m.modifier_id}
    for mid in item_in.modifier_ids:
        if mid not in existing_mod_ids:
            from app.modules.orders.schemas import OrderItemModifierInput

            merged_mod_inputs.append(OrderItemModifierInput(modifier_id=mid))

    modifiers_snapshot: list[dict[str, Any]] = []
    modifiers_unit_minor = 0
    resolved_modifier_ids: list[UUID] = []

    for mod_in in merged_mod_inputs:
        mod_qty = max(1, int(mod_in.quantity))
        if mod_in.modifier_id and modifiers_tbl is not None:
            m_row = (
                await db.execute(
                    select(modifiers_tbl).where(
                        modifiers_tbl.c.id == mod_in.modifier_id,
                        modifiers_tbl.c.tenant_id == tenant_id,
                    )
                )
            ).mappings().first()
            if m_row:
                if enforce_availability and not bool(m_row.get("is_available", True)):
                    raise HTTPException(
                        status_code=status.HTTP_409_CONFLICT,
                        detail=f"Modifier '{m_row['name_ar']}' is currently out of stock",
                    )
                mod_override = await _lookup_price_list_item_minor(
                    db, pl_id, modifier_id=mod_in.modifier_id
                )
                m_price = (
                    mod_override
                    if mod_override is not None
                    else int(m_row.get("price_minor") or 0)
                )
                modifiers_unit_minor += m_price * mod_qty
                resolved_modifier_ids.append(mod_in.modifier_id)
                modifiers_snapshot.append(
                    {
                        "modifier_id": str(mod_in.modifier_id),
                        "name_ar": m_row["name_ar"],
                        "name_en": m_row.get("name_en") or m_row["name_ar"],
                        "price_minor": m_price,
                        "quantity": mod_qty,
                    }
                )
                continue

        # Fallback for ad-hoc / offline modifier snapshot
        adhoc_price = int(mod_in.price_minor or 0)
        modifiers_unit_minor += adhoc_price * mod_qty
        modifiers_snapshot.append(
            {
                "modifier_id": str(mod_in.modifier_id) if mod_in.modifier_id else None,
                "name_ar": mod_in.name_ar or mod_in.name_en or "إضافة",
                "name_en": mod_in.name_en or mod_in.name_ar or "Modifier",
                "price_minor": adhoc_price,
                "quantity": mod_qty,
            }
        )

    unit_cost_minor = await _estimate_recipe_unit_cost_minor(
        db, tenant_id, item_in.product_id, item_in.variant_id
    )

    qty_dec = Decimal(str(item_in.quantity))
    gross_line_minor = round_half_up_minor(
        Decimal(unit_price_minor + modifiers_unit_minor) * qty_dec
    )
    line_disc = min(gross_line_minor, max(0, int(item_in.discount_minor)))
    line_total_minor = max(0, gross_line_minor - line_disc)

    return {
        "exists": True,
        "is_available": is_avail,
        "unavailable_reason": unavailable_reason,
        "product_id": item_in.product_id,
        "variant_id": item_in.variant_id,
        "station_id": station_id,
        "item_name_ar_snapshot": prod_row["name_ar"],
        "item_name_en_snapshot": prod_row.get("name_en") or prod_row["name_ar"],
        "variant_name_ar_snapshot": variant_name_ar,
        "variant_name_en_snapshot": variant_name_en,
        "sku_snapshot": sku_snapshot,
        "quantity": qty_dec,
        "unit_price_minor": unit_price_minor,
        "modifiers_unit_minor": modifiers_unit_minor,
        "discount_minor": line_disc,
        "line_total_minor": line_total_minor,
        "unit_cost_snapshot_minor": unit_cost_minor,
        "modifiers_snapshot": modifiers_snapshot,
        "modifier_ids": resolved_modifier_ids,
    }


async def _invoke_inventory_bom_deduction(
    db: AsyncSession,
    tenant_id: UUID,
    branch_id: UUID,
    order_id: UUID,
    order_items: list[OrderItem],
) -> None:
    """Safely invokes `app.modules.inventory.service.deduct_order_stock` if available,
    updating `unit_cost_snapshot_minor` in place on `OrderItem` instances."""
    try:
        from app.modules.inventory import service as inv_service  # type: ignore

        deduct_fn = getattr(inv_service, "deduct_order_stock", None)
    except Exception:
        deduct_fn = None

    if deduct_fn is None or not order_items:
        return

    try:
        result = await deduct_fn(db, tenant_id, branch_id, order_id, order_items)
    except Exception:
        return

    if isinstance(result, dict):
        for oi in order_items:
            cost_val = result.get(str(oi.id)) or result.get(oi.id) or result.get(str(oi.product_id))
            if cost_val is not None and int(cost_val) > 0:
                oi.unit_cost_snapshot_minor = int(cost_val)
    elif isinstance(result, int) and result > 0 and len(order_items) == 1 and order_items[0].unit_cost_snapshot_minor == 0:
        qty_dec = Decimal(str(order_items[0].quantity))
        order_items[0].unit_cost_snapshot_minor = round_half_up_minor(
            Decimal(result) / (qty_dec if qty_dec > 0 else Decimal("1"))
        )


async def _generate_order_number(db: AsyncSession, branch_id: UUID) -> tuple[str, int]:
    count_res = await db.execute(select(func.count(Order.id)).where(Order.branch_id == branch_id))
    seq = int(count_res.scalar_one() or 0) + 1
    queue_num = ((seq - 1) % 900) + 101
    order_number = f"ORD-{seq:05d}-{secrets.token_hex(2).upper()}"
    return order_number, queue_num


# ===========================================================================
# 1. Customers & Call Center Instant Lookup + 1-Click Repeat Last Order
# ===========================================================================
async def create_customer(
    db: AsyncSession, tenant_id: UUID, payload: CustomerCreate
) -> Customer:
    candidates = normalize_egypt_phone(payload.phone)
    existing = (
        await db.execute(
            select(Customer).where(
                Customer.tenant_id == tenant_id,
                Customer.phone.in_(candidates),
            )
        )
    ).scalar_one_or_none()
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Customer with this phone number already exists",
        )

    canonical_phone = candidates[0]
    customer = Customer(
        tenant_id=tenant_id,
        phone=canonical_phone,
        full_name=payload.full_name,
        email=payload.email,
        preferred_locale=payload.preferred_locale,
        marketing_opt_in=payload.marketing_opt_in,
        notes=payload.notes,
    )
    db.add(customer)
    await db.flush()

    if payload.initial_address:
        await add_customer_address(
            db, tenant_id, customer.id, payload.initial_address, commit=False
        )

    await db.commit()
    await db.refresh(customer)
    return customer


async def add_customer_address(
    db: AsyncSession,
    tenant_id: UUID,
    customer_id: UUID,
    payload: CustomerAddressCreate,
    *,
    commit: bool = True,
) -> CustomerAddress:
    cust = (
        await db.execute(
            select(Customer).where(Customer.id == customer_id, Customer.tenant_id == tenant_id)
        )
    ).scalar_one_or_none()
    if not cust:
        raise HTTPException(status_code=404, detail="Customer not found")

    existing_count = int(
        (
            await db.execute(
                select(func.count(CustomerAddress.id)).where(
                    CustomerAddress.customer_id == customer_id,
                    CustomerAddress.tenant_id == tenant_id,
                )
            )
        ).scalar_one()
        or 0
    )
    make_default = payload.is_default or existing_count == 0
    if make_default and existing_count > 0:
        prev_addrs = (
            await db.execute(
                select(CustomerAddress).where(
                    CustomerAddress.customer_id == customer_id,
                    CustomerAddress.tenant_id == tenant_id,
                )
            )
        ).scalars().all()
        for pa in prev_addrs:
            pa.is_default = False

    addr = CustomerAddress(
        tenant_id=tenant_id,
        customer_id=customer_id,
        delivery_zone_id=payload.delivery_zone_id,
        label=payload.label,
        city=payload.city,
        area=payload.area,
        street=payload.street,
        building=payload.building,
        floor=payload.floor,
        apartment=payload.apartment,
        landmark=payload.landmark,
        latitude=payload.latitude,
        longitude=payload.longitude,
        is_default=make_default,
    )
    db.add(addr)
    if commit:
        await db.commit()
        await db.refresh(addr)
    else:
        await db.flush()
    return addr


async def preview_repeat_last_order(
    db: AsyncSession,
    tenant_id: UUID,
    customer_id: UUID,
    *,
    branch_id: Optional[UUID] = None,
    channel: str = "call_center",
) -> Optional[RepeatLastOrderOut]:
    """Builds a 1-Click Repeat Last Order preview resolving CURRENT menu prices
    and flagging warnings if any item/variant is now out of stock or repriced."""
    last_order = (
        await db.execute(
            select(Order)
            .where(
                Order.tenant_id == tenant_id,
                Order.customer_id == customer_id,
                Order.status.notin_(["cancelled", "voided", "draft"]),
            )
            .order_by(Order.placed_at.desc(), Order.created_at.desc())
            .limit(1)
        )
    ).scalar_one_or_none()
    if not last_order:
        return None

    target_branch_id = branch_id or last_order.branch_id
    price_list = await _resolve_price_list(db, tenant_id, target_branch_id, channel)

    past_items = (
        await db.execute(
            select(OrderItem).where(
                OrderItem.order_id == last_order.id,
                OrderItem.tenant_id == tenant_id,
                OrderItem.kitchen_status != "voided",
            )
        )
    ).scalars().all()

    previews: list[RepeatOrderItemPreview] = []
    ready_cart: list[dict[str, Any]] = []
    warnings: list[str] = []
    estimated_subtotal = 0
    has_oos = False
    has_price_changes = False

    for pi in past_items:
        from app.modules.orders.schemas import OrderItemModifierInput

        mod_inputs = [
            OrderItemModifierInput(
                modifier_id=UUID(str(m["modifier_id"])) if m.get("modifier_id") else None,
                name_ar=m.get("name_ar"),
                name_en=m.get("name_en"),
                price_minor=int(m.get("price_minor") or 0),
                quantity=int(m.get("quantity") or 1),
            )
            for m in (pi.modifiers_snapshot or [])
        ]
        synth_in = OrderItemInput(
            product_id=pi.product_id,
            variant_id=pi.variant_id,
            quantity=pi.quantity,
            modifiers=mod_inputs,
            special_instructions=pi.special_instructions,
        )
        resolved = await _resolve_catalog_item(
            db,
            tenant_id=tenant_id,
            branch_id=target_branch_id,
            price_list=price_list,
            item_in=synth_in,
            enforce_availability=False,
        )

        curr_unit = int(resolved.get("unit_price_minor", pi.unit_price_minor))
        curr_mods = int(resolved.get("modifiers_unit_minor", pi.modifiers_unit_minor))
        curr_line = int(resolved.get("line_total_minor", pi.line_total_minor))
        is_avail = bool(resolved.get("is_available", False))
        price_changed = curr_unit != pi.unit_price_minor

        if not is_avail:
            has_oos = True
            reason = resolved.get("unavailable_reason") or (
                f"الصنف '{pi.item_name_ar_snapshot}' غير متاح حالياً (Out of Stock)"
            )
            warnings.append(reason)
        else:
            estimated_subtotal += curr_line
            ready_cart.append(
                {
                    "product_id": str(pi.product_id),
                    "variant_id": str(pi.variant_id) if pi.variant_id else None,
                    "quantity": float(pi.quantity),
                    "modifiers": resolved.get("modifiers_snapshot", []),
                    "unit_price_minor": curr_unit,
                    "special_instructions": pi.special_instructions,
                }
            )

        if price_changed and is_avail:
            has_price_changes = True
            warnings.append(
                f"تغير سعر '{pi.item_name_ar_snapshot}' من {pi.unit_price_minor} إلى {curr_unit} قرش"
            )

        previews.append(
            RepeatOrderItemPreview(
                product_id=pi.product_id,
                variant_id=pi.variant_id,
                item_name_ar=pi.item_name_ar_snapshot,
                item_name_en=pi.item_name_en_snapshot,
                variant_name_ar=pi.variant_name_ar_snapshot,
                variant_name_en=pi.variant_name_en_snapshot,
                quantity=pi.quantity,
                original_unit_price_minor=pi.unit_price_minor,
                current_unit_price_minor=curr_unit,
                current_modifiers_unit_minor=curr_mods,
                current_line_total_minor=curr_line,
                price_changed=price_changed,
                is_available=is_avail,
                unavailable_reason=resolved.get("unavailable_reason"),
                modifiers=resolved.get("modifiers_snapshot", pi.modifiers_snapshot or []),
                special_instructions=pi.special_instructions,
            )
        )

    return RepeatLastOrderOut(
        customer_id=customer_id,
        source_order_id=last_order.id,
        source_order_number=last_order.order_number,
        source_placed_at=last_order.placed_at,
        channel=channel,
        items=previews,
        ready_cart_items=ready_cart,
        estimated_subtotal_minor=estimated_subtotal,
        has_out_of_stock=has_oos,
        has_price_changes=has_price_changes,
        warnings=warnings,
    )


async def lookup_caller_by_phone(
    db: AsyncSession,
    tenant_id: UUID,
    phone: str,
    *,
    branch_id: Optional[UUID] = None,
) -> CallerLookupOut:
    """Sub-50ms Call Center instant lookup by `(tenant_id, phone)`."""
    t0 = time.perf_counter()
    candidates = normalize_egypt_phone(phone)

    customer = (
        await db.execute(
            select(Customer).where(
                Customer.tenant_id == tenant_id,
                Customer.phone.in_(candidates),
            )
        )
    ).scalar_one_or_none()

    # Prefix fallback if cashier typed partial digits (e.g. 010123...)
    if customer is None and len(phone.strip()) >= 5:
        customer = (
            await db.execute(
                select(Customer)
                .where(
                    Customer.tenant_id == tenant_id,
                    Customer.phone.like(f"{phone.strip()}%"),
                )
                .limit(1)
            )
        ).scalar_one_or_none()

    if customer is None:
        elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        return CallerLookupOut(found=False, query_phone=phone, lookup_ms=elapsed_ms)

    addr_rows = (
        await db.execute(
            select(CustomerAddress, DeliveryZone.delivery_fee_minor)
            .outerjoin(DeliveryZone, CustomerAddress.delivery_zone_id == DeliveryZone.id)
            .where(
                CustomerAddress.tenant_id == tenant_id,
                CustomerAddress.customer_id == customer.id,
            )
            .order_by(CustomerAddress.is_default.desc(), CustomerAddress.created_at.desc())
        )
    ).all()

    addresses_out: list[CustomerAddressOut] = []
    for addr_obj, zone_fee in addr_rows:
        dto = CustomerAddressOut.model_validate(addr_obj)
        dto.delivery_fee_minor = int(zone_fee) if zone_fee is not None else None
        addresses_out.append(dto)

    recent_orders_objs = (
        await db.execute(
            select(Order)
            .where(Order.tenant_id == tenant_id, Order.customer_id == customer.id)
            .order_by(Order.placed_at.desc())
            .limit(5)
        )
    ).scalars().all()
    recent_orders = [
        {
            "id": str(o.id),
            "order_number": o.order_number,
            "channel": o.channel,
            "order_type": o.order_type,
            "status": o.status,
            "total_minor": o.total_minor,
            "placed_at": o.placed_at.isoformat() if o.placed_at else None,
        }
        for o in recent_orders_objs
    ]

    repeat_preview = await preview_repeat_last_order(
        db, tenant_id, customer.id, branch_id=branch_id, channel="call_center"
    )
    elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)

    return CallerLookupOut(
        found=True,
        query_phone=phone,
        lookup_ms=elapsed_ms,
        customer=CustomerOut.model_validate(customer),
        addresses=addresses_out,
        recent_orders=recent_orders,
        repeat_last_order=repeat_preview,
    )


# ===========================================================================
# 2. Coupons & Aggregator-to-Direct QR Conversion Engine
# ===========================================================================
def _coupon_to_out(coupon: Coupon, tenant_slug: str = "demo-grill") -> CouponOut:
    dto = CouponOut.model_validate(coupon)
    if coupon.is_aggregator_converter:
        src = coupon.source_aggregator or "talabat"
        dto.promo_qr_url = (
            f"https://restoflow.eg/store/{tenant_slug}?promo={coupon.code}&src={src}"
        )
    return dto


async def create_coupon(
    db: AsyncSession, tenant_id: UUID, payload: CouponCreate
) -> CouponOut:
    norm_code = payload.code.strip().upper()
    existing = (
        await db.execute(
            select(Coupon).where(Coupon.tenant_id == tenant_id, Coupon.code == norm_code)
        )
    ).scalar_one_or_none()
    if existing:
        raise HTTPException(status_code=409, detail=f"Coupon '{norm_code}' already exists")

    tenant_row = await _resolve_tenant_row(db, tenant_id)
    coupon = Coupon(
        tenant_id=tenant_id,
        code=norm_code,
        name_ar=payload.name_ar,
        name_en=payload.name_en,
        discount_type=payload.discount_type,
        discount_pct=payload.discount_pct,
        discount_amount_minor=payload.discount_amount_minor,
        min_order_minor=payload.min_order_minor,
        max_discount_minor=payload.max_discount_minor,
        is_aggregator_converter=payload.is_aggregator_converter,
        source_aggregator=payload.source_aggregator,
        aggregator_commission_pct_saved=payload.aggregator_commission_pct_saved,
        target_customer_id=payload.target_customer_id,
        allowed_channels=payload.allowed_channels,
        first_direct_order_only=payload.first_direct_order_only,
        usage_limit_total=payload.usage_limit_total,
        usage_limit_per_customer=payload.usage_limit_per_customer,
        valid_from=payload.valid_from,
        valid_until=payload.valid_until,
        is_active=payload.is_active,
    )
    db.add(coupon)
    await db.commit()
    await db.refresh(coupon)
    return _coupon_to_out(coupon, tenant_row.get("slug", "demo-grill"))


async def ensure_aggregator_converter_coupon(
    db: AsyncSession,
    tenant_id: UUID,
    source_aggregator: str = "talabat",
    discount_pct: Decimal = Decimal("15.00"),
    commission_pct: Decimal = Decimal("25.00"),
) -> CouponOut:
    """Finds or auto-creates the restaurant's Aggregator-to-Direct QR converter coupon."""
    tenant_row = await _resolve_tenant_row(db, tenant_id)
    slug = tenant_row.get("slug", "demo-grill")
    existing = (
        await db.execute(
            select(Coupon).where(
                Coupon.tenant_id == tenant_id,
                Coupon.is_aggregator_converter.is_(True),
                Coupon.source_aggregator == source_aggregator,
                Coupon.is_active.is_(True),
            )
        )
    ).scalar_one_or_none()
    if existing:
        return _coupon_to_out(existing, slug)

    code = f"DIRECT15-{source_aggregator.upper()[:3]}"
    # Check code collision
    by_code = (
        await db.execute(select(Coupon).where(Coupon.tenant_id == tenant_id, Coupon.code == code))
    ).scalar_one_or_none()
    if by_code:
        return _coupon_to_out(by_code, slug)

    coupon = Coupon(
        tenant_id=tenant_id,
        code=code,
        name_ar=f"خصم الطلب المباشر لعملاء {source_aggregator}",
        name_en=f"Direct Conversion Promo ({source_aggregator})",
        discount_type="percentage",
        discount_pct=discount_pct,
        min_order_minor=10000,
        is_aggregator_converter=True,
        source_aggregator=source_aggregator,
        aggregator_commission_pct_saved=commission_pct,
        allowed_channels=["direct_web", "whatsapp_ai", "call_center"],
        usage_limit_per_customer=3,
        is_active=True,
    )
    db.add(coupon)
    await db.flush()
    return _coupon_to_out(coupon, slug)


async def validate_coupon_for_order(
    db: AsyncSession,
    tenant_id: UUID,
    req: CouponValidateRequest,
    *,
    raise_on_invalid: bool = False,
) -> tuple[CouponValidateOut, Optional[Coupon]]:
    norm_code = req.code.strip().upper()
    coupon = (
        await db.execute(
            select(Coupon).where(Coupon.tenant_id == tenant_id, Coupon.code == norm_code)
        )
    ).scalar_one_or_none()

    def _fail(msg: str) -> tuple[CouponValidateOut, None]:
        if raise_on_invalid:
            raise HTTPException(status_code=400, detail=msg)
        return CouponValidateOut(
            valid=False,
            reason=msg,
            adjusted_delivery_fee_minor=req.delivery_fee_minor,
        ), None

    if not coupon or not coupon.is_active:
        return _fail("Coupon code is invalid or inactive")

    now = utcnow()
    vf = _ensure_tz(coupon.valid_from)
    vu = _ensure_tz(coupon.valid_until)
    if vf and now < vf:
        return _fail("Coupon is not yet active")
    if vu and now > vu:
        return _fail("Coupon has expired")

    if coupon.allowed_channels and req.channel not in coupon.allowed_channels:
        return _fail(f"Coupon is not valid on channel '{req.channel}'")

    if req.subtotal_minor < coupon.min_order_minor:
        return _fail(
            f"Minimum order for coupon '{coupon.code}' is {coupon.min_order_minor} piasters"
        )

    if coupon.usage_limit_total is not None and coupon.used_count >= coupon.usage_limit_total:
        return _fail("Coupon total usage limit reached")

    if coupon.target_customer_id and req.customer_id != coupon.target_customer_id:
        return _fail("Coupon is personalized for another customer")

    if req.customer_id is not None:
        cust_uses = int(
            (
                await db.execute(
                    select(func.count(Order.id)).where(
                        Order.tenant_id == tenant_id,
                        Order.customer_id == req.customer_id,
                        Order.coupon_id == coupon.id,
                        Order.status.notin_(["cancelled", "voided"]),
                    )
                )
            ).scalar_one()
            or 0
        )
        if cust_uses >= coupon.usage_limit_per_customer:
            return _fail("Customer usage limit reached for this coupon")

        if coupon.first_direct_order_only:
            prior_direct = int(
                (
                    await db.execute(
                        select(func.count(Order.id)).where(
                            Order.tenant_id == tenant_id,
                            Order.customer_id == req.customer_id,
                            Order.channel.in_(["direct_web", "whatsapp_ai", "call_center"]),
                            Order.status.notin_(["cancelled", "voided"]),
                        )
                    )
                ).scalar_one()
                or 0
            )
            if prior_direct > 0:
                return _fail("Coupon is valid for first direct order only")

    discount_minor = 0
    adj_delivery_minor = req.delivery_fee_minor
    if coupon.discount_type == "percentage" and coupon.discount_pct is not None:
        discount_minor = round_half_up_minor(
            Decimal(req.subtotal_minor) * Decimal(str(coupon.discount_pct)) / Decimal("100")
        )
        if coupon.max_discount_minor is not None:
            discount_minor = min(discount_minor, int(coupon.max_discount_minor))
        discount_minor = min(discount_minor, req.subtotal_minor)
    elif coupon.discount_type == "fixed_minor" and coupon.discount_amount_minor is not None:
        discount_minor = min(int(coupon.discount_amount_minor), req.subtotal_minor)
    elif coupon.discount_type == "free_delivery":
        adj_delivery_minor = 0

    est_saved = 0
    if coupon.is_aggregator_converter:
        comm_pct = Decimal(str(coupon.aggregator_commission_pct_saved or "25.00"))
        est_saved = round_half_up_minor(Decimal(req.subtotal_minor) * comm_pct / Decimal("100"))

    tenant_row = await _resolve_tenant_row(db, tenant_id)
    return (
        CouponValidateOut(
            valid=True,
            coupon=_coupon_to_out(coupon, tenant_row.get("slug", "demo-grill")),
            discount_minor=discount_minor,
            adjusted_delivery_fee_minor=adj_delivery_minor,
            estimated_commission_saved_minor=est_saved,
        ),
        coupon,
    )


async def get_aggregator_roi_analytics(
    db: AsyncSession, tenant_id: UUID
) -> AggregatorRoiOut:
    """Computes Owner ROI Counter for Aggregator-to-Direct QR conversions."""
    rows = (
        await db.execute(
            select(Order, Coupon.source_aggregator)
            .join(Coupon, Order.coupon_id == Coupon.id)
            .where(
                Order.tenant_id == tenant_id,
                Coupon.is_aggregator_converter.is_(True),
                Order.status.notin_(["cancelled", "voided", "draft"]),
            )
        )
    ).all()

    orders_count = len(rows)
    customer_ids = {r[0].customer_id for r in rows if r[0].customer_id is not None}
    converted_gmv = sum(int(r[0].subtotal_minor) for r in rows)
    total_discounts = sum(int(r[0].discount_minor) for r in rows)
    comm_saved = sum(int(r[0].estimated_commission_saved_minor) for r in rows)
    net_savings = comm_saved - total_discounts

    by_source: dict[str, dict[str, int]] = {}
    for ord_obj, src_agg in rows:
        key = src_agg or "other_aggregator"
        bucket = by_source.setdefault(
            key,
            {
                "orders_count": 0,
                "gmv_minor": 0,
                "commission_saved_minor": 0,
                "discounts_minor": 0,
            },
        )
        bucket["orders_count"] += 1
        bucket["gmv_minor"] += int(ord_obj.subtotal_minor)
        bucket["commission_saved_minor"] += int(ord_obj.estimated_commission_saved_minor)
        bucket["discounts_minor"] += int(ord_obj.discount_minor)

    egp_saved = comm_saved / 100.0
    return AggregatorRoiOut(
        converted_orders_count=orders_count,
        converted_customers_count=len(customer_ids),
        converted_gmv_minor=converted_gmv,
        total_promo_discounts_minor=total_discounts,
        estimated_commission_saved_minor=comm_saved,
        net_savings_after_discounts_minor=net_savings,
        by_source_aggregator=by_source,
        headline_ar=f"وفّر لك RestoFlow مبلغ {egp_saved:,.2f} ج.م من عمولات منصات التوصيل عبر {orders_count} طلب مباشر محوّل!",
        headline_en=f"RestoFlow saved you EGP {egp_saved:,.2f} in aggregator commissions across {orders_count} converted direct orders!",
    )


# ===========================================================================
# 3. Orders Lifecycle, Tax Waterfall, Snapshotting, Offline Sync & Voiding
# ===========================================================================
def _compute_loyalty_tier(total_spent_minor: int) -> str:
    if total_spent_minor >= 1_000_000:  # >= 10,000 EGP
        return "vip"
    if total_spent_minor >= 400_000:  # >= 4,000 EGP
        return "gold"
    if total_spent_minor >= 150_000:  # >= 1,500 EGP
        return "silver"
    return "bronze"


async def load_order_with_items(
    db: AsyncSession, tenant_id: UUID, order_id: UUID
) -> tuple[Order, list[OrderItem]]:
    order = (
        await db.execute(
            select(Order).where(Order.id == order_id, Order.tenant_id == tenant_id)
        )
    ).scalar_one_or_none()
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")

    items = (
        await db.execute(
            select(OrderItem)
            .where(OrderItem.order_id == order.id, OrderItem.tenant_id == tenant_id)
            .order_by(OrderItem.created_at.asc())
        )
    ).scalars().all()
    return order, list(items)


def serialize_order_out(order: Order, items: list[OrderItem]) -> dict[str, Any]:
    from app.modules.orders.schemas import OrderItemOut, OrderOut

    dto = OrderOut.model_validate(order)
    dto.items = [OrderItemOut.model_validate(i) for i in items]
    return dto.model_dump(mode="json")


async def create_order(
    db: AsyncSession,
    *,
    tenant_id: UUID,
    payload: OrderCreate,
    actor_user_id: Optional[UUID] = None,
    default_branch_id: Optional[UUID] = None,
    initial_status: str = "in_kitchen",
    enforce_availability: bool = True,
    commit: bool = True,
) -> tuple[Order, list[OrderItem], bool]:
    """Creates an Order with mandatory item snapshotting, Egyptian Tax Waterfall,
    Aggregator-to-Direct ROI tracking, E-Receipt hooks, Delivery creation, and BOM deduction.
    Returns `(order, items, deduplicated)`."""
    # 1. Offline / Retry Idempotency check (`UNIQUE (tenant_id, client_idempotency_key)`)
    if payload.client_idempotency_key:
        existing_order = (
            await db.execute(
                select(Order).where(
                    Order.tenant_id == tenant_id,
                    Order.client_idempotency_key == payload.client_idempotency_key,
                )
            )
        ).scalar_one_or_none()
        if existing_order:
            existing_items = (
                await db.execute(
                    select(OrderItem).where(
                        OrderItem.order_id == existing_order.id,
                        OrderItem.tenant_id == tenant_id,
                    )
                )
            ).scalars().all()
            return existing_order, list(existing_items), True

    branch = await _resolve_branch_row(db, tenant_id, payload.branch_id or default_branch_id)
    branch_id = UUID(str(branch["id"]))

    # 2. Upsert/Resolve Customer & Delivery Address if phone provided
    customer: Optional[Customer] = None
    if payload.customer_id:
        customer = (
            await db.execute(
                select(Customer).where(
                    Customer.id == payload.customer_id, Customer.tenant_id == tenant_id
                )
            )
        ).scalar_one_or_none()
    elif payload.customer_phone:
        cands = normalize_egypt_phone(payload.customer_phone)
        customer = (
            await db.execute(
                select(Customer).where(
                    Customer.tenant_id == tenant_id, Customer.phone.in_(cands)
                )
            )
        ).scalar_one_or_none()
        if customer is None:
            customer = Customer(
                tenant_id=tenant_id,
                phone=cands[0],
                full_name=payload.customer_name,
            )
            db.add(customer)
            await db.flush()

    delivery_address_id = payload.delivery_address_id
    address_snapshot: dict[str, Any] = {}
    resolved_zone: Optional[DeliveryZone] = None

    if payload.delivery_zone_id:
        resolved_zone = (
            await db.execute(
                select(DeliveryZone).where(
                    DeliveryZone.id == payload.delivery_zone_id,
                    DeliveryZone.tenant_id == tenant_id,
                )
            )
        ).scalar_one_or_none()

    if payload.delivery_address and customer:
        addr_obj = await add_customer_address(
            db, tenant_id, customer.id, payload.delivery_address, commit=False
        )
        delivery_address_id = addr_obj.id
        address_snapshot = {
            "label": addr_obj.label,
            "city": addr_obj.city,
            "area": addr_obj.area,
            "street": addr_obj.street,
            "building": addr_obj.building,
            "floor": addr_obj.floor,
            "apartment": addr_obj.apartment,
            "landmark": addr_obj.landmark,
            "latitude": float(addr_obj.latitude) if addr_obj.latitude is not None else None,
            "longitude": float(addr_obj.longitude) if addr_obj.longitude is not None else None,
            "phone": customer.phone,
            "customer_name": customer.full_name,
        }
        if not resolved_zone and addr_obj.delivery_zone_id:
            resolved_zone = (
                await db.execute(
                    select(DeliveryZone).where(
                        DeliveryZone.id == addr_obj.delivery_zone_id,
                        DeliveryZone.tenant_id == tenant_id,
                    )
                )
            ).scalar_one_or_none()
    elif delivery_address_id:
        addr_obj = (
            await db.execute(
                select(CustomerAddress).where(
                    CustomerAddress.id == delivery_address_id,
                    CustomerAddress.tenant_id == tenant_id,
                )
            )
        ).scalar_one_or_none()
        if addr_obj:
            address_snapshot = {
                "label": addr_obj.label,
                "city": addr_obj.city,
                "area": addr_obj.area,
                "street": addr_obj.street,
                "building": addr_obj.building,
                "floor": addr_obj.floor,
                "apartment": addr_obj.apartment,
                "landmark": addr_obj.landmark,
                "latitude": float(addr_obj.latitude) if addr_obj.latitude is not None else None,
                "longitude": float(addr_obj.longitude) if addr_obj.longitude is not None else None,
                "phone": customer.phone if customer else payload.customer_phone,
                "customer_name": customer.full_name if customer else payload.customer_name,
            }
            if not resolved_zone and addr_obj.delivery_zone_id:
                resolved_zone = (
                    await db.execute(
                        select(DeliveryZone).where(
                            DeliveryZone.id == addr_obj.delivery_zone_id,
                            DeliveryZone.tenant_id == tenant_id,
                        )
                    )
                ).scalar_one_or_none()

    # 3. Resolve Price List & Snapshot Order Items
    price_list = await _resolve_price_list(db, tenant_id, branch_id, payload.channel)
    resolved_items: list[dict[str, Any]] = []
    subtotal_minor = 0

    for item_in in payload.items:
        snap = await _resolve_catalog_item(
            db,
            tenant_id=tenant_id,
            branch_id=branch_id,
            price_list=price_list,
            item_in=item_in,
            enforce_availability=enforce_availability and not payload.created_offline,
        )
        resolved_items.append(snap)
        subtotal_minor += int(snap["line_total_minor"])

    # 4. Delivery Zone Fee & Minimum Basket Check
    delivery_fee_minor = int(payload.delivery_fee_minor or 0)
    if payload.order_type == "delivery" and resolved_zone:
        if subtotal_minor < resolved_zone.min_order_minor and not payload.created_offline:
            raise HTTPException(
                status_code=400,
                detail=(
                    f"Order subtotal ({subtotal_minor}) is below zone minimum "
                    f"({resolved_zone.min_order_minor})"
                ),
            )
        if payload.delivery_fee_minor is None:
            if (
                resolved_zone.free_delivery_threshold_minor is not None
                and subtotal_minor >= resolved_zone.free_delivery_threshold_minor
            ):
                delivery_fee_minor = 0
            else:
                delivery_fee_minor = int(resolved_zone.delivery_fee_minor)

    # 5. Apply Coupon & Aggregator-to-Direct Conversion Engine
    coupon_obj: Optional[Coupon] = None
    coupon_discount_minor = 0
    estimated_commission_saved_minor = 0

    if payload.coupon_code:
        val_res, coupon_obj = await validate_coupon_for_order(
            db,
            tenant_id,
            CouponValidateRequest(
                code=payload.coupon_code,
                channel=payload.channel,
                subtotal_minor=subtotal_minor,
                delivery_fee_minor=delivery_fee_minor,
                customer_id=customer.id if customer else None,
            ),
            raise_on_invalid=not payload.created_offline,
        )
        if val_res.valid and coupon_obj:
            coupon_discount_minor = val_res.discount_minor
            delivery_fee_minor = val_res.adjusted_delivery_fee_minor
            estimated_commission_saved_minor = val_res.estimated_commission_saved_minor
            coupon_obj.used_count = int(coupon_obj.used_count or 0) + 1

    total_discount_minor = min(
        subtotal_minor, coupon_discount_minor + int(payload.manual_discount_minor or 0)
    )

    # 6. Apply Egyptian Tax & Service Waterfall (12% Dine-in Service + 14% VAT)
    tax_inclusive = (
        payload.tax_inclusive
        if payload.tax_inclusive is not None
        else (
            bool(price_list["tax_inclusive"])
            if price_list and price_list.get("tax_inclusive") is not None
            else bool(branch.get("prices_tax_inclusive", True))
        )
    )
    svc_pct = Decimal(str(branch.get("dine_in_service_charge_pct", "12.00")))
    vat_pct = Decimal(str(branch.get("default_vat_rate_pct", "14.00")))
    vat_enabled = bool(branch.get("vat_enabled", True))
    vat_on_svc = bool(branch.get("vat_applies_to_service_charge", True))

    wf = calculate_tax_waterfall(
        subtotal_minor=subtotal_minor,
        discount_minor=total_discount_minor,
        order_type=payload.order_type,
        service_charge_pct=svc_pct,
        vat_pct=vat_pct,
        tax_inclusive=tax_inclusive,
        delivery_fee_minor=delivery_fee_minor,
        tip_minor=payload.tip_minor,
        packaging_fee_minor=payload.packaging_fee_minor,
        vat_applies_to_service_charge=vat_on_svc,
        vat_enabled=vat_enabled,
    )

    # 7. Egyptian Tax Authority (ETA) E-Receipt Readiness Hook
    has_eta = bool(branch.get("eta_branch_code")) or vat_enabled
    ereceipt_uuid = f"ETA-{uuid.uuid4().hex[:20].upper()}" if has_eta else None
    ereceipt_status = "pending" if has_eta else "not_applicable"

    now = utcnow()
    order_number, queue_num = await _generate_order_number(db, branch_id)
    loyalty_earned = max(0, wf["total_minor"] // 1000) if customer else 0  # 1 pt per 10 EGP

    order = Order(
        tenant_id=tenant_id,
        branch_id=branch_id,
        order_number=order_number,
        display_queue_number=queue_num,
        pos_terminal_id=payload.pos_terminal_id,
        local_offline_seq=payload.local_offline_seq,
        client_idempotency_key=payload.client_idempotency_key,
        created_offline=payload.created_offline,
        offline_created_at=payload.offline_created_at,
        synced_at=now if payload.created_offline else None,
        channel=payload.channel,
        order_type=payload.order_type,
        status=initial_status,
        payment_status="paid" if payload.mark_paid else "unpaid",
        price_list_id=price_list["id"] if price_list else None,
        customer_id=customer.id if customer else None,
        delivery_address_id=delivery_address_id,
        table_id=payload.table_id,
        table_session_id=payload.table_session_id,
        shift_id=payload.shift_id,
        cash_drawer_session_id=payload.cash_drawer_session_id,
        cashier_user_id=actor_user_id,
        coupon_id=coupon_obj.id if coupon_obj else None,
        subtotal_minor=wf["subtotal_minor"],
        discount_minor=wf["discount_minor"],
        service_charge_rate_pct_snapshot=wf["service_charge_pct"],
        service_charge_minor=wf["service_charge_minor"],
        vat_rate_pct_snapshot=wf["vat_pct"],
        vat_minor=wf["vat_minor"],
        tax_inclusive_snapshot=wf["tax_inclusive"],
        delivery_fee_minor=wf["delivery_fee_minor"],
        packaging_fee_minor=wf["packaging_fee_minor"],
        tip_minor=wf["tip_minor"],
        total_minor=wf["total_minor"],
        estimated_commission_saved_minor=estimated_commission_saved_minor,
        loyalty_points_earned=loyalty_earned,
        ereceipt_uuid=ereceipt_uuid,
        ereceipt_status=ereceipt_status,
        external_aggregator_order_ref=payload.external_aggregator_order_ref,
        customer_notes=payload.customer_notes,
        kitchen_notes=payload.kitchen_notes,
        placed_at=payload.offline_created_at or now,
        accepted_at=now if initial_status in ("confirmed", "in_kitchen") else None,
        completed_at=now if payload.mark_paid and payload.order_type == "takeaway" else None,
    )
    db.add(order)
    await db.flush()

    sent_kitchen_ts = now if initial_status in ("confirmed", "in_kitchen") else None
    order_item_models: list[OrderItem] = []
    for snap, raw_in in zip(resolved_items, payload.items):
        oi = OrderItem(
            tenant_id=tenant_id,
            branch_id=branch_id,
            order_id=order.id,
            product_id=snap["product_id"],
            variant_id=snap["variant_id"],
            station_id=snap["station_id"],
            item_name_ar_snapshot=snap["item_name_ar_snapshot"],
            item_name_en_snapshot=snap["item_name_en_snapshot"],
            variant_name_ar_snapshot=snap["variant_name_ar_snapshot"],
            variant_name_en_snapshot=snap["variant_name_en_snapshot"],
            sku_snapshot=snap["sku_snapshot"],
            quantity=snap["quantity"],
            unit_price_minor=snap["unit_price_minor"],
            modifiers_unit_minor=snap["modifiers_unit_minor"],
            discount_minor=snap["discount_minor"],
            line_total_minor=snap["line_total_minor"],
            unit_cost_snapshot_minor=snap["unit_cost_snapshot_minor"],
            modifiers_snapshot=snap["modifiers_snapshot"],
            combo_selections_snapshot=raw_in.combo_selections,
            kitchen_status="queued",
            guest_seat_label=raw_in.guest_seat_label,
            special_instructions=raw_in.special_instructions,
            sent_to_kitchen_at=sent_kitchen_ts,
        )
        db.add(oi)
        order_item_models.append(oi)

    await db.flush()

    # 8. Automatic BOM Stock Deduction when order enters kitchen / confirmed
    if initial_status in ("confirmed", "in_kitchen"):
        await _invoke_inventory_bom_deduction(
            db, tenant_id, branch_id, order.id, order_item_models
        )

    # 9. Update Table Status if Dine-in
    if payload.table_id and initial_status in ("confirmed", "in_kitchen"):
        tbl_obj = (
            await db.execute(
                select(DiningTable).where(
                    DiningTable.id == payload.table_id, DiningTable.tenant_id == tenant_id
                )
            )
        ).scalar_one_or_none()
        if tbl_obj and tbl_obj.status == "available":
            tbl_obj.status = "occupied"

    # 10. Create Delivery Dispatch Record if order_type == 'delivery'
    if payload.order_type == "delivery":
        if not address_snapshot:
            address_snapshot = {
                "city": "Cairo",
                "street": payload.customer_notes or "عنوان التوصيل",
                "phone": customer.phone if customer else payload.customer_phone,
                "customer_name": customer.full_name if customer else payload.customer_name,
            }
        lat = address_snapshot.get("latitude")
        lng = address_snapshot.get("longitude")
        if lat is not None and lng is not None:
            maps_url = f"https://www.google.com/maps/search/?api=1&query={lat},{lng}"
        else:
            q_parts = [
                str(address_snapshot.get(k) or "")
                for k in ("street", "area", "city")
                if address_snapshot.get(k)
            ]
            maps_url = (
                f"https://www.google.com/maps/search/?api=1&query={'+'.join(q_parts).replace(' ', '+')}"
            )
        is_cod = bool(payload.is_cod) and not payload.mark_paid
        delivery = Delivery(
            tenant_id=tenant_id,
            branch_id=branch_id,
            order_id=order.id,
            delivery_zone_id=resolved_zone.id if resolved_zone else None,
            dispatch_provider="in_house",
            customer_address_snapshot=address_snapshot,
            google_maps_url=maps_url,
            status="pending_assignment",
            is_cod=is_cod,
            cod_expected_minor=order.total_minor if is_cod else 0,
            cod_status="pending_collection" if is_cod else "not_applicable",
        )
        db.add(delivery)

    # 11. Update Customer Stats & Loyalty Ledger
    if customer and initial_status != "pending_approval":
        customer.total_orders_count = int(customer.total_orders_count or 0) + 1
        customer.total_spent_minor = int(customer.total_spent_minor or 0) + order.total_minor
        customer.last_order_at = now
        customer.loyalty_tier = _compute_loyalty_tier(customer.total_spent_minor)
        if loyalty_earned > 0:
            customer.loyalty_points_balance = (
                int(customer.loyalty_points_balance or 0) + loyalty_earned
            )
            db.add(
                LoyaltyTransaction(
                    tenant_id=tenant_id,
                    customer_id=customer.id,
                    order_id=order.id,
                    points_delta=loyalty_earned,
                    balance_after=customer.loyalty_points_balance,
                    reason=f"Order #{order.order_number}",
                )
            )

    if commit:
        await db.commit()
        await db.refresh(order)

    # 12. Real-time Event Bus Broadcast
    if initial_status in ("confirmed", "in_kitchen"):
        await event_bus.publish(
            f"kds:{branch_id}",
            {
                "event": "new_ticket",
                "order_id": str(order.id),
                "order_number": order.order_number,
                "order_type": order.order_type,
                "channel": order.channel,
                "items_count": len(order_item_models),
            },
        )
    else:
        await event_bus.publish(
            f"tables:{branch_id}",
            {
                "event": "qr_order_pending_approval",
                "order_id": str(order.id),
                "order_number": order.order_number,
                "table_id": str(order.table_id) if order.table_id else None,
                "table_session_id": str(order.table_session_id) if order.table_session_id else None,
            },
        )

    return order, order_item_models, False


async def sync_offline_orders_batch(
    db: AsyncSession,
    *,
    tenant_id: UUID,
    actor_user_id: Optional[UUID],
    default_branch_id: Optional[UUID],
    batch: OfflineSyncBatchRequest,
) -> OfflineSyncBatchOut:
    """Offline-First POS Outbox Sync deduplicating strictly by `(tenant_id, client_idempotency_key)`."""
    synced_count = 0
    duplicate_count = 0
    results: list[OfflineSyncResultItem] = []

    for idx, order_in in enumerate(batch.orders, start=1):
        order_in.created_offline = True
        if not order_in.pos_terminal_id:
            order_in.pos_terminal_id = batch.pos_terminal_id
        if order_in.local_offline_seq is None:
            order_in.local_offline_seq = idx
        if not order_in.client_idempotency_key:
            order_in.client_idempotency_key = (
                f"{order_in.pos_terminal_id}:{order_in.local_offline_seq}"
            )

        order_obj, _, was_dup = await create_order(
            db,
            tenant_id=tenant_id,
            payload=order_in,
            actor_user_id=actor_user_id,
            default_branch_id=default_branch_id,
            initial_status="completed" if order_in.mark_paid else "in_kitchen",
            enforce_availability=False,
            commit=False,
        )
        if was_dup:
            duplicate_count += 1
        else:
            synced_count += 1

        results.append(
            OfflineSyncResultItem(
                client_idempotency_key=order_in.client_idempotency_key,
                local_offline_seq=order_obj.local_offline_seq,
                order_id=order_obj.id,
                order_number=order_obj.order_number,
                total_minor=order_obj.total_minor,
                deduplicated=was_dup,
            )
        )

    await db.commit()
    return OfflineSyncBatchOut(
        synced_count=synced_count,
        duplicate_count=duplicate_count,
        results=results,
    )


async def _verify_supervisor_pin(
    db: AsyncSession, tenant_id: UUID, pin: str
) -> UUID:
    users_tbl = _peer_table("users")
    if users_tbl is None:
        raise HTTPException(status_code=500, detail="Users table unavailable")

    rows = (
        await db.execute(select(users_tbl).where(users_tbl.c.tenant_id == tenant_id))
    ).mappings().all()

    for u in rows:
        if u.get("status") not in (None, "active"):
            continue
        pin_hash = u.get("pos_pin_hash")
        if not pin_hash:
            continue
        if verify_pin(pin, str(pin_hash)) or str(pin_hash) == pin.strip():
            return UUID(str(u["id"]))

    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Invalid Supervisor PIN",
    )


async def void_order(
    db: AsyncSession,
    *,
    tenant_id: UUID,
    actor_user_id: Optional[UUID],
    actor_role: str,
    order_id: UUID,
    req: VoidRequest,
) -> tuple[Order, list[OrderItem]]:
    supervisor_id = await _verify_supervisor_pin(db, tenant_id, req.supervisor_pin)
    order, items = await load_order_with_items(db, tenant_id, order_id)
    old_status = order.status
    old_total = order.total_minor

    now = utcnow()
    order.status = "voided"
    order.cancel_reason = req.reason
    order.cancelled_at = now
    for it in items:
        it.kitchen_status = "voided"

    await log_audit_event(
        db,
        tenant_id=tenant_id,
        actor_user_id=actor_user_id or supervisor_id,
        actor_role_snapshot=actor_role,
        action="order.void",
        entity_type="orders",
        entity_id=order.id,
        branch_id=order.branch_id,
        reason=req.reason,
        old_values={"status": old_status, "total_minor": old_total},
        new_values={
            "status": "voided",
            "approved_by_supervisor_id": str(supervisor_id),
        },
    )
    await db.commit()
    await event_bus.publish(
        f"kds:{order.branch_id}",
        {"event": "ticket_voided", "order_id": str(order.id), "order_number": order.order_number},
    )
    return order, items


async def void_order_item(
    db: AsyncSession,
    *,
    tenant_id: UUID,
    actor_user_id: Optional[UUID],
    actor_role: str,
    order_id: UUID,
    item_id: UUID,
    req: VoidRequest,
) -> tuple[Order, list[OrderItem]]:
    supervisor_id = await _verify_supervisor_pin(db, tenant_id, req.supervisor_pin)
    order, items = await load_order_with_items(db, tenant_id, order_id)
    target = next((i for i in items if i.id == item_id), None)
    if not target:
        raise HTTPException(status_code=404, detail="Order item not found")

    old_total = order.total_minor
    target.kitchen_status = "voided"

    remaining = [i for i in items if i.kitchen_status != "voided"]
    if not remaining:
        order.status = "voided"
        order.cancel_reason = req.reason
        order.cancelled_at = utcnow()
        order.subtotal_minor = 0
        order.service_charge_minor = 0
        order.vat_minor = 0
        order.total_minor = 0
    else:
        branch = await _resolve_branch_row(db, tenant_id, order.branch_id)
        new_sub = sum(int(i.line_total_minor) for i in remaining)
        wf = calculate_tax_waterfall(
            subtotal_minor=new_sub,
            discount_minor=min(new_sub, order.discount_minor),
            order_type=order.order_type,
            service_charge_pct=order.service_charge_rate_pct_snapshot,
            vat_pct=order.vat_rate_pct_snapshot,
            tax_inclusive=order.tax_inclusive_snapshot,
            delivery_fee_minor=order.delivery_fee_minor,
            tip_minor=order.tip_minor,
            packaging_fee_minor=order.packaging_fee_minor,
            vat_applies_to_service_charge=bool(branch.get("vat_applies_to_service_charge", True)),
            vat_enabled=bool(branch.get("vat_enabled", True)),
        )
        order.subtotal_minor = wf["subtotal_minor"]
        order.discount_minor = wf["discount_minor"]
        order.service_charge_minor = wf["service_charge_minor"]
        order.vat_minor = wf["vat_minor"]
        order.total_minor = wf["total_minor"]

    await log_audit_event(
        db,
        tenant_id=tenant_id,
        actor_user_id=actor_user_id or supervisor_id,
        actor_role_snapshot=actor_role,
        action="order_item.void",
        entity_type="order_items",
        entity_id=target.id,
        branch_id=order.branch_id,
        reason=req.reason,
        old_values={
            "item_name_ar": target.item_name_ar_snapshot,
            "line_total_minor": target.line_total_minor,
            "order_total_minor": old_total,
        },
        new_values={
            "kitchen_status": "voided",
            "order_total_minor": order.total_minor,
            "approved_by_supervisor_id": str(supervisor_id),
        },
    )
    await db.commit()
    await event_bus.publish(
        f"kds:{order.branch_id}",
        {"event": "item_voided", "order_id": str(order.id), "item_id": str(target.id)},
    )
    return order, items


async def _lock_and_close_table_session(
    db: AsyncSession, tenant_id: UUID, session_id: Optional[UUID]
) -> None:
    """Layer 4 Anti-Spam: Immediately locks/closes the QR table session on bill closure."""
    if not session_id:
        return
    ts = (
        await db.execute(
            select(TableSession).where(
                TableSession.id == session_id, TableSession.tenant_id == tenant_id
            )
        )
    ).scalar_one_or_none()
    if ts and ts.status != "closed":
        ts.status = "closed"
        ts.closed_at = utcnow()
        tbl = (
            await db.execute(
                select(DiningTable).where(
                    DiningTable.id == ts.table_id, DiningTable.tenant_id == tenant_id
                )
            )
        ).scalar_one_or_none()
        if tbl:
            tbl.status = "needs_cleaning"


async def mark_order_paid(
    db: AsyncSession, tenant_id: UUID, order_id: UUID
) -> tuple[Order, list[OrderItem]]:
    order, items = await load_order_with_items(db, tenant_id, order_id)
    now = utcnow()
    order.payment_status = "paid"
    if order.status not in ("cancelled", "voided"):
        order.status = "completed"
        order.completed_at = now

    if order.table_session_id:
        # Close session if no other unpaid orders remain on the same table session
        unpaid_siblings = int(
            (
                await db.execute(
                    select(func.count(Order.id)).where(
                        Order.tenant_id == tenant_id,
                        Order.table_session_id == order.table_session_id,
                        Order.id != order.id,
                        Order.payment_status != "paid",
                        Order.status.notin_(["cancelled", "voided"]),
                    )
                )
            ).scalar_one()
            or 0
        )
        if unpaid_siblings == 0:
            await _lock_and_close_table_session(db, tenant_id, order.table_session_id)

    await db.commit()
    return order, items


# ===========================================================================
# 4. ESC/POS Print Payloads (`80mm`/`58mm` Receipt + Station Kitchen Tickets)
# ===========================================================================
async def generate_order_print_payloads(
    db: AsyncSession,
    tenant_id: UUID,
    order_id: UUID,
    *,
    paper_width_mm: int = 80,
    open_cash_drawer: bool = False,
) -> dict[str, Any]:
    order, items = await load_order_with_items(db, tenant_id, order_id)
    tenant_row = await _resolve_tenant_row(db, tenant_id)
    branch_row = await _resolve_branch_row(db, tenant_id, order.branch_id)

    table_number: Optional[str] = None
    if order.table_id:
        tbl = (
            await db.execute(
                select(DiningTable).where(
                    DiningTable.id == order.table_id, DiningTable.tenant_id == tenant_id
                )
            )
        ).scalar_one_or_none()
        if tbl:
            table_number = tbl.table_number

    stations_map: dict[str, dict[str, Any]] = {}
    ks_tbl = _peer_table("kitchen_stations")
    if ks_tbl is not None:
        ks_rows = (
            await db.execute(select(ks_tbl).where(ks_tbl.c.tenant_id == tenant_id))
        ).mappings().all()
        for r in ks_rows:
            stations_map[str(r["id"])] = dict(r)

    converter_coupon_dict: Optional[dict[str, Any]] = None
    if order.channel in AGGREGATOR_CHANNELS:
        conv_dto = await ensure_aggregator_converter_coupon(
            db, tenant_id, source_aggregator=order.channel
        )
        await db.commit()
        converter_coupon_dict = conv_dto.model_dump(mode="json")

    return build_order_print_payloads(
        order=order,
        items=items,
        tenant_name_ar=tenant_row.get("name_ar") or "RestoFlow",
        tenant_slug=tenant_row.get("slug") or "demo-grill",
        branch_name_ar=branch_row.get("name_ar") or "الفرع الرئيسي",
        table_number=table_number,
        stations_by_id=stations_map,
        converter_coupon=converter_coupon_dict,
        paper_width_mm=paper_width_mm,
        open_cash_drawer=open_cash_drawer,
    )


# ===========================================================================
# 5. Dining Floor, 4-Layer Anti-Spam QR Sessions & Split Bill Engine
# ===========================================================================
def _generate_4digit_pin() -> str:
    return f"{secrets.randbelow(9000) + 1000:04d}"


async def create_dining_zone(
    db: AsyncSession, tenant_id: UUID, default_branch_id: Optional[UUID], payload: DiningZoneCreate
) -> DiningZone:
    branch = await _resolve_branch_row(db, tenant_id, payload.branch_id or default_branch_id)
    zone = DiningZone(
        tenant_id=tenant_id,
        branch_id=UUID(str(branch["id"])),
        name_ar=payload.name_ar,
        name_en=payload.name_en,
        is_smoking=payload.is_smoking,
        sort_order=payload.sort_order,
    )
    db.add(zone)
    await db.commit()
    await db.refresh(zone)
    return zone


async def create_dining_table(
    db: AsyncSession, tenant_id: UUID, default_branch_id: Optional[UUID], payload: DiningTableCreate
) -> DiningTable:
    branch = await _resolve_branch_row(db, tenant_id, payload.branch_id or default_branch_id)
    branch_id = UUID(str(branch["id"]))
    qr_code = payload.qr_static_code or f"QR-{payload.table_number}-{secrets.token_hex(3).upper()}"
    table = DiningTable(
        tenant_id=tenant_id,
        branch_id=branch_id,
        zone_id=payload.zone_id,
        table_number=payload.table_number,
        capacity=payload.capacity,
        qr_static_code=qr_code,
        status="available",
        pos_x=payload.pos_x,
        pos_y=payload.pos_y,
        shape=payload.shape,
    )
    db.add(table)
    await db.commit()
    await db.refresh(table)
    return table


async def open_or_rotate_table_session(
    db: AsyncSession,
    *,
    tenant_id: UUID,
    table_id: UUID,
    staff_user_id: Optional[UUID] = None,
    requires_staff_approval: bool = True,
    guest_count: int = 2,
) -> TableSession:
    table = (
        await db.execute(
            select(DiningTable).where(
                DiningTable.id == table_id, DiningTable.tenant_id == tenant_id
            )
        )
    ).scalar_one_or_none()
    if not table:
        raise HTTPException(status_code=404, detail="Dining table not found")

    # Close any stale open sessions on this table
    stale = (
        await db.execute(
            select(TableSession).where(
                TableSession.table_id == table.id,
                TableSession.tenant_id == tenant_id,
                TableSession.status.in_(["pending_approval", "active", "bill_requested"]),
            )
        )
    ).scalars().all()
    now = utcnow()
    for s in stale:
        s.status = "closed"
        s.closed_at = now

    approved = not requires_staff_approval
    session = TableSession(
        tenant_id=tenant_id,
        branch_id=table.branch_id,
        table_id=table.id,
        session_pin=_generate_4digit_pin(),
        dynamic_token=secrets.token_urlsafe(32),
        status="active" if approved else "pending_approval",
        requires_staff_approval=requires_staff_approval,
        approved_by_user_id=staff_user_id if approved else None,
        approved_at=now if approved else None,
        guest_count=guest_count,
        shared_participants=[],
        opened_at=now,
        expires_at=now + timedelta(hours=6),
    )
    if approved:
        table.status = "occupied"
    db.add(session)
    await db.commit()
    await db.refresh(session)
    return session


async def approve_table_session(
    db: AsyncSession,
    *,
    tenant_id: UUID,
    session_id: UUID,
    staff_user_id: UUID,
) -> dict[str, Any]:
    """Approves a `pending_approval` Anti-Spam QR session AND releases its held first order(s)
    into the kitchen (`in_kitchen`), deducting BOM inventory and broadcasting to KDS!"""
    session = (
        await db.execute(
            select(TableSession).where(
                TableSession.id == session_id, TableSession.tenant_id == tenant_id
            )
        )
    ).scalar_one_or_none()
    if not session:
        raise HTTPException(status_code=404, detail="Table session not found")
    if session.status in ("closed", "expired", "rejected"):
        raise HTTPException(status_code=400, detail=f"Cannot approve session in state '{session.status}'")

    now = utcnow()
    session.status = "active"
    session.approved_by_user_id = staff_user_id
    session.approved_at = now

    table = (
        await db.execute(
            select(DiningTable).where(
                DiningTable.id == session.table_id, DiningTable.tenant_id == tenant_id
            )
        )
    ).scalar_one_or_none()
    if table:
        table.status = "occupied"

    held_orders = (
        await db.execute(
            select(Order).where(
                Order.tenant_id == tenant_id,
                Order.table_session_id == session.id,
                Order.status == "pending_approval",
            )
        )
    ).scalars().all()

    released_order_ids: list[str] = []
    for ord_obj in held_orders:
        ord_obj.status = "in_kitchen"
        ord_obj.accepted_at = now
        items = (
            await db.execute(
                select(OrderItem).where(
                    OrderItem.order_id == ord_obj.id, OrderItem.tenant_id == tenant_id
                )
            )
        ).scalars().all()
        for oi in items:
            oi.sent_to_kitchen_at = now
        await _invoke_inventory_bom_deduction(
            db, tenant_id, ord_obj.branch_id, ord_obj.id, list(items)
        )
        released_order_ids.append(str(ord_obj.id))

    await db.commit()

    for oid in released_order_ids:
        await event_bus.publish(
            f"kds:{session.branch_id}",
            {
                "event": "new_ticket",
                "order_id": oid,
                "source": "qr_table_approved",
                "table_id": str(session.table_id),
            },
        )

    return {
        "session_id": str(session.id),
        "status": session.status,
        "approved_at": session.approved_at.isoformat(),
        "released_order_ids": released_order_ids,
    }


async def _resolve_qr_table_context(
    db: AsyncSession, qr_code: str
) -> tuple[DiningTable, dict[str, Any]]:
    table = (
        await db.execute(select(DiningTable).where(DiningTable.qr_static_code == qr_code))
    ).scalar_one_or_none()
    if not table or not table.is_active:
        raise HTTPException(status_code=404, detail="QR Table code not found or inactive")

    await set_rls_tenant(db, table.tenant_id)
    branch = await _resolve_branch_row(db, table.tenant_id, table.branch_id)
    return table, branch


def _verify_geofence_if_configured(
    branch: dict[str, Any],
    client_lat: Optional[Decimal],
    client_lon: Optional[Decimal],
) -> tuple[bool, Optional[float]]:
    b_lat = branch.get("latitude")
    b_lon = branch.get("longitude")
    if b_lat is None or b_lon is None:
        return True, None
    if client_lat is None or client_lon is None:
        return False, None

    radius_m = float(branch.get("qr_geofence_radius_meters") or 150)
    dist_m = haversine_distance_meters(b_lat, b_lon, client_lat, client_lon)
    if dist_m > radius_m:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=(
                f"Anti-Spam Geofence rejected: device is {dist_m:.0f}m away from restaurant "
                f"(allowed radius {radius_m:.0f}m)"
            ),
        )
    return True, round(dist_m, 1)


async def qr_join_table_session(
    db: AsyncSession, qr_code: str, req: QrJoinSessionRequest
) -> dict[str, Any]:
    """4-Layer Anti-Spam QR Table Join:
    - Verifies GPS Geofence if client coordinates & branch coordinates exist.
    - Enforces 4-digit `session_pin` if a session is already open on the table.
    - Creates a `pending_approval` session (`requires_staff_approval=True`) on an inactive table.
    - Registers participant into Shared Table Session (`shared_participants`).
    """
    table, branch = await _resolve_qr_table_context(db, qr_code)
    geo_ok, dist_m = _verify_geofence_if_configured(
        branch, req.client_latitude, req.client_longitude
    )

    session = (
        await db.execute(
            select(TableSession)
            .where(
                TableSession.table_id == table.id,
                TableSession.tenant_id == table.tenant_id,
                TableSession.status.in_(["pending_approval", "active", "bill_requested"]),
            )
            .order_by(TableSession.opened_at.desc())
            .limit(1)
        )
    ).scalar_one_or_none()

    now = utcnow()
    if session is not None:
        # Enforce 4-digit Anti-Spam PIN when joining an existing session
        if not req.session_pin or req.session_pin.strip() != session.session_pin:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Invalid 4-digit Table Session PIN",
            )
        if geo_ok and not session.geofence_verified:
            session.geofence_verified = True
            session.client_latitude = req.client_latitude
            session.client_longitude = req.client_longitude
    else:
        # Inactive table cold scan -> open `pending_approval` session requiring staff approval
        session = TableSession(
            tenant_id=table.tenant_id,
            branch_id=table.branch_id,
            table_id=table.id,
            session_pin=_generate_4digit_pin(),
            dynamic_token=secrets.token_urlsafe(32),
            status="pending_approval",
            requires_staff_approval=True,
            geofence_verified=geo_ok,
            client_latitude=req.client_latitude,
            client_longitude=req.client_longitude,
            guest_count=req.guest_count,
            shared_participants=[],
            opened_at=now,
            expires_at=now + timedelta(hours=6),
        )
        db.add(session)
        await db.flush()

    participants = list(session.shared_participants or [])
    dev_id = req.device_id or secrets.token_hex(6)
    if not any(p.get("device_id") == dev_id for p in participants):
        participants.append(
            {
                "guest_name": req.guest_name,
                "device_id": dev_id,
                "joined_at": now.isoformat(),
                "cart_items": [],
            }
        )
        session.shared_participants = participants
        session.guest_count = max(int(session.guest_count or 1), len(participants))

    await db.commit()
    await db.refresh(session)

    return {
        "session_id": str(session.id),
        "table_id": str(table.id),
        "table_number": table.table_number,
        "status": session.status,
        "session_pin": session.session_pin,
        "dynamic_token": session.dynamic_token,
        "requires_staff_approval": session.requires_staff_approval,
        "geofence_verified": session.geofence_verified,
        "distance_meters": dist_m,
        "shared_participants": session.shared_participants,
    }


async def _validate_active_qr_token(
    db: AsyncSession, table: DiningTable, dynamic_token: str, session_pin: Optional[str] = None
) -> TableSession:
    session = (
        await db.execute(
            select(TableSession).where(
                TableSession.table_id == table.id,
                TableSession.tenant_id == table.tenant_id,
                TableSession.dynamic_token == dynamic_token,
            )
        )
    ).scalar_one_or_none()
    if not session:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Invalid QR session dynamic_token",
        )
    if session.status in ("closed", "expired", "rejected") or session.closed_at is not None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Table session is locked/closed after bill settlement",
        )
    exp = _ensure_tz(session.expires_at)
    if exp and utcnow() > exp:
        session.status = "expired"
        await db.commit()
        raise HTTPException(status_code=403, detail="Table session has expired")
    if session_pin is not None and session_pin.strip() != session.session_pin:
        raise HTTPException(status_code=403, detail="Invalid 4-digit Table Session PIN")
    return session


async def qr_add_to_shared_cart(
    db: AsyncSession, qr_code: str, req: QrSharedCartUpdateRequest
) -> dict[str, Any]:
    table, _ = await _resolve_qr_table_context(db, qr_code)
    session = await _validate_active_qr_token(db, table, req.dynamic_token)

    participants = [dict(p) for p in (session.shared_participants or [])]
    target_p = next((p for p in participants if p.get("guest_name") == req.guest_name), None)
    if target_p is None:
        target_p = {
            "guest_name": req.guest_name,
            "device_id": secrets.token_hex(4),
            "joined_at": utcnow().isoformat(),
            "cart_items": [],
        }
        participants.append(target_p)

    cart_items = list(target_p.get("cart_items") or [])
    cart_items.append(
        {
            "product_id": str(req.product_id),
            "variant_id": str(req.variant_id) if req.variant_id else None,
            "item_name_ar": req.item_name_ar,
            "quantity": float(req.quantity),
            "unit_price_minor": req.unit_price_minor,
            "modifiers": req.modifiers,
            "special_instructions": req.special_instructions,
            "added_by": req.guest_name,
            "added_at": utcnow().isoformat(),
        }
    )
    target_p["cart_items"] = cart_items
    session.shared_participants = participants
    await db.commit()

    await event_bus.publish(
        f"table_session:{session.id}",
        {
            "event": "shared_cart_updated",
            "guest_name": req.guest_name,
            "shared_participants": participants,
        },
    )
    return {
        "session_id": str(session.id),
        "table_number": table.table_number,
        "shared_participants": participants,
    }


async def qr_submit_table_order(
    db: AsyncSession, qr_code: str, req: QrOrderSubmitRequest
) -> tuple[Order, list[OrderItem]]:
    table, branch = await _resolve_qr_table_context(db, qr_code)
    session = await _validate_active_qr_token(
        db, table, req.dynamic_token, session_pin=req.session_pin
    )
    if req.client_latitude is not None and req.client_longitude is not None:
        geo_ok, _ = _verify_geofence_if_configured(
            branch, req.client_latitude, req.client_longitude
        )
        if geo_ok:
            session.geofence_verified = True

    needs_approval = session.status == "pending_approval" or (
        session.requires_staff_approval and session.approved_at is None
    )
    target_status = "pending_approval" if needs_approval else "in_kitchen"

    items_with_seat: list[OrderItemInput] = []
    for it in req.items:
        copy_it = it.model_copy()
        if not copy_it.guest_seat_label:
            copy_it.guest_seat_label = req.guest_name
        items_with_seat.append(copy_it)

    order_payload = OrderCreate(
        branch_id=table.branch_id,
        channel="qr_table",
        order_type="dine_in",
        table_id=table.id,
        table_session_id=session.id,
        items=items_with_seat,
        customer_notes=req.customer_notes,
    )
    order, items, _ = await create_order(
        db,
        tenant_id=table.tenant_id,
        payload=order_payload,
        initial_status=target_status,
        commit=False,
    )

    # Clear submitted shared cart items
    cleaned_participants = []
    for p in session.shared_participants or []:
        cp = dict(p)
        cp["cart_items"] = []
        cleaned_participants.append(cp)
    session.shared_participants = cleaned_participants

    await db.commit()
    await db.refresh(order)
    return order, items


async def qr_create_service_request(
    db: AsyncSession, qr_code: str, req: QrServiceRequestCreate
) -> TableServiceRequest:
    table, _ = await _resolve_qr_table_context(db, qr_code)
    session_id: Optional[UUID] = None
    if req.dynamic_token:
        session = await _validate_active_qr_token(db, table, req.dynamic_token)
        session_id = session.id
        if req.request_type == "ask_bill" and session.status == "active":
            session.status = "bill_requested"

    srv_req = TableServiceRequest(
        tenant_id=table.tenant_id,
        branch_id=table.branch_id,
        table_id=table.id,
        table_session_id=session_id,
        request_type=req.request_type,
        status="pending",
        notes=req.notes,
    )
    db.add(srv_req)
    await db.commit()
    await db.refresh(srv_req)

    await event_bus.publish(
        f"tables:{table.branch_id}",
        {
            "event": "table_service_request",
            "request_id": str(srv_req.id),
            "table_id": str(table.id),
            "table_number": table.table_number,
            "request_type": srv_req.request_type,
            "notes": srv_req.notes,
        },
    )
    return srv_req


# ---------------------------------------------------------------------------
# Split Bill Engine (`equal` N-way & `by_item` with exact integer piaster math)
# ---------------------------------------------------------------------------
async def create_order_splits(
    db: AsyncSession,
    tenant_id: UUID,
    order_id: UUID,
    req: SplitBillCreateRequest,
) -> list[OrderSplit]:
    order, items = await load_order_with_items(db, tenant_id, order_id)
    active_items = [i for i in items if i.kitchen_status != "voided"]
    if not active_items:
        raise HTTPException(status_code=400, detail="Cannot split an empty/voided order")

    # Replace any unpaid prior splits on re-split
    existing_splits = (
        await db.execute(
            select(OrderSplit).where(
                OrderSplit.order_id == order.id, OrderSplit.tenant_id == tenant_id
            )
        )
    ).scalars().all()
    if any(s.status == "paid" for s in existing_splits):
        raise HTTPException(
            status_code=409,
            detail="Cannot re-split an order that already has paid split shares",
        )
    if existing_splits:
        await db.execute(
            delete(OrderSplit).where(
                OrderSplit.order_id == order.id, OrderSplit.tenant_id == tenant_id
            )
        )
        await db.flush()

    created_splits: list[OrderSplit] = []
    total_minor = int(order.total_minor)
    subtotal_minor = int(order.subtotal_minor)
    extras_minor = max(0, total_minor - max(0, subtotal_minor - int(order.discount_minor)))

    if req.split_mode == "equal":
        n = int(req.parts or 2)
        base_due, rem_due = divmod(total_minor, n)
        base_sub, rem_sub = divmod(subtotal_minor, n)
        base_tax, rem_tax = divmod(extras_minor, n)

        for idx in range(n):
            due_i = base_due + (1 if idx < rem_due else 0)
            sub_i = base_sub + (1 if idx < rem_sub else 0)
            tax_i = base_tax + (1 if idx < rem_tax else 0)
            sp = OrderSplit(
                tenant_id=tenant_id,
                branch_id=order.branch_id,
                order_id=order.id,
                table_session_id=order.table_session_id,
                split_index=idx + 1,
                split_mode="equal",
                guest_label=f"ضيف {idx + 1}",
                allocated_items=[],
                subtotal_minor=sub_i,
                tax_and_service_minor=tax_i,
                tip_minor=0,
                amount_due_minor=due_i,
                amount_paid_minor=0,
                status="unpaid",
            )
            db.add(sp)
            created_splits.append(sp)
    else:
        items_by_id = {i.id: i for i in active_items}
        seen_ids: set[UUID] = set()
        share_subtotals: list[int] = []
        share_allocs: list[list[dict[str, Any]]] = []

        for share in req.item_shares:
            sub_s = 0
            alloc_list: list[dict[str, Any]] = []
            for iid in share.order_item_ids:
                if iid not in items_by_id:
                    raise HTTPException(
                        status_code=404, detail=f"Order item {iid} not found on order"
                    )
                if iid in seen_ids:
                    raise HTTPException(
                        status_code=400,
                        detail=f"Order item {iid} allocated to multiple split shares",
                    )
                seen_ids.add(iid)
                oi = items_by_id[iid]
                sub_s += int(oi.line_total_minor)
                alloc_list.append(
                    {
                        "order_item_id": str(oi.id),
                        "item_name_ar": oi.item_name_ar_snapshot,
                        "quantity": float(oi.quantity),
                        "line_total_minor": int(oi.line_total_minor),
                    }
                )
            share_subtotals.append(sub_s)
            share_allocs.append(alloc_list)

        all_items_covered = len(seen_ids) == len(active_items)
        denom = subtotal_minor if subtotal_minor > 0 else 1
        running_due = 0

        for idx, (share, sub_s, alloc_list) in enumerate(
            zip(req.item_shares, share_subtotals, share_allocs)
        ):
            is_last = idx == len(req.item_shares) - 1
            if all_items_covered and is_last:
                base_order_due = max(0, total_minor - running_due)
            else:
                base_order_due = round_half_up_minor(
                    Decimal(total_minor) * Decimal(sub_s) / Decimal(denom)
                )
                running_due += base_order_due

            tax_svc_s = max(0, base_order_due - sub_s)
            due_with_tip = base_order_due + int(share.tip_minor or 0)
            sp = OrderSplit(
                tenant_id=tenant_id,
                branch_id=order.branch_id,
                order_id=order.id,
                table_session_id=order.table_session_id,
                split_index=idx + 1,
                split_mode="by_item",
                guest_label=share.guest_label,
                allocated_items=alloc_list,
                subtotal_minor=sub_s,
                tax_and_service_minor=tax_svc_s,
                tip_minor=int(share.tip_minor or 0),
                amount_due_minor=due_with_tip,
                amount_paid_minor=0,
                status="unpaid",
            )
            db.add(sp)
            created_splits.append(sp)

    await db.commit()
    for sp in created_splits:
        await db.refresh(sp)
    return created_splits


async def pay_order_split(
    db: AsyncSession, tenant_id: UUID, order_id: UUID, split_id: UUID
) -> OrderSplit:
    sp = (
        await db.execute(
            select(OrderSplit).where(
                OrderSplit.id == split_id,
                OrderSplit.order_id == order_id,
                OrderSplit.tenant_id == tenant_id,
            )
        )
    ).scalar_one_or_none()
    if not sp:
        raise HTTPException(status_code=404, detail="Order split not found")

    sp.amount_paid_minor = sp.amount_due_minor
    sp.status = "paid"
    await db.flush()

    all_splits = (
        await db.execute(
            select(OrderSplit).where(
                OrderSplit.order_id == order_id, OrderSplit.tenant_id == tenant_id
            )
        )
    ).scalars().all()
    order = (
        await db.execute(
            select(Order).where(Order.id == order_id, Order.tenant_id == tenant_id)
        )
    ).scalar_one()

    if all(s.status == "paid" for s in all_splits):
        order.payment_status = "paid"
        order.status = "completed"
        order.completed_at = utcnow()
        await _lock_and_close_table_session(db, tenant_id, order.table_session_id)
    else:
        order.payment_status = "partially_paid"

    await db.commit()
    await db.refresh(sp)
    return sp


# ===========================================================================
# 6. Real-Time KDS Queue, SLA Calculation & Ticket/Item Bump
# ===========================================================================
async def get_kds_active_queue(
    db: AsyncSession,
    tenant_id: UUID,
    branch_id: Optional[UUID] = None,
    station_id: Optional[UUID] = None,
) -> list[dict[str, Any]]:
    branch = await _resolve_branch_row(db, tenant_id, branch_id)
    b_id = UUID(str(branch["id"]))

    stations_meta: dict[str, dict[str, Any]] = {}
    ks_tbl = _peer_table("kitchen_stations")
    if ks_tbl is not None:
        ks_rows = (
            await db.execute(select(ks_tbl).where(ks_tbl.c.tenant_id == tenant_id))
        ).mappings().all()
        for r in ks_rows:
            stations_meta[str(r["id"])] = dict(r)

    orders_list = (
        await db.execute(
            select(Order)
            .where(
                Order.tenant_id == tenant_id,
                Order.branch_id == b_id,
                Order.status.in_(["confirmed", "in_kitchen"]),
            )
            .order_by(Order.placed_at.asc())
        )
    ).scalars().all()
    if not orders_list:
        return []

    order_ids = [o.id for o in orders_list]
    item_stmt = select(OrderItem).where(
        OrderItem.tenant_id == tenant_id,
        OrderItem.order_id.in_(order_ids),
        OrderItem.kitchen_status.in_(["queued", "preparing", "ready"]),
    )
    if station_id is not None:
        item_stmt = item_stmt.where(OrderItem.station_id == station_id)

    all_items = (await db.execute(item_stmt)).scalars().all()
    items_by_order: dict[UUID, list[OrderItem]] = {}
    for it in all_items:
        items_by_order.setdefault(it.order_id, []).append(it)

    now = utcnow()
    tickets: list[dict[str, Any]] = []
    for o in orders_list:
        o_items = items_by_order.get(o.id, [])
        if not o_items:
            continue
        # Only show ticket if at least one item in filter is not yet served/all-ready-bumped
        if all(i.kitchen_status == "ready" for i in o_items):
            continue

        ref_ts = _ensure_tz(o_items[0].sent_to_kitchen_at or o.accepted_at or o.placed_at) or now
        elapsed_sec = max(0, int((now - ref_ts).total_seconds()))

        st_meta = stations_meta.get(str(o_items[0].station_id), {})
        warn_sec = int(st_meta.get("sla_warning_seconds") or 480)
        crit_sec = int(st_meta.get("sla_critical_seconds") or 900)

        if elapsed_sec >= crit_sec:
            sla_status = "overdue"
        elif elapsed_sec >= warn_sec:
            sla_status = "warning"
        else:
            sla_status = "normal"

        tickets.append(
            {
                "order_id": str(o.id),
                "order_number": o.order_number,
                "display_queue_number": o.display_queue_number,
                "channel": o.channel,
                "order_type": o.order_type,
                "status": o.status,
                "table_id": str(o.table_id) if o.table_id else None,
                "kitchen_notes": o.kitchen_notes,
                "placed_at": o.placed_at.isoformat() if o.placed_at else None,
                "elapsed_seconds": elapsed_sec,
                "sla_status": sla_status,
                "sla_warning_seconds": warn_sec,
                "sla_critical_seconds": crit_sec,
                "items": [
                    {
                        "id": str(it.id),
                        "station_id": str(it.station_id) if it.station_id else None,
                        "station_name_ar": stations_meta.get(str(it.station_id), {}).get(
                            "name_ar", "المطبخ العام"
                        ),
                        "item_name_ar": it.item_name_ar_snapshot,
                        "item_name_en": it.item_name_en_snapshot,
                        "variant_name_ar": it.variant_name_ar_snapshot,
                        "quantity": float(it.quantity),
                        "modifiers": it.modifiers_snapshot or [],
                        "kitchen_status": it.kitchen_status,
                        "guest_seat_label": it.guest_seat_label,
                        "special_instructions": it.special_instructions,
                    }
                    for it in o_items
                ],
            }
        )
    return tickets


async def bump_kds_item_or_order(
    db: AsyncSession,
    *,
    tenant_id: UUID,
    order_id: Optional[UUID] = None,
    item_id: Optional[UUID] = None,
    station_id: Optional[UUID] = None,
    target_status: str = "ready",
) -> dict[str, Any]:
    now = utcnow()
    if item_id is not None:
        item = (
            await db.execute(
                select(OrderItem).where(
                    OrderItem.id == item_id, OrderItem.tenant_id == tenant_id
                )
            )
        ).scalar_one_or_none()
        if not item:
            raise HTTPException(status_code=404, detail="Kitchen order item not found")
        item.kitchen_status = target_status
        if target_status == "preparing" and not item.started_preparing_at:
            item.started_preparing_at = now
        elif target_status == "ready":
            item.ready_at = now
        elif target_status == "served":
            item.served_at = now
        parent_order_id = item.order_id
    elif order_id is not None:
        parent_order_id = order_id
        stmt = select(OrderItem).where(
            OrderItem.order_id == order_id,
            OrderItem.tenant_id == tenant_id,
            OrderItem.kitchen_status.notin_(["voided", "served"]),
        )
        if station_id is not None:
            stmt = stmt.where(OrderItem.station_id == station_id)
        target_items = (await db.execute(stmt)).scalars().all()
        for ti in target_items:
            ti.kitchen_status = target_status
            if target_status == "ready":
                ti.ready_at = now
    else:
        raise HTTPException(status_code=400, detail="Either item_id or order_id is required")

    order, all_items = await load_order_with_items(db, tenant_id, parent_order_id)
    non_voided = [i for i in all_items if i.kitchen_status != "voided"]
    if non_voided and all(i.kitchen_status in ("ready", "served") for i in non_voided):
        order.status = "ready"
        order.ready_at = now
    elif any(i.kitchen_status == "preparing" for i in non_voided):
        order.status = "in_kitchen"

    await db.commit()
    payload = {
        "event": "ticket_bumped",
        "order_id": str(order.id),
        "order_number": order.order_number,
        "order_status": order.status,
        "item_id": str(item_id) if item_id else None,
        "target_status": target_status,
    }
    await event_bus.publish(f"kds:{order.branch_id}", payload)
    return payload


# ===========================================================================
# 7. Delivery Zones, Driver Mini-PWA, External Fleet & Cash Settlements
# ===========================================================================
async def create_delivery_zone(
    db: AsyncSession,
    tenant_id: UUID,
    default_branch_id: Optional[UUID],
    payload: DeliveryZoneCreate,
) -> DeliveryZone:
    branch = await _resolve_branch_row(db, tenant_id, payload.branch_id or default_branch_id)
    zone = DeliveryZone(
        tenant_id=tenant_id,
        branch_id=UUID(str(branch["id"])),
        name_ar=payload.name_ar,
        name_en=payload.name_en,
        polygon_geojson=payload.polygon_geojson,
        delivery_fee_minor=payload.delivery_fee_minor,
        min_order_minor=payload.min_order_minor,
        free_delivery_threshold_minor=payload.free_delivery_threshold_minor,
        estimated_minutes=payload.estimated_minutes,
    )
    db.add(zone)
    await db.commit()
    await db.refresh(zone)
    return zone


async def assign_inhouse_driver(
    db: AsyncSession, tenant_id: UUID, delivery_id: UUID, driver_user_id: UUID
) -> Delivery:
    delivery = (
        await db.execute(
            select(Delivery).where(
                Delivery.id == delivery_id, Delivery.tenant_id == tenant_id
            )
        )
    ).scalar_one_or_none()
    if not delivery:
        raise HTTPException(status_code=404, detail="Delivery record not found")

    users_tbl = _peer_table("users")
    if users_tbl is not None:
        u = (
            await db.execute(
                select(users_tbl).where(
                    users_tbl.c.id == driver_user_id,
                    users_tbl.c.tenant_id == tenant_id,
                )
            )
        ).mappings().first()
        if not u:
            raise HTTPException(status_code=404, detail="Driver user not found for tenant")

    delivery.dispatch_provider = "in_house"
    delivery.driver_user_id = driver_user_id
    delivery.status = "assigned"
    delivery.assigned_at = utcnow()
    await db.commit()
    await db.refresh(delivery)
    return delivery


async def dispatch_external_fleet(
    db: AsyncSession,
    tenant_id: UUID,
    actor_user_id: Optional[UUID],
    delivery_id: UUID,
    req: ExternalDispatchRequest,
) -> dict[str, Any]:
    """3rd-Party On-Demand Fleet Dispatch Hook (`bosta` / `mylerz` / `halan` / `talabat_go`)."""
    delivery = (
        await db.execute(
            select(Delivery).where(
                Delivery.id == delivery_id, Delivery.tenant_id == tenant_id
            )
        )
    ).scalar_one_or_none()
    if not delivery:
        raise HTTPException(status_code=404, detail="Delivery record not found")

    ext_ref = f"{req.provider.upper()}-{secrets.token_hex(4).upper()}"
    tracking_url = f"https://track.{req.provider}.eg/shipments/{ext_ref}"
    now = utcnow()

    delivery.dispatch_provider = req.provider
    delivery.external_dispatch_ref = ext_ref
    delivery.external_tracking_url = tracking_url
    delivery.dispatch_cost_minor = req.dispatch_cost_minor
    delivery.status = "assigned"
    delivery.assigned_at = now

    await log_audit_event(
        db,
        tenant_id=tenant_id,
        actor_user_id=actor_user_id,
        action="delivery.dispatch_external",
        entity_type="deliveries",
        entity_id=delivery.id,
        branch_id=delivery.branch_id,
        new_values={
            "provider": req.provider,
            "external_dispatch_ref": ext_ref,
            "dispatch_cost_minor": req.dispatch_cost_minor,
        },
    )
    await db.commit()
    await db.refresh(delivery)

    return {
        "delivery_id": str(delivery.id),
        "order_id": str(delivery.order_id),
        "dispatch_provider": delivery.dispatch_provider,
        "external_dispatch_ref": delivery.external_dispatch_ref,
        "external_tracking_url": delivery.external_tracking_url,
        "dispatch_cost_minor": delivery.dispatch_cost_minor,
        "status": delivery.status,
    }


async def update_delivery_status(
    db: AsyncSession,
    tenant_id: UUID,
    delivery_id: UUID,
    req: DeliveryStatusUpdateRequest,
) -> Delivery:
    delivery = (
        await db.execute(
            select(Delivery).where(
                Delivery.id == delivery_id, Delivery.tenant_id == tenant_id
            )
        )
    ).scalar_one_or_none()
    if not delivery:
        raise HTTPException(status_code=404, detail="Delivery record not found")

    order = (
        await db.execute(
            select(Order).where(
                Order.id == delivery.order_id, Order.tenant_id == tenant_id
            )
        )
    ).scalar_one()

    now = utcnow()
    delivery.status = req.status
    if req.status in ("picked_up", "en_route"):
        if not delivery.picked_up_at:
            delivery.picked_up_at = now
        order.status = "out_for_delivery"
    elif req.status == "delivered":
        delivery.delivered_at = now
        order.status = "completed"
        order.completed_at = now
        if delivery.is_cod:
            collected = (
                req.cod_collected_minor
                if req.cod_collected_minor is not None
                else delivery.cod_expected_minor
            )
            delivery.cod_collected_minor = int(collected)
            delivery.cod_status = "collected_with_driver"
            order.payment_status = "paid"
    elif req.status in ("failed", "returned"):
        delivery.failure_reason = req.failure_reason

    await db.commit()
    await db.refresh(delivery)
    return delivery


async def get_driver_active_pwa_view(
    db: AsyncSession, tenant_id: UUID, driver_user_id: UUID
) -> dict[str, Any]:
    rows = (
        await db.execute(
            select(Delivery, Order)
            .join(Order, Delivery.order_id == Order.id)
            .where(
                Delivery.tenant_id == tenant_id,
                Delivery.driver_user_id == driver_user_id,
            )
            .order_by(Delivery.created_at.desc())
        )
    ).all()

    active_list: list[dict[str, Any]] = []
    unsettled_cod_minor = 0
    unsettled_count = 0

    for deliv, ord_obj in rows:
        if deliv.is_cod and deliv.cod_status == "collected_with_driver":
            unsettled_cod_minor += int(deliv.cod_collected_minor)
            unsettled_count += 1

        if deliv.status in ("assigned", "picked_up", "en_route", "arrived"):
            snap = deliv.customer_address_snapshot or {}
            phone = snap.get("phone") or ""
            active_list.append(
                {
                    "delivery_id": str(deliv.id),
                    "order_id": str(ord_obj.id),
                    "order_number": ord_obj.order_number,
                    "status": deliv.status,
                    "customer_name": snap.get("customer_name") or "عميل توصيل",
                    "customer_phone": phone,
                    "click_to_call_url": f"tel:{phone}" if phone else None,
                    "address": snap,
                    "google_maps_url": deliv.google_maps_url,
                    "is_cod": deliv.is_cod,
                    "cod_expected_minor": deliv.cod_expected_minor,
                    "total_minor": ord_obj.total_minor,
                }
            )

    return {
        "driver_user_id": str(driver_user_id),
        "active_deliveries": active_list,
        "unsettled_cod_deliveries_count": unsettled_count,
        "unsettled_cod_expected_minor": unsettled_cod_minor,
    }


async def create_driver_cash_settlement(
    db: AsyncSession,
    *,
    tenant_id: UUID,
    received_by_user_id: UUID,
    default_branch_id: Optional[UUID],
    req: CashSettlementCreateRequest,
) -> CashSettlement:
    """Reconciles driver's collected COD cash against actual cash handed over to cashier,
    computing exact `variance_minor = actual_amount_minor - expected_amount_minor`."""
    stmt = select(Delivery).where(
        Delivery.tenant_id == tenant_id,
        Delivery.driver_user_id == req.driver_user_id,
        Delivery.is_cod.is_(True),
        Delivery.cod_status == "collected_with_driver",
    )
    if req.delivery_ids:
        stmt = stmt.where(Delivery.id.in_(req.delivery_ids))

    deliveries = (await db.execute(stmt)).scalars().all()
    if not deliveries:
        raise HTTPException(
            status_code=400,
            detail="No unsettled COD deliveries found for this driver",
        )

    branch_id = req.branch_id or default_branch_id or deliveries[0].branch_id
    expected_minor = sum(int(d.cod_collected_minor or d.cod_expected_minor) for d in deliveries)

    cnt = int(
        (
            await db.execute(
                select(func.count(CashSettlement.id)).where(CashSettlement.branch_id == branch_id)
            )
        ).scalar_one()
        or 0
    )
    settlement_num = f"STL-{cnt + 1:05d}-{secrets.token_hex(2).upper()}"

    settlement = CashSettlement(
        tenant_id=tenant_id,
        branch_id=branch_id,
        settlement_number=settlement_num,
        settlement_type="driver_cod",
        driver_user_id=req.driver_user_id,
        cash_drawer_session_id=req.cash_drawer_session_id,
        expected_amount_minor=expected_minor,
        actual_amount_minor=req.actual_amount_minor,
        orders_count=len(deliveries),
        received_by_user_id=received_by_user_id,
        notes=req.notes,
        settled_at=utcnow(),
    )
    db.add(settlement)
    await db.flush()

    for d in deliveries:
        d.cod_status = "settled_to_branch"
        db.add(
            CashSettlementOrder(
                tenant_id=tenant_id,
                settlement_id=settlement.id,
                order_id=d.order_id,
                delivery_id=d.id,
                amount_minor=int(d.cod_collected_minor or d.cod_expected_minor),
            )
        )

    await log_audit_event(
        db,
        tenant_id=tenant_id,
        actor_user_id=received_by_user_id,
        action="delivery.cash_settlement",
        entity_type="cash_settlements",
        entity_id=settlement.id,
        branch_id=branch_id,
        new_values={
            "driver_user_id": str(req.driver_user_id),
            "expected_amount_minor": expected_minor,
            "actual_amount_minor": req.actual_amount_minor,
            "variance_minor": req.actual_amount_minor - expected_minor,
            "orders_count": len(deliveries),
        },
    )

    await db.commit()
    await db.refresh(settlement)
    return settlement
