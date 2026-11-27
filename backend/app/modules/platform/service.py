from __future__ import annotations

import re
import uuid
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from typing import Any, Optional
from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import log_audit_event
from app.core.database import set_rls_tenant
from app.core.security import (
    create_access_token,
    create_refresh_token,
    generate_totp_secret,
    get_totp_uri,
    hash_password,
    hash_pin,
    verify_password,
    verify_pin,
    verify_totp_code,
)
from app.modules.platform.models import (
    AuditLog,
    Branch,
    CashDrawerSession,
    Permission,
    Plan,
    Role,
    RolePermission,
    Shift,
    SubscriptionInvoice,
    Tenant,
    TenantSubscription,
    User,
    UserBranchRole,
)
from app.modules.platform.schemas import (
    CashMovementRequest,
    LoginRequest,
    OnboardRequest,
    PinLoginRequest,
    ShiftCloseRequest,
    ShiftOpenRequest,
)

DEFAULT_SAAS_PLANS: list[dict[str, Any]] = [
    {
        "code": "basic",
        "name_ar": "باقة البداية (Basic)",
        "name_en": "Basic Starter",
        "monthly_price_minor": 99900,   # 999 EGP
        "annual_price_minor": 959000,   # 9,590 EGP
        "trial_days": 14,
        "max_branches": 1,
        "max_staff_users": 5,
        "monthly_orders_limit": 2000,
        "monthly_ai_tokens_quota": 50000,
        "monthly_ai_jobs_quota": 15,
        "feature_flags": {
            "quick_pos": True,
            "direct_storefront": True,
            "aggregator_qr_converter": True,
            "offline_pos": False,
            "qr_table_ordering": False,
            "bom_recipes": False,
            "instapay_ocr": False,
            "whatsapp_ai_agent": False,
            "bi_assistant": False,
        },
    },
    {
        "code": "pro",
        "name_ar": "باقة النمو (Pro)",
        "name_en": "Pro Growth",
        "monthly_price_minor": 249900,  # 2,499 EGP
        "annual_price_minor": 2399000,  # 23,990 EGP
        "trial_days": 14,
        "max_branches": 3,
        "max_staff_users": 25,
        "monthly_orders_limit": None,
        "monthly_ai_tokens_quota": 500000,
        "monthly_ai_jobs_quota": 200,
        "feature_flags": {
            "quick_pos": True,
            "direct_storefront": True,
            "aggregator_qr_converter": True,
            "offline_pos": True,
            "qr_table_ordering": True,
            "bom_recipes": True,
            "sub_recipes": True,
            "instapay_ocr": True,
            "invoice_ocr": True,
            "menu_engineering": True,
            "whatsapp_ai_agent": True,
            "bi_assistant": True,
        },
    },
    {
        "code": "enterprise",
        "name_ar": "باقة السلاسل (Enterprise)",
        "name_en": "Enterprise Chains",
        "monthly_price_minor": 599900,  # 5,999 EGP
        "annual_price_minor": 5759000,  # 57,590 EGP
        "trial_days": 30,
        "max_branches": 100,
        "max_staff_users": 500,
        "monthly_orders_limit": None,
        "monthly_ai_tokens_quota": 5000000,
        "monthly_ai_jobs_quota": 2000,
        "feature_flags": {
            "quick_pos": True,
            "direct_storefront": True,
            "aggregator_qr_converter": True,
            "offline_pos": True,
            "qr_table_ordering": True,
            "bom_recipes": True,
            "sub_recipes": True,
            "central_kitchen": True,
            "inter_branch_transfers": True,
            "instapay_ocr": True,
            "invoice_ocr": True,
            "menu_engineering": True,
            "whatsapp_ai_agent": True,
            "bi_assistant": True,
            "anomaly_fraud_shield": True,
            "white_label_domain": True,
        },
    },
]

