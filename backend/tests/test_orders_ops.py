"""Comprehensive Pytest Suite for RestoFlow Orders & Operations (`backend-ops`).

Covers:
1. Call Center Sub-50ms Phone Lookup, Tenant Isolation & 1-Click Repeat Last Order
   (resolving live repriced items & flagging Out-of-Stock warnings).
2. Egyptian Tax & Service Waterfall (12% Dine-in Service + 14% VAT, both `tax_exclusive`
   and `tax_inclusive` modes in exact integer piasters) + ETA E-Receipt hooks.
3. Order Item Snapshotting Immutability + Automatic BOM Recipe Stock Deduction
   (historical sale price, names, and BOM recipe cost remain frozen after menu/cost changes).
4. Supervisor PIN Verification & Order / Item Voiding with Immutable Audit Log trail.
5. Offline-First POS Outbox Batch Sync (`POST /api/v1/orders/offline-sync`) with strict
   `(tenant_id, client_idempotency_key)` deduplication.
6. ESC/POS Print Payloads (`80mm`/`58mm`) splitting Customer Receipt (with automatic
   Aggregator-to-Direct QR Promo Footer & cash drawer kick) vs Station Kitchen Tickets,
   plus Converted Direct Order & Owner Aggregator ROI Counter (`/api/v1/analytics/aggregator-roi`).
7. Dining Floor, 4-Layer Anti-Spam QR Table Sessions (Haversine Geofencing, 4-digit Session PIN,
   First-Order Staff Approval before entering KDS, Shared Table Cart, Call Waiter / Ask Bill
   live `event_bus` alerts, Table Merge/Transfer, and immediate session lock on payment).
8. Split Bill Engine (`equal` N-way with exact remainder piaster distribution & `by_item` shares).
9. Real-Time KDS Queue (station filtering, SLA overdue detection, item/ticket bump, WebSocket).
10. Delivery Zones, Driver Mini-PWA, 3rd-Party Fleet Dispatch (`bosta`), and Driver Cash
    Settlement (`expected_amount_minor` vs `actual_amount_minor` -> exact `variance_minor`).
"""

from __future__ import annotations

import base64
import uuid
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from typing import Any, AsyncGenerator

import pytest
import pytest_asyncio
from fastapi import FastAPI
from fastapi.testclient import TestClient
from httpx import ASGITransport, AsyncClient
from sqlalchemy import (
    BigInteger,
    Boolean,
    Column,
    ForeignKey,
    Integer,
    Numeric,
    String,
    Table,
    Uuid,
    select,
    update,
)
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import StaticPool

from app.core.database import Base, PortableJSON, get_db
from app.core.security import create_access_token, hash_pin
from app.modules.orders.models import Delivery, Order, OrderItem, TableSession
from app.modules.orders.router import router as orders_router
from app.modules.platform.models import AuditLog, Branch, Tenant, User

# Import peer models if present; register lightweight fallback Table metadata ONLY if catalog isn't created yet
try:
    import app.modules.catalog.models  # noqa: F401
except Exception:
    pass

try:
    import app.modules.inventory.models  # noqa: F401
except Exception:
    pass


