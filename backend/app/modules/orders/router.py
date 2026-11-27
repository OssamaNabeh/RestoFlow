"""FastAPI Router for RestoFlow Orders, Call Center, Coupons/ROI, Anti-Spam QR, KDS & Delivery.

Mounted under `/api/v1` by `app/main.py`.
"""

from __future__ import annotations

import asyncio
from datetime import datetime, timezone
from typing import Any, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, WebSocket, WebSocketDisconnect, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import CurrentContext, get_current_context, require_roles
from app.core.events import event_bus
from app.modules.orders import service
from app.modules.orders.models import (
    CashSettlement,
    Coupon,
    Customer,
    CustomerAddress,
    CustomerReview,
    Delivery,
    DeliveryZone,
    DiningTable,
    DiningZone,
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
    CashSettlementOut,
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
    DeliveryZoneOut,
    DiningTableCreate,
    DiningTableOut,
    DiningZoneCreate,
    DiningZoneOut,
    DriverAssignRequest,
    ExternalDispatchRequest,
    OfflineSyncBatchOut,
    OfflineSyncBatchRequest,
    OrderCreate,
    OrderPaymentMarkRequest,
    OrderSplitOut,
    OrderStatusUpdate,
    QrJoinSessionRequest,
    QrOrderSubmitRequest,
    QrServiceRequestCreate,
    QrSharedCartUpdateRequest,
    RepeatLastOrderOut,
    SplitBillCreateRequest,
    TableMergeRequest,
    TableReserveRequest,
    TableTransferRequest,
    VoidRequest,
)

router = APIRouter(tags=["Orders, POS, QR, KDS & Delivery"])