DEFAULT_PERMISSIONS: list[tuple[str, str, str, str]] = [
    ("pos.sell", "orders", "البيع عبر شاشة الكاشير", "Create POS Orders"),
    ("orders.void", "orders", "إلغاء الطلبات بعد الطباعة", "Void Post-Print Orders"),
    ("discounts.apply", "orders", "تطبيق خصومات يدوية", "Apply Manual Discounts"),
    ("drawer.open_no_sale", "shifts", "فتح درج النقدية بدون بيع", "Open Cash Drawer No-Sale"),
    ("shifts.close_z_report", "shifts", "إغلاق الوردية وتقرير Z", "Close Shift & View Z-Report"),
    ("catalog.manage", "catalog", "إدارة المنيو وقوائم الأسعار", "Manage Menu & Price Lists"),
    ("inventory.manage", "inventory", "إدارة المخزون والوصفات", "Manage Inventory & BOM"),
    ("payments.verify_instapay", "payments", "اعتماد إيصالات إنستاباي", "Verify InstaPay Receipts"),
    ("analytics.view", "analytics", "عرض التقارير ولوحة المالك", "View Owner Analytics"),
    ("staff.manage", "platform", "إدارة الموظفين والصلاحيات", "Manage Staff & RBAC"),
]

SYSTEM_ROLES: list[tuple[str, str, str]] = [
    ("owner", "مالك المطعم", "Restaurant Owner"),
    ("chain_manager", "مدير السلسلة", "Chain Manager"),
    ("branch_manager", "مدير الفرع", "Branch Manager"),
    ("supervisor", "مشرف صالة / كاشير", "Shift Supervisor"),
    ("cashier", "كاشير", "Cashier"),
    ("call_center", "موظف كول سنتر", "Call Center Agent"),
    ("waiter", "ويتر / كابتن صالة", "Waiter"),
    ("kitchen_chef", "شيف المطبخ", "Kitchen Chef"),
    ("accountant", "محاسب", "Accountant"),
    ("driver", "كابتن توصيل (طيار)", "Delivery Driver"),
]


def _slugify(value: str) -> str:
    cleaned = re.sub(r"[^a-z0-9]+", "-", value.lower()).strip("-")
    return cleaned or f"resto-{uuid.uuid4().hex[:6]}"


async def ensure_platform_catalog(db: AsyncSession) -> dict[str, Plan]:
    """Ensures global SaaS plans and canonical permissions exist."""
    plans_by_code: dict[str, Plan] = {}
    existing_plans = (await db.execute(select(Plan))).scalars().all()
    for p in existing_plans:
        plans_by_code[p.code] = p

    for pdef in DEFAULT_SAAS_PLANS:
        if pdef["code"] not in plans_by_code:
            plan = Plan(**pdef)
            db.add(plan)
            plans_by_code[plan.code] = plan

    existing_perms = {
        row[0] for row in (await db.execute(select(Permission.code))).all()
    }
    for code, mod, name_ar, name_en in DEFAULT_PERMISSIONS:
        if code not in existing_perms:
            db.add(
                Permission(
                    code=code,
                    module=mod,
                    name_ar=name_ar,
                    name_en=name_en,
                )
            )
    await db.flush()
    return plans_by_code


async def resolve_user_role_and_permissions(
    db: AsyncSession,
    user: User,
    branch_id: Optional[UUID] = None,
) -> tuple[str, Optional[UUID], list[str]]:
    if user.is_tenant_owner:
        if branch_id is None:
            b_res = await db.execute(
                select(Branch.id)
                .where(Branch.tenant_id == user.tenant_id, Branch.is_active.is_(True))
                .order_by(Branch.is_main_branch.desc())
                .limit(1)
            )
            branch_id = b_res.scalar_one_or_none()
        return "owner", branch_id, ["*"]

    stmt = (
        select(Role.code, UserBranchRole.branch_id, Role.id)
        .join(Role, Role.id == UserBranchRole.role_id)
        .where(
            UserBranchRole.tenant_id == user.tenant_id,
            UserBranchRole.user_id == user.id,
            UserBranchRole.is_active.is_(True),
        )
    )
    if branch_id is not None:
        stmt = stmt.where(UserBranchRole.branch_id == branch_id)
    row = (await db.execute(stmt.limit(1))).first()
    if not row:
        role_code = "driver" if user.is_driver else "cashier"
        return role_code, branch_id, []

    role_code, resolved_branch_id, role_id = row[0], row[1], row[2]
    perms_res = await db.execute(
        select(Permission.code)
        .join(RolePermission, RolePermission.permission_id == Permission.id)
        .where(RolePermission.role_id == role_id)
    )
    perms = [r[0] for r in perms_res.all()]
    return role_code, resolved_branch_id, perms


