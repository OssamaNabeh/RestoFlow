from __future__ import annotations

from decimal import Decimal
from unittest.mock import AsyncMock, MagicMock
from uuid import uuid4

import pyotp
import pytest
from httpx import AsyncClient
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError, OperationalError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import set_rls_tenant
from app.core.events import event_bus
from app.core.money import calculate_tax_waterfall, format_egp, from_minor, to_minor
from app.modules.platform.models import AuditLog
from seed_demo import seed_demo_restaurant


def _auth_headers(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


@pytest.mark.asyncio
async def test_health_and_saas_plans(client: AsyncClient) -> None:
    health_resp = await client.get("/health")
    assert health_resp.status_code == 200
    body = health_resp.json()
    assert body["status"] == "ok"
    assert body["currency"] == "EGP"
    assert "app.modules.platform.router" in body["mounted_routers"]
    assert "app.modules.catalog.router" in body["mounted_routers"]

    plans_resp = await client.get("/api/v1/subscriptions/plans")
    assert plans_resp.status_code == 200
    plans = plans_resp.json()
    codes = {p["code"] for p in plans}
    assert {"basic", "pro", "enterprise"}.issubset(codes)


@pytest.mark.asyncio
async def test_onboarding_login_pin_and_2fa_totp(client: AsyncClient) -> None:
    onboard_resp = await client.post(
        "/api/v1/auth/onboard",
        json={
            "brand_name_ar": "كبابجي النيل",
            "brand_name_en": "Nile Kababgy",
            "slug": "nile-kababgy",
            "owner_full_name_ar": "طارق المنياوي",
            "owner_email": "tarek@nilekababgy.eg",
            "owner_phone": "01012345678",
            "owner_password": "StrongPassword123!",
            "owner_pos_pin": "7788",
            "branch_name_ar": "فرع الزمالك",
            "branch_name_en": "Zamalek Branch",
            "plan_code": "pro",
        },
    )
    assert onboard_resp.status_code == 201, onboard_resp.text
    data = onboard_resp.json()
    assert data["tenant"]["slug"] == "nile-kababgy"
    assert Decimal(data["branch"]["dine_in_service_charge_pct"]) == Decimal("12.00")
    assert Decimal(data["branch"]["default_vat_rate_pct"]) == Decimal("14.00")
    assert data["plan_code"] == "pro"
    token = data["access_token"]

    # Verify default stations and multi-channel price lists were provisioned atomically
    stations_resp = await client.get(
        "/api/v1/catalog/stations", headers=_auth_headers(token)
    )
    assert stations_resp.status_code == 200
    assert len(stations_resp.json()) == 4

    pl_resp = await client.get(
        "/api/v1/catalog/price-lists", headers=_auth_headers(token)
    )
    assert pl_resp.status_code == 200
    channels = {pl["channel"] for pl in pl_resp.json()}
    assert {"dine_in", "direct_web", "talabat", "elmenus"}.issubset(channels)

    # Password login & token refresh
    login_resp = await client.post(
        "/api/v1/auth/login",
        json={
            "email": "tarek@nilekababgy.eg",
            "password": "StrongPassword123!",
        },
    )
    assert login_resp.status_code == 200
    refresh_resp = await client.post(
        "/api/v1/auth/refresh",
        json={"refresh_token": login_resp.json()["refresh_token"]},
    )
    assert refresh_resp.status_code == 200
    assert "access_token" in refresh_resp.json()

    # Fast Cashier PIN login (create cashier staff with PIN 5566, then login via PIN)
    staff_resp = await client.post(
        "/api/v1/staff",
        headers=_auth_headers(token),
        json={
            "full_name_ar": "منى الكاشير",
            "phone": "01098765432",
            "email": "mona@nilekababgy.eg",
            "pos_pin": "5566",
            "role_code": "cashier",
        },
    )
    assert staff_resp.status_code == 201
    pin_resp = await client.post(
        "/api/v1/auth/pin-login",
        json={"tenant_slug": "nile-kababgy", "pin": "5566"},
    )
    assert pin_resp.status_code == 200
    assert pin_resp.json()["role"] == "cashier"
    assert pin_resp.json()["user"]["full_name_ar"] == "منى الكاشير"

    # Invalid PIN must fail with 401
    bad_pin = await client.post(
        "/api/v1/auth/pin-login",
        json={"tenant_slug": "nile-kababgy", "pin": "9999"},
    )
    assert bad_pin.status_code == 401

    # 2FA TOTP setup & verification
    totp_setup = await client.post(
        "/api/v1/auth/2fa/setup", headers=_auth_headers(token)
    )
    assert totp_setup.status_code == 200
    secret = totp_setup.json()["secret"]
    valid_otp = pyotp.TOTP(secret).now()

    totp_verify = await client.post(
        "/api/v1/auth/2fa/verify",
        headers=_auth_headers(token),
        json={"code": valid_otp},
    )
    assert totp_verify.status_code == 200
    assert totp_verify.json()["totp_enabled"] is True

    # Login without TOTP must now be rejected; with TOTP must succeed
    no_otp_login = await client.post(
        "/api/v1/auth/login",
        json={"email": "tarek@nilekababgy.eg", "password": "StrongPassword123!"},
    )
    assert no_otp_login.status_code == 401

    with_otp_login = await client.post(
        "/api/v1/auth/login",
        json={
            "email": "tarek@nilekababgy.eg",
            "password": "StrongPassword123!",
            "totp_code": pyotp.TOTP(secret).now(),
        },
    )
    assert with_otp_login.status_code == 200


@pytest.mark.asyncio
async def test_strict_multi_tenant_isolation_and_rls_hook(client: AsyncClient) -> None:
    # Onboard Tenant A
    resp_a = await client.post(
        "/api/v1/auth/onboard",
        json={
            "brand_name_ar": "مطعم ألفا",
            "brand_name_en": "Alpha Grill",
            "slug": "alpha-grill",
            "owner_full_name_ar": "مالك ألفا",
            "owner_email": "owner@alpha.eg",
            "owner_phone": "01110000001",
            "owner_password": "PasswordAlpha1!",
        },
    )
    # Onboard Tenant B
    resp_b = await client.post(
        "/api/v1/auth/onboard",
        json={
            "brand_name_ar": "كشري بيتا",
            "brand_name_en": "Beta Koshary",
            "slug": "beta-koshary",
            "owner_full_name_ar": "مالك بيتا",
            "owner_email": "owner@beta.eg",
            "owner_phone": "01220000002",
            "owner_password": "PasswordBeta1!",
        },
    )
    assert resp_a.status_code == 201 and resp_b.status_code == 201
    token_a = resp_a.json()["access_token"]
    token_b = resp_b.json()["access_token"]
    tenant_b_id = resp_b.json()["tenant"]["id"]
    branch_b_id = resp_b.json()["branch"]["id"]

    # Tenant B creates a private category & secret dish
    cat_b_resp = await client.post(
        "/api/v1/catalog/categories",
        headers=_auth_headers(token_b),
        json={"name_ar": "طواجن الكشري السرية", "name_en": "Secret Koshary"},
    )
    cat_b_id = cat_b_resp.json()["id"]

    prod_b_resp = await client.post(
        "/api/v1/catalog/products",
        headers=_auth_headers(token_b),
        json={
            "category_id": cat_b_id,
            "name_ar": "علبة كشري ملوكي",
            "name_en": "Royal Koshary Box",
            "base_price_minor": 6500,
        },
    )
    prod_b_id = prod_b_resp.json()["id"]

    # Tenant A attempts cross-tenant reads & mutations against Tenant B resources -> ALL MUST FAIL (404)
    assert (
        await client.get(
            f"/api/v1/tenants/{tenant_b_id}", headers=_auth_headers(token_a)
        )
    ).status_code == 404

    assert (
        await client.get(
            f"/api/v1/branches/{branch_b_id}", headers=_auth_headers(token_a)
        )
    ).status_code == 404

    assert (
        await client.patch(
            f"/api/v1/branches/{branch_b_id}",
            headers=_auth_headers(token_a),
            json={"name_ar": "اختراق فرع"},
        )
    ).status_code == 404

    assert (
        await client.get(
            f"/api/v1/catalog/products/{prod_b_id}", headers=_auth_headers(token_a)
        )
    ).status_code == 404

    assert (
        await client.patch(
            f"/api/v1/catalog/products/{prod_b_id}",
            headers=_auth_headers(token_a),
            json={"base_price_minor": 100},
        )
    ).status_code == 404

    assert (
        await client.patch(
            f"/api/v1/catalog/products/{prod_b_id}/availability",
            headers=_auth_headers(token_a),
            json={"is_available": False},
        )
    ).status_code == 404

    assert (
        await client.delete(
            f"/api/v1/catalog/products/{prod_b_id}", headers=_auth_headers(token_a)
        )
    ).status_code == 404

    # Tenant A listing products/categories/audit-logs must NEVER contain Tenant B records
    a_products = (
        await client.get("/api/v1/catalog/products", headers=_auth_headers(token_a))
    ).json()
    assert all(p["id"] != prod_b_id for p in a_products)

    a_audits = (
        await client.get("/api/v1/audit-logs", headers=_auth_headers(token_a))
    ).json()
    assert all(log["tenant_id"] != tenant_b_id for log in a_audits)

    # Verify PostgreSQL RLS GUC injection executes `SET LOCAL app.current_tenant_id = '<uuid>'`
    mock_pg_session = MagicMock()
    mock_pg_session.info = {}
    mock_pg_session.bind = MagicMock()
    mock_pg_session.bind.dialect.name = "postgresql"
    mock_pg_session.execute = AsyncMock()

    sample_tid = uuid4()
    await set_rls_tenant(mock_pg_session, sample_tid)
    assert mock_pg_session.info["current_tenant_id"] == sample_tid
    mock_pg_session.execute.assert_awaited_once()
    executed_sql = str(mock_pg_session.execute.await_args.args[0])
    assert f"SET LOCAL app.current_tenant_id = '{sample_tid}'" in executed_sql


def test_egyptian_tax_and_service_waterfall_math() -> None:
    assert to_minor("145.50") == 14550
    assert from_minor(14550) == Decimal("145.50")
    assert "145.50" in format_egp(14550, "ar")

    # 1. Dine-in Tax-Exclusive: 1,000.00 EGP (100,000 piasters)
    #    12% service = 12,000 piasters -> taxable base = 112,000 -> 14% VAT = 15,680 -> total = 127,680 piasters
    res_excl = calculate_tax_waterfall(
        subtotal_minor=100000,
        discount_minor=0,
        order_type="dine_in",
        service_charge_pct=Decimal("12.00"),
        vat_pct=Decimal("14.00"),
        tax_inclusive=False,
    )
    assert res_excl["service_charge_minor"] == 12000
    assert res_excl["vat_minor"] == 15680
    assert res_excl["total_minor"] == 127680
    assert (
        res_excl["net_ex_tax_minor"]
        + res_excl["service_charge_minor"]
        + res_excl["vat_minor"]
        == res_excl["total_minor"]
    )

    # 2. Takeaway / Delivery Tax-Inclusive: 114.00 EGP (11,400 piasters) + 25.00 EGP delivery fee
    #    No dine-in service charge; extracted base = 10,000, VAT = 1,400, customer pays 11,400 + 2,500 = 13,900
    res_incl_deliv = calculate_tax_waterfall(
        subtotal_minor=11400,
        discount_minor=0,
        order_type="delivery",
        service_charge_pct=Decimal("12.00"),
        vat_pct=Decimal("14.00"),
        tax_inclusive=True,
        delivery_fee_minor=2500,
    )
    assert res_incl_deliv["service_charge_minor"] == 0
    assert res_incl_deliv["net_ex_tax_minor"] == 10000
    assert res_incl_deliv["vat_minor"] == 1400
    assert res_incl_deliv["total_minor"] == 13900

    # 3. Dine-in Tax-Inclusive: 114.00 EGP item (100.00 EGP ex-VAT) -> +12% service (1,200) + 14% VAT on service (168)
    #    Total VAT = 1,568, Total = 12,768 piasters (zero drift vs tax-exclusive!)
    res_incl_dine = calculate_tax_waterfall(
        subtotal_minor=11400,
        order_type="dine_in",
        service_charge_pct=Decimal("12.00"),
        vat_pct=Decimal("14.00"),
        tax_inclusive=True,
    )
    assert res_incl_dine["service_charge_minor"] == 1200
    assert res_incl_dine["vat_minor"] == 1568
    assert res_incl_dine["total_minor"] == 12768

    # 4. Half-Up odd-piaster stress test: zero drift guarantee
    odd = calculate_tax_waterfall(
        subtotal_minor=19999,
        discount_minor=1333,
        order_type="dine_in",
        tax_inclusive=False,
        tip_minor=500,
    )
    assert (
        odd["net_ex_tax_minor"]
        + odd["service_charge_minor"]
        + odd["vat_minor"]
        + odd["tip_minor"]
        == odd["total_minor"]
    )


@pytest.mark.asyncio
async def test_catalog_multi_channel_pricing_and_availability(client: AsyncClient) -> None:
    onboard = await client.post(
        "/api/v1/auth/onboard",
        json={
            "brand_name_ar": "شاورما التحرير",
            "brand_name_en": "Tahrir Shawarma",
            "slug": "tahrir-shawarma",
            "owner_full_name_ar": "كريم عادل",
            "owner_email": "karim@tahrir.eg",
            "owner_phone": "01055556666",
            "owner_password": "SecretPassword9!",
        },
    )
    token = onboard.json()["access_token"]

    cat = (
        await client.post(
            "/api/v1/catalog/categories",
            headers=_auth_headers(token),
            json={
                "name_ar": "شاورما اللحم",
                "name_en": "Beef Shawarma",
                "daypart_schedule": {
                    "enabled": True,
                    "windows": [{"days": [0, 1, 2, 3, 4, 5, 6], "start": "11:00", "end": "02:00"}],
                },
            },
        )
    ).json()

    mg = (
        await client.post(
            "/api/v1/catalog/modifier-groups",
            headers=_auth_headers(token),
            json={
                "name_ar": "الإضافات",
                "name_en": "Add-ons",
                "min_select": 0,
                "max_select": 3,
                "modifiers": [
                    {"name_ar": "جبنة إضافية", "name_en": "Extra Cheese", "price_minor": 2000},
                    {"name_ar": "بدون بصل", "name_en": "No Onion", "price_minor": 0},
                ],
            },
        )
    ).json()

    prod = (
        await client.post(
            "/api/v1/catalog/products",
            headers=_auth_headers(token),
            json={
                "category_id": cat["id"],
                "sku": "BEEF-SHW-01",
                "name_ar": "وجبة شاورما لحم عربي",
                "name_en": "Arabic Beef Shawarma Box",
                "base_price_minor": 16000,  # 160.00 EGP
                "calories": 720,
                "allergens": ["سمسم", "جلوتين"],
                "modifier_group_ids": [mg["id"]],
                "variants": [
                    {
                        "name_ar": "عادي",
                        "name_en": "Regular",
                        "price_minor": 16000,
                        "is_default": True,
                    },
                    {
                        "name_ar": "جامبو",
                        "name_en": "Jumbo",
                        "price_minor": 22000,
                    },
                ],
            },
        )
    ).json()
    product_id = prod["id"]

    # Direct Web uses 0% markup -> 16,000 piasters, tax_inclusive=True
    direct_price = (
        await client.get(
            f"/api/v1/catalog/resolve-price?channel=direct_web&product_id={product_id}",
            headers=_auth_headers(token),
        )
    ).json()
    assert direct_price["price_minor"] == 16000
    assert direct_price["tax_inclusive"] is True

    # Dine-in uses tax_inclusive=False
    dine_price = (
        await client.get(
            f"/api/v1/catalog/resolve-price?channel=dine_in&product_id={product_id}",
            headers=_auth_headers(token),
        )
    ).json()
    assert dine_price["price_minor"] == 16000
    assert dine_price["tax_inclusive"] is False

    # Talabat default +25% markup -> 16,000 * 1.25 = 20,000 piasters
    talabat_markup_price = (
        await client.get(
            f"/api/v1/catalog/resolve-price?channel=talabat&product_id={product_id}",
            headers=_auth_headers(token),
        )
    ).json()
    assert talabat_markup_price["price_minor"] == 20000
    assert talabat_markup_price["source"] == "price_list_markup"

    # Override Talabat item price explicitly to 20,500 piasters (205.00 EGP)
    pl_list = (
        await client.get("/api/v1/catalog/price-lists", headers=_auth_headers(token))
    ).json()
    talabat_pl_id = next(p["id"] for p in pl_list if p["channel"] == "talabat")

    upsert_resp = await client.put(
        f"/api/v1/catalog/price-lists/{talabat_pl_id}/items",
        headers=_auth_headers(token),
        json=[{"product_id": product_id, "price_minor": 20500}],
    )
    assert upsert_resp.status_code == 200

    talabat_override_price = (
        await client.get(
            f"/api/v1/catalog/resolve-price?channel=talabat&product_id={product_id}",
            headers=_auth_headers(token),
        )
    ).json()
    assert talabat_override_price["price_minor"] == 20500
    assert talabat_override_price["source"] == "price_list_override"

    # Public menu shows available product, then hides it immediately when toggled 86 Out-of-Stock
    pub_menu_1 = (
        await client.get("/api/v1/public/tahrir-shawarma/menu")
    ).json()
    assert len(pub_menu_1["categories"][0]["products"]) == 1

    await client.patch(
        f"/api/v1/catalog/products/{product_id}/availability",
        headers=_auth_headers(token),
        json={"is_available": False},
    )
    pub_menu_2 = (
        await client.get("/api/v1/public/tahrir-shawarma/menu")
    ).json()
    assert len(pub_menu_2["categories"][0]["products"]) == 0


@pytest.mark.asyncio
async def test_shifts_blind_z_report_and_immutable_audit_logs(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    onboard = await client.post(
        "/api/v1/auth/onboard",
        json={
            "brand_name_ar": "قهوة الفيشاوي",
            "brand_name_en": "Fishawy Cafe",
            "slug": "fishawy-cafe",
            "owner_full_name_ar": "حسن الفيشاوي",
            "owner_email": "hassan@fishawy.eg",
            "owner_phone": "01077778888",
            "owner_password": "CafePassword1!",
        },
    )
    token = onboard.json()["access_token"]

    # 1. Open Cashier Shift with 1,000.00 EGP (100,000 piasters) opening float
    open_resp = await client.post(
        "/api/v1/shifts/open",
        headers=_auth_headers(token),
        json={"opening_cash_minor": 100000, "terminal_code": "POS-CAFE-1"},
    )
    assert open_resp.status_code == 201
    shift_id = open_resp.json()["shift_id"]

    # 2. Record Cash Sales (+85,000), Paid In (+20,000), Paid Out (-15,000) -> Expected = 190,000 piasters
    await client.post(
        f"/api/v1/shifts/{shift_id}/cash-movement",
        headers=_auth_headers(token),
        json={"movement_type": "cash_sale", "amount_minor": 85000},
    )
    await client.post(
        f"/api/v1/shifts/{shift_id}/cash-movement",
        headers=_auth_headers(token),
        json={"movement_type": "paid_in", "amount_minor": 20000, "reason": "فكة للدرج"},
    )
    mov_resp = await client.post(
        f"/api/v1/shifts/{shift_id}/cash-movement",
        headers=_auth_headers(token),
        json={"movement_type": "paid_out", "amount_minor": 15000, "reason": "شراء ثلج"},
    )
    assert mov_resp.json()["expected_cash_minor"] == 190000

    # 3. Blind Close Shift with 1,885.00 EGP (188,500 piasters) -> -1,500 piasters (-15 EGP) shortage variance
    close_resp = await client.post(
        f"/api/v1/shifts/{shift_id}/close",
        headers=_auth_headers(token),
        json={"actual_cash_minor": 188500, "notes": "جرد نهاية الوردية المسائية"},
    )
    assert close_resp.status_code == 200
    z_rep = close_resp.json()
    assert z_rep["expected_cash_minor"] == 190000
    assert z_rep["actual_cash_minor"] == 188500
    assert z_rep["variance_minor"] == -1500
    assert z_rep["z_report_number"].startswith("Z-")

    fetched_z = await client.get(
        f"/api/v1/shifts/{shift_id}/z-report", headers=_auth_headers(token)
    )
    assert fetched_z.status_code == 200
    assert fetched_z.json()["z_report_number"] == z_rep["z_report_number"]

    # 4. Audit Logs Immutability Verification (HTTP + ORM + DB Trigger)
    logs_resp = await client.get("/api/v1/audit-logs", headers=_auth_headers(token))
    assert logs_resp.status_code == 200
    logs = logs_resp.json()
    assert len(logs) >= 4
    first_log_id = logs[0]["id"]

    # HTTP PATCH / DELETE must return 403 Forbidden
    assert (
        await client.patch(
            f"/api/v1/audit-logs/{first_log_id}",
            headers=_auth_headers(token),
            json={"action": "tampered"},
        )
    ).status_code == 403
    assert (
        await client.delete(
            f"/api/v1/audit-logs/{first_log_id}", headers=_auth_headers(token)
        )
    ).status_code == 403

    # Direct raw SQL UPDATE / DELETE must also be blocked by database immutability trigger!
    with pytest.raises((IntegrityError, OperationalError)):
        await db_session.execute(
            text("DELETE FROM audit_logs WHERE id = :lid"),
            {"lid": first_log_id.replace("-", "")},
        )
    await db_session.rollback()

    with pytest.raises((IntegrityError, OperationalError)):
        await db_session.execute(text("UPDATE audit_logs SET action = 'tampered'"))
    await db_session.rollback()


@pytest.mark.asyncio
async def test_demo_seeder_encryption_and_event_bus(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    # 1. AES-256-GCM credential encryption round-trip
    cipher = settings.encrypt_secret("paymob-live-hmac-secret-998877")
    assert b"paymob-live-hmac-secret-998877" not in cipher
    assert settings.decrypt_secret(cipher) == "paymob-live-hmac-secret-998877"

    # 2. Hybrid EventBus publish/subscribe round-trip
    async with event_bus.subscribe("kds:test-branch") as stream:
        delivered = await event_bus.publish(
            "kds:test-branch", {"event": "ticket.new", "order_number": "ORD-101"}
        )
        assert delivered == 1
        msg = await stream.get()
        assert msg["order_number"] == "ORD-101"

    # 3. Demo Seeder (`مشويات ومطبخ المحروسة — demo-grill`) + Idempotency
    seed_1 = await seed_demo_restaurant(db_session)
    assert seed_1["seeded"] is True
    assert seed_1["slug"] == "demo-grill"
    assert len(seed_1["branches"]) == 2

    seed_2 = await seed_demo_restaurant(db_session)
    assert seed_2["seeded"] is False

    # Verify public storefront & Talabat +25% channel menu on seeded demo restaurant
    direct_menu = (await client.get("/api/v1/public/demo-grill/menu?channel=direct_web")).json()
    assert direct_menu["tenant"]["name_ar"] == "مشويات ومطبخ المحروسة"
    assert len(direct_menu["branches"]) == 2

    talabat_menu = (await client.get("/api/v1/public/demo-grill/menu?channel=talabat")).json()
    # Chicken Shawarma has explicit 12,000 override on Talabat vs 9,500 on Direct Web
    direct_shawarma = next(
        p
        for c in direct_menu["categories"]
        for p in c["products"]
        if p["sku"] == "SHW-CHK"
    )
    talabat_shawarma = next(
        p
        for c in talabat_menu["categories"]
        for p in c["products"]
        if p["sku"] == "SHW-CHK"
    )
    assert direct_shawarma["price_minor"] == 9500
    assert talabat_shawarma["price_minor"] == 12000

    # Verify X-Demo-Mode header context resolution & overview endpoint
    overview = await client.get(
        "/api/v1/analytics/overview", headers={"X-Demo-Mode": "true"}
    )
    assert overview.status_code == 200
    assert overview.json()["active_branches_count"] == 2
    assert overview.json()["open_shifts_count"] == 1