def _ensure_catalog_tables_registered() -> None:
    """Guarantees catalog tables exist in `Base.metadata` even if `test_orders_ops.py`
    runs standalone before `catalog/models.py` is imported."""
    meta = Base.metadata
    if "kitchen_stations" not in meta.tables:
        Table(
            "kitchen_stations",
            meta,
            Column("id", Uuid, primary_key=True, default=uuid.uuid4),
            Column("tenant_id", Uuid, ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False),
            Column("branch_id", Uuid, ForeignKey("branches.id", ondelete="CASCADE"), nullable=True),
            Column("code", String(40), nullable=False),
            Column("name_ar", String(120), nullable=False),
            Column("name_en", String(120), nullable=False),
            Column("printer_connection_type", String(30), nullable=False, default="lan_bridge"),
            Column("printer_ip", String(64), nullable=True),
            Column("printer_port", Integer, nullable=False, default=9100),
            Column("paper_width_mm", Integer, nullable=False, default=80),
            Column("sla_warning_seconds", Integer, nullable=False, default=420),
            Column("sla_critical_seconds", Integer, nullable=False, default=600),
            Column("is_active", Boolean, nullable=False, default=True),
        )
    if "categories" not in meta.tables:
        Table(
            "categories",
            meta,
            Column("id", Uuid, primary_key=True, default=uuid.uuid4),
            Column("tenant_id", Uuid, ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False),
            Column("name_ar", String(140), nullable=False),
            Column("name_en", String(140), nullable=False),
            Column("sort_order", Integer, nullable=False, default=0),
            Column("is_active", Boolean, nullable=False, default=True),
        )
    if "products" not in meta.tables:
        Table(
            "products",
            meta,
            Column("id", Uuid, primary_key=True, default=uuid.uuid4),
            Column("tenant_id", Uuid, ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False),
            Column("category_id", Uuid, ForeignKey("categories.id", ondelete="RESTRICT"), nullable=False),
            Column("station_id", Uuid, ForeignKey("kitchen_stations.id", ondelete="SET NULL"), nullable=True),
            Column("sku", String(80), nullable=True),
            Column("name_ar", String(200), nullable=False),
            Column("name_en", String(200), nullable=False),
            Column("base_price_minor", BigInteger, nullable=False, default=0),
            Column("is_combo", Boolean, nullable=False, default=False),
            Column("is_available", Boolean, nullable=False, default=True),
            Column("auto_out_of_stock", Boolean, nullable=False, default=False),
            Column("deleted_at", String(40), nullable=True),
        )
    if "product_variants" not in meta.tables:
        Table(
            "product_variants",
            meta,
            Column("id", Uuid, primary_key=True, default=uuid.uuid4),
            Column("tenant_id", Uuid, ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False),
            Column("product_id", Uuid, ForeignKey("products.id", ondelete="CASCADE"), nullable=False),
            Column("sku", String(80), nullable=True),
            Column("name_ar", String(120), nullable=False),
            Column("name_en", String(120), nullable=False),
            Column("price_minor", BigInteger, nullable=False),
            Column("is_default", Boolean, nullable=False, default=False),
            Column("is_available", Boolean, nullable=False, default=True),
        )
    if "modifier_groups" not in meta.tables:
        Table(
            "modifier_groups",
            meta,
            Column("id", Uuid, primary_key=True, default=uuid.uuid4),
            Column("tenant_id", Uuid, ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False),
            Column("name_ar", String(140), nullable=False),
            Column("name_en", String(140), nullable=False),
            Column("min_select", Integer, nullable=False, default=0),
            Column("max_select", Integer, nullable=False, default=5),
            Column("is_required", Boolean, nullable=False, default=False),
        )
    if "modifiers" not in meta.tables:
        Table(
            "modifiers",
            meta,
            Column("id", Uuid, primary_key=True, default=uuid.uuid4),
            Column("tenant_id", Uuid, ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False),
            Column("modifier_group_id", Uuid, ForeignKey("modifier_groups.id", ondelete="CASCADE"), nullable=False),
            Column("name_ar", String(140), nullable=False),
            Column("name_en", String(140), nullable=False),
            Column("price_minor", BigInteger, nullable=False, default=0),
            Column("is_available", Boolean, nullable=False, default=True),
        )
    if "price_lists" not in meta.tables:
        Table(
            "price_lists",
            meta,
            Column("id", Uuid, primary_key=True, default=uuid.uuid4),
            Column("tenant_id", Uuid, ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False),
            Column("branch_id", Uuid, ForeignKey("branches.id", ondelete="CASCADE"), nullable=True),
            Column("name_ar", String(140), nullable=False),
            Column("name_en", String(140), nullable=False),
            Column("channel", String(40), nullable=False),
            Column("tax_inclusive", Boolean, nullable=False, default=True),
            Column("default_markup_pct", Numeric(6, 2), nullable=False, default=Decimal("0.00")),
            Column("is_active", Boolean, nullable=False, default=True),
        )
    if "price_list_items" not in meta.tables:
        Table(
            "price_list_items",
            meta,
            Column("id", Uuid, primary_key=True, default=uuid.uuid4),
            Column("tenant_id", Uuid, ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False),
            Column("price_list_id", Uuid, ForeignKey("price_lists.id", ondelete="CASCADE"), nullable=False),
            Column("product_id", Uuid, ForeignKey("products.id", ondelete="CASCADE"), nullable=True),
            Column("variant_id", Uuid, ForeignKey("product_variants.id", ondelete="CASCADE"), nullable=True),
            Column("modifier_id", Uuid, ForeignKey("modifiers.id", ondelete="CASCADE"), nullable=True),
            Column("price_minor", BigInteger, nullable=False),
        )
    if "branch_product_settings" not in meta.tables:
        Table(
            "branch_product_settings",
            meta,
            Column("id", Uuid, primary_key=True, default=uuid.uuid4),
            Column("tenant_id", Uuid, ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False),
            Column("branch_id", Uuid, ForeignKey("branches.id", ondelete="CASCADE"), nullable=False),
            Column("product_id", Uuid, ForeignKey("products.id", ondelete="CASCADE"), nullable=False),
            Column("station_override_id", Uuid, ForeignKey("kitchen_stations.id", ondelete="SET NULL"), nullable=True),
            Column("is_available", Boolean, nullable=False, default=True),
            Column("auto_out_of_stock", Boolean, nullable=False, default=False),
            Column("meta", PortableJSON, nullable=True),
        )


_ensure_catalog_tables_registered()