async def onboard_restaurant(db: AsyncSession, payload: OnboardRequest) -> dict[str, Any]:
    """
    Atomic 3-Step Restaurant Onboarding:
    1. Creates Tenant + Trial Subscription on requested SaaS plan.
    2. Creates Default Main Branch with Egyptian 12% Dine-in Service & 14% VAT.
    3. Creates System RBAC Roles, Owner User, Default Kitchen Stations, and Channel Price Lists.
    """
    from app.modules.catalog.models import KitchenStation, PriceList

    plans_map = await ensure_platform_catalog(db)
    plan = plans_map.get(payload.plan_code.lower()) or plans_map["pro"]

    base_slug = _slugify(payload.slug or payload.brand_name_en)
    existing_slug = (
        await db.execute(select(Tenant.id).where(Tenant.slug == base_slug))
    ).scalar_one_or_none()
    if existing_slug is not None:
        if payload.slug:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Tenant slug '{base_slug}' is already taken",
            )
        base_slug = f"{base_slug}-{uuid.uuid4().hex[:4]}"

    now = datetime.now(timezone.utc)
    tenant = Tenant(
        slug=base_slug,
        name_ar=payload.brand_name_ar,
        name_en=payload.brand_name_en,
        tax_registration_number=payload.tax_registration_number,
        status="trial",
        default_locale="ar",
        currency="EGP",
    )
    db.add(tenant)
    await db.flush()

    await set_rls_tenant(db, tenant.id)

    subscription = TenantSubscription(
        tenant_id=tenant.id,
        plan_id=plan.id,
        status="trialing",
        billing_cycle="monthly",
        price_snapshot_minor=plan.monthly_price_minor,
        currency="EGP",
        trial_ends_at=now + timedelta(days=plan.trial_days),
        current_period_start=now,
        current_period_end=now + timedelta(days=max(plan.trial_days, 30)),
    )
    db.add(subscription)

    branch = Branch(
        tenant_id=tenant.id,
        code="MAIN",
        name_ar=payload.branch_name_ar,
        name_en=payload.branch_name_en,
        phone=payload.owner_phone,
        whatsapp_number=payload.owner_phone,
        city=payload.city,
        area=payload.area,
        address_ar=payload.address_ar,
        vat_enabled=True,
        dine_in_service_charge_pct=payload.dine_in_service_charge_pct,
        default_vat_rate_pct=payload.default_vat_rate_pct,
        vat_applies_to_service_charge=True,
        prices_tax_inclusive=payload.prices_tax_inclusive,
        is_main_branch=True,
        accepts_online_orders=True,
        is_active=True,
    )
    db.add(branch)
    await db.flush()

    # Seed Tenant System Roles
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

    # Owner User
    owner = User(
        tenant_id=tenant.id,
        email=payload.owner_email.lower().strip() if payload.owner_email else None,
        phone=payload.owner_phone.strip(),
        full_name_ar=payload.owner_full_name_ar,
        full_name_en=payload.owner_full_name_en or payload.owner_full_name_ar,
        password_hash=hash_password(payload.owner_password),
        pos_pin_hash=hash_pin(payload.owner_pos_pin) if payload.owner_pos_pin else None,
        is_tenant_owner=True,
        status="active",
        last_login_at=now,
    )
    db.add(owner)
    await db.flush()

    db.add(
        UserBranchRole(
            tenant_id=tenant.id,
            user_id=owner.id,
            branch_id=branch.id,
            role_id=roles_by_code["owner"].id,
            is_active=True,
        )
    )

    # Default Kitchen Stations (ESC/POS LAN + WebUSB)
    default_stations = [
        ("grill", "ركن المشويات والجريل", "Grill Station", "lan_bridge", "192.168.1.201"),
        ("hot", "المطبخ الساخن والشاورما", "Hot Kitchen & Shawarma", "lan_bridge", "192.168.1.202"),
        ("cold", "المقبلات والسلطات", "Cold & Salads Station", "lan_bridge", "192.168.1.203"),
        ("drinks", "المشروبات والبار", "Drinks & Desserts Bar", "webusb", None),
    ]
    for st_code, st_ar, st_en, conn_type, ip in default_stations:
        db.add(
            KitchenStation(
                tenant_id=tenant.id,
                branch_id=branch.id,
                code=st_code,
                name_ar=st_ar,
                name_en=st_en,
                printer_connection_type=conn_type,
                printer_ip=ip,
                printer_port=9100,
                paper_width_mm=80,
                sla_warning_seconds=480,
                sla_critical_seconds=900,
            )
        )

    # Default Multi-Channel Price Lists
    default_price_lists = [
        ("قائمة أسعار الصالة", "Dine-In Menu", "dine_in", False, Decimal("0.00")),
        ("قائمة الموقع المباشر والتيك أواي", "Direct Web & Takeaway", "direct_web", True, Decimal("0.00")),
        ("قائمة طلبات (Talabat +25%)", "Talabat Channel", "talabat", True, Decimal("25.00")),
        ("قائمة المنيوز (Elmenus +22%)", "Elmenus Channel", "elmenus", True, Decimal("22.00")),
    ]
    for pl_ar, pl_en, ch, tax_inc, markup in default_price_lists:
        db.add(
            PriceList(
                tenant_id=tenant.id,
                branch_id=None,
                name_ar=pl_ar,
                name_en=pl_en,
                channel=ch,
                tax_inclusive=tax_inc,
                default_markup_pct=markup,
                currency="EGP",
                is_active=True,
            )
        )

    await log_audit_event(
        db=db,
        tenant_id=tenant.id,
        actor_user_id=owner.id,
        branch_id=branch.id,
        actor_role_snapshot="owner",
        action="tenant.onboarded",
        entity_type="tenant",
        entity_id=tenant.id,
        new_values={
            "slug": tenant.slug,
            "plan_code": plan.code,
            "branch_code": branch.code,
            "dine_in_service_charge_pct": str(branch.dine_in_service_charge_pct),
            "default_vat_rate_pct": str(branch.default_vat_rate_pct),
        },
    )

    await db.commit()
    await db.refresh(tenant)
    await db.refresh(branch)
    await db.refresh(owner)

    access_token = create_access_token(
        user_id=owner.id,
        tenant_id=tenant.id,
        role="owner",
        branch_id=branch.id,
        permissions=["*"],
        full_name=owner.full_name_ar,
    )
    refresh_token = create_refresh_token(
        user_id=owner.id,
        tenant_id=tenant.id,
        role="owner",
        branch_id=branch.id,
    )

    return {
        "access_token": access_token,
        "refresh_token": refresh_token,
        "token_type": "bearer",
        "tenant": tenant,
        "branch": branch,
        "user": owner,
        "plan_code": plan.code,
        "subscription_status": subscription.status,
    }


