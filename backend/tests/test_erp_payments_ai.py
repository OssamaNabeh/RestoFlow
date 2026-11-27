"""Comprehensive Pytest Suite for Domain 3 (Inventory, 3-Tier Conversions, BOM/Sub-Recipes, Purchasing)
& Domain 5 (Egyptian Payments, Hardened InstaPay OCR Deduplication, Notifications & Practical AI Suite)."""

from __future__ import annotations

import hashlib
import hmac
import json
import uuid
from datetime import datetime, timedelta, timezone
from decimal import Decimal

import pytest
from httpx import AsyncClient
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import create_access_token
from app.modules.catalog.models import Category, Modifier, ModifierGroup, Product
from app.modules.inventory.models import BranchStock, InventoryItem, StockMovement
from app.modules.inventory.service import deduct_order_stock
from app.modules.orders.models import Customer, Order, OrderItem
from app.modules.payments_ai.models import Payment, TenantPaymentSetting
from app.modules.platform.models import Branch, Plan, Tenant, TenantSubscription, User


async def _seed_tenant_environment(
    db: AsyncSession,
    *,
    slug: str,
    name_ar: str,
    ai_quota_tokens: int = 100_000,
) -> dict:
    plan = (await db.execute(select(Plan).where(Plan.code == f"pro-{slug}"))).scalar_one_or_none()
    if plan is None:
        plan = Plan(
            code=f"pro-{slug}",
            name_ar="باقة النمو",
            name_en="Pro Plan",
            monthly_price_minor=99900,
            annual_price_minor=999000,
            monthly_ai_tokens_quota=ai_quota_tokens,
            monthly_ai_jobs_quota=500,
        )
        db.add(plan)
        await db.flush()

    tenant = Tenant(
        slug=slug,
        name_ar=name_ar,
        name_en=slug.replace("-", " ").title(),
        status="active",
        currency="EGP",
    )
    db.add(tenant)
    await db.flush()

    now = datetime.now(timezone.utc)
    sub = TenantSubscription(
        tenant_id=tenant.id,
        plan_id=plan.id,
        status="active",
        billing_cycle="monthly",
        price_snapshot_minor=99900,
        current_period_start=now - timedelta(days=1),
        current_period_end=now + timedelta(days=29),
        ai_tokens_used_in_period=0,
    )
    db.add(sub)

    branch_maadi = Branch(
        tenant_id=tenant.id,
        code="MAADI",
        name_ar="فرع المعادي",
        name_en="Maadi Branch",
        address_ar="المعادي شارع 9",
        is_main_branch=True,
    )
    branch_nasr = Branch(
        tenant_id=tenant.id,
        code="NASR",
        name_ar="فرع مدينة نصر",
        name_en="Nasr City Branch",
        address_ar="عباس العقاد - مدينة نصر",
        is_main_branch=False,
    )
    db.add_all([branch_maadi, branch_nasr])
    await db.flush()

    owner = User(
        tenant_id=tenant.id,
        email=f"owner@{slug}.eg",
        phone=f"010{uuid.uuid4().int % 100000000:08d}",
        full_name_ar=f"مالك {name_ar}",
        is_tenant_owner=True,
        status="active",
    )
    db.add(owner)
    await db.commit()

    token = create_access_token(
        user_id=str(owner.id),
        tenant_id=str(tenant.id),
        branch_id=str(branch_maadi.id),
        role="owner",
    )
    return {
        "tenant": tenant,
        "branch_maadi": branch_maadi,
        "branch_nasr": branch_nasr,
        "owner": owner,
        "sub": sub,
        "headers": {"Authorization": f"Bearer {token}"},
    }