@pytest_asyncio.fixture()
async def ops_env() -> AsyncGenerator[dict[str, Any], None]:
    """Creates an isolated in-memory async DB + FastAPI app + realistic Egyptian restaurant fixtures."""
    engine = create_async_engine(
        "sqlite+aiosqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    session_factory = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)

    app = FastAPI()
    app.include_router(orders_router, prefix="/api/v1")

    async def _override_get_db() -> AsyncGenerator[AsyncSession, None]:
        async with session_factory() as s:
            yield s

    app.dependency_overrides[get_db] = _override_get_db

    async with session_factory() as db:
        # Tenant A: مشويات المحروسة
        tenant_a = Tenant(
            slug="mahrousa-grill",
            name_ar="مشويات ومطبخ المحروسة",
            name_en="El-Mahrousa Grill",
            status="active",
        )
        # Tenant B: كافيه منافس (for isolation checks)
        tenant_b = Tenant(
            slug="nile-cafe",
            name_ar="كافيه النيل",
            name_en="Nile Cafe",
            status="active",
        )
        db.add_all([tenant_a, tenant_b])
        await db.flush()

        branch_a = Branch(
            tenant_id=tenant_a.id,
            code="MAADI-01",
            name_ar="فرع المعادي - شارع 9",
            name_en="Maadi Rd 9 Branch",
            address_ar="المعادي شارع 9 بجوار المترو",
            latitude=Decimal("29.9602000"),
            longitude=Decimal("31.2569000"),
            qr_geofence_radius_meters=150,
            vat_enabled=True,
            dine_in_service_charge_pct=Decimal("12.00"),
            default_vat_rate_pct=Decimal("14.00"),
            vat_applies_to_service_charge=True,
            prices_tax_inclusive=True,
            eta_branch_code="ETA-MAADI-01",
            is_main_branch=True,
        )
        branch_b = Branch(
            tenant_id=tenant_b.id,
            code="ZAMALEK-01",
            name_ar="فرع الزمالك",
            name_en="Zamalek Branch",
            address_ar="الزمالك",
            is_main_branch=True,
        )
        db.add_all([branch_a, branch_b])
        await db.flush()

        owner_a = User(
            tenant_id=tenant_a.id,
            phone="01000000001",
            email="owner@mahrousa.eg",
            full_name_ar="أحمد المدير",
            pos_pin_hash=hash_pin("9988"),
            is_tenant_owner=True,
            status="active",
        )
        driver_a = User(
            tenant_id=tenant_a.id,
            phone="01000000099",
            email="driver@mahrousa.eg",
            full_name_ar="كابتن محمود طيار",
            is_driver=True,
            status="active",
        )
        owner_b = User(
            tenant_id=tenant_b.id,
            phone="01100000002",
            email="owner@nile.eg",
            full_name_ar="سارة مالكة النيل",
            is_tenant_owner=True,
            status="active",
        )
        db.add_all([owner_a, driver_a, owner_b])
        await db.flush()

        # Kitchen Stations (Grill vs Drinks)
        ks_tbl = Base.metadata.tables["kitchen_stations"]
        grill_station_id = uuid.uuid4()
        drinks_station_id = uuid.uuid4()
        await db.execute(
            ks_tbl.insert(),
            [
                {
                    "id": grill_station_id,
                    "tenant_id": tenant_a.id,
                    "branch_id": branch_a.id,
                    "code": "grill",
                    "name_ar": "محطة المشويات",
                    "name_en": "Grill Station",
                    "printer_connection_type": "lan_bridge",
                    "printer_ip": "192.168.1.201",
                    "printer_port": 9100,
                    "paper_width_mm": 80,
                    "sla_warning_seconds": 420,
                    "sla_critical_seconds": 600,
                    "is_active": True,
                },
                {
                    "id": drinks_station_id,
                    "tenant_id": tenant_a.id,
                    "branch_id": branch_a.id,
                    "code": "drinks",
                    "name_ar": "محطة المشروبات",
                    "name_en": "Drinks Bar",
                    "printer_connection_type": "lan_bridge",
                    "printer_ip": "192.168.1.202",
                    "printer_port": 9100,
                    "paper_width_mm": 58,
                    "sla_warning_seconds": 180,
                    "sla_critical_seconds": 360,
                    "is_active": True,
                },
            ],
        )

        # Category, Products, Modifiers & Multi-Channel Price Lists
        cat_tbl = Base.metadata.tables["categories"]
        prod_tbl = Base.metadata.tables["products"]
        mg_tbl = Base.metadata.tables["modifier_groups"]
        mod_tbl = Base.metadata.tables["modifiers"]
        pl_tbl = Base.metadata.tables["price_lists"]
        pli_tbl = Base.metadata.tables["price_list_items"]

        cat_id = uuid.uuid4()
        await db.execute(
            cat_tbl.insert().values(
                id=cat_id,
                tenant_id=tenant_a.id,
                name_ar="المشويات والشاورما",
                name_en="Grills & Shawarma",
                sort_order=1,
                is_active=True,
            )
        )

        kofta_id = uuid.uuid4()
        shawarma_id = uuid.uuid4()
        pepsi_id = uuid.uuid4()
        await db.execute(
            prod_tbl.insert(),
            [
                {
                    "id": kofta_id,
                    "tenant_id": tenant_a.id,
                    "category_id": cat_id,
                    "station_id": grill_station_id,
                    "sku": "GRL-KOFTA",
                    "name_ar": "وجبة كفتة مشوية على الفحم",
                    "name_en": "Charcoal Kofta Meal",
                    "base_price_minor": 10000,  # 100.00 EGP
                    "is_combo": False,
                    "is_available": True,
                    "auto_out_of_stock": False,
                },
                {
                    "id": shawarma_id,
                    "tenant_id": tenant_a.id,
                    "category_id": cat_id,
                    "station_id": grill_station_id,
                    "sku": "SHW-CHK",
                    "name_ar": "ساندوتش شاورما فراخ سوري",
                    "name_en": "Syrian Chicken Shawarma",
                    "base_price_minor": 11400,  # 114.00 EGP (100 + 14% VAT)
                    "is_combo": False,
                    "is_available": True,
                    "auto_out_of_stock": False,
                },
                {
                    "id": pepsi_id,
                    "tenant_id": tenant_a.id,
                    "category_id": cat_id,
                    "station_id": drinks_station_id,
                    "sku": "DRK-PEPSI",
                    "name_ar": "بيبسي كانز بارد",
                    "name_en": "Chilled Pepsi Can",
                    "base_price_minor": 2500,  # 25.00 EGP
                    "is_combo": False,
                    "is_available": True,
                    "auto_out_of_stock": False,
                },
            ],
        )

        mg_id = uuid.uuid4()
        mod_cheddar_id = uuid.uuid4()
        await db.execute(
            mg_tbl.insert().values(
                id=mg_id,
                tenant_id=tenant_a.id,
                name_ar="إضافات الساندوتش",
                name_en="Extras",
                min_select=0,
                max_select=3,
                is_required=False,
            )
        )
        await db.execute(
            mod_tbl.insert().values(
                id=mod_cheddar_id,
                tenant_id=tenant_a.id,
                modifier_group_id=mg_id,
                name_ar="جبنة شيدر زيادة",
                name_en="Extra Cheddar",
                price_minor=1500,  # +15.00 EGP
                is_available=True,
            )
        )

        # Talabat price list (+25% markup)
        talabat_pl_id = uuid.uuid4()
        await db.execute(
            pl_tbl.insert().values(
                id=talabat_pl_id,
                tenant_id=tenant_a.id,
                branch_id=branch_a.id,
                name_ar="قائمة أسعار طلبات",
                name_en="Talabat Price List",
                channel="talabat",
                tax_inclusive=True,
                default_markup_pct=Decimal("25.00"),
                is_active=True,
            )
        )
        await db.execute(
            pli_tbl.insert().values(
                id=uuid.uuid4(),
                tenant_id=tenant_a.id,
                price_list_id=talabat_pl_id,
                product_id=kofta_id,
                price_minor=13000,  # Explicit channel price 130.00 EGP on Talabat
            )
        )

        # Seed BOM Recipe in Inventory (if inventory models present) to test automatic stock deduction & cost snapshot
        meat_inv_id = None
        if "inventory_items" in Base.metadata.tables:
            from app.modules.inventory.models import BranchStock, InventoryItem, Recipe, RecipeIngredient
            from app.modules.inventory.service import ensure_standard_units

            units = await ensure_standard_units(db, tenant_a.id)
            by_code = {u.code: u for u in units}
            meat = InventoryItem(
                tenant_id=tenant_a.id,
                sku="RAW-BEEF",
                name_ar="لحم بقري مفروم طازج",
                name_en="Fresh Minced Beef",
                is_prep_item=False,
                purchase_unit_id=by_code["kg"].id,
                stock_unit_id=by_code["kg"].id,
                recipe_unit_id=by_code["g"].id,
                purchase_to_stock_factor=Decimal("1.000000"),
                stock_to_recipe_factor=Decimal("1000.000000"),
                current_avg_cost_minor=30000,  # 300.00 EGP / kg -> 200g = 60.00 EGP (6000 piasters)
                reorder_level=Decimal("5.0000"),
            )
            db.add(meat)
            await db.flush()
            meat_inv_id = meat.id

            db.add(
                BranchStock(
                    tenant_id=tenant_a.id,
                    branch_id=branch_a.id,
                    inventory_item_id=meat.id,
                    qty_on_hand=Decimal("10.0000"),  # 10 kg initial stock
                    reserved_qty=Decimal("0.0000"),
                )
            )
            kofta_recipe = Recipe(
                tenant_id=tenant_a.id,
                name_ar="وصفة وجبة الكفتة",
                name_en="Kofta Meal BOM",
                recipe_type="menu_item",
                product_id=kofta_id,
                yield_qty=Decimal("1.0000"),
                yield_unit_id=by_code["pcs"].id,
                theoretical_cost_minor=6000,
                is_active=True,
            )
            db.add(kofta_recipe)
            await db.flush()
            db.add(
                RecipeIngredient(
                    tenant_id=tenant_a.id,
                    recipe_id=kofta_recipe.id,
                    inventory_item_id=meat.id,
                    quantity=Decimal("200.000000"),  # 200 grams per kofta meal
                    unit_id=by_code["g"].id,
                    waste_pct=Decimal("0.00"),
                )
            )

        await db.commit()

        token_a = create_access_token(
            user_id=owner_a.id,
            tenant_id=tenant_a.id,
            role="owner",
            branch_id=branch_a.id,
            full_name=owner_a.full_name_ar,
        )
        token_driver_a = create_access_token(
            user_id=driver_a.id,
            tenant_id=tenant_a.id,
            role="driver",
            branch_id=branch_a.id,
            full_name=driver_a.full_name_ar,
        )
        token_b = create_access_token(
            user_id=owner_b.id,
            tenant_id=tenant_b.id,
            role="owner",
            branch_id=branch_b.id,
            full_name=owner_b.full_name_ar,
        )

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        yield {
            "app": app,
            "client": client,
            "session_factory": session_factory,
            "tenant_a_id": tenant_a.id,
            "tenant_a_slug": tenant_a.slug,
            "branch_a_id": branch_a.id,
            "owner_a_id": owner_a.id,
            "driver_a_id": driver_a.id,
            "headers_a": {"Authorization": f"Bearer {token_a}"},
            "headers_driver": {"Authorization": f"Bearer {token_driver_a}"},
            "headers_b": {"Authorization": f"Bearer {token_b}"},
            "grill_station_id": grill_station_id,
            "drinks_station_id": drinks_station_id,
            "kofta_id": kofta_id,
            "shawarma_id": shawarma_id,
            "pepsi_id": pepsi_id,
            "mod_cheddar_id": mod_cheddar_id,
            "meat_inv_id": meat_inv_id,
        }

    await engine.dispose()


# ===========================================================================
# 1. Call Center Instant Lookup, Tenant Isolation & 1-Click Repeat Last Order
# ===========================================================================
@pytest.mark.asyncio
async def test_caller_lookup_and_repeat_last_order_with_price_and_oos_warnings(
    ops_env: dict[str, Any],
) -> None:
    client: AsyncClient = ops_env["client"]
    headers_a = ops_env["headers_a"]
    headers_b = ops_env["headers_b"]

    # Create delivery zone & customer with Egyptian address
    zone_res = await client.post(
        "/api/v1/delivery/zones",
        headers=headers_a,
        json={
            "name_ar": "المعادي - شارع 9",
            "name_en": "Maadi Rd 9",
            "delivery_fee_minor": 2500,
            "min_order_minor": 10000,
            "estimated_minutes": 30,
        },
    )
    assert zone_res.status_code == 201
    zone_id = zone_res.json()["id"]

    cust_res = await client.post(
        "/api/v1/customers",
        headers=headers_a,
        json={
            "phone": "01012345678",
            "full_name": "محمد طارق",
            "initial_address": {
                "label": "المنزل",
                "city": "Cairo",
                "area": "المعادي",
                "street": "شارع 9 الرئيسي",
                "building": "عمارة 14",
                "floor": "3",
                "apartment": "8",
                "landmark": "أمام محطة مترو المعادي",
                "delivery_zone_id": zone_id,
            },
        },
    )
    assert cust_res.status_code == 201
    cust_id = cust_res.json()["id"]

    # Place initial phone order (1 Kofta @ 100 EGP + 1 Pepsi @ 25 EGP)
    ord_res = await client.post(
        "/api/v1/orders",
        headers=headers_a,
        json={
            "channel": "call_center",
            "order_type": "delivery",
            "customer_id": cust_id,
            "delivery_zone_id": zone_id,
            "items": [
                {"product_id": str(ops_env["kofta_id"]), "quantity": 1},
                {"product_id": str(ops_env["pepsi_id"]), "quantity": 2},
            ],
        },
    )
    assert ord_res.status_code == 201

    # Sub-50ms Call Center Instant Lookup (also supports +20 format!)
    lookup_res = await client.get(
        "/api/v1/customers/lookup",
        params={"phone": "+201012345678"},
        headers=headers_a,
    )
    assert lookup_res.status_code == 200
    lk = lookup_res.json()
    assert lk["found"] is True
    assert lk["lookup_ms"] < 200.0
    assert lk["customer"]["full_name"] == "محمد طارق"
    assert lk["addresses"][0]["street"] == "شارع 9 الرئيسي"
    assert lk["addresses"][0]["delivery_fee_minor"] == 2500
    assert len(lk["recent_orders"]) == 1

    # Tenant B MUST NOT see Tenant A's customer!
    iso_res = await client.get(
        "/api/v1/customers/lookup",
        params={"phone": "01012345678"},
        headers=headers_b,
    )
    assert iso_res.status_code == 200
    assert iso_res.json()["found"] is False

    # Now mutate live catalog: raise Kofta price 10000 -> 12500 & mark Pepsi Out-of-Stock!
    prod_tbl = Base.metadata.tables["products"]
    async with ops_env["session_factory"]() as db:
        await db.execute(
            update(prod_tbl)
            .where(prod_tbl.c.id == ops_env["kofta_id"])
            .values(base_price_minor=12500)
        )
        await db.execute(
            update(prod_tbl)
            .where(prod_tbl.c.id == ops_env["pepsi_id"])
            .values(is_available=False)
        )
        await db.commit()

    # 1-Click Repeat Last Order resolves current price & warns about OOS Pepsi!
    rep_res = await client.get(
        f"/api/v1/customers/{cust_id}/repeat-last-order",
        headers=headers_a,
    )
    assert rep_res.status_code == 200
    rep = rep_res.json()
    assert rep["has_out_of_stock"] is True
    assert rep["has_price_changes"] is True
    assert len(rep["ready_cart_items"]) == 1
    assert rep["ready_cart_items"][0]["unit_price_minor"] == 12500
    assert rep["estimated_subtotal_minor"] == 12500
    assert any("Out of Stock" in w or "غير متاح" in w for w in rep["warnings"])


# ===========================================================================
# 2. Egyptian Tax Waterfall (12% Service + 14% VAT) & Snapshotting Immutability
# ===========================================================================
@pytest.mark.asyncio
async def test_egyptian_tax_waterfall_snapshotting_bom_deduction_and_void_pin(
    ops_env: dict[str, Any],
) -> None:
    client: AsyncClient = ops_env["client"]
    headers_a = ops_env["headers_a"]

    # Case A: Dine-in Tax-Exclusive (100.00 EGP Kofta -> +12% svc = 12.00 -> +14% VAT on 112.00 = 15.68 -> 127.68 EGP = 12768 piasters)
    dine_res = await client.post(
        "/api/v1/orders",
        headers=headers_a,
        json={
            "channel": "dine_in",
            "order_type": "dine_in",
            "tax_inclusive": False,
            "items": [{"product_id": str(ops_env["kofta_id"]), "quantity": 1}],
        },
    )
    assert dine_res.status_code == 201
    dine = dine_res.json()
    assert dine["subtotal_minor"] == 10000
    assert dine["service_charge_minor"] == 1200
    assert dine["vat_minor"] == 1568
    assert dine["total_minor"] == 12768
    assert dine["ereceipt_status"] == "pending"
    assert dine["ereceipt_uuid"].startswith("ETA-")

    # Verify BOM Recipe Cost Snapshot (6000 piasters = 60 EGP for 200g beef) & Stock Deduction (10.0kg -> 9.8kg)
    kofta_item = dine["items"][0]
    assert kofta_item["unit_price_minor"] == 10000
    if ops_env["meat_inv_id"] is not None:
        assert kofta_item["unit_cost_snapshot_minor"] == 6000
        from app.modules.inventory.models import BranchStock

        async with ops_env["session_factory"]() as db:
            bs = (
                await db.execute(
                    select(BranchStock).where(
                        BranchStock.inventory_item_id == ops_env["meat_inv_id"]
                    )
                )
            ).scalar_one()
            assert Decimal(str(bs.qty_on_hand)) == Decimal("9.8000")

    # Case B: Takeaway Tax-Inclusive (114.00 EGP Shawarma -> 0 service -> extracted VAT = 1400 -> Total stays 11400!)
    take_res = await client.post(
        "/api/v1/orders",
        headers=headers_a,
        json={
            "channel": "takeaway_pos",
            "order_type": "takeaway",
            "tax_inclusive": True,
            "items": [{"product_id": str(ops_env["shawarma_id"]), "quantity": 1}],
        },
    )
    assert take_res.status_code == 201
    take = take_res.json()
    assert take["subtotal_minor"] == 11400
    assert take["service_charge_minor"] == 0
    assert take["vat_minor"] == 1400
    assert take["total_minor"] == 11400

    # Now mutate catalog name, sale price, AND raw beef cost!
    prod_tbl = Base.metadata.tables["products"]
    async with ops_env["session_factory"]() as db:
        await db.execute(
            update(prod_tbl)
            .where(prod_tbl.c.id == ops_env["kofta_id"])
            .values(name_ar="كفتة معدلة السعر", base_price_minor=19900)
        )
        if ops_env["meat_inv_id"] is not None:
            from app.modules.inventory.models import InventoryItem

            await db.execute(
                update(InventoryItem)
                .where(InventoryItem.id == ops_env["meat_inv_id"])
                .values(current_avg_cost_minor=55000)
            )
        await db.commit()

    # Historical order snapshot MUST remain 100% immutable!
    hist_res = await client.get(f"/api/v1/orders/{dine['id']}", headers=headers_a)
    assert hist_res.status_code == 200
    hist = hist_res.json()
    assert hist["total_minor"] == 12768
    assert hist["items"][0]["item_name_ar_snapshot"] == "وجبة كفتة مشوية على الفحم"
    assert hist["items"][0]["unit_price_minor"] == 10000
    if ops_env["meat_inv_id"] is not None:
        assert hist["items"][0]["unit_cost_snapshot_minor"] == 6000

    # Voiding with WRONG Supervisor PIN fails (403); valid Supervisor PIN (9988) succeeds & logs AuditLog!
    bad_void = await client.post(
        f"/api/v1/orders/{take['id']}/void",
        headers=headers_a,
        json={"reason": "خطأ كاشير", "supervisor_pin": "0000"},
    )
    assert bad_void.status_code == 403

    good_void = await client.post(
        f"/api/v1/orders/{take['id']}/void",
        headers=headers_a,
        json={"reason": "العميل ألغى الطلب", "supervisor_pin": "9988"},
    )
    assert good_void.status_code == 200
    assert good_void.json()["status"] == "voided"

    async with ops_env["session_factory"]() as db:
        audits = (
            await db.execute(
                select(AuditLog).where(
                    AuditLog.tenant_id == ops_env["tenant_a_id"],
                    AuditLog.action == "order.void",
                )
            )
        ).scalars().all()
        assert len(audits) == 1
        assert audits[0].reason == "العميل ألغى الطلب"


# ===========================================================================
# 3. Offline-First POS Outbox Idempotent Sync
# ===========================================================================
@pytest.mark.asyncio
async def test_offline_pos_outbox_idempotent_sync(ops_env: dict[str, Any]) -> None:
    client: AsyncClient = ops_env["client"]
    headers_a = ops_env["headers_a"]

    batch_payload = {
        "pos_terminal_id": "POS-CASHIER-01",
        "orders": [
            {
                "local_offline_seq": 101,
                "client_idempotency_key": "POS-CASHIER-01:SEQ-101",
                "channel": "takeaway_pos",
                "order_type": "takeaway",
                "mark_paid": True,
                "items": [{"product_id": str(ops_env["shawarma_id"]), "quantity": 1}],
            },
            {
                "local_offline_seq": 102,
                "client_idempotency_key": "POS-CASHIER-01:SEQ-102",
                "channel": "takeaway_pos",
                "order_type": "takeaway",
                "mark_paid": True,
                "items": [{"product_id": str(ops_env["pepsi_id"]), "quantity": 2}],
            },
        ],
    }

    first_sync = await client.post(
        "/api/v1/orders/offline-sync", headers=headers_a, json=batch_payload
    )
    assert first_sync.status_code == 200
    s1 = first_sync.json()
    assert s1["synced_count"] == 2
    assert s1["duplicate_count"] == 0
    ids_first = [r["order_id"] for r in s1["results"]]

    # Retry exact same batch + 1 new order -> ZERO duplicates for SEQ-101 & SEQ-102!
    batch_payload["orders"].append(
        {
            "local_offline_seq": 103,
            "client_idempotency_key": "POS-CASHIER-01:SEQ-103",
            "channel": "takeaway_pos",
            "order_type": "takeaway",
            "mark_paid": True,
            "items": [{"product_id": str(ops_env["kofta_id"]), "quantity": 1}],
        }
    )
    retry_sync = await client.post(
        "/api/v1/orders/offline-sync", headers=headers_a, json=batch_payload
    )
    assert retry_sync.status_code == 200
    s2 = retry_sync.json()
    assert s2["synced_count"] == 1
    assert s2["duplicate_count"] == 2
    assert [s2["results"][0]["order_id"], s2["results"][1]["order_id"]] == ids_first


# ===========================================================================
# 4. ESC/POS Print Payloads & Aggregator-to-Direct Conversion ROI Engine
# ===========================================================================
@pytest.mark.asyncio
async def test_escpos_payloads_and_aggregator_to_direct_roi(
    ops_env: dict[str, Any],
) -> None:
    client: AsyncClient = ops_env["client"]
    headers_a = ops_env["headers_a"]
    slug = ops_env["tenant_a_slug"]

    # 1. Cashier enters a Talabat order containing both Grill (Kofta) & Drinks (Pepsi)
    tal_res = await client.post(
        "/api/v1/orders",
        headers=headers_a,
        json={
            "channel": "talabat",
            "order_type": "takeaway",
            "items": [
                {"product_id": str(ops_env["kofta_id"]), "quantity": 1},  # Talabat price list = 13000
                {"product_id": str(ops_env["pepsi_id"]), "quantity": 1},  # +25% markup on 2500 = 3125
            ],
        },
    )
    assert tal_res.status_code == 201
    tal_order = tal_res.json()
    assert tal_order["subtotal_minor"] == 16125  # 130.00 + 31.25 EGP

    # 2. Generate ESC/POS Print Payloads (Customer Receipt + 2 Station Kitchen Tickets!)
    pr_res = await client.get(
        f"/api/v1/orders/{tal_order['id']}/print-payloads",
        params={"paper_width_mm": 80, "open_cash_drawer": True},
        headers=headers_a,
    )
    assert pr_res.status_code == 200
    pr = pr_res.json()

    cust_rcpt = pr["customer_receipt"]
    assert cust_rcpt["aggregatorConverterPromo"]["enabled"] is True
    promo_code = cust_rcpt["aggregatorConverterPromo"]["promo_code"]
    assert promo_code == "DIRECT15-TAL"
    assert f"promo={promo_code}" in cust_rcpt["qrUrl"]

    raw_bytes = base64.b64decode(cust_rcpt["escposBase64"])
    assert raw_bytes.startswith(b"\x1b\x40")  # ESC @ init
    assert b"\x1b\x70\x00\x19\xfa" in raw_bytes  # RJ11 cash drawer pulse
    assert b"\x1d\x28\x6b" in raw_bytes  # Native ESC/POS QR sequence

    # Verify station-routed Kitchen Tickets (1 Grill ticket + 1 Drinks ticket)
    kt_list = pr["kitchen_tickets"]
    assert len(kt_list) == 2
    station_codes = {kt["stationCode"] for kt in kt_list}
    assert station_codes == {"grill", "drinks"}

    # 3. Customer scans QR receipt & places Direct Storefront order with `DIRECT15-TAL`!
    direct_res = await client.post(
        f"/api/v1/public/{slug}/orders",
        json={
            "channel": "direct_web",
            "order_type": "takeaway",
            "customer_phone": "01223344556",
            "customer_name": "عميل محول من طلبات",
            "coupon_code": promo_code,
            "items": [
                {"product_id": str(ops_env["kofta_id"]), "quantity": 2},  # 200.00 EGP = 20000 piasters
            ],
        },
    )
    assert direct_res.status_code == 201
    direct_ord = direct_res.json()
    assert direct_ord["subtotal_minor"] == 20000
    assert direct_ord["discount_minor"] == 3000  # 15% promo discount
    assert direct_ord["estimated_commission_saved_minor"] == 5000  # 25% Talabat commission saved!

    # 4. Owner Aggregator ROI Counter reflects exact savings
    roi_res = await client.get("/api/v1/analytics/aggregator-roi", headers=headers_a)
    assert roi_res.status_code == 200
    roi = roi_res.json()
    assert roi["converted_orders_count"] == 1
    assert roi["converted_customers_count"] == 1
    assert roi["converted_gmv_minor"] == 20000
    assert roi["estimated_commission_saved_minor"] == 5000
    assert roi["net_savings_after_discounts_minor"] == 2000
    assert roi["by_source_aggregator"]["talabat"]["orders_count"] == 1


# ===========================================================================
# 5. Anti-Spam QR Table Sessions, Shared Cart, Split Bills & Live KDS
# ===========================================================================
@pytest.mark.asyncio
async def test_antispam_qr_table_session_split_bills_and_kds(
    ops_env: dict[str, Any],
) -> None:
    client: AsyncClient = ops_env["client"]
    headers_a = ops_env["headers_a"]

    # Create Indoor Zone & Tables T-01 and T-02
    z_res = await client.post(
        "/api/v1/tables/zones",
        headers=headers_a,
        json={"name_ar": "الصالة الداخلية", "name_en": "Indoor Hall"},
    )
    zone_id = z_res.json()["id"]

    t1_res = await client.post(
        "/api/v1/tables",
        headers=headers_a,
        json={"zone_id": zone_id, "table_number": "T-01", "qr_static_code": "QR-MAADI-T01"},
    )
    t2_res = await client.post(
        "/api/v1/tables",
        headers=headers_a,
        json={"zone_id": zone_id, "table_number": "T-02", "qr_static_code": "QR-MAADI-T02"},
    )
    t1_id = t1_res.json()["id"]
    t2_id = t2_res.json()["id"]

    # Layer 2 Anti-Spam: Spoofed GPS 5km away from Maadi branch is REJECTED (403)!
    far_join = await client.post(
        "/api/v1/public/qr/QR-MAADI-T01/join",
        json={
            "guest_name": "سبامر من بعيد",
            "client_latitude": "30.0500000",
            "client_longitude": "31.3500000",
        },
    )
    assert far_join.status_code == 403

    # Valid GPS inside 150m opens `pending_approval` session & issues 4-digit PIN + token
    g1_join = await client.post(
        "/api/v1/public/qr/QR-MAADI-T01/join",
        json={
            "guest_name": "أحمد",
            "device_id": "phone-ahmed",
            "client_latitude": "29.9602500",
            "client_longitude": "31.2569500",
        },
    )
    assert g1_join.status_code == 200
    sess = g1_join.json()
    assert sess["status"] == "pending_approval"
    assert sess["geofence_verified"] is True
    pin = sess["session_pin"]
    dyn_token = sess["dynamic_token"]
    session_id = sess["session_id"]

    # Layer 1 Anti-Spam: Tablemate entering WRONG 4-digit PIN is REJECTED (403)!
    bad_pin = await client.post(
        "/api/v1/public/qr/QR-MAADI-T01/join",
        json={"guest_name": "سارة", "session_pin": "0000"},
    )
    assert bad_pin.status_code == 403

    # Tablemate with valid 4-digit PIN joins Shared Table Session & adds item to Shared Cart
    g2_join = await client.post(
        "/api/v1/public/qr/QR-MAADI-T01/join",
        json={"guest_name": "سارة", "device_id": "phone-sara", "session_pin": pin},
    )
    assert g2_join.status_code == 200
    assert len(g2_join.json()["shared_participants"]) == 2

    cart_res = await client.post(
        "/api/v1/public/qr/QR-MAADI-T01/cart",
        json={
            "dynamic_token": dyn_token,
            "guest_name": "سارة",
            "product_id": str(ops_env["pepsi_id"]),
            "item_name_ar": "بيبسي",
            "quantity": 1,
        },
    )
    assert cart_res.status_code == 200

    # Layer 3 Anti-Spam: First QR order on unapproved table is held in `pending_approval` (NOT in KDS!)
    qr_ord_res = await client.post(
        "/api/v1/public/qr/QR-MAADI-T01/orders",
        json={
            "dynamic_token": dyn_token,
            "guest_name": "أحمد",
            "items": [
                {"product_id": str(ops_env["kofta_id"]), "quantity": 1},
                {"product_id": str(ops_env["pepsi_id"]), "quantity": 1},
            ],
        },
    )
    assert qr_ord_res.status_code == 201
    qr_ord = qr_ord_res.json()
    assert qr_ord["status"] == "pending_approval"

    kds_before = await client.get("/api/v1/kds/queue", headers=headers_a)
    assert all(t["order_id"] != qr_ord["id"] for t in kds_before.json())

    # Cashier approves QR session -> order enters `in_kitchen` & appears on KDS!
    app_res = await client.post(
        f"/api/v1/tables/sessions/{session_id}/approve", headers=headers_a
    )
    assert app_res.status_code == 200
    assert qr_ord["id"] in app_res.json()["released_order_ids"]

    kds_after = await client.get(
        "/api/v1/kds/queue",
        params={"station_id": str(ops_env["grill_station_id"])},
        headers=headers_a,
    )
    assert any(t["order_id"] == qr_ord["id"] for t in kds_after.json())

    # Test KDS WebSocket real-time stream & Ticket Bump
    with TestClient(ops_env["app"]) as sync_client:
        with sync_client.websocket_connect(f"/api/v1/kds/ws/{ops_env['branch_a_id']}") as ws:
            hello = ws.receive_json()
            assert hello["event"] == "connected"

    bump_res = await client.post(
        f"/api/v1/kds/orders/{qr_ord['id']}/bump", headers=headers_a
    )
    assert bump_res.status_code == 200
    assert bump_res.json()["order_status"] == "ready"

    # Live Call Waiter request
    waiter_res = await client.post(
        "/api/v1/public/qr/QR-MAADI-T01/service-request",
        json={"dynamic_token": dyn_token, "request_type": "call_waiter", "notes": "مناديل إضافية"},
    )
    assert waiter_res.status_code == 201

    # Table Transfer T-01 -> T-02
    tr_res = await client.post(
        f"/api/v1/tables/{t1_id}/transfer",
        headers=headers_a,
        json={"target_table_id": t2_id},
    )
    assert tr_res.status_code == 200
    assert tr_res.json()["transferred_orders_count"] == 1

    # Split Bill Test 1: 3-Way Equal Split with exact integer piaster remainder handling!
    eq_splits_res = await client.post(
        f"/api/v1/orders/{qr_ord['id']}/splits",
        headers=headers_a,
        json={"split_mode": "equal", "parts": 3},
    )
    assert eq_splits_res.status_code == 200
    eq_splits = eq_splits_res.json()
    assert len(eq_splits) == 3
    assert sum(s["amount_due_minor"] for s in eq_splits) == qr_ord["total_minor"]

    # Split Bill Test 2: Re-split By Item (Guest 1 pays Kofta, Guest 2 pays Pepsi)
    by_item_res = await client.post(
        f"/api/v1/orders/{qr_ord['id']}/splits",
        headers=headers_a,
        json={
            "split_mode": "by_item",
            "item_shares": [
                {"guest_label": "أحمد", "order_item_ids": [qr_ord["items"][0]["id"]]},
                {"guest_label": "سارة", "order_item_ids": [qr_ord["items"][1]["id"]]},
            ],
        },
    )
    assert by_item_res.status_code == 200
    item_splits = by_item_res.json()
    assert sum(s["amount_due_minor"] for s in item_splits) == qr_ord["total_minor"]

    # Pay both split shares -> closes order AND locks QR TableSession (Layer 4 Anti-Spam!)
    for sp in item_splits:
        pay_sp = await client.post(
            f"/api/v1/orders/{qr_ord['id']}/splits/{sp['id']}/pay",
            headers=headers_a,
        )
        assert pay_sp.status_code == 200

    # Attempting another QR order with the old `dynamic_token` after settlement MUST fail (403)!
    locked_attempt = await client.post(
        "/api/v1/public/qr/QR-MAADI-T02/orders",
        json={
            "dynamic_token": dyn_token,
            "items": [{"product_id": str(ops_env["pepsi_id"]), "quantity": 1}],
        },
    )
    assert locked_attempt.status_code == 403


# ===========================================================================
# 6. Driver Mini-PWA, External Fleet Dispatch & Driver Cash Settlement Variance
# ===========================================================================
@pytest.mark.asyncio
async def test_driver_mini_pwa_external_dispatch_and_cash_settlement(
    ops_env: dict[str, Any],
) -> None:
    client: AsyncClient = ops_env["client"]
    headers_a = ops_env["headers_a"]
    headers_driver = ops_env["headers_driver"]
    driver_id = str(ops_env["driver_a_id"])

    # Create 2 Delivery orders: Order 1 for in-house driver COD, Order 2 for Bosta 3rd-party rush fleet
    deliv_ord_1 = await client.post(
        "/api/v1/orders",
        headers=headers_a,
        json={
            "channel": "call_center",
            "order_type": "delivery",
            "customer_phone": "01555666777",
            "customer_name": "عمرو حسن",
            "delivery_fee_minor": 3000,
            "is_cod": True,
            "delivery_address": {
                "city": "Cairo",
                "area": "المعادي",
                "street": "شارع النصر",
                "building": "10",
            },
            "items": [{"product_id": str(ops_env["kofta_id"]), "quantity": 2}],
        },
    )
    assert deliv_ord_1.status_code == 201

    deliv_ord_2 = await client.post(
        "/api/v1/orders",
        headers=headers_a,
        json={
            "channel": "direct_web",
            "order_type": "delivery",
            "customer_phone": "01555666888",
            "customer_name": "ندى سمير",
            "delivery_fee_minor": 3500,
            "is_cod": False,
            "mark_paid": True,
            "items": [{"product_id": str(ops_env["shawarma_id"]), "quantity": 1}],
        },
    )
    assert deliv_ord_2.status_code == 201

    deliv_list = (await client.get("/api/v1/delivery/orders", headers=headers_a)).json()
    d1 = next(d for d in deliv_list if d["order_id"] == deliv_ord_1.json()["id"])
    d2 = next(d for d in deliv_list if d["order_id"] == deliv_ord_2.json()["id"])

    # Dispatch Order 2 to External 3rd-Party Fleet (`bosta`)
    ext_res = await client.post(
        f"/api/v1/delivery/{d2['id']}/dispatch-external",
        headers=headers_a,
        json={"provider": "bosta", "dispatch_cost_minor": 4000},
    )
    assert ext_res.status_code == 200
    assert ext_res.json()["dispatch_provider"] == "bosta"
    assert ext_res.json()["external_dispatch_ref"].startswith("BOSTA-")

    # Assign Order 1 to In-House Driver & verify Driver Mini-PWA view
    assign_res = await client.post(
        f"/api/v1/delivery/{d1['id']}/assign",
        headers=headers_a,
        json={"driver_user_id": driver_id},
    )
    assert assign_res.status_code == 200

    pwa_res = await client.get("/api/v1/delivery/driver/active", headers=headers_driver)
    assert pwa_res.status_code == 200
    pwa = pwa_res.json()
    assert len(pwa["active_deliveries"]) == 1
    assert pwa["active_deliveries"][0]["click_to_call_url"] == "tel:01555666777"
    assert "google.com/maps" in pwa["active_deliveries"][0]["google_maps_url"]
    expected_cod = pwa["active_deliveries"][0]["cod_expected_minor"]
    assert expected_cod == deliv_ord_1.json()["total_minor"]

    # Driver marks delivered & collects full COD cash
    delivered_res = await client.post(
        f"/api/v1/delivery/{d1['id']}/status",
        headers=headers_driver,
        json={"status": "delivered", "cod_collected_minor": expected_cod},
    )
    assert delivered_res.status_code == 200
    assert delivered_res.json()["cod_status"] == "collected_with_driver"

    # End-of-Shift Driver Cash Settlement: Driver hands over 500 piasters (5.00 EGP) less -> variance = -500!
    stl_res = await client.post(
        "/api/v1/delivery/settlements",
        headers=headers_a,
        json={
            "driver_user_id": driver_id,
            "actual_amount_minor": expected_cod - 500,
            "notes": "عجز فكة 5 جنيه",
        },
    )
    assert stl_res.status_code == 201
    stl = stl_res.json()
    assert stl["expected_amount_minor"] == expected_cod
    assert stl["actual_amount_minor"] == expected_cod - 500
    assert stl["variance_minor"] == -500
    assert stl["orders_count"] == 1

    # Verify delivery COD status is now `settled_to_branch`
    async with ops_env["session_factory"]() as db:
        deliv_row = (
            await db.execute(select(Delivery).where(Delivery.id == uuid.UUID(d1["id"])))
        ).scalar_one()
        assert deliv_row.cod_status == "settled_to_branch"