async def authenticate_user(db: AsyncSession, payload: LoginRequest) -> dict[str, Any]:
    ident = (payload.identifier or payload.email or payload.phone or "").strip()
    if not ident:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Email or phone number is required",
        )

    stmt = select(User).where(
        User.status == "active",
        (func.lower(User.email) == ident.lower()) | (User.phone == ident),
    )
    if payload.tenant_slug:
        stmt = stmt.join(Tenant, Tenant.id == User.tenant_id).where(
            Tenant.slug == payload.tenant_slug
        )

    candidates = (await db.execute(stmt)).scalars().all()
    matched_user: Optional[User] = None
    for u in candidates:
        if verify_password(payload.password, u.password_hash):
            matched_user = u
            break

    if matched_user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="بيانات الدخول غير صحيحة (Invalid credentials)",
        )

    if matched_user.totp_enabled:
        if not payload.totp_code or not verify_totp_code(
            matched_user.totp_secret or "", payload.totp_code
        ):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="2FA TOTP code required or invalid",
            )

    await set_rls_tenant(db, matched_user.tenant_id)
    role_code, branch_id, perms = await resolve_user_role_and_permissions(db, matched_user)
    matched_user.last_login_at = datetime.now(timezone.utc)

    tenant = (
        await db.execute(select(Tenant).where(Tenant.id == matched_user.tenant_id))
    ).scalar_one()

    await log_audit_event(
        db=db,
        tenant_id=matched_user.tenant_id,
        actor_user_id=matched_user.id,
        branch_id=branch_id,
        actor_role_snapshot=role_code,
        action="auth.login",
        entity_type="user",
        entity_id=matched_user.id,
        new_values={"method": "password"},
    )
    await db.commit()

    access_token = create_access_token(
        user_id=matched_user.id,
        tenant_id=matched_user.tenant_id,
        role=role_code,
        branch_id=branch_id,
        permissions=perms,
        full_name=matched_user.full_name_ar,
    )
    refresh_token = create_refresh_token(
        user_id=matched_user.id,
        tenant_id=matched_user.tenant_id,
        role=role_code,
        branch_id=branch_id,
    )
    return {
        "access_token": access_token,
        "refresh_token": refresh_token,
        "token_type": "bearer",
        "role": role_code,
        "branch_id": branch_id,
        "user": matched_user,
        "tenant": tenant,
    }


