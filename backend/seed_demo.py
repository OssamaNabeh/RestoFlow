from __future__ import annotations

import asyncio
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import log_audit_event
from app.core.database import AsyncSessionLocal, Base, engine, set_rls_tenant
from app.core.security import hash_password, hash_pin
from app.models_registry import import_all_models
from app.modules.catalog.models import (
    Category,
    ComboItem,
    KitchenStation,
    Modifier,
    ModifierGroup,
    PriceList,
    PriceListItem,
    Product,
    ProductModifierGroup,
    ProductVariant,
)
from app.modules.platform.models import (
    Branch,
    CashDrawerSession,
    Role,
    Shift,
    Tenant,
    TenantSubscription,
    User,
    UserBranchRole,
)
from app.modules.platform.service import SYSTEM_ROLES, ensure_platform_catalog


async def seed_demo_restaurant(db: AsyncSession) -> dict[str, Any]:
    """
    Idempotently seeds the flagship Egyptian demo restaurant:
    `مشويات ومطبخ المحروسة (El-Mahrousa Grill & Kitchen — slug: demo-grill)`
    with 2 branches (المعادي & مدينة نصر), stations, categories, مشويات/شاورما/طواجن/مشروبات
    products, variants, modifier groups, family combo, channel price lists (`Direct Web` vs `+25% Talabat`),
    staff roles/PINs, and an active cashier shift + cash drawer session.
    """
    plans_map = await ensure_platform_catalog(db)

    existing_tenant = (
        await db.execute(select(Tenant).where(Tenant.slug == "demo-grill"))
    ).scalar_one_or_none()
    if existing_tenant is not None:
        return {
            "seeded": False,
            "tenant_id": str(existing_tenant.id),
            "slug": existing_tenant.slug,
            "name_ar": existing_tenant.name_ar,
        }

    now = datetime.now(timezone.utc)
    pro_plan = plans_map["pro"]

    tenant = Tenant(
        slug="demo-grill",
        name_ar="مشويات ومطبخ المحروسة",
        name_en="El-Mahrousa Grill & Kitchen",
        legal_company_name="شركة المحروسة للأغذية والمشويات ش.م.م",
        tax_registration_number="412-889-301",
        commercial_register_number="CR-99412",
        status="active",
        default_locale="ar",
        timezone="Africa/Cairo",
        currency="EGP",
        branding_theme={
            "primaryColor": "#059669",
            "accentColor": "#d97706",
            "heroTaglineAr": "أصل المشويات المصرية على الفحم — اطلب مباشر ووفّر ٢٠٪!",
        },
    )
    db.add(tenant)
    await db.flush()

    await set_rls_tenant(db, tenant.id)

    subscription = TenantSubscription(
        tenant_id=tenant.id,
        plan_id=pro_plan.id,
        status="active",
        billing_cycle="monthly",
        price_snapshot_minor=pro_plan.monthly_price_minor,
        currency="EGP",
        trial_ends_at=now + timedelta(days=14),
        current_period_start=now,
        current_period_end=now + timedelta(days=30),
    )
    db.add(subscription)

    # 1. Two Egyptian Branches: المعادي (Main) & مدينة نصر
    branch_maadi = Branch(
        tenant_id=tenant.id,
        code="MAADI",
        name_ar="فرع المعادي — شارع ٩",
        name_en="Maadi Branch - Street 9",
        phone="01001112223",
        whatsapp_number="201001112223",
        city="Cairo",
        area="المعادي",
        address_ar="٧٤ شارع ٩، أمام محطة مترو المعادي، القاهرة",
        address_en="74 Street 9, Maadi, Cairo",
        latitude=Decimal("29.9599000"),
        longitude=Decimal("31.2580000"),
        qr_geofence_radius_meters=200,
        vat_enabled=True,
        dine_in_service_charge_pct=Decimal("12.00"),
        default_vat_rate_pct=Decimal("14.00"),
        vat_applies_to_service_charge=True,
        prices_tax_inclusive=True,
        eta_branch_code="ETA-MAADI-01",
        is_main_branch=True,
        accepts_online_orders=True,
    )
    branch_nasr = Branch(
        tenant_id=tenant.id,
        code="NASR-CITY",
        name_ar="فرع مدينة نصر — عباس العقاد",
        name_en="Nasr City Branch - Abbas El-Akkad",
        phone="01001112224",
        whatsapp_number="201001112224",
        city="Cairo",
        area="مدينة نصر",
        address_ar="٣٢ شارع عباس العقاد، مدينة نصر، القاهرة",
        address_en="32 Abbas El-Akkad St., Nasr City, Cairo",
        latitude=Decimal("30.0626000"),
        longitude=Decimal("31.3372000"),
        qr_geofence_radius_meters=200,
        vat_enabled=True,
        dine_in_service_charge_pct=Decimal("12.00"),
        default_vat_rate_pct=Decimal("14.00"),
        vat_applies_to_service_charge=True,
        prices_tax_inclusive=True,
        eta_branch_code="ETA-NASR-02",
        is_main_branch=False,
        accepts_online_orders=True,
    )
    db.add_all([branch_maadi, branch_nasr])
    await db.flush()

    # 2. Roles & Staff (Owner, Branch Manager, Cashier, Delivery Captain)
    roles_by_code: dict[str, Role] = {}
    for r_code, r_ar, r_en in SYSTEM_ROLES:
        role_obj = Role(
            tenant_id=tenant.id,
            code=r_code,
            name_ar=r_ar,
            name_en=r_en,
            is_system_role=True,
        )
        db.add(role_obj)
        roles_by_code[r_code] = role_obj
    await db.flush()

    default_pw = hash_password("DemoPassword123!")
    owner_user = User(
        tenant_id=tenant.id,
        email="owner@demo-grill.eg",
        phone="01000000001",
        full_name_ar="الحاج محمود المحروسة",
        full_name_en="Mahmoud El-Mahrousa",
        password_hash=default_pw,
        pos_pin_hash=hash_pin("1111"),
        is_tenant_owner=True,
        status="active",
    )
    manager_user = User(
        tenant_id=tenant.id,
        email="manager@demo-grill.eg",
        phone="01000000002",
        full_name_ar="أحمد طارق (مدير المعادي)",
        full_name_en="Ahmed Tarek",
        password_hash=default_pw,
        pos_pin_hash=hash_pin("2222"),
        status="active",
    )
    cashier_user = User(
        tenant_id=tenant.id,
        email="cashier@demo-grill.eg",
        phone="01000000003",
        full_name_ar="سارة حسن (كاشير)",
        full_name_en="Sara Hassan",
        password_hash=default_pw,
        pos_pin_hash=hash_pin("1234"),
        status="active",
    )
    driver_user = User(
        tenant_id=tenant.id,
        email="driver@demo-grill.eg",
        phone="01000000004",
        full_name_ar="كابتن كريم سمير",
        full_name_en="Captain Karim Samir",
        password_hash=default_pw,
        pos_pin_hash=hash_pin("4444"),
        is_driver=True,
        vehicle_info="موتوسيكل باجاج بوكسر - ق هـ ر ٤٥٢١",
        status="active",
    )
    db.add_all([owner_user, manager_user, cashier_user, driver_user])
    await db.flush()

    db.add_all(
        [
            UserBranchRole(
                tenant_id=tenant.id,
                user_id=owner_user.id,
                branch_id=branch_maadi.id,
                role_id=roles_by_code["owner"].id,
            ),
            UserBranchRole(
                tenant_id=tenant.id,
                user_id=manager_user.id,
                branch_id=branch_maadi.id,
                role_id=roles_by_code["branch_manager"].id,
            ),
            UserBranchRole(
                tenant_id=tenant.id,
                user_id=cashier_user.id,
                branch_id=branch_maadi.id,
                role_id=roles_by_code["cashier"].id,
            ),
            UserBranchRole(
                tenant_id=tenant.id,
                user_id=driver_user.id,
                branch_id=branch_maadi.id,
                role_id=roles_by_code["driver"].id,
            ),
        ]
    )

    # 3. Kitchen Stations (LAN Bridge 9100 + WebUSB)
    st_grill = KitchenStation(
        tenant_id=tenant.id,
        branch_id=branch_maadi.id,
        code="grill",
        name_ar="محطة الفحم والمشويات",
        name_en="Charcoal Grill Station",
        printer_connection_type="lan_bridge",
        printer_ip="192.168.1.201",
        printer_port=9100,
        paper_width_mm=80,
        sla_warning_seconds=480,
        sla_critical_seconds=900,
    )
    st_shawarma = KitchenStation(
        tenant_id=tenant.id,
        branch_id=branch_maadi.id,
        code="shawarma",
        name_ar="محطة الشاورما والطواجن",
        name_en="Shawarma & Tagines Station",
        printer_connection_type="lan_bridge",
        printer_ip="192.168.1.202",
        printer_port=9100,
        paper_width_mm=80,
        sla_warning_seconds=360,
        sla_critical_seconds=720,
    )
    st_cold = KitchenStation(
        tenant_id=tenant.id,
        branch_id=branch_maadi.id,
        code="cold",
        name_ar="محطة المقبلات والسلطات",
        name_en="Appetizers & Salads",
        printer_connection_type="lan_bridge",
        printer_ip="192.168.1.203",
        printer_port=9100,
        paper_width_mm=80,
        sla_warning_seconds=240,
        sla_critical_seconds=480,
    )
    st_drinks = KitchenStation(
        tenant_id=tenant.id,
        branch_id=branch_maadi.id,
        code="drinks",
        name_ar="بار المشروبات والحلويات",
        name_en="Drinks & Desserts Bar",
        printer_connection_type="webusb",
        printer_ip=None,
        printer_port=9100,
        paper_width_mm=58,
        sla_warning_seconds=180,
        sla_critical_seconds=360,
    )
    db.add_all([st_grill, st_shawarma, st_cold, st_drinks])
    await db.flush()

    # 4. Bilingual Categories
    cat_grills = Category(
        tenant_id=tenant.id,
        name_ar="المشويات على الفحم",
        name_en="Charcoal Grills",
        description_ar="كباب وكفتة وشيش طاووق بلدي طازج على فحم الفواكه",
        sort_order=1,
    )
    cat_shawarma = Category(
        tenant_id=tenant.id,
        name_ar="الشاورما والساندوتشات",
        name_en="Shawarma & Sandwiches",
        description_ar="شاورما سوري ومصري بتتبيلة المحروسة السرية",
        sort_order=2,
    )
    cat_tagines = Category(
        tenant_id=tenant.id,
        name_ar="الطواجن المصرية الأصيلة",
        name_en="Authentic Egyptian Tagines",
        description_ar="طواجن فخار بالفرن البلدي",
        sort_order=3,
    )
    cat_sides = Category(
        tenant_id=tenant.id,
        name_ar="المقبلات والسلطات",
        name_en="Mezze & Salads",
        sort_order=4,
    )
    cat_drinks = Category(
        tenant_id=tenant.id,
        name_ar="المشروبات والحلويات",
        name_en="Drinks & Desserts",
        sort_order=5,
    )
    cat_combos = Category(
        tenant_id=tenant.id,
        name_ar="وجبات الكومبو واللمّة",
        name_en="Family & Saver Combos",
        sort_order=6,
    )
    db.add_all([cat_grills, cat_shawarma, cat_tagines, cat_sides, cat_drinks, cat_combos])
    await db.flush()

    # 5. Modifier Groups & Modifiers
    mg_bread = ModifierGroup(
        tenant_id=tenant.id,
        name_ar="اختيار الخبز",
        name_en="Bread Choice",
        min_select=1,
        max_select=1,
        is_required=True,
    )
    mg_extras = ModifierGroup(
        tenant_id=tenant.id,
        name_ar="إضافات وتعديلات المحروسة",
        name_en="Extras & Customizations",
        min_select=0,
        max_select=4,
        is_required=False,
    )
    db.add_all([mg_bread, mg_extras])
    await db.flush()

    mod_baladi = Modifier(
        tenant_id=tenant.id,
        modifier_group_id=mg_bread.id,
        name_ar="عيش بلدي ساخن",
        name_en="Hot Baladi Bread",
        price_minor=0,
        is_default=True,
        sort_order=1,
    )
    mod_saj = Modifier(
        tenant_id=tenant.id,
        modifier_group_id=mg_bread.id,
        name_ar="عيش سوري صاج",
        name_en="Syrian Saj Bread",
        price_minor=1000,  # +10.00 EGP
        sort_order=2,
    )
    mod_cheddar = Modifier(
        tenant_id=tenant.id,
        modifier_group_id=mg_extras.id,
        name_ar="جبنة شيدر ذائبة إضافية",
        name_en="Extra Melted Cheddar",
        price_minor=2500,  # +25.00 EGP
        sort_order=1,
    )
    mod_toum = Modifier(
        tenant_id=tenant.id,
        modifier_group_id=mg_extras.id,
        name_ar="ثومية إضافية",
        name_en="Extra Garlic Toum",
        price_minor=1500,  # +15.00 EGP
        sort_order=2,
    )
    mod_spicy = Modifier(
        tenant_id=tenant.id,
        modifier_group_id=mg_extras.id,
        name_ar="سبايسي حار",
        name_en="Spicy Chili",
        price_minor=0,
        sort_order=3,
    )
    mod_no_onion = Modifier(
        tenant_id=tenant.id,
        modifier_group_id=mg_extras.id,
        name_ar="بدون بصل",
        name_en="No Onion",
        price_minor=0,
        sort_order=4,
    )
    db.add_all([mod_baladi, mod_saj, mod_cheddar, mod_toum, mod_spicy, mod_no_onion])
    await db.flush()

    # 6. Products & Variants (in Integer Piasters)
    prod_mixed_grill = Product(
        tenant_id=tenant.id,
        category_id=cat_grills.id,
        station_id=st_grill.id,
        sku="GRL-MIX",
        name_ar="مشكل مشويات المحروسة على الفحم",
        name_en="El-Mahrousa Mixed Charcoal Grill",
        description_ar="تشكيلة كباب بتلو وكفتة ضاني وشيش طاووق مع أرز بسمتي وسلطة الحاتي",
        base_price_minor=34000,  # 340.00 EGP (1/3 kg default)
        calories=980,
        prep_time_minutes=18,
        tags=["الأكثر مبيعاً", "مشوي على الفحم"],
        allergens=["سمسم"],
        has_variants=True,
        sort_order=1,
    )
    prod_kofta = Product(
        tenant_id=tenant.id,
        category_id=cat_grills.id,
        station_id=st_grill.id,
        sku="GRL-KFT",
        name_ar="كفتة الحاتي الضاني",
        name_en="Traditional Lamb Kofta",
        base_price_minor=24000,  # 240.00 EGP
        calories=760,
        prep_time_minutes=15,
        tags=["بلدي ١٠٠٪"],
        has_variants=True,
        sort_order=2,
    )
    prod_shawarma_chicken = Product(
        tenant_id=tenant.id,
        category_id=cat_shawarma.id,
        station_id=st_shawarma.id,
        sku="SHW-CHK",
        name_ar="شاورما فراخ سوري",
        name_en="Syrian Chicken Shawarma Wrap",
        description_ar="شرائح دجاج متبلة مع ثومية المحروسة ومخلل خيار مقرمش",
        base_price_minor=9500,  # 95.00 EGP
        calories=540,
        prep_time_minutes=8,
        tags=["سريع", "الأكثر طلباً"],
        allergens=["جلوتين", "بيض"],
        has_variants=True,
        sort_order=1,
    )
    prod_tagine_okra = Product(
        tenant_id=tenant.id,
        category_id=cat_tagines.id,
        station_id=st_shawarma.id,
        sku="TAG-OKR",
        name_ar="طاجن بامية باللحم الضاني",
        name_en="Okra Tagine with Lamb",
        base_price_minor=26500,  # 265.00 EGP
        calories=820,
        prep_time_minutes=20,
        tags=["طاجن فخار"],
        sort_order=1,
    )
    prod_tahini = Product(
        tenant_id=tenant.id,
        category_id=cat_sides.id,
        station_id=st_cold.id,
        sku="SID-TAH",
        name_ar="سلطة طحينة بلدي",
        name_en="Creamy Sesame Tahini",
        base_price_minor=3500,  # 35.00 EGP
        calories=280,
        allergens=["سمسم"],
        sort_order=1,
    )
    prod_pepsi = Product(
        tenant_id=tenant.id,
        category_id=cat_drinks.id,
        station_id=st_drinks.id,
        sku="DRK-PEP",
        name_ar="بيبسي كانز بارد",
        name_en="Chilled Pepsi Can 330ml",
        base_price_minor=2500,  # 25.00 EGP
        calories=140,
        sort_order=1,
    )
    prod_sobia = Product(
        tenant_id=tenant.id,
        category_id=cat_drinks.id,
        station_id=st_drinks.id,
        sku="DRK-SOB",
        name_ar="سوبيا المحروسة بالحليب وجوز الهند",
        name_en="Fresh Coconut Sobia",
        base_price_minor=4500,  # 45.00 EGP
        calories=310,
        allergens=["ألبان"],
        sort_order=2,
    )
    db.add_all(
        [
            prod_mixed_grill,
            prod_kofta,
            prod_shawarma_chicken,
            prod_tagine_okra,
            prod_tahini,
            prod_pepsi,
            prod_sobia,
        ]
    )
    await db.flush()

    var_mix_third = ProductVariant(
        tenant_id=tenant.id,
        product_id=prod_mixed_grill.id,
        sku="GRL-MIX-330",
        name_ar="وجبة فردية (ثلث كيلو)",
        name_en="Single Portion (1/3 kg)",
        price_minor=34000,
        is_default=True,
        sort_order=1,
    )
    var_mix_half = ProductVariant(
        tenant_id=tenant.id,
        product_id=prod_mixed_grill.id,
        sku="GRL-MIX-500",
        name_ar="نصف كيلو مشكل",
        name_en="Half Kilo Mixed",
        price_minor=49500,
        sort_order=2,
    )
    var_mix_kilo = ProductVariant(
        tenant_id=tenant.id,
        product_id=prod_mixed_grill.id,
        sku="GRL-MIX-1000",
        name_ar="كيلو مشكل عائلي",
        name_en="1 Kg Family Platter",
        price_minor=95000,
        sort_order=3,
    )
    var_kofta_quarter = ProductVariant(
        tenant_id=tenant.id,
        product_id=prod_kofta.id,
        sku="GRL-KFT-250",
        name_ar="ربع كيلو كفتة",
        name_en="Quarter Kilo Kofta",
        price_minor=24000,
        is_default=True,
        sort_order=1,
    )
    var_kofta_half = ProductVariant(
        tenant_id=tenant.id,
        product_id=prod_kofta.id,
        sku="GRL-KFT-500",
        name_ar="نصف كيلو كفتة",
        name_en="Half Kilo Kofta",
        price_minor=46000,
        sort_order=2,
    )
    var_shw_reg = ProductVariant(
        tenant_id=tenant.id,
        product_id=prod_shawarma_chicken.id,
        sku="SHW-CHK-REG",
        name_ar="ساندوتش سوري عادي",
        name_en="Regular Syrian Wrap",
        price_minor=9500,
        is_default=True,
        sort_order=1,
    )
    var_shw_dbl = ProductVariant(
        tenant_id=tenant.id,
        product_id=prod_shawarma_chicken.id,
        sku="SHW-CHK-DBL",
        name_ar="ساندوتش سوري جامبو دبل",
        name_en="Jumbo Double Wrap",
        price_minor=13500,
        sort_order=2,
    )
    db.add_all(
        [
            var_mix_third,
            var_mix_half,
            var_mix_kilo,
            var_kofta_quarter,
            var_kofta_half,
            var_shw_reg,
            var_shw_dbl,
        ]
    )
    await db.flush()

    # Link modifier groups to grill & shawarma products
    for p_obj in (prod_mixed_grill, prod_kofta, prod_shawarma_chicken):
        db.add(
            ProductModifierGroup(
                tenant_id=tenant.id,
                product_id=p_obj.id,
                modifier_group_id=mg_bread.id,
                sort_order=1,
            )
        )
        db.add(
            ProductModifierGroup(
                tenant_id=tenant.id,
                product_id=p_obj.id,
                modifier_group_id=mg_extras.id,
                sort_order=2,
            )
        )

    # 7. Family Combo Product
    prod_family_combo = Product(
        tenant_id=tenant.id,
        category_id=cat_combos.id,
        station_id=st_grill.id,
        sku="CMB-FAM-1",
        name_ar="كومبو لمّة المحروسة التوفيري",
        name_en="El-Mahrousa Saver Combo",
        description_ar="وجبة مشكل مشويات + ساندوتش شاورما فراخ + سلطة طحينة + ٢ بيبسي",
        base_price_minor=46500,  # 465.00 EGP bundle price
        calories=1850,
        prep_time_minutes=20,
        tags=["عرض توفير", "كومبو"],
        is_combo=True,
        sort_order=1,
    )
    db.add(prod_family_combo)
    await db.flush()

    db.add_all(
        [
            ComboItem(
                tenant_id=tenant.id,
                combo_product_id=prod_family_combo.id,
                component_product_id=prod_mixed_grill.id,
                component_variant_id=var_mix_third.id,
                slot_name_ar="الطبق الرئيسي",
                slot_name_en="Main Grill Platter",
                quantity=Decimal("1.0000"),
                sort_order=1,
            ),
            ComboItem(
                tenant_id=tenant.id,
                combo_product_id=prod_family_combo.id,
                component_product_id=prod_shawarma_chicken.id,
                component_variant_id=var_shw_reg.id,
                slot_name_ar="ساندوتش إضافي",
                slot_name_en="Side Wrap",
                quantity=Decimal("1.0000"),
                sort_order=2,
            ),
            ComboItem(
                tenant_id=tenant.id,
                combo_product_id=prod_family_combo.id,
                component_product_id=prod_tahini.id,
                slot_name_ar="المقبلات",
                slot_name_en="Side Dip",
                quantity=Decimal("1.0000"),
                sort_order=3,
            ),
            ComboItem(
                tenant_id=tenant.id,
                combo_product_id=prod_family_combo.id,
                component_product_id=prod_pepsi.id,
                slot_name_ar="المشروبات",
                slot_name_en="Drinks",
                quantity=Decimal("2.0000"),
                sort_order=4,
            ),
        ]
    )

    # 8. Channel-Based Multi-Price Lists (`dine_in`, `direct_web`, `talabat +25%`, `elmenus +22%`)
    pl_dine_in = PriceList(
        tenant_id=tenant.id,
        name_ar="منيو الصالة (غير شامل الخدمة والضريبة)",
        name_en="Dine-In Price List",
        channel="dine_in",
        tax_inclusive=False,
        default_markup_pct=Decimal("0.00"),
    )
    pl_direct = PriceList(
        tenant_id=tenant.id,
        name_ar="منيو الموقع المباشر والتيك أواي (بدون عمولة!)",
        name_en="Direct Web & Takeaway Price List",
        channel="direct_web",
        tax_inclusive=True,
        default_markup_pct=Decimal("0.00"),
    )
    pl_talabat = PriceList(
        tenant_id=tenant.id,
        name_ar="قائمة أسعار طلبات (Talabat +25%)",
        name_en="Talabat Aggregator Price List (+25%)",
        channel="talabat",
        tax_inclusive=True,
        default_markup_pct=Decimal("25.00"),
    )
    pl_elmenus = PriceList(
        tenant_id=tenant.id,
        name_ar="قائمة أسعار المنيوز (Elmenus +22%)",
        name_en="Elmenus Aggregator Price List (+22%)",
        channel="elmenus",
        tax_inclusive=True,
        default_markup_pct=Decimal("22.00"),
    )
    db.add_all([pl_dine_in, pl_direct, pl_talabat, pl_elmenus])
    await db.flush()

    # Psychological rounded price override example on Talabat for Chicken Shawarma (120 EGP instead of 118.75 EGP)
    db.add(
        PriceListItem(
            tenant_id=tenant.id,
            price_list_id=pl_talabat.id,
            product_id=prod_shawarma_chicken.id,
            price_minor=12000,
        )
    )

    # 9. Active Cashier Shift & Cash Drawer Session in Maadi Main Branch
    open_shift = Shift(
        tenant_id=tenant.id,
        branch_id=branch_maadi.id,
        user_id=cashier_user.id,
        status="open",
        clock_in_at=now,
        notes="وردية الصباح — فرع المعادي",
    )
    db.add(open_shift)
    await db.flush()

    drawer_session = CashDrawerSession(
        tenant_id=tenant.id,
        branch_id=branch_maadi.id,
        shift_id=open_shift.id,
        terminal_code="POS-MAADI-01",
        opened_by_user_id=cashier_user.id,
        opening_cash_minor=150000,  # 1,500.00 EGP opening float
        cash_sales_minor=0,
        paid_in_minor=0,
        paid_out_minor=0,
        expected_closing_cash_minor=150000,
        currency="EGP",
        status="open",
        opened_at=now,
    )
    db.add(drawer_session)

    await log_audit_event(
        db=db,
        tenant_id=tenant.id,
        actor_user_id=owner_user.id,
        branch_id=branch_maadi.id,
        actor_role_snapshot="owner",
        action="demo.seeded",
        entity_type="tenant",
        entity_id=tenant.id,
        new_values={
            "slug": tenant.slug,
            "branches": ["MAADI", "NASR-CITY"],
            "products_seeded": 8,
        },
    )

    await db.commit()
    return {
        "seeded": True,
        "tenant_id": str(tenant.id),
        "slug": tenant.slug,
        "name_ar": tenant.name_ar,
        "branches": [str(branch_maadi.id), str(branch_nasr.id)],
        "owner_email": owner_user.email,
        "cashier_pin": "1234",
    }


async def _main() -> None:
    import_all_models()
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    async with AsyncSessionLocal() as session:
        summary = await seed_demo_restaurant(session)
        print("RestoFlow Demo Seed Summary:", summary)


if __name__ == "__main__":
    asyncio.run(_main())