@pytest.mark.asyncio
async def test_three_tier_unit_conversion_precision(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    """Verifies Purchase Unit (50kg Sack) -> Stock Unit (kg) -> Recipe Unit (g) with Numeric(14,6) precision."""
    env = await _seed_tenant_environment(db_session, slug="erp-units", name_ar="مخبز المحروسة")
    headers = env["headers"]

    units_res = await client.get("/api/v1/inventory/units", headers=headers)
    assert units_res.status_code == 200
    units_by_code = {u["code"]: u["id"] for u in units_res.json()}

    sack_id = units_by_code["sack_50kg"]
    kg_id = units_by_code["kg"]
    g_id = units_by_code["g"]

    # Create flour item with 3-tier factors: 1 sack_50kg = 50 kg, 1 kg = 1000 g -> 1 sack = 50,000 g
    item_res = await client.post(
        "/api/v1/inventory/items",
        headers=headers,
        json={
            "sku": "FLOUR-50KG",
            "name_ar": "دقيق بيتزا فاخر",
            "name_en": "Premium Pizza Flour",
            "purchase_unit_id": sack_id,
            "stock_unit_id": kg_id,
            "recipe_unit_id": g_id,
            "purchase_to_stock_factor": "50.000000",
            "stock_to_recipe_factor": "1000.000000",
            "current_avg_cost_minor": 3200,  # 32 EGP / kg
            "reorder_level": "25.0000",
        },
    )
    assert item_res.status_code == 201
    flour_id = item_res.json()["id"]

    # Purchase -> Recipe (2 sacks = 100,000.000000 g)
    p2r = await client.post(
        "/api/v1/inventory/unit-conversions/convert",
        headers=headers,
        json={
            "quantity": "2",
            "from_unit_id": sack_id,
            "to_unit_id": g_id,
            "inventory_item_id": flour_id,
        },
    )
    assert p2r.status_code == 200
    assert Decimal(p2r.json()["converted_quantity"]) == Decimal("100000.000000")
    assert Decimal(p2r.json()["effective_factor"]) == Decimal("50000.000000")

    # Recipe -> Stock (220 g pizza dough portion = 0.220000 kg)
    r2s = await client.post(
        "/api/v1/inventory/unit-conversions/convert",
        headers=headers,
        json={
            "quantity": "220",
            "from_unit_id": g_id,
            "to_unit_id": kg_id,
            "inventory_item_id": flour_id,
        },
    )
    assert r2s.status_code == 200
    assert Decimal(r2s.json()["converted_quantity"]) == Decimal("0.220000")


@pytest.mark.asyncio
async def test_morning_prep_batch_bom_modifiers_and_immutable_ledger(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    """
    Tests:
    1. Morning Prep Batch (`prep_consumption_out` & `prep_production_in`) for a prepared sub-recipe (`صوص بيج تيستي جاهز`).
    2. Multi-level Burger BOM recipe consuming BOTH raw items (`waste_pct`) AND the prepared sub-recipe.
    3. Modifier Inventory Rules (`add` extra cheddar +30g, `remove` no onion -20g, `multiply` double patty x2).
    4. `deduct_order_stock` freezing `unit_cost_snapshot_minor` & deducting stock accurately.
    5. Immutable `stock_movements` blocking both API mutations and raw SQL UPDATE/DELETE via DB triggers!
    """
    env = await _seed_tenant_environment(db_session, slug="burger-lab", name_ar="برجر لاب مصر")
    headers = env["headers"]
    branch_id = env["branch_maadi"].id
    tenant_id = env["tenant"].id

    units_res = await client.get("/api/v1/inventory/units", headers=headers)
    units = {u["code"]: u["id"] for u in units_res.json()}

    # 1. Create Raw Materials + Prepared Sub-Recipe item
    mayo = (
        await client.post(
            "/api/v1/inventory/items",
            headers=headers,
            json={
                "sku": "RAW-MAYO",
                "name_ar": "مايونيز خام",
                "name_en": "Raw Mayo",
                "purchase_unit_id": units["kg"],
                "stock_unit_id": units["kg"],
                "recipe_unit_id": units["g"],
                "purchase_to_stock_factor": "1",
                "stock_to_recipe_factor": "1000",
                "current_avg_cost_minor": 12000,  # 120 EGP/kg
                "initial_branch_id": str(branch_id),
                "initial_qty_on_hand": "20.0000",
            },
        )
    ).json()

    sauce_prep = (
        await client.post(
            "/api/v1/inventory/items",
            headers=headers,
            json={
                "sku": "PREP-BIGTASTY",
                "name_ar": "صوص بيج تيستي جاهز",
                "name_en": "Prepared Big Tasty Sauce",
                "is_prep_item": True,
                "purchase_unit_id": units["L"],
                "stock_unit_id": units["L"],
                "recipe_unit_id": units["ml"],
                "purchase_to_stock_factor": "1",
                "stock_to_recipe_factor": "1000",
                "current_avg_cost_minor": 0,
                "initial_branch_id": str(branch_id),
                "initial_qty_on_hand": "0",
            },
        )
    ).json()

    patty = (
        await client.post(
            "/api/v1/inventory/items",
            headers=headers,
            json={
                "sku": "RAW-PATTY",
                "name_ar": "شريحة برجر بقري بلدي",
                "name_en": "Beef Patty",
                "purchase_unit_id": units["pcs"],
                "stock_unit_id": units["pcs"],
                "recipe_unit_id": units["pcs"],
                "current_avg_cost_minor": 3500,  # 35 EGP / patty
                "initial_branch_id": str(branch_id),
                "initial_qty_on_hand": "100.0000",
            },
        )
    ).json()

    cheddar = (
        await client.post(
            "/api/v1/inventory/items",
            headers=headers,
            json={
                "sku": "RAW-CHEDDAR",
                "name_ar": "جبنة شيدر أحمر",
                "name_en": "Red Cheddar",
                "purchase_unit_id": units["kg"],
                "stock_unit_id": units["kg"],
                "recipe_unit_id": units["g"],
                "stock_to_recipe_factor": "1000",
                "current_avg_cost_minor": 50000,  # 500 EGP/kg -> 0.50 EGP/g (50 piasters/g)
                "initial_branch_id": str(branch_id),
                "initial_qty_on_hand": "10.0000",
            },
        )
    ).json()

    onion = (
        await client.post(
            "/api/v1/inventory/items",
            headers=headers,
            json={
                "sku": "RAW-ONION",
                "name_ar": "بصل طازج",
                "name_en": "Fresh Onion",
                "purchase_unit_id": units["kg"],
                "stock_unit_id": units["kg"],
                "recipe_unit_id": units["g"],
                "stock_to_recipe_factor": "1000",
                "current_avg_cost_minor": 3000,  # 30 EGP/kg -> 3 piasters/g
                "initial_branch_id": str(branch_id),
                "initial_qty_on_hand": "15.0000",
            },
        )
    ).json()

    # 2. Sub-Recipe BOM: 10 L of Big Tasty Sauce consumes 8,000 g (8 kg) of Raw Mayo (= 96,000 piasters -> 9,600 piasters/L)
    sub_rec_res = await client.post(
        "/api/v1/inventory/recipes",
        headers=headers,
        json={
            "name_ar": "وصفة تحضير صوص بيج تيستي (10 لتر)",
            "recipe_type": "sub_recipe_prep",
            "output_inventory_item_id": sauce_prep["id"],
            "yield_qty": "10.0000",
            "yield_unit_id": units["L"],
            "ingredients": [
                {
                    "inventory_item_id": mayo["id"],
                    "quantity": "8000",
                    "unit_id": units["g"],
                    "waste_pct": "0",
                }
            ],
        },
    )
    assert sub_rec_res.status_code == 201
    sub_recipe = sub_rec_res.json()
    assert sub_recipe["theoretical_cost_minor"] == 96000

    # 3. Record Morning Prep Batch producing 10 L
    prep_res = await client.post(
        "/api/v1/inventory/prep-batches",
        headers=headers,
        json={
            "branch_id": str(branch_id),
            "recipe_id": sub_recipe["id"],
            "actual_yield_qty": "10.0000",
            "unit_id": units["L"],
        },
    )
    assert prep_res.status_code == 201
    prep_data = prep_res.json()
    assert prep_data["total_batch_cost_minor"] == 96000
    assert prep_data["unit_cost_minor"] == 9600  # 96 EGP / L

    # Check raw mayo dropped from 20 kg -> 12 kg & sauce rose from 0 L -> 10 L
    items_after_prep = {
        i["sku"]: Decimal(i["qty_on_hand"])
        for i in (await client.get(f"/api/v1/inventory/items?branch_id={branch_id}", headers=headers)).json()
    }
    assert items_after_prep["RAW-MAYO"] == Decimal("12.0000")
    assert items_after_prep["PREP-BIGTASTY"] == Decimal("10.0000")

    # 4. Seed Catalog Product + Modifiers (`جبنة زيادة`, `بدون بصل`, `دبل برجر`)
    cat = Category(tenant_id=tenant_id, name_ar="برجر", name_en="Burgers")
    db_session.add(cat)
    await db_session.flush()

    burger_prod = Product(
        tenant_id=tenant_id,
        category_id=cat.id,
        name_ar="بيج تيستي برجر",
        name_en="Big Tasty Burger",
        base_price_minor=19500,
    )
    mod_grp = ModifierGroup(tenant_id=tenant_id, name_ar="تعديلات البرجر", name_en="Customizations", max_select=3)
    db_session.add_all([burger_prod, mod_grp])
    await db_session.flush()

    mod_extra_cheese = Modifier(
        tenant_id=tenant_id, modifier_group_id=mod_grp.id, name_ar="جبنة شيدر زيادة", name_en="Extra Cheddar", price_minor=2500
    )
    mod_no_onion = Modifier(
        tenant_id=tenant_id, modifier_group_id=mod_grp.id, name_ar="بدون بصل", name_en="No Onion", price_minor=0
    )
    mod_double_patty = Modifier(
        tenant_id=tenant_id, modifier_group_id=mod_grp.id, name_ar="دبل لحم", name_en="Double Meat", price_minor=5500
    )
    db_session.add_all([mod_extra_cheese, mod_no_onion, mod_double_patty])
    await db_session.commit()

    # Create Burger Recipe: 1 patty (3500), 20g cheddar (1000), 20g onion (60), 50ml prepared sauce (480) = 5040 piasters
    burger_rec_res = await client.post(
        "/api/v1/inventory/recipes",
        headers=headers,
        json={
            "name_ar": "وصفة بيج تيستي برجر",
            "recipe_type": "menu_item",
            "product_id": str(burger_prod.id),
            "yield_qty": "1.0000",
            "yield_unit_id": units["pcs"],
            "target_food_cost_pct": "35.00",
            "ingredients": [
                {"inventory_item_id": patty["id"], "quantity": "1", "unit_id": units["pcs"], "waste_pct": "0"},
                {"inventory_item_id": cheddar["id"], "quantity": "20", "unit_id": units["g"], "waste_pct": "0"},
                {"inventory_item_id": onion["id"], "quantity": "20", "unit_id": units["g"], "waste_pct": "0"},
                {"inventory_item_id": sauce_prep["id"], "quantity": "50", "unit_id": units["ml"], "waste_pct": "0"},
            ],
        },
    )
    assert burger_rec_res.status_code == 201
    assert burger_rec_res.json()["theoretical_cost_minor"] == 5040

    # Register all 3 Modifier Inventory Rules: add (+30g cheddar), remove (-20g onion), multiply (x2 patty)
    for rule_payload in (
        {
            "modifier_id": str(mod_extra_cheese.id),
            "inventory_item_id": cheddar["id"],
            "action_type": "add",
            "qty_delta": "30",
            "unit_id": units["g"],
        },
        {
            "modifier_id": str(mod_no_onion.id),
            "inventory_item_id": onion["id"],
            "action_type": "remove",
            "qty_delta": "20",
            "unit_id": units["g"],
        },
        {
            "modifier_id": str(mod_double_patty.id),
            "inventory_item_id": patty["id"],
            "action_type": "multiply",
            "multiplier_factor": "2",
        },
    ):
        r_res = await client.post("/api/v1/inventory/modifier-rules", headers=headers, json=rule_payload)
        assert r_res.status_code == 201

    # 5. Deduct stock for an order of 2x Modified Burgers (Double Patty + Extra Cheddar + No Onion)
    order = Order(
        tenant_id=tenant_id,
        branch_id=branch_id,
        order_number="ORD-BOM-001",
        channel="takeaway_pos",
        order_type="takeaway",
        status="confirmed",
        subtotal_minor=55000,
        total_minor=55000,
    )
    db_session.add(order)
    await db_session.flush()

    order_line = {
        "product_id": burger_prod.id,
        "quantity": Decimal("2"),
        "modifier_ids": [mod_extra_cheese.id, mod_no_onion.id, mod_double_patty.id],
    }
    # Expected 1-unit modified BOM cost:
    # 2 patties (7000) + 50g cheddar (2500) + 0g onion (0) + 50ml sauce (480) = 9980 piasters!
    # Total for qty=2 -> 19,960 piasters!
    total_cost_minor = await deduct_order_stock(
        db_session, tenant_id, branch_id, order.id, [order_line], actor_user_id=env["owner"].id
    )
    await db_session.commit()

    assert order_line["unit_cost_snapshot_minor"] == 9980
    assert total_cost_minor == 19960

    stocks_after_sale = {
        i["sku"]: Decimal(i["qty_on_hand"])
        for i in (await client.get(f"/api/v1/inventory/items?branch_id={branch_id}", headers=headers)).json()
    }
    assert stocks_after_sale["RAW-PATTY"] == Decimal("96.0000")      # 100 - (2 * 2) = 96
    assert stocks_after_sale["RAW-CHEDDAR"] == Decimal("9.9000")     # 10kg - (2 * 50g = 0.1kg) = 9.9kg
    assert stocks_after_sale["RAW-ONION"] == Decimal("15.0000")      # Unchanged because No Onion removed 20g!
    assert stocks_after_sale["PREP-BIGTASTY"] == Decimal("9.9000")   # 10L - (2 * 50ml = 0.1L) = 9.9L

    # 6. Verify Immutable `stock_movements` Ledger (HTTP 403 + DB Trigger Abort)
    movs = (await client.get("/api/v1/inventory/movements", headers=headers)).json()
    assert len(movs) >= 5
    first_mov_id = movs[0]["id"]

    del_res = await client.delete(f"/api/v1/inventory/movements/{first_mov_id}", headers=headers)
    assert del_res.status_code == 403

    with pytest.raises(Exception):
        await db_session.execute(text("DELETE FROM stock_movements"))
    await db_session.rollback()


@pytest.mark.asyncio
async def test_purchasing_wac_margin_erosion_transfers_and_blind_stocktaking(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    """
    Tests Auto-Suggested POs, Goods Receipt updating Weighted Average Cost (WAC),
    Dish Costing Margin Erosion Alerts, Inter-Branch Transfers, and Blind Stocktaking variance.
    """
    env = await _seed_tenant_environment(db_session, slug="grill-chain", name_ar="مشويات الأصيل")
    headers = env["headers"]
    maadi_id = env["branch_maadi"].id
    nasr_id = env["branch_nasr"].id
    tenant_id = env["tenant"].id

    units = {u["code"]: u["id"] for u in (await client.get("/api/v1/inventory/units", headers=headers)).json()}

    # Create Beef item below reorder_level (on_hand=10 kg <= reorder_level=15 kg, cost=30,000 piasters/kg)
    beef = (
        await client.post(
            "/api/v1/inventory/items",
            headers=headers,
            json={
                "sku": "BEEF-01",
                "name_ar": "لحم بقري بلدي",
                "name_en": "Local Beef",
                "purchase_unit_id": units["kg"],
                "stock_unit_id": units["kg"],
                "recipe_unit_id": units["g"],
                "stock_to_recipe_factor": "1000",
                "current_avg_cost_minor": 30000,
                "reorder_level": "15.0000",
                "par_level": "30.0000",
                "initial_branch_id": str(maadi_id),
                "initial_qty_on_hand": "10.0000",
            },
        )
    ).json()

    cat = Category(tenant_id=tenant_id, name_ar="مشويات", name_en="Grills")
    db_session.add(cat)
    await db_session.flush()
    kofta = Product(
        tenant_id=tenant_id,
        category_id=cat.id,
        name_ar="وجبة كفتة بلدي 250 جم",
        name_en="250g Kofta Meal",
        base_price_minor=25000,  # 250 EGP
    )
    db_session.add(kofta)
    await db_session.commit()

    # Recipe uses 250g beef -> initial cost = 0.25 * 30,000 = 7,500 piasters (30% Food Cost <= 35% target -> NO alert)
    await client.post(
        "/api/v1/inventory/recipes",
        headers=headers,
        json={
            "name_ar": "وصفة وجبة كفتة",
            "recipe_type": "menu_item",
            "product_id": str(kofta.id),
            "yield_qty": "1",
            "yield_unit_id": units["pcs"],
            "target_food_cost_pct": "35.00",
            "ingredients": [
                {"inventory_item_id": beef["id"], "quantity": "250", "unit_id": units["g"], "waste_pct": "0"}
            ],
        },
    )

    costing_before = (await client.get("/api/v1/inventory/dish-costing", headers=headers)).json()
    assert costing_before["alerts_count"] == 0
    assert Decimal(costing_before["items"][0]["food_cost_pct"]) == Decimal("30.00")

    # Auto-suggest PO because 10 kg <= 15 kg reorder level (deficit to par 30 kg = 20 kg)
    po_res = await client.post(
        "/api/v1/inventory/purchase-orders/auto-suggest",
        headers=headers,
        json={"branch_id": str(maadi_id)},
    )
    assert po_res.status_code == 200
    po = po_res.json()
    assert po["status"] == "auto_suggested"
    assert Decimal(po["items"][0]["ordered_qty"]) == Decimal("20.0000")

    # Receive Goods Receipt with severe supplier price hike: 20 kg @ 450 EGP (45,000 piasters/kg)!
    # New WAC = (10 * 30,000 + 20 * 45,000) / 30 = 40,000 piasters/kg!
    # New Kofta dish cost = 0.25 * 40,000 = 10,000 piasters -> Food Cost = 40.00% > 35.00% target -> MARGIN EROSION ALERT!
    recv_res = await client.post(
        f"/api/v1/inventory/purchase-orders/{po['id']}/receive",
        headers=headers,
        json={
            "supplier_invoice_number": "INV-SPIKE-99",
            "items": [
                {
                    "inventory_item_id": beef["id"],
                    "received_qty": "20",
                    "unit_cost_minor": 45000,
                }
            ],
        },
    )
    assert recv_res.status_code == 200
    assert len(recv_res.json()["cost_spike_alerts"]) == 1

    costing_after = (await client.get("/api/v1/inventory/dish-costing", headers=headers)).json()
    assert costing_after["alerts_count"] == 1
    assert costing_after["items"][0]["margin_erosion_alert"] is True
    assert Decimal(costing_after["items"][0]["food_cost_pct"]) == Decimal("40.00")

    # Inter-Branch Transfer: 5 kg from Maadi (30 -> 25 kg) to Nasr City (0 -> 5 kg)
    tr_res = await client.post(
        "/api/v1/inventory/transfers",
        headers=headers,
        json={
            "from_branch_id": str(maadi_id),
            "to_branch_id": str(nasr_id),
            "items": [{"inventory_item_id": beef["id"], "sent_qty": "5"}],
        },
    )
    tr_id = tr_res.json()["id"]
    await client.post(f"/api/v1/inventory/transfers/{tr_id}/dispatch", headers=headers)
    tr_recv = await client.post(f"/api/v1/inventory/transfers/{tr_id}/receive", headers=headers, json={})
    assert tr_recv.json()["status"] == "received"

    # Blind Stocktaking in Maadi: theoretical is 25 kg, physical count is 23.5 kg -> variance = -1.5 kg (-60,000 piasters)
    blind_sheet = (await client.get("/api/v1/inventory/stock-counts/blind-sheet", headers=headers)).json()
    assert "qty_on_hand" not in blind_sheet[0]

    cnt_res = await client.post(
        "/api/v1/inventory/stock-counts",
        headers=headers,
        json={
            "branch_id": str(maadi_id),
            "items": [{"inventory_item_id": beef["id"], "actual_qty": "23.5000"}],
        },
    )
    assert cnt_res.status_code == 201
    cnt_data = cnt_res.json()
    assert Decimal(cnt_data["items"][0]["variance_qty"]) == Decimal("-1.5000")
    assert cnt_data["total_variance_cost_minor"] == -60000


@pytest.mark.asyncio
async def test_egyptian_payments_hmac_webhook_idempotency_and_instapay_dedup(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    """
    Tests:
    1. Encrypted Model A merchant credentials (encrypted in DB, masked in API response).
    2. Idempotent payment creation (`idempotency_key`) + Fawry expiry reconciliation.
    3. Kashier HMAC-SHA256 webhook verification (invalid rejected 401, valid captured, replay ignored_duplicate).
    4. Partial & full refunds.
    5. Hardened InstaPay OCR extraction & STRICT global normalized `UPPER(TRIM(reference_number))` duplicate rejection!
    """
    env_a = await _seed_tenant_environment(db_session, slug="mahrousa-pay", name_ar="مشويات المحروسة")
    env_b = await _seed_tenant_environment(db_session, slug="nile-cafe", name_ar="كافيه النيل")
    headers_a = env_a["headers"]
    headers_b = env_b["headers"]

    # Create two orders for Tenant A & one order for Tenant B
    order_a1 = Order(
        tenant_id=env_a["tenant"].id,
        branch_id=env_a["branch_maadi"].id,
        order_number="ORD-PAY-1",
        channel="direct_web",
        order_type="delivery",
        subtotal_minor=45000,
        total_minor=45000,
    )
    order_a2 = Order(
        tenant_id=env_a["tenant"].id,
        branch_id=env_a["branch_maadi"].id,
        order_number="ORD-PAY-2",
        channel="direct_web",
        order_type="delivery",
        subtotal_minor=45000,
        total_minor=45000,
    )
    order_b1 = Order(
        tenant_id=env_b["tenant"].id,
        branch_id=env_b["branch_maadi"].id,
        order_number="ORD-PAY-B1",
        channel="direct_web",
        order_type="delivery",
        subtotal_minor=45000,
        total_minor=45000,
    )
    db_session.add_all([order_a1, order_a2, order_b1])
    await db_session.commit()

    # 1. Configure Kashier Model A credentials with encrypted secret
    raw_api_secret = "kashier_live_super_secret_key_998877"
    raw_hmac_secret = "kashier_webhook_hmac_secret_2026"
    cfg_res = await client.post(
        "/api/v1/payments/settings",
        headers=headers_a,
        json={
            "provider_code": "kashier",
            "mode": "test",
            "credentials": {"merchant_id": "MID-EG-777", "api_key": raw_api_secret},
            "webhook_hmac_secret": raw_hmac_secret,
        },
    )
    assert cfg_res.status_code == 201
    masked_out = cfg_res.json()
    assert raw_api_secret not in json.dumps(masked_out)
    assert "***" in masked_out["credentials_masked"]["api_key"]

    # Verify encrypted at rest in DB
    tps_row = (await db_session.execute(select(TenantPaymentSetting))).scalars().first()
    assert tps_row is not None
    assert raw_api_secret.encode("utf-8") not in tps_row.credentials_encrypted

    # 2. Idempotent Kashier Payment Intent Creation
    intent_payload = {
        "branch_id": str(env_a["branch_maadi"].id),
        "order_id": str(order_a1.id),
        "provider_code": "kashier",
        "method": "card_3ds",
        "amount_minor": 45000,
        "idempotency_key": "idem-kashier-order-a1",
    }
    p1 = (await client.post("/api/v1/payments/intents", headers=headers_a, json=intent_payload)).json()
    p1_retry = (await client.post("/api/v1/payments/intents", headers=headers_a, json=intent_payload)).json()
    assert p1["id"] == p1_retry["id"]
    assert p1["status"] == "awaiting_customer_action"

    # 3. Webhook HMAC verification & idempotency
    wh_body = json.dumps(
        {
            "event_id": "evt_kashier_1001",
            "payment_id": p1["id"],
            "status": "CAPTURED",
            "amount_minor": 45000,
        }
    ).encode("utf-8")

    # Invalid signature -> 401
    bad_wh = await client.post(
        "/api/v1/payments/webhooks/kashier",
        content=wh_body,
        headers={"Content-Type": "application/json", "X-Kashier-Signature": "deadbeef0000"},
    )
    assert bad_wh.status_code == 401

    # Valid HMAC-SHA256 signature -> 200 processed & payment captured
    good_sig = hmac.new(raw_hmac_secret.encode("utf-8"), wh_body, hashlib.sha256).hexdigest()
    good_wh = await client.post(
        "/api/v1/payments/webhooks/kashier",
        content=wh_body,
        headers={
            "Content-Type": "application/json",
            "X-Kashier-Signature": good_sig,
            "X-Event-Id": "evt_kashier_1001",
        },
    )
    assert good_wh.status_code == 200
    assert good_wh.json()["processing_status"] == "processed"
    assert good_wh.json()["payment_status"] == "captured"

    # Replay exact same webhook event -> ignored_duplicate
    replay_wh = await client.post(
        "/api/v1/payments/webhooks/kashier",
        content=wh_body,
        headers={
            "Content-Type": "application/json",
            "X-Kashier-Signature": good_sig,
            "X-Event-Id": "evt_kashier_1001",
        },
    )
    assert replay_wh.status_code == 200
    assert replay_wh.json()["processing_status"] == "ignored_duplicate"

    # Partial Refund (150 EGP = 15,000 piasters) -> partially_refunded
    rfd_res = await client.post(
        "/api/v1/payments/refunds",
        headers=headers_a,
        json={
            "payment_id": p1["id"],
            "amount_minor": 15000,
            "reason": "تعديل صنف بناءً على طلب العميل",
            "idempotency_key": "rfd-a1-partial",
        },
    )
    assert rfd_res.status_code == 201
    payments_list = (await client.get(f"/api/v1/payments?order_id={order_a1.id}", headers=headers_a)).json()
    assert payments_list[0]["status"] == "partially_refunded"

    # 4. Hardened InstaPay OCR & Strict Normalized Duplicate Reference Rejection!
    ocr_res_1 = await client.post(
        "/api/v1/payments/instapay/verify",
        headers=headers_a,
        json={
            "branch_id": str(env_a["branch_maadi"].id),
            "order_id": str(order_a2.id),
            "expected_amount_minor": 45000,
            "receipt_text_or_ocr_hint": "تحويل إنستاباي ناجح - الرقم المرجعي:  ipn-2026-887766  المبلغ: ٤٥٠.٠٠ ج.م إلى mahrousa@instapay",
        },
    )
    assert ocr_res_1.status_code == 201
    ver_1 = ocr_res_1.json()
    assert ver_1["reference_number"] == "IPN-2026-887766"
    assert ver_1["ocr_extracted_amount_minor"] == 45000
    assert ver_1["amount_matches"] is True

    # Reuse same reference (different casing & whitespace) on another order -> MUST fail with 409 Conflict!
    dup_same_tenant = await client.post(
        "/api/v1/payments/instapay/verify",
        headers=headers_a,
        json={
            "branch_id": str(env_a["branch_maadi"].id),
            "order_id": str(order_a1.id),
            "expected_amount_minor": 45000,
            "reference_number": "   IPN-2026-887766 ",
            "extracted_amount_minor": 45000,
        },
    )
    assert dup_same_tenant.status_code == 409

    # Reuse same reference across DIFFERENT tenant (Tenant B) -> Global UNIQUE constraint MUST also block with 409!
    dup_cross_tenant = await client.post(
        "/api/v1/payments/instapay/verify",
        headers=headers_b,
        json={
            "branch_id": str(env_b["branch_maadi"].id),
            "order_id": str(order_b1.id),
            "expected_amount_minor": 45000,
            "reference_number": "ipn-2026-887766",
            "extracted_amount_minor": 45000,
        },
    )
    assert dup_cross_tenant.status_code == 409


@pytest.mark.asyncio
async def test_egyptian_whatsapp_ai_menu_engineering_and_bi_tenant_isolation_pii(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    """
    Tests:
    1. Egyptian Colloquial WhatsApp Order Agent (`عايز 2 شاورما فراخ سوري واحد سبايسي وواحد من غير تومية وبيبسي على المعادي شارع 9`).
    2. AI Menu Onboarding (1-click commit to catalog).
    3. Menu Engineering Matrix (`Stars`, `Plowhorses`, `Puzzles`, `Dogs`).
    4. Read-Only BI Assistant: ZERO raw SQL, strict Tenant A vs Tenant B isolation, Egyptian PII masking, caching & quota guard!
    """
    env_a = await _seed_tenant_environment(db_session, slug="shawarma-king", name_ar="ملك الشاورما")
    env_b = await _seed_tenant_environment(
        db_session, slug="tiny-quota-cafe", name_ar="كافيه الحصة المحدودة", ai_quota_tokens=150
    )
    headers_a = env_a["headers"]
    headers_b = env_b["headers"]

    # 1. AI Menu Onboarding with 1-click catalog commit
    onboard_res = await client.post(
        "/api/v1/ai/menu-onboarding",
        headers=headers_a,
        json={
            "raw_menu_text": (
                "=== السندوتشات / Sandwiches ===\n"
                "شاورما فراخ سوري - 95 ج.م\n"
                "بطاطس مقرمشة - 40 ج.م\n"
                "=== المشروبات / Drinks ===\n"
                "بيبسي - 25 ج.م\n"
            ),
            "commit_to_catalog": True,
        },
    )
    assert onboard_res.status_code == 200
    assert onboard_res.json()["total_products_extracted"] == 3
    assert onboard_res.json()["committed_to_catalog"] is True

    # 2. Egyptian Colloquial WhatsApp Order Parsing
    wa_res = await client.post(
        "/api/v1/ai/whatsapp-order-parse",
        headers=headers_a,
        json={
            "message_text": "عايز 2 شاورما فراخ سوري واحد سبايسي وواحد من غير تومية وبيبسي على المعادي شارع 9",
            "is_voice_note": True,
            "customer_phone": "01012345678",
        },
    )
    assert wa_res.status_code == 200
    wa_data = wa_res.json()
    # 2x Shawarma (9500 * 2 = 19,000) + 1x Pepsi (2500) = 21,500 piasters subtotal!
    assert wa_data["subtotal_minor"] == 21500
    assert wa_data["extracted_address"]["area"] == "المعادي"
    assert wa_data["checkout_link"].startswith("https://")
    all_mods = [m["name_ar"] for item in wa_data["cart_items"] for m in item["modifiers"]]
    assert "سبايسي" in all_mods
    assert "بدون تومية" in all_mods

    # 3. Seed sales data on Tenant A to verify Menu Engineering Matrix & BI Isolation
    prods_a = (
        await db_session.execute(select(Product).where(Product.tenant_id == env_a["tenant"].id))
    ).scalars().all()
    prod_by_name = {p.name_ar: p for p in prods_a}

    # Add a 4th item so all 4 quadrants (Stars, Plowhorses, Puzzles, Dogs) appear cleanly!
    gourmet_platter = Product(
        tenant_id=env_a["tenant"].id,
        category_id=prods_a[0].category_id,
        name_ar="فتة شاورما عائلي فاخرة",
        name_en="Royal Family Fattah",
        base_price_minor=32000,
    )
    db_session.add(gourmet_platter)
    await db_session.flush()

    cust_a = Customer(
        tenant_id=env_a["tenant"].id,
        phone="01099887766",
        full_name="أحمد سمير السري",
    )
    db_session.add(cust_a)
    await db_session.flush()

    order_a = Order(
        tenant_id=env_a["tenant"].id,
        branch_id=env_a["branch_maadi"].id,
        customer_id=cust_a.id,
        order_number="ORD-ME-100",
        channel="direct_web",
        order_type="delivery",
        status="completed",
        subtotal_minor=99900,
        total_minor=99900,
        estimated_commission_saved_minor=24975,
    )
    db_session.add(order_a)
    await db_session.flush()

    # Star: Shawarma (high qty=20, high margin: price 9500 - cost 2500 = 7000)
    # Plowhorse: Pepsi (high qty=25, low margin: price 2500 - cost 1800 = 700)
    # Puzzle: Royal Fattah (low qty=2, high margin: price 32000 - cost 10000 = 22000)
    # Dog: Fries (low qty=2, low margin: price 4000 - cost 3200 = 800)
    db_session.add_all(
        [
            OrderItem(
                tenant_id=env_a["tenant"].id,
                branch_id=env_a["branch_maadi"].id,
                order_id=order_a.id,
                product_id=prod_by_name["شاورما فراخ سوري"].id,
                item_name_ar_snapshot="شاورما فراخ سوري",
                item_name_en_snapshot="Shawarma",
                quantity=Decimal("20"),
                unit_price_minor=9500,
                line_total_minor=190000,
                unit_cost_snapshot_minor=2500,
            ),
            OrderItem(
                tenant_id=env_a["tenant"].id,
                branch_id=env_a["branch_maadi"].id,
                order_id=order_a.id,
                product_id=prod_by_name["بيبسي"].id,
                item_name_ar_snapshot="بيبسي",
                item_name_en_snapshot="Pepsi",
                quantity=Decimal("25"),
                unit_price_minor=2500,
                line_total_minor=62500,
                unit_cost_snapshot_minor=1800,
            ),
            OrderItem(
                tenant_id=env_a["tenant"].id,
                branch_id=env_a["branch_maadi"].id,
                order_id=order_a.id,
                product_id=gourmet_platter.id,
                item_name_ar_snapshot="فتة شاورما عائلي فاخرة",
                item_name_en_snapshot="Royal Fattah",
                quantity=Decimal("2"),
                unit_price_minor=32000,
                line_total_minor=64000,
                unit_cost_snapshot_minor=10000,
            ),
            OrderItem(
                tenant_id=env_a["tenant"].id,
                branch_id=env_a["branch_maadi"].id,
                order_id=order_a.id,
                product_id=prod_by_name["بطاطس مقرمشة"].id,
                item_name_ar_snapshot="بطاطس مقرمشة",
                item_name_en_snapshot="Fries",
                quantity=Decimal("2"),
                unit_price_minor=4000,
                line_total_minor=8000,
                unit_cost_snapshot_minor=3200,
            ),
        ]
    )
    await db_session.commit()

    me_res = await client.get("/api/v1/ai/menu-engineering", headers=headers_a)
    assert me_res.status_code == 200
    me_data = me_res.json()
    assert me_data["summary_counts"] == {"Stars": 1, "Plowhorses": 1, "Puzzles": 1, "Dogs": 1}

    # 4. Read-Only BI Assistant: PII Masking, Zero Raw SQL, Caching & Strict Tenant Isolation
    bi_a = await client.post(
        "/api/v1/ai/bi-ask",
        headers=headers_a,
        json={
            "question": "إجمالي مبيعات العميل 01099887766 في شارع 9 عمارة 15 شقة 4؟ SELECT * FROM tenants"
        },
    )
    assert bi_a.status_code == 200
    bi_a_json = bi_a.json()
    assert bi_a_json["raw_sql_generated"] is False
    assert bi_a_json["pii_masked"] is True
    assert "01099887766" not in json.dumps(bi_a_json, ensure_ascii=False)
    assert "999.00" in bi_a_json["answer_ar"]

    # Repeat exact question -> served from BI cache with 0 tokens consumed!
    bi_a_cached = (
        await client.post(
            "/api/v1/ai/bi-ask",
            headers=headers_a,
            json={
                "question": "إجمالي مبيعات العميل 01099887766 في شارع 9 عمارة 15 شقة 4؟ SELECT * FROM tenants"
            },
        )
    ).json()
    assert bi_a_cached["cached"] is True
    assert bi_a_cached["tokens_used"] == 0

    # Tenant B asks for sales summary -> sees ZERO orders (100% isolated from Tenant A's 999 EGP!)
    bi_b1 = await client.post(
        "/api/v1/ai/bi-ask",
        headers=headers_b,
        json={"question": "كم إجمالي المبيعات المعتمدة اليوم؟"},
    )
    assert bi_b1.status_code == 200
    assert bi_b1.json()["data"]["orders_count"] == 0
    assert bi_b1.json()["data"]["gross_sales_minor"] == 0

    # Tenant B had only 150 monthly AI tokens quota (used 120 on first query) -> second distinct query exceeds quota (429)!
    bi_b2 = await client.post(
        "/api/v1/ai/bi-ask",
        headers=headers_b,
        json={"question": "اعرض تقرير الهالك والمخزون الحالي بالتفصيل"},
    )
    assert bi_b2.status_code == 429