async def authenticate_pin(db: AsyncSession, payload: PinLoginRequest) -> dict[str, Any]:
    tenant_id = payload.tenant_id
    if tenant_id is None:
        slug = payload.tenant_slug or "demo-grill"
        t_res = await db.execute(select(Tenant).where(Tenant.slug == slug))
        tenant = t_res.scalar_one_or_none()
        if tenant is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Tenant not found for PIN login",
            )
        tenant_id = tenant.id
    else:
        t_res = await db.execute(select(Tenant).where(Tenant.id == tenant_id))
        tenant = t_res.scalar_one_or_none()
        if tenant is None:
            raise HTTPException(status_code=404, detail="Tenant not found")

    await set_rls_tenant(db, tenant_id)
    users = (
        await db.execute(
            select(User).where(
                User.tenant_id == tenant_id,
                User.status == "active",
                User.pos_pin_hash.is_not(None),
            )
        )
    ).scalars().all()

    matched_user: Optional[User] = None
    for u in users:
        if verify_pin(payload.pin, u.pos_pin_hash):
            matched_user = u
            break

    if matched_user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="رمز الدخول السريع غير صحيح (Invalid Cashier PIN)",
        )

    role_code, branch_id, perms = await resolve_user_role_and_permissions(
        db, matched_user, payload.branch_id
    )
    matched_user.last_login_at = datetime.now(timezone.utc)

    await log_audit_event(
        db=db,
        tenant_id=tenant_id,
        actor_user_id=matched_user.id,
        branch_id=branch_id,
        actor_role_snapshot=role_code,
        action="auth.pin_login",
        entity_type="user",
        entity_id=matched_user.id,
        new_values={"method": "pos_pin", "branch_id": str(branch_id) if branch_id else None},
    )
    await db.commit()

    access_token = create_access_token(
        user_id=matched_user.id,
        tenant_id=tenant_id,
        role=role_code,
        branch_id=branch_id,
        permissions=perms,
        full_name=matched_user.full_name_ar,
    )
    refresh_token = create_refresh_token(
        user_id=matched_user.id,
        tenant_id=tenant_id,
        role=role_code,
        branch_id=branch_id,
    )
    return {
        "access_token": access_token,
        "refresh_token": refresh_token,
        "token_type": "bearer",
        "role": role_code,
        "branch_id": branch_id,
        "user": matched_user,
        "tenant": tenant,
    }


async def setup_2fa_totp(db: AsyncSession, tenant_id: UUID, user_id: UUID) -> dict[str, str]:
    user = (
        await db.execute(
            select(User).where(User.tenant_id == tenant_id, User.id == user_id)
        )
    ).scalar_one_or_none()
    if user is None:
        raise HTTPException(status_code=404, detail="User not found")

    secret = generate_totp_secret()
    user.totp_secret = secret
    uri = get_totp_uri(secret, user.email or user.phone)
    await db.commit()
    return {"secret": secret, "otpauth_uri": uri}


async def enable_2fa_totp(
    db: AsyncSession, tenant_id: UUID, user_id: UUID, code: str
) -> dict[str, Any]:
    user = (
        await db.execute(
            select(User).where(User.tenant_id == tenant_id, User.id == user_id)
        )
    ).scalar_one_or_none()
    if user is None or not user.totp_secret:
        raise HTTPException(status_code=400, detail="2FA setup not initialized")
    if not verify_totp_code(user.totp_secret, code):
        raise HTTPException(status_code=400, detail="Invalid TOTP verification code")

    user.totp_enabled = True
    await log_audit_event(
        db=db,
        tenant_id=tenant_id,
        actor_user_id=user_id,
        action="auth.2fa_enabled",
        entity_type="user",
        entity_id=user_id,
    )
    await db.commit()
    return {"totp_enabled": True}