# ===========================================================================
# 1. Customers & Call Center Instant Lookup (`/api/v1/customers/*`)
# ===========================================================================
@router.get("/customers", response_model=list[CustomerOut])
async def list_customers(
    q: Optional[str] = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> list[CustomerOut]:
    stmt = select(Customer).where(Customer.tenant_id == ctx.tenant_id)
    if q:
        like_q = f"%{q.strip()}%"
        stmt = stmt.where(
            (Customer.phone.ilike(like_q)) | (Customer.full_name.ilike(like_q))
        )
    rows = (
        await db.execute(stmt.order_by(Customer.created_at.desc()).limit(limit))
    ).scalars().all()
    return [CustomerOut.model_validate(c) for c in rows]


@router.post("/customers", response_model=CustomerOut, status_code=status.HTTP_201_CREATED)
async def create_customer_endpoint(
    payload: CustomerCreate,
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> CustomerOut:
    cust = await service.create_customer(db, ctx.tenant_id, payload)
    return CustomerOut.model_validate(cust)


@router.get("/customers/lookup", response_model=CallerLookupOut)
async def caller_instant_lookup(
    phone: str = Query(..., min_length=3),
    branch_id: Optional[UUID] = Query(default=None),
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> CallerLookupOut:
    return await service.lookup_caller_by_phone(
        db, ctx.tenant_id, phone, branch_id=branch_id or ctx.branch_id
    )


@router.get("/customers/{customer_id}", response_model=dict[str, Any])
async def get_customer_detail(
    customer_id: UUID,
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    cust = (
        await db.execute(
            select(Customer).where(
                Customer.id == customer_id, Customer.tenant_id == ctx.tenant_id
            )
        )
    ).scalar_one_or_none()
    if not cust:
        raise HTTPException(status_code=404, detail="Customer not found")

    addrs = (
        await db.execute(
            select(CustomerAddress).where(
                CustomerAddress.customer_id == cust.id,
                CustomerAddress.tenant_id == ctx.tenant_id,
            )
        )
    ).scalars().all()

    return {
        "customer": CustomerOut.model_validate(cust).model_dump(mode="json"),
        "addresses": [CustomerAddressOut.model_validate(a).model_dump(mode="json") for a in addrs],
    }


@router.post(
    "/customers/{customer_id}/addresses",
    response_model=CustomerAddressOut,
    status_code=status.HTTP_201_CREATED,
)
async def add_address_endpoint(
    customer_id: UUID,
    payload: CustomerAddressCreate,
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> CustomerAddressOut:
    addr = await service.add_customer_address(db, ctx.tenant_id, customer_id, payload)
    return CustomerAddressOut.model_validate(addr)


@router.get("/customers/{customer_id}/repeat-last-order", response_model=RepeatLastOrderOut)
async def repeat_last_order_endpoint(
    customer_id: UUID,
    channel: str = Query(default="call_center"),
    branch_id: Optional[UUID] = Query(default=None),
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> RepeatLastOrderOut:
    preview = await service.preview_repeat_last_order(
        db,
        ctx.tenant_id,
        customer_id,
        branch_id=branch_id or ctx.branch_id,
        channel=channel,
    )
    if not preview:
        raise HTTPException(status_code=404, detail="No previous order found for customer")
    return preview


# ===========================================================================
# 2. Coupons & Aggregator-to-Direct Conversion Engine
# ===========================================================================
@router.get("/coupons", response_model=list[CouponOut])
async def list_coupons_endpoint(
    is_aggregator_converter: Optional[bool] = Query(default=None),
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> list[CouponOut]:
    tenant_row = await service._resolve_tenant_row(db, ctx.tenant_id)
    slug = tenant_row.get("slug", "demo-grill")
    stmt = select(Coupon).where(Coupon.tenant_id == ctx.tenant_id)
    if is_aggregator_converter is not None:
        stmt = stmt.where(Coupon.is_aggregator_converter.is_(is_aggregator_converter))
    coupons = (await db.execute(stmt.order_by(Coupon.created_at.desc()))).scalars().all()
    return [service._coupon_to_out(c, slug) for c in coupons]


@router.post("/coupons", response_model=CouponOut, status_code=status.HTTP_201_CREATED)
async def create_coupon_endpoint(
    payload: CouponCreate,
    ctx: CurrentContext = Depends(require_roles("owner", "chain_manager", "branch_manager", "manager")),
    db: AsyncSession = Depends(get_db),
) -> CouponOut:
    return await service.create_coupon(db, ctx.tenant_id, payload)


@router.post("/coupons/validate", response_model=CouponValidateOut)
async def validate_coupon_endpoint(
    payload: CouponValidateRequest,
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> CouponValidateOut:
    out, _ = await service.validate_coupon_for_order(db, ctx.tenant_id, payload)
    return out


@router.post("/coupons/aggregator-qr/generate", response_model=CouponOut)
async def generate_aggregator_converter_qr_endpoint(
    source_aggregator: str = Query(default="talabat"),
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> CouponOut:
    dto = await service.ensure_aggregator_converter_coupon(
        db, ctx.tenant_id, source_aggregator=source_aggregator
    )
    await db.commit()
    return dto


@router.get("/analytics/aggregator-roi", response_model=AggregatorRoiOut)
async def get_aggregator_roi_endpoint(
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> AggregatorRoiOut:
    return await service.get_aggregator_roi_analytics(db, ctx.tenant_id)


# ===========================================================================
# 3. Orders Lifecycle, Offline Sync, Voiding & Print Payloads
# ===========================================================================
@router.post("/orders", status_code=status.HTTP_201_CREATED)
async def create_order_endpoint(
    payload: OrderCreate,
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    order, items, deduplicated = await service.create_order(
        db,
        tenant_id=ctx.tenant_id,
        payload=payload,
        actor_user_id=ctx.user_id,
        default_branch_id=ctx.branch_id,
    )
    out = service.serialize_order_out(order, items)
    out["deduplicated"] = deduplicated
    return out


@router.post("/orders/offline-sync", response_model=OfflineSyncBatchOut)
async def offline_sync_orders_endpoint(
    payload: OfflineSyncBatchRequest,
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> OfflineSyncBatchOut:
    return await service.sync_offline_orders_batch(
        db,
        tenant_id=ctx.tenant_id,
        actor_user_id=ctx.user_id,
        default_branch_id=ctx.branch_id,
        batch=payload,
    )


@router.get("/orders")
async def list_orders_endpoint(
    branch_id: Optional[UUID] = Query(default=None),
    status_filter: Optional[str] = Query(default=None, alias="status"),
    channel: Optional[str] = Query(default=None),
    order_type: Optional[str] = Query(default=None),
    table_id: Optional[UUID] = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> list[dict[str, Any]]:
    stmt = select(Order).where(Order.tenant_id == ctx.tenant_id)
    if branch_id:
        stmt = stmt.where(Order.branch_id == branch_id)
    if status_filter:
        stmt = stmt.where(Order.status == status_filter)
    if channel:
        stmt = stmt.where(Order.channel == channel)
    if order_type:
        stmt = stmt.where(Order.order_type == order_type)
    if table_id:
        stmt = stmt.where(Order.table_id == table_id)

    orders_list = (
        await db.execute(stmt.order_by(Order.placed_at.desc()).limit(limit))
    ).scalars().all()
    if not orders_list:
        return []

    oids = [o.id for o in orders_list]
    all_items = (
        await db.execute(
            select(OrderItem).where(
                OrderItem.tenant_id == ctx.tenant_id, OrderItem.order_id.in_(oids)
            )
        )
    ).scalars().all()
    by_order: dict[UUID, list[OrderItem]] = {}
    for it in all_items:
        by_order.setdefault(it.order_id, []).append(it)

    return [service.serialize_order_out(o, by_order.get(o.id, [])) for o in orders_list]


@router.get("/orders/{order_id}")
async def get_order_endpoint(
    order_id: UUID,
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    order, items = await service.load_order_with_items(db, ctx.tenant_id, order_id)
    splits = (
        await db.execute(
            select(OrderSplit)
            .where(OrderSplit.order_id == order.id, OrderSplit.tenant_id == ctx.tenant_id)
            .order_by(OrderSplit.split_index.asc())
        )
    ).scalars().all()
    out = service.serialize_order_out(order, items)
    out["splits"] = [OrderSplitOut.model_validate(s).model_dump(mode="json") for s in splits]
    return out


@router.patch("/orders/{order_id}/status")
async def update_order_status_endpoint(
    order_id: UUID,
    payload: OrderStatusUpdate,
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    order, items = await service.load_order_with_items(db, ctx.tenant_id, order_id)
    now = datetime.now(timezone.utc)
    order.status = payload.status
    if payload.status == "ready":
        order.ready_at = now
    elif payload.status == "completed":
        order.completed_at = now
        if order.payment_status == "paid" and order.table_session_id:
            await service._lock_and_close_table_session(db, ctx.tenant_id, order.table_session_id)
    elif payload.status == "cancelled":
        order.cancelled_at = now
        order.cancel_reason = payload.reason
    await db.commit()
    return service.serialize_order_out(order, items)


@router.post("/orders/{order_id}/pay")
async def pay_order_endpoint(
    order_id: UUID,
    _payload: Optional[OrderPaymentMarkRequest] = None,
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    order, items = await service.mark_order_paid(db, ctx.tenant_id, order_id)
    return service.serialize_order_out(order, items)


@router.post("/orders/{order_id}/void")
async def void_order_endpoint(
    order_id: UUID,
    payload: VoidRequest,
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    order, items = await service.void_order(
        db,
        tenant_id=ctx.tenant_id,
        actor_user_id=ctx.user_id,
        actor_role=ctx.role,
        order_id=order_id,
        req=payload,
    )
    return service.serialize_order_out(order, items)


@router.post("/orders/{order_id}/items/{item_id}/void")
async def void_order_item_endpoint(
    order_id: UUID,
    item_id: UUID,
    payload: VoidRequest,
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    order, items = await service.void_order_item(
        db,
        tenant_id=ctx.tenant_id,
        actor_user_id=ctx.user_id,
        actor_role=ctx.role,
        order_id=order_id,
        item_id=item_id,
        req=payload,
    )
    return service.serialize_order_out(order, items)


@router.get("/orders/{order_id}/print-payloads")
async def get_order_print_payloads_endpoint(
    order_id: UUID,
    paper_width_mm: int = Query(default=80),
    open_cash_drawer: bool = Query(default=False),
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    return await service.generate_order_print_payloads(
        db,
        ctx.tenant_id,
        order_id,
        paper_width_mm=paper_width_mm,
        open_cash_drawer=open_cash_drawer,
    )


# ---------------------------------------------------------------------------
# Split Bills (`/api/v1/orders/{order_id}/splits`)
# ---------------------------------------------------------------------------
@router.post("/orders/{order_id}/splits", response_model=list[OrderSplitOut])
async def split_order_bill_endpoint(
    order_id: UUID,
    payload: SplitBillCreateRequest,
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> list[OrderSplitOut]:
    splits = await service.create_order_splits(db, ctx.tenant_id, order_id, payload)
    return [OrderSplitOut.model_validate(s) for s in splits]


@router.get("/orders/{order_id}/splits", response_model=list[OrderSplitOut])
async def list_order_splits_endpoint(
    order_id: UUID,
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> list[OrderSplitOut]:
    splits = (
        await db.execute(
            select(OrderSplit)
            .where(OrderSplit.order_id == order_id, OrderSplit.tenant_id == ctx.tenant_id)
            .order_by(OrderSplit.split_index.asc())
        )
    ).scalars().all()
    return [OrderSplitOut.model_validate(s) for s in splits]


@router.post("/orders/{order_id}/splits/{split_id}/pay", response_model=OrderSplitOut)
async def pay_order_split_endpoint(
    order_id: UUID,
    split_id: UUID,
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> OrderSplitOut:
    sp = await service.pay_order_split(db, ctx.tenant_id, order_id, split_id)
    return OrderSplitOut.model_validate(sp)


# ---------------------------------------------------------------------------
# Public Direct Storefront Ordering (`/api/v1/public/{tenant_slug}/orders`)
# ---------------------------------------------------------------------------
@router.get("/public/{tenant_slug}/delivery-zones", response_model=list[DeliveryZoneOut])
async def public_list_delivery_zones(
    tenant_slug: str,
    branch_id: Optional[UUID] = Query(default=None),
    db: AsyncSession = Depends(get_db),
) -> list[DeliveryZoneOut]:
    tenant = await service._resolve_tenant_by_slug(db, tenant_slug)
    stmt = select(DeliveryZone).where(
        DeliveryZone.tenant_id == tenant["id"], DeliveryZone.is_active.is_(True)
    )
    if branch_id:
        stmt = stmt.where(DeliveryZone.branch_id == branch_id)
    zones = (await db.execute(stmt.order_by(DeliveryZone.delivery_fee_minor.asc()))).scalars().all()
    return [DeliveryZoneOut.model_validate(z) for z in zones]


@router.post("/public/{tenant_slug}/orders", status_code=status.HTTP_201_CREATED)
async def public_create_direct_order(
    tenant_slug: str,
    payload: OrderCreate,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    tenant = await service._resolve_tenant_by_slug(db, tenant_slug)
    if payload.channel not in ("direct_web", "whatsapp_ai"):
        payload.channel = "direct_web"
    order, items, deduplicated = await service.create_order(
        db,
        tenant_id=UUID(str(tenant["id"])),
        payload=payload,
    )
    out = service.serialize_order_out(order, items)
    out["deduplicated"] = deduplicated
    return out


@router.get("/public/{tenant_slug}/orders/{order_id}")
async def public_track_order(
    tenant_slug: str,
    order_id: UUID,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    tenant = await service._resolve_tenant_by_slug(db, tenant_slug)
    order, items = await service.load_order_with_items(db, UUID(str(tenant["id"])), order_id)
    return {
        "id": str(order.id),
        "order_number": order.order_number,
        "status": order.status,
        "order_type": order.order_type,
        "total_minor": order.total_minor,
        "placed_at": order.placed_at.isoformat() if order.placed_at else None,
        "ready_at": order.ready_at.isoformat() if order.ready_at else None,
        "completed_at": order.completed_at.isoformat() if order.completed_at else None,
        "items_count": len(items),
    }


# ===========================================================================
# 4. Dining Floor & Anti-Spam QR Table Sessions (`/api/v1/tables/*` & `/public/qr/*`)
# ===========================================================================
@router.get("/tables/zones", response_model=list[DiningZoneOut])
async def list_dining_zones_endpoint(
    branch_id: Optional[UUID] = Query(default=None),
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> list[DiningZoneOut]:
    stmt = select(DiningZone).where(
        DiningZone.tenant_id == ctx.tenant_id, DiningZone.is_active.is_(True)
    )
    if branch_id or ctx.branch_id:
        stmt = stmt.where(DiningZone.branch_id == (branch_id or ctx.branch_id))
    zones = (await db.execute(stmt.order_by(DiningZone.sort_order.asc()))).scalars().all()
    return [DiningZoneOut.model_validate(z) for z in zones]


@router.post("/tables/zones", response_model=DiningZoneOut, status_code=status.HTTP_201_CREATED)
async def create_dining_zone_endpoint(
    payload: DiningZoneCreate,
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> DiningZoneOut:
    zone = await service.create_dining_zone(db, ctx.tenant_id, ctx.branch_id, payload)
    return DiningZoneOut.model_validate(zone)


@router.get("/tables", response_model=list[DiningTableOut])
async def list_dining_tables_endpoint(
    branch_id: Optional[UUID] = Query(default=None),
    zone_id: Optional[UUID] = Query(default=None),
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> list[DiningTableOut]:
    stmt = select(DiningTable).where(
        DiningTable.tenant_id == ctx.tenant_id, DiningTable.is_active.is_(True)
    )
    if branch_id or ctx.branch_id:
        stmt = stmt.where(DiningTable.branch_id == (branch_id or ctx.branch_id))
    if zone_id:
        stmt = stmt.where(DiningTable.zone_id == zone_id)

    tables = (await db.execute(stmt.order_by(DiningTable.table_number.asc()))).scalars().all()
    if not tables:
        return []

    tids = [t.id for t in tables]
    sessions = (
        await db.execute(
            select(TableSession).where(
                TableSession.tenant_id == ctx.tenant_id,
                TableSession.table_id.in_(tids),
                TableSession.status.in_(["pending_approval", "active", "bill_requested"]),
            )
        )
    ).scalars().all()
    sess_by_table = {s.table_id: s for s in sessions}

    open_orders = (
        await db.execute(
            select(Order.table_id, func.sum(Order.total_minor))
            .where(
                Order.tenant_id == ctx.tenant_id,
                Order.table_id.in_(tids),
                Order.payment_status != "paid",
                Order.status.notin_(["cancelled", "voided"]),
            )
            .group_by(Order.table_id)
        )
    ).all()
    bill_by_table = {row[0]: int(row[1] or 0) for row in open_orders}

    pending_reqs = (
        await db.execute(
            select(TableServiceRequest.table_id, func.count(TableServiceRequest.id))
            .where(
                TableServiceRequest.tenant_id == ctx.tenant_id,
                TableServiceRequest.table_id.in_(tids),
                TableServiceRequest.status == "pending",
            )
            .group_by(TableServiceRequest.table_id)
        )
    ).all()
    req_count_by_table = {row[0]: int(row[1] or 0) for row in pending_reqs}

    result: list[DiningTableOut] = []
    for t in tables:
        dto = DiningTableOut.model_validate(t)
        s = sess_by_table.get(t.id)
        if s:
            dto.active_session = {
                "id": str(s.id),
                "session_pin": s.session_pin,
                "status": s.status,
                "guest_count": s.guest_count,
                "requires_staff_approval": s.requires_staff_approval,
                "geofence_verified": s.geofence_verified,
            }
        dto.open_bill_minor = bill_by_table.get(t.id, 0)
        dto.pending_requests_count = req_count_by_table.get(t.id, 0)
        result.append(dto)
    return result


@router.post("/tables", response_model=DiningTableOut, status_code=status.HTTP_201_CREATED)
async def create_dining_table_endpoint(
    payload: DiningTableCreate,
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> DiningTableOut:
    tbl = await service.create_dining_table(db, ctx.tenant_id, ctx.branch_id, payload)
    return DiningTableOut.model_validate(tbl)


@router.post("/tables/merge")
async def merge_tables_endpoint(
    payload: TableMergeRequest,
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    primary = (
        await db.execute(
            select(DiningTable).where(
                DiningTable.id == payload.primary_table_id,
                DiningTable.tenant_id == ctx.tenant_id,
            )
        )
    ).scalar_one_or_none()
    if not primary:
        raise HTTPException(status_code=404, detail="Primary table not found")

    secondaries = (
        await db.execute(
            select(DiningTable).where(
                DiningTable.id.in_(payload.secondary_table_ids),
                DiningTable.tenant_id == ctx.tenant_id,
            )
        )
    ).scalars().all()
    for sec in secondaries:
        if sec.id == primary.id:
            continue
        sec.merged_into_table_id = primary.id
        sec.status = "occupied"
        # Reassign open orders from secondary to primary
        sec_orders = (
            await db.execute(
                select(Order).where(
                    Order.tenant_id == ctx.tenant_id,
                    Order.table_id == sec.id,
                    Order.payment_status != "paid",
                )
            )
        ).scalars().all()
        for o in sec_orders:
            o.table_id = primary.id

    primary.status = "occupied"
    await db.commit()
    return {
        "primary_table_id": str(primary.id),
        "merged_secondary_ids": [str(s.id) for s in secondaries if s.id != primary.id],
    }


@router.post("/tables/{table_id}/transfer")
async def transfer_table_endpoint(
    table_id: UUID,
    payload: TableTransferRequest,
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    src = (
        await db.execute(
            select(DiningTable).where(
                DiningTable.id == table_id, DiningTable.tenant_id == ctx.tenant_id
            )
        )
    ).scalar_one_or_none()
    dst = (
        await db.execute(
            select(DiningTable).where(
                DiningTable.id == payload.target_table_id,
                DiningTable.tenant_id == ctx.tenant_id,
            )
        )
    ).scalar_one_or_none()
    if not src or not dst:
        raise HTTPException(status_code=404, detail="Source or target table not found")
    if dst.status not in ("available", "reserved"):
        raise HTTPException(status_code=409, detail="Target table is not available")

    sessions = (
        await db.execute(
            select(TableSession).where(
                TableSession.table_id == src.id,
                TableSession.tenant_id == ctx.tenant_id,
                TableSession.status.in_(["pending_approval", "active", "bill_requested"]),
            )
        )
    ).scalars().all()
    for s in sessions:
        s.table_id = dst.id

    open_orders = (
        await db.execute(
            select(Order).where(
                Order.table_id == src.id,
                Order.tenant_id == ctx.tenant_id,
                Order.payment_status != "paid",
            )
        )
    ).scalars().all()
    for o in open_orders:
        o.table_id = dst.id

    dst.status = "occupied"
    src.status = "needs_cleaning"
    await db.commit()
    return {
        "source_table_id": str(src.id),
        "target_table_id": str(dst.id),
        "transferred_orders_count": len(open_orders),
    }


@router.post("/tables/{table_id}/reserve")
async def reserve_table_endpoint(
    table_id: UUID,
    payload: TableReserveRequest,
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    tbl = (
        await db.execute(
            select(DiningTable).where(
                DiningTable.id == table_id, DiningTable.tenant_id == ctx.tenant_id
            )
        )
    ).scalar_one_or_none()
    if not tbl:
        raise HTTPException(status_code=404, detail="Table not found")
    tbl.status = "reserved"
    await db.commit()
    return {
        "table_id": str(tbl.id),
        "table_number": tbl.table_number,
        "status": tbl.status,
        "guest_name": payload.guest_name,
        "guest_count": payload.guest_count,
        "reserved_for": payload.reserved_for,
    }


@router.post("/tables/{table_id}/open-session")
async def staff_open_table_session_endpoint(
    table_id: UUID,
    requires_staff_approval: bool = Query(default=True),
    guest_count: int = Query(default=2, ge=1),
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    sess = await service.open_or_rotate_table_session(
        db,
        tenant_id=ctx.tenant_id,
        table_id=table_id,
        staff_user_id=ctx.user_id,
        requires_staff_approval=requires_staff_approval,
        guest_count=guest_count,
    )
    return {
        "session_id": str(sess.id),
        "table_id": str(sess.table_id),
        "session_pin": sess.session_pin,
        "dynamic_token": sess.dynamic_token,
        "status": sess.status,
        "requires_staff_approval": sess.requires_staff_approval,
    }


@router.post("/tables/sessions/{session_id}/approve")
async def staff_approve_qr_session_endpoint(
    session_id: UUID,
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    return await service.approve_table_session(
        db,
        tenant_id=ctx.tenant_id,
        session_id=session_id,
        staff_user_id=ctx.user_id,
    )


@router.post("/tables/sessions/{session_id}/reject")
async def staff_reject_qr_session_endpoint(
    session_id: UUID,
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    sess = (
        await db.execute(
            select(TableSession).where(
                TableSession.id == session_id, TableSession.tenant_id == ctx.tenant_id
            )
        )
    ).scalar_one_or_none()
    if not sess:
        raise HTTPException(status_code=404, detail="Session not found")
    now = datetime.now(timezone.utc)
    sess.status = "rejected"
    sess.closed_at = now
    held = (
        await db.execute(
            select(Order).where(
                Order.table_session_id == sess.id,
                Order.tenant_id == ctx.tenant_id,
                Order.status == "pending_approval",
            )
        )
    ).scalars().all()
    for o in held:
        o.status = "cancelled"
        o.cancelled_at = now
        o.cancel_reason = "Rejected by staff Anti-Spam check"
    await db.commit()
    return {"session_id": str(sess.id), "status": "rejected", "cancelled_orders": len(held)}


@router.get("/tables/service-requests")
async def list_service_requests_endpoint(
    branch_id: Optional[UUID] = Query(default=None),
    status_filter: str = Query(default="pending", alias="status"),
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> list[dict[str, Any]]:
    stmt = (
        select(TableServiceRequest, DiningTable.table_number)
        .join(DiningTable, TableServiceRequest.table_id == DiningTable.id)
        .where(TableServiceRequest.tenant_id == ctx.tenant_id)
    )
    if branch_id or ctx.branch_id:
        stmt = stmt.where(TableServiceRequest.branch_id == (branch_id or ctx.branch_id))
    if status_filter != "all":
        stmt = stmt.where(TableServiceRequest.status == status_filter)

    rows = (await db.execute(stmt.order_by(TableServiceRequest.created_at.desc()))).all()
    return [
        {
            "id": str(r.id),
            "table_id": str(r.table_id),
            "table_number": tnum,
            "request_type": r.request_type,
            "status": r.status,
            "notes": r.notes,
            "created_at": r.created_at.isoformat(),
        }
        for r, tnum in rows
    ]


@router.post("/tables/service-requests/{request_id}/resolve")
async def resolve_service_request_endpoint(
    request_id: UUID,
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    req_obj = (
        await db.execute(
            select(TableServiceRequest).where(
                TableServiceRequest.id == request_id,
                TableServiceRequest.tenant_id == ctx.tenant_id,
            )
        )
    ).scalar_one_or_none()
    if not req_obj:
        raise HTTPException(status_code=404, detail="Service request not found")
    now = datetime.now(timezone.utc)
    req_obj.status = "resolved"
    req_obj.acknowledged_by_user_id = ctx.user_id
    req_obj.acknowledged_at = req_obj.acknowledged_at or now
    req_obj.resolved_at = now
    await db.commit()
    return {"id": str(req_obj.id), "status": req_obj.status}


# ---------------------------------------------------------------------------
# Public Anti-Spam QR Guest Endpoints (`/api/v1/public/qr/{qr_code}/*`)
# ---------------------------------------------------------------------------
@router.get("/public/qr/{qr_code}")
async def public_inspect_qr_table(
    qr_code: str,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    table, branch = await service._resolve_qr_table_context(db, qr_code)
    tenant = await service._resolve_tenant_row(db, table.tenant_id)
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

    return {
        "table_id": str(table.id),
        "table_number": table.table_number,
        "capacity": table.capacity,
        "table_status": table.status,
        "tenant_slug": tenant.get("slug"),
        "restaurant_name_ar": tenant.get("name_ar"),
        "branch_name_ar": branch.get("name_ar"),
        "geofence_required": branch.get("latitude") is not None and branch.get("longitude") is not None,
        "geofence_radius_meters": int(branch.get("qr_geofence_radius_meters") or 150),
        "has_open_session": session is not None,
        "requires_pin": session is not None,
        "session_status": session.status if session else None,
    }


@router.post("/public/qr/{qr_code}/join")
async def public_join_qr_session(
    qr_code: str,
    payload: QrJoinSessionRequest,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    return await service.qr_join_table_session(db, qr_code, payload)


@router.get("/public/qr/{qr_code}/session")
async def public_get_shared_qr_session(
    qr_code: str,
    dynamic_token: str = Query(...),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    table, _ = await service._resolve_qr_table_context(db, qr_code)
    session = await service._validate_active_qr_token(db, table, dynamic_token)
    orders_list = (
        await db.execute(
            select(Order).where(
                Order.tenant_id == table.tenant_id,
                Order.table_session_id == session.id,
                Order.status.notin_(["cancelled", "voided"]),
            )
        )
    ).scalars().all()
    return {
        "session_id": str(session.id),
        "status": session.status,
        "guest_count": session.guest_count,
        "shared_participants": session.shared_participants,
        "open_bill_minor": sum(int(o.total_minor) for o in orders_list if o.payment_status != "paid"),
        "orders": [
            {
                "id": str(o.id),
                "order_number": o.order_number,
                "status": o.status,
                "total_minor": o.total_minor,
                "payment_status": o.payment_status,
            }
            for o in orders_list
        ],
    }


@router.post("/public/qr/{qr_code}/cart")
async def public_add_shared_cart_item(
    qr_code: str,
    payload: QrSharedCartUpdateRequest,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    return await service.qr_add_to_shared_cart(db, qr_code, payload)


@router.post("/public/qr/{qr_code}/orders", status_code=status.HTTP_201_CREATED)
async def public_submit_qr_order(
    qr_code: str,
    payload: QrOrderSubmitRequest,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    order, items = await service.qr_submit_table_order(db, qr_code, payload)
    return service.serialize_order_out(order, items)


@router.post("/public/qr/{qr_code}/service-request", status_code=status.HTTP_201_CREATED)
async def public_qr_service_request(
    qr_code: str,
    payload: QrServiceRequestCreate,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    req_obj = await service.qr_create_service_request(db, qr_code, payload)
    return {
        "id": str(req_obj.id),
        "request_type": req_obj.request_type,
        "status": req_obj.status,
        "created_at": req_obj.created_at.isoformat(),
    }


# ===========================================================================
# 5. Real-Time KDS (`/api/v1/kds/*` + WebSocket `/api/v1/kds/ws/{branch_id}`)
# ===========================================================================
@router.get("/kds/queue")
async def get_kds_queue_endpoint(
    branch_id: Optional[UUID] = Query(default=None),
    station_id: Optional[UUID] = Query(default=None),
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> list[dict[str, Any]]:
    return await service.get_kds_active_queue(
        db, ctx.tenant_id, branch_id=branch_id or ctx.branch_id, station_id=station_id
    )


@router.post("/kds/items/{item_id}/bump")
async def bump_kds_item_endpoint(
    item_id: UUID,
    target_status: str = Query(default="ready"),
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    return await service.bump_kds_item_or_order(
        db, tenant_id=ctx.tenant_id, item_id=item_id, target_status=target_status
    )


@router.post("/kds/orders/{order_id}/bump")
async def bump_kds_order_endpoint(
    order_id: UUID,
    station_id: Optional[UUID] = Query(default=None),
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    return await service.bump_kds_item_or_order(
        db,
        tenant_id=ctx.tenant_id,
        order_id=order_id,
        station_id=station_id,
        target_status="ready",
    )


@router.websocket("/kds/ws/{branch_id}")
async def kds_websocket_stream(websocket: WebSocket, branch_id: UUID) -> None:
    await websocket.accept()
    channel = f"kds:{branch_id}"
    await websocket.send_json({"event": "connected", "channel": channel})
    async with event_bus.subscribe(channel) as sub:
        try:
            while True:
                try:
                    msg = await asyncio.wait_for(sub.get(), timeout=25.0)
                    await websocket.send_json(msg)
                except asyncio.TimeoutError:
                    await websocket.send_json({"event": "heartbeat", "channel": channel})
        except WebSocketDisconnect:
            return
        except Exception:
            return


# ===========================================================================
# 6. Delivery Zones, Driver Mini-PWA, External Fleet & Cash Settlements
# ===========================================================================
@router.get("/delivery/zones", response_model=list[DeliveryZoneOut])
async def list_delivery_zones_endpoint(
    branch_id: Optional[UUID] = Query(default=None),
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> list[DeliveryZoneOut]:
    stmt = select(DeliveryZone).where(DeliveryZone.tenant_id == ctx.tenant_id)
    if branch_id or ctx.branch_id:
        stmt = stmt.where(DeliveryZone.branch_id == (branch_id or ctx.branch_id))
    zones = (await db.execute(stmt.order_by(DeliveryZone.created_at.asc()))).scalars().all()
    return [DeliveryZoneOut.model_validate(z) for z in zones]


@router.post(
    "/delivery/zones", response_model=DeliveryZoneOut, status_code=status.HTTP_201_CREATED
)
async def create_delivery_zone_endpoint(
    payload: DeliveryZoneCreate,
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> DeliveryZoneOut:
    zone = await service.create_delivery_zone(db, ctx.tenant_id, ctx.branch_id, payload)
    return DeliveryZoneOut.model_validate(zone)


@router.get("/delivery/orders")
async def list_deliveries_endpoint(
    branch_id: Optional[UUID] = Query(default=None),
    status_filter: Optional[str] = Query(default=None, alias="status"),
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> list[dict[str, Any]]:
    stmt = (
        select(Delivery, Order.order_number, Order.total_minor)
        .join(Order, Delivery.order_id == Order.id)
        .where(Delivery.tenant_id == ctx.tenant_id)
    )
    if branch_id or ctx.branch_id:
        stmt = stmt.where(Delivery.branch_id == (branch_id or ctx.branch_id))
    if status_filter:
        stmt = stmt.where(Delivery.status == status_filter)
    rows = (await db.execute(stmt.order_by(Delivery.created_at.desc()))).all()
    return [
        {
            "id": str(d.id),
            "order_id": str(d.order_id),
            "order_number": onum,
            "dispatch_provider": d.dispatch_provider,
            "external_dispatch_ref": d.external_dispatch_ref,
            "driver_user_id": str(d.driver_user_id) if d.driver_user_id else None,
            "status": d.status,
            "is_cod": d.is_cod,
            "cod_expected_minor": d.cod_expected_minor,
            "cod_collected_minor": d.cod_collected_minor,
            "cod_status": d.cod_status,
            "total_minor": tot,
            "address": d.customer_address_snapshot,
            "google_maps_url": d.google_maps_url,
        }
        for d, onum, tot in rows
    ]


@router.post("/delivery/{delivery_id}/assign")
async def assign_driver_endpoint(
    delivery_id: UUID,
    payload: DriverAssignRequest,
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    d = await service.assign_inhouse_driver(
        db, ctx.tenant_id, delivery_id, payload.driver_user_id
    )
    return {
        "delivery_id": str(d.id),
        "order_id": str(d.order_id),
        "driver_user_id": str(d.driver_user_id),
        "status": d.status,
    }


@router.post("/delivery/{delivery_id}/dispatch-external")
async def dispatch_external_fleet_endpoint(
    delivery_id: UUID,
    payload: ExternalDispatchRequest,
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    return await service.dispatch_external_fleet(
        db, ctx.tenant_id, ctx.user_id, delivery_id, payload
    )


@router.get("/delivery/driver/active")
async def driver_pwa_active_deliveries_endpoint(
    driver_user_id: Optional[UUID] = Query(default=None),
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    target_driver = driver_user_id or ctx.user_id
    return await service.get_driver_active_pwa_view(db, ctx.tenant_id, target_driver)


@router.post("/delivery/{delivery_id}/status")
async def update_delivery_status_endpoint(
    delivery_id: UUID,
    payload: DeliveryStatusUpdateRequest,
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    d = await service.update_delivery_status(db, ctx.tenant_id, delivery_id, payload)
    return {
        "delivery_id": str(d.id),
        "order_id": str(d.order_id),
        "status": d.status,
        "cod_collected_minor": d.cod_collected_minor,
        "cod_status": d.cod_status,
    }


@router.get("/delivery/settlements", response_model=list[CashSettlementOut])
async def list_cash_settlements_endpoint(
    driver_user_id: Optional[UUID] = Query(default=None),
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> list[CashSettlementOut]:
    stmt = select(CashSettlement).where(CashSettlement.tenant_id == ctx.tenant_id)
    if driver_user_id:
        stmt = stmt.where(CashSettlement.driver_user_id == driver_user_id)
    rows = (await db.execute(stmt.order_by(CashSettlement.settled_at.desc()))).scalars().all()
    return [CashSettlementOut.model_validate(s) for s in rows]


@router.post(
    "/delivery/settlements",
    response_model=CashSettlementOut,
    status_code=status.HTTP_201_CREATED,
)
async def create_cash_settlement_endpoint(
    payload: CashSettlementCreateRequest,
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> CashSettlementOut:
    settlement = await service.create_driver_cash_settlement(
        db,
        tenant_id=ctx.tenant_id,
        received_by_user_id=ctx.user_id,
        default_branch_id=ctx.branch_id,
        req=payload,
    )
    return CashSettlementOut.model_validate(settlement)


# ===========================================================================
# 7. Customer Reviews & Replies (`/api/v1/reviews`)
# ===========================================================================
@router.get("/reviews")
async def list_reviews_endpoint(
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> list[dict[str, Any]]:
    rows = (
        await db.execute(
            select(CustomerReview)
            .where(CustomerReview.tenant_id == ctx.tenant_id)
            .order_by(CustomerReview.created_at.desc())
        )
    ).scalars().all()
    return [
        {
            "id": str(r.id),
            "order_id": str(r.order_id),
            "overall_rating": r.overall_rating,
            "comment": r.comment,
            "ai_sentiment_label": r.ai_sentiment_label,
            "public_reply": r.public_reply,
            "created_at": r.created_at.isoformat(),
        }
        for r in rows
    ]