async def check_feature_flag(
    db: AsyncSession, tenant_id: UUID, feature_key: str
) -> bool:
    stmt = (
        select(Plan.feature_flags, TenantSubscription.feature_flags_override)
        .join(Plan, Plan.id == TenantSubscription.plan_id)
        .where(TenantSubscription.tenant_id == tenant_id)
        .order_by(TenantSubscription.created_at.desc())
        .limit(1)
    )
    row = (await db.execute(stmt)).first()
    if not row:
        return False
    merged = {**(row[0] or {}), **(row[1] or {})}
    return bool(merged.get(feature_key, False))


async def open_cashier_shift(
    db: AsyncSession,
    tenant_id: UUID,
    user_id: UUID,
    role: str,
    default_branch_id: Optional[UUID],
    payload: ShiftOpenRequest,
) -> dict[str, Any]:
    branch_id = payload.branch_id or default_branch_id
    if branch_id is None:
        b_res = await db.execute(
            select(Branch.id)
            .where(Branch.tenant_id == tenant_id)
            .order_by(Branch.is_main_branch.desc())
            .limit(1)
        )
        branch_id = b_res.scalar_one_or_none()
    if branch_id is None:
        raise HTTPException(status_code=400, detail="No active branch found for tenant")

    branch_check = (
        await db.execute(
            select(Branch).where(Branch.id == branch_id, Branch.tenant_id == tenant_id)
        )
    ).scalar_one_or_none()
    if branch_check is None:
        raise HTTPException(status_code=404, detail="Branch not found in tenant")

    now = datetime.now(timezone.utc)
    shift = Shift(
        tenant_id=tenant_id,
        branch_id=branch_id,
        user_id=user_id,
        status="open",
        clock_in_at=now,
        notes=payload.notes,
    )
    db.add(shift)
    await db.flush()

    drawer = CashDrawerSession(
        tenant_id=tenant_id,
        branch_id=branch_id,
        shift_id=shift.id,
        terminal_code=payload.terminal_code,
        opened_by_user_id=user_id,
        opening_cash_minor=payload.opening_cash_minor,
        cash_sales_minor=0,
        paid_in_minor=0,
        paid_out_minor=0,
        expected_closing_cash_minor=payload.opening_cash_minor,
        currency="EGP",
        status="open",
        opened_at=now,
        notes=payload.notes,
    )
    db.add(drawer)
    await db.flush()

    await log_audit_event(
        db=db,
        tenant_id=tenant_id,
        actor_user_id=user_id,
        branch_id=branch_id,
        actor_role_snapshot=role,
        action="shift.opened",
        entity_type="shift",
        entity_id=shift.id,
        new_values={
            "opening_cash_minor": payload.opening_cash_minor,
            "terminal_code": payload.terminal_code,
            "drawer_session_id": str(drawer.id),
        },
    )
    await db.commit()
    return {
        "shift_id": shift.id,
        "drawer_session_id": drawer.id,
        "branch_id": branch_id,
        "terminal_code": drawer.terminal_code,
        "status": shift.status,
        "opening_cash_minor": drawer.opening_cash_minor,
        "expected_cash_minor": drawer.expected_closing_cash_minor,
        "opened_at": shift.clock_in_at,
    }


async def record_cash_drawer_movement(
    db: AsyncSession,
    tenant_id: UUID,
    user_id: UUID,
    role: str,
    shift_id: UUID,
    payload: CashMovementRequest,
) -> dict[str, Any]:
    drawer = (
        await db.execute(
            select(CashDrawerSession).where(
                CashDrawerSession.tenant_id == tenant_id,
                (CashDrawerSession.shift_id == shift_id)
                | (CashDrawerSession.id == shift_id),
            )
        )
    ).scalar_one_or_none()
    if drawer is None:
        raise HTTPException(status_code=404, detail="Shift cash drawer session not found")
    if drawer.status != "open":
        raise HTTPException(status_code=400, detail="Cash drawer session is already closed")

    mtype = payload.movement_type.lower().strip()
    if mtype in ("paid_in", "cash_in", "in"):
        drawer.paid_in_minor += payload.amount_minor
    elif mtype in ("paid_out", "cash_out", "out"):
        drawer.paid_out_minor += payload.amount_minor
    elif mtype in ("cash_sale", "sale"):
        drawer.cash_sales_minor += payload.amount_minor
    else:
        raise HTTPException(
            status_code=400,
            detail="Invalid movement_type; use 'paid_in', 'paid_out', or 'cash_sale'",
        )

    drawer.expected_closing_cash_minor = (
        drawer.opening_cash_minor
        + drawer.cash_sales_minor
        + drawer.paid_in_minor
        - drawer.paid_out_minor
    )

    await log_audit_event(
        db=db,
        tenant_id=tenant_id,
        actor_user_id=user_id,
        branch_id=drawer.branch_id,
        actor_role_snapshot=role,
        action=f"drawer.{mtype}",
        entity_type="cash_drawer_session",
        entity_id=drawer.id,
        reason=payload.reason,
        new_values={
            "amount_minor": payload.amount_minor,
            "expected_closing_cash_minor": drawer.expected_closing_cash_minor,
        },
    )
    await db.commit()
    return {
        "shift_id": drawer.shift_id,
        "drawer_session_id": drawer.id,
        "opening_cash_minor": drawer.opening_cash_minor,
        "cash_sales_minor": drawer.cash_sales_minor,
        "paid_in_minor": drawer.paid_in_minor,
        "paid_out_minor": drawer.paid_out_minor,
        "expected_cash_minor": drawer.expected_closing_cash_minor,
    }


async def close_shift_and_generate_z_report(
    db: AsyncSession,
    tenant_id: UUID,
    user_id: UUID,
    role: str,
    shift_id: UUID,
    payload: ShiftCloseRequest,
) -> dict[str, Any]:
    shift = (
        await db.execute(
            select(Shift).where(Shift.tenant_id == tenant_id, Shift.id == shift_id)
        )
    ).scalar_one_or_none()
    drawer = (
        await db.execute(
            select(CashDrawerSession).where(
                CashDrawerSession.tenant_id == tenant_id,
                (CashDrawerSession.shift_id == shift_id)
                | (CashDrawerSession.id == shift_id),
            )
        )
    ).scalar_one_or_none()

    if drawer is None:
        raise HTTPException(status_code=404, detail="Shift or cash drawer session not found")
    if drawer.status != "open":
        raise HTTPException(status_code=400, detail="Shift is already closed")

    # Optionally include any linked cash orders from `orders` table if not yet added
    extra_orders_cash_minor = 0
    vat_collected_minor = 0
    service_charge_minor = 0
    orders_count = 0
    try:
        orders_agg = await db.execute(
            text(
                """
                SELECT COUNT(*), COALESCE(SUM(total_minor), 0),
                       COALESCE(SUM(vat_minor), 0), COALESCE(SUM(service_charge_minor), 0)
                FROM orders
                WHERE tenant_id = :tid AND shift_id = :sid
                  AND status NOT IN ('cancelled', 'voided')
                """
            ),
            {"tid": str(tenant_id), "sid": str(drawer.shift_id or shift_id)},
        )
        row = orders_agg.first()
        if row:
            orders_count = int(row[0] or 0)
            if drawer.cash_sales_minor == 0 and int(row[1] or 0) > 0:
                extra_orders_cash_minor = int(row[1] or 0)
            vat_collected_minor = int(row[2] or 0)
            service_charge_minor = int(row[3] or 0)
    except Exception:
        pass

    if extra_orders_cash_minor > 0:
        drawer.cash_sales_minor += extra_orders_cash_minor

    expected_minor = (
        drawer.opening_cash_minor
        + drawer.cash_sales_minor
        + drawer.paid_in_minor
        - drawer.paid_out_minor
    )
    actual_minor = int(payload.actual_cash_minor)
    variance_minor = actual_minor - expected_minor

    now = datetime.now(timezone.utc)
    closed_count_res = await db.execute(
        select(func.count(CashDrawerSession.id)).where(
            CashDrawerSession.branch_id == drawer.branch_id,
            CashDrawerSession.z_report_number.is_not(None),
        )
    )
    seq = int(closed_count_res.scalar() or 0) + 1
    z_number = f"Z-{now.strftime('%Y%m%d')}-{seq:04d}"

    z_snapshot = {
        "z_report_number": z_number,
        "generated_at": now.isoformat(),
        "terminal_code": drawer.terminal_code,
        "opening_cash_minor": drawer.opening_cash_minor,
        "cash_sales_minor": drawer.cash_sales_minor,
        "paid_in_minor": drawer.paid_in_minor,
        "paid_out_minor": drawer.paid_out_minor,
        "expected_cash_minor": expected_minor,
        "actual_cash_minor": actual_minor,
        "variance_minor": variance_minor,
        "orders_count": orders_count,
        "vat_collected_minor": vat_collected_minor,
        "service_charge_minor": service_charge_minor,
        "currency": "EGP",
        "closed_by_user_id": str(user_id),
    }

    drawer.expected_closing_cash_minor = expected_minor
    drawer.actual_closing_cash_minor = actual_minor
    drawer.variance_minor = variance_minor
    drawer.closed_by_user_id = user_id
    drawer.z_report_number = z_number
    drawer.z_report_snapshot = z_snapshot
    drawer.status = "closed_balanced" if variance_minor == 0 else "closed_variance"
    drawer.closed_at = now
    if payload.notes:
        drawer.notes = payload.notes

    if shift is not None:
        shift.status = "closed"
        shift.clock_out_at = now

    await log_audit_event(
        db=db,
        tenant_id=tenant_id,
        actor_user_id=user_id,
        branch_id=drawer.branch_id,
        actor_role_snapshot=role,
        action="shift.closed_z_report",
        entity_type="cash_drawer_session",
        entity_id=drawer.id,
        new_values=z_snapshot,
    )
    await db.commit()
    return z_snapshot


async def get_owner_dashboard_overview(
    db: AsyncSession, tenant_id: UUID, branch_id: Optional[UUID] = None
) -> dict[str, Any]:
    branches_count = int(
        (
            await db.execute(
                select(func.count(Branch.id)).where(
                    Branch.tenant_id == tenant_id, Branch.is_active.is_(True)
                )
            )
        ).scalar()
        or 0
    )
    open_shifts_count = int(
        (
            await db.execute(
                select(func.count(Shift.id)).where(
                    Shift.tenant_id == tenant_id, Shift.status == "open"
                )
            )
        ).scalar()
        or 0
    )

    total_sales_minor = 0
    orders_count = 0
    saved_commissions_minor = 0
    vat_minor = 0
    service_charge_minor = 0
    channel_mix: list[dict[str, Any]] = []

    try:
        params: dict[str, Any] = {"tid": str(tenant_id)}
        branch_clause = ""
        if branch_id:
            branch_clause = " AND branch_id = :bid"
            params["bid"] = str(branch_id)

        summary_res = await db.execute(
            text(
                f"""
                SELECT COUNT(*),
                       COALESCE(SUM(total_minor), 0),
                       COALESCE(SUM(estimated_commission_saved_minor), 0),
                       COALESCE(SUM(vat_minor), 0),
                       COALESCE(SUM(service_charge_minor), 0)
                FROM orders
                WHERE tenant_id = :tid {branch_clause}
                  AND status NOT IN ('cancelled', 'voided')
                """
            ),
            params,
        )
        srow = summary_res.first()
        if srow:
            orders_count = int(srow[0] or 0)
            total_sales_minor = int(srow[1] or 0)
            saved_commissions_minor = int(srow[2] or 0)
            vat_minor = int(srow[3] or 0)
            service_charge_minor = int(srow[4] or 0)

        ch_res = await db.execute(
            text(
                f"""
                SELECT channel, COUNT(*), COALESCE(SUM(total_minor), 0)
                FROM orders
                WHERE tenant_id = :tid {branch_clause}
                  AND status NOT IN ('cancelled', 'voided')
                GROUP BY channel
                ORDER BY SUM(total_minor) DESC
                """
            ),
            params,
        )
        for crow in ch_res.all():
            channel_mix.append(
                {
                    "channel": crow[0],
                    "orders_count": int(crow[1] or 0),
                    "sales_minor": int(crow[2] or 0),
                }
            )
    except Exception:
        pass

    aov_minor = round(total_sales_minor / orders_count) if orders_count > 0 else 0
    return {
        "tenant_id": str(tenant_id),
        "currency": "EGP",
        "total_sales_minor": total_sales_minor,
        "orders_count": orders_count,
        "aov_minor": aov_minor,
        "saved_aggregator_commissions_minor": saved_commissions_minor,
        "vat_collected_minor": vat_minor,
        "service_charge_collected_minor": service_charge_minor,
        "active_branches_count": branches_count,
        "open_shifts_count": open_shifts_count,
        "channel_mix": channel_mix,
    }
