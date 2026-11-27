from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import log_audit_event
from app.core.database import get_db, set_rls_tenant
from app.core.deps import CurrentContext, get_current_context, require_roles
from app.core.security import (
    create_access_token,
    create_refresh_token,
    decode_token,
    hash_password,
    hash_pin,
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
    AuditLogOut,
    BranchCreate,
    BranchOut,
    BranchUpdate,
    CashMovementRequest,
    LoginRequest,
    OnboardRequest,
    PinLoginRequest,
    PlanOut,
    RefreshTokenRequest,
    RoleCreate,
    RoleOut,
    ShiftCloseRequest,
    ShiftOpenRequest,
    StaffCreate,
    StaffUpdate,
    SubscriptionUpgradeRequest,
    TenantOut,
    TenantUpdate,
    TotpVerifyRequest,
    UserOut,
)
from app.modules.platform.service import (
    authenticate_pin,
    authenticate_user,
    check_feature_flag,
    close_shift_and_generate_z_report,
    enable_2fa_totp,
    ensure_platform_catalog,
    get_owner_dashboard_overview,
    onboard_restaurant,
    open_cashier_shift,
    record_cash_drawer_movement,
    resolve_user_role_and_permissions,
    setup_2fa_totp,
)

router = APIRouter(tags=["Platform, Auth, RBAC, Shifts & SaaS Billing"])


# ============================================================================
# 1. AUTH & ONBOARDING (/api/v1/auth/*)
# ============================================================================


@router.post("/auth/onboard", status_code=status.HTTP_201_CREATED)
async def api_onboard_restaurant(
    payload: OnboardRequest,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    res = await onboard_restaurant(db, payload)
    return {
        "access_token": res["access_token"],
        "refresh_token": res["refresh_token"],
        "token_type": "bearer",
        "tenant": TenantOut.model_validate(res["tenant"]).model_dump(mode="json"),
        "branch": BranchOut.model_validate(res["branch"]).model_dump(mode="json"),
        "user": UserOut.model_validate(res["user"]).model_dump(mode="json"),
        "plan_code": res["plan_code"],
        "subscription_status": res["subscription_status"],
    }


@router.post("/auth/login")
async def api_login(
    payload: LoginRequest,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    res = await authenticate_user(db, payload)
    return {
        "access_token": res["access_token"],
        "refresh_token": res["refresh_token"],
        "token_type": "bearer",
        "role": res["role"],
        "branch_id": str(res["branch_id"]) if res["branch_id"] else None,
        "user": UserOut.model_validate(res["user"]).model_dump(mode="json"),
        "tenant": TenantOut.model_validate(res["tenant"]).model_dump(mode="json"),
    }


@router.post("/auth/pin-login")
async def api_pin_login(
    payload: PinLoginRequest,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    res = await authenticate_pin(db, payload)
    return {
        "access_token": res["access_token"],
        "refresh_token": res["refresh_token"],
        "token_type": "bearer",
        "role": res["role"],
        "branch_id": str(res["branch_id"]) if res["branch_id"] else None,
        "user": UserOut.model_validate(res["user"]).model_dump(mode="json"),
        "tenant": TenantOut.model_validate(res["tenant"]).model_dump(mode="json"),
    }


@router.post("/auth/refresh")
async def api_refresh_token(
    payload: RefreshTokenRequest,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    try:
        decoded = decode_token(payload.refresh_token)
        if decoded.get("token_type") != "refresh":
            raise HTTPException(status_code=401, detail="Invalid refresh token")
        user_id = UUID(str(decoded["sub"]))
        tenant_id = UUID(str(decoded["tenant_id"]))
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=401, detail="Invalid or expired refresh token") from exc

    await set_rls_tenant(db, tenant_id)
    user = (
        await db.execute(
            select(User).where(
                User.id == user_id, User.tenant_id == tenant_id, User.status == "active"
            )
        )
    ).scalar_one_or_none()
    if user is None:
        raise HTTPException(status_code=401, detail="User inactive or not found")

    role_code, branch_id, perms = await resolve_user_role_and_permissions(db, user)
    return {
        "access_token": create_access_token(
            user_id=user.id,
            tenant_id=tenant_id,
            role=role_code,
            branch_id=branch_id,
            permissions=perms,
            full_name=user.full_name_ar,
        ),
        "refresh_token": create_refresh_token(
            user_id=user.id,
            tenant_id=tenant_id,
            role=role_code,
            branch_id=branch_id,
        ),
        "token_type": "bearer",
    }


@router.get("/auth/me")
async def api_me(
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    tenant = (
        await db.execute(select(Tenant).where(Tenant.id == ctx.tenant_id))
    ).scalar_one_or_none()
    user = (
        await db.execute(
            select(User).where(User.id == ctx.user_id, User.tenant_id == ctx.tenant_id)
        )
    ).scalar_one_or_none()
    return {
        "context": ctx.model_dump(mode="json"),
        "user": UserOut.model_validate(user).model_dump(mode="json") if user else None,
        "tenant": TenantOut.model_validate(tenant).model_dump(mode="json") if tenant else None,
    }


@router.post("/auth/2fa/setup")
async def api_setup_2fa(
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    return await setup_2fa_totp(db, ctx.tenant_id, ctx.user_id)


@router.post("/auth/2fa/verify")
async def api_verify_2fa(
    payload: TotpVerifyRequest,
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    return await enable_2fa_totp(db, ctx.tenant_id, ctx.user_id, payload.code)


# ============================================================================
# 2. TENANTS (/api/v1/tenants/*) — STRICT TENANT ISOLATION
# ============================================================================


@router.get("/tenants/current", response_model=TenantOut)
async def api_get_current_tenant(
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> Tenant:
    tenant = (
        await db.execute(select(Tenant).where(Tenant.id == ctx.tenant_id))
    ).scalar_one_or_none()
    if tenant is None:
        raise HTTPException(status_code=404, detail="Tenant not found")
    return tenant


@router.patch("/tenants/current", response_model=TenantOut)
async def api_update_current_tenant(
    payload: TenantUpdate,
    ctx: CurrentContext = Depends(require_roles("owner", "chain_manager")),
    db: AsyncSession = Depends(get_db),
) -> Tenant:
    tenant = (
        await db.execute(select(Tenant).where(Tenant.id == ctx.tenant_id))
    ).scalar_one_or_none()
    if tenant is None:
        raise HTTPException(status_code=404, detail="Tenant not found")

    updates = payload.model_dump(exclude_unset=True)
    old_vals = {k: getattr(tenant, k) for k in updates}
    for k, v in updates.items():
        setattr(tenant, k, v)

    await log_audit_event(
        db=db,
        tenant_id=ctx.tenant_id,
        actor_user_id=ctx.user_id,
        actor_role_snapshot=ctx.role,
        action="tenant.updated",
        entity_type="tenant",
        entity_id=tenant.id,
        old_values=old_vals,
        new_values=updates,
    )
    await db.commit()
    await db.refresh(tenant)
    return tenant


@router.get("/tenants/{tenant_id}", response_model=TenantOut)
async def api_get_tenant_by_id(
    tenant_id: UUID,
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> Tenant:
    if tenant_id != ctx.tenant_id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Tenant not found",
        )
    tenant = (
        await db.execute(select(Tenant).where(Tenant.id == ctx.tenant_id))
    ).scalar_one_or_none()
    if tenant is None:
        raise HTTPException(status_code=404, detail="Tenant not found")
    return tenant


# ============================================================================
# 3. MULTI-BRANCH CRUD (/api/v1/branches/*)
# ============================================================================


@router.get("/branches", response_model=list[BranchOut])
async def api_list_branches(
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> list[Branch]:
    rows = (
        await db.execute(
            select(Branch)
            .where(Branch.tenant_id == ctx.tenant_id)
            .order_by(Branch.is_main_branch.desc(), Branch.created_at.asc())
        )
    ).scalars().all()
    return list(rows)


@router.post("/branches", response_model=BranchOut, status_code=status.HTTP_201_CREATED)
async def api_create_branch(
    payload: BranchCreate,
    ctx: CurrentContext = Depends(require_roles("owner", "chain_manager")),
    db: AsyncSession = Depends(get_db),
) -> Branch:
    # Enforce SaaS plan max_branches limit
    sub_row = (
        await db.execute(
            select(Plan.max_branches)
            .join(TenantSubscription, TenantSubscription.plan_id == Plan.id)
            .where(TenantSubscription.tenant_id == ctx.tenant_id)
            .order_by(TenantSubscription.created_at.desc())
            .limit(1)
        )
    ).first()
    if sub_row:
        current_count = int(
            (
                await db.execute(
                    select(func.count(Branch.id)).where(
                        Branch.tenant_id == ctx.tenant_id, Branch.is_active.is_(True)
                    )
                )
            ).scalar()
            or 0
        )
        if current_count >= int(sub_row[0]):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Current SaaS plan allows at most {sub_row[0]} active branch(es)",
            )

    branch = Branch(tenant_id=ctx.tenant_id, **payload.model_dump())
    db.add(branch)
    await db.flush()

    await log_audit_event(
        db=db,
        tenant_id=ctx.tenant_id,
        actor_user_id=ctx.user_id,
        branch_id=branch.id,
        actor_role_snapshot=ctx.role,
        action="branch.created",
        entity_type="branch",
        entity_id=branch.id,
        new_values=payload.model_dump(mode="json"),
    )
    await db.commit()
    await db.refresh(branch)
    return branch


@router.get("/branches/{branch_id}", response_model=BranchOut)
async def api_get_branch(
    branch_id: UUID,
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> Branch:
    branch = (
        await db.execute(
            select(Branch).where(
                Branch.id == branch_id, Branch.tenant_id == ctx.tenant_id
            )
        )
    ).scalar_one_or_none()
    if branch is None:
        raise HTTPException(status_code=404, detail="Branch not found")
    return branch


@router.patch("/branches/{branch_id}", response_model=BranchOut)
async def api_update_branch(
    branch_id: UUID,
    payload: BranchUpdate,
    ctx: CurrentContext = Depends(require_roles("owner", "chain_manager", "branch_manager")),
    db: AsyncSession = Depends(get_db),
) -> Branch:
    branch = (
        await db.execute(
            select(Branch).where(
                Branch.id == branch_id, Branch.tenant_id == ctx.tenant_id
            )
        )
    ).scalar_one_or_none()
    if branch is None:
        raise HTTPException(status_code=404, detail="Branch not found")

    updates = payload.model_dump(exclude_unset=True)
    old_vals = {k: str(getattr(branch, k)) for k in updates}
    for k, v in updates.items():
        setattr(branch, k, v)

    await log_audit_event(
        db=db,
        tenant_id=ctx.tenant_id,
        actor_user_id=ctx.user_id,
        branch_id=branch.id,
        actor_role_snapshot=ctx.role,
        action="branch.updated",
        entity_type="branch",
        entity_id=branch.id,
        old_values=old_vals,
        new_values=payload.model_dump(exclude_unset=True, mode="json"),
    )
    await db.commit()
    await db.refresh(branch)
    return branch


@router.delete("/branches/{branch_id}")
async def api_delete_branch(
    branch_id: UUID,
    ctx: CurrentContext = Depends(require_roles("owner")),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    branch = (
        await db.execute(
            select(Branch).where(
                Branch.id == branch_id, Branch.tenant_id == ctx.tenant_id
            )
        )
    ).scalar_one_or_none()
    if branch is None:
        raise HTTPException(status_code=404, detail="Branch not found")
    branch.is_active = False
    await log_audit_event(
        db=db,
        tenant_id=ctx.tenant_id,
        actor_user_id=ctx.user_id,
        branch_id=branch.id,
        actor_role_snapshot=ctx.role,
        action="branch.deactivated",
        entity_type="branch",
        entity_id=branch.id,
    )
    await db.commit()
    return {"ok": True, "id": str(branch.id), "is_active": False}


# ============================================================================
# 4. STAFF & GRANULAR RBAC (/api/v1/staff/*)
# ============================================================================


@router.get("/staff/permissions")
async def api_list_permissions(
    _ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> list[dict[str, Any]]:
    await ensure_platform_catalog(db)
    perms = (
        await db.execute(select(Permission).order_by(Permission.module, Permission.code))
    ).scalars().all()
    return [
        {
            "id": str(p.id),
            "code": p.code,
            "module": p.module,
            "name_ar": p.name_ar,
            "name_en": p.name_en,
        }
        for p in perms
    ]


@router.get("/staff/roles", response_model=list[RoleOut])
async def api_list_roles(
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> list[Role]:
    roles = (
        await db.execute(
            select(Role)
            .where(Role.tenant_id == ctx.tenant_id)
            .order_by(Role.is_system_role.desc(), Role.code.asc())
        )
    ).scalars().all()
    return list(roles)


@router.post("/staff/roles", response_model=RoleOut, status_code=status.HTTP_201_CREATED)
async def api_create_role(
    payload: RoleCreate,
    ctx: CurrentContext = Depends(require_roles("owner", "chain_manager")),
    db: AsyncSession = Depends(get_db),
) -> Role:
    role = Role(
        tenant_id=ctx.tenant_id,
        code=payload.code.lower().strip(),
        name_ar=payload.name_ar,
        name_en=payload.name_en,
        description_ar=payload.description_ar,
        is_system_role=False,
    )
    db.add(role)
    await db.flush()

    if payload.permission_codes:
        perms = (
            await db.execute(
                select(Permission).where(Permission.code.in_(payload.permission_codes))
            )
        ).scalars().all()
        for perm in perms:
            db.add(
                RolePermission(
                    tenant_id=ctx.tenant_id,
                    role_id=role.id,
                    permission_id=perm.id,
                )
            )

    await log_audit_event(
        db=db,
        tenant_id=ctx.tenant_id,
        actor_user_id=ctx.user_id,
        actor_role_snapshot=ctx.role,
        action="role.created",
        entity_type="role",
        entity_id=role.id,
        new_values=payload.model_dump(mode="json"),
    )
    await db.commit()
    await db.refresh(role)
    return role


@router.get("/staff")
async def api_list_staff(
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> list[dict[str, Any]]:
    users = (
        await db.execute(
            select(User)
            .where(User.tenant_id == ctx.tenant_id)
            .order_by(User.is_tenant_owner.desc(), User.created_at.asc())
        )
    ).scalars().all()
    result = []
    for u in users:
        role_code, b_id, _ = await resolve_user_role_and_permissions(db, u)
        item = UserOut.model_validate(u).model_dump(mode="json")
        item["role"] = role_code
        item["branch_id"] = str(b_id) if b_id else None
        result.append(item)
    return result


@router.post("/staff", status_code=status.HTTP_201_CREATED)
async def api_create_staff(
    payload: StaffCreate,
    ctx: CurrentContext = Depends(require_roles("owner", "chain_manager", "branch_manager")),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    branch_id = payload.branch_id or ctx.branch_id
    if branch_id is None:
        b_res = await db.execute(
            select(Branch.id)
            .where(Branch.tenant_id == ctx.tenant_id)
            .order_by(Branch.is_main_branch.desc())
            .limit(1)
        )
        branch_id = b_res.scalar_one_or_none()
    if branch_id is None:
        raise HTTPException(status_code=400, detail="No branch found for staff assignment")

    branch = (
        await db.execute(
            select(Branch).where(
                Branch.id == branch_id, Branch.tenant_id == ctx.tenant_id
            )
        )
    ).scalar_one_or_none()
    if branch is None:
        raise HTTPException(status_code=404, detail="Branch not found in tenant")

    role_obj = (
        await db.execute(
            select(Role).where(
                Role.tenant_id == ctx.tenant_id,
                Role.code == payload.role_code.lower().strip(),
            )
        )
    ).scalar_one_or_none()
    if role_obj is None:
        role_obj = Role(
            tenant_id=ctx.tenant_id,
            code=payload.role_code.lower().strip(),
            name_ar=payload.role_code,
            name_en=payload.role_code.title(),
            is_system_role=False,
        )
        db.add(role_obj)
        await db.flush()

    staff_user = User(
        tenant_id=ctx.tenant_id,
        email=payload.email.lower().strip() if payload.email else None,
        phone=payload.phone.strip(),
        full_name_ar=payload.full_name_ar,
        full_name_en=payload.full_name_en or payload.full_name_ar,
        password_hash=hash_password(payload.password) if payload.password else None,
        pos_pin_hash=hash_pin(payload.pos_pin) if payload.pos_pin else None,
        is_tenant_owner=False,
        is_driver=payload.is_driver or payload.role_code.lower() == "driver",
        vehicle_info=payload.vehicle_info,
        status="active",
    )
    db.add(staff_user)
    await db.flush()

    db.add(
        UserBranchRole(
            tenant_id=ctx.tenant_id,
            user_id=staff_user.id,
            branch_id=branch.id,
            role_id=role_obj.id,
            is_active=True,
        )
    )

    await log_audit_event(
        db=db,
        tenant_id=ctx.tenant_id,
        actor_user_id=ctx.user_id,
        branch_id=branch.id,
        actor_role_snapshot=ctx.role,
        action="staff.created",
        entity_type="user",
        entity_id=staff_user.id,
        new_values={
            "full_name_ar": staff_user.full_name_ar,
            "phone": staff_user.phone,
            "role_code": role_obj.code,
            "branch_id": str(branch.id),
        },
    )
    await db.commit()
    await db.refresh(staff_user)

    out = UserOut.model_validate(staff_user).model_dump(mode="json")
    out["role"] = role_obj.code
    out["branch_id"] = str(branch.id)
    return out


@router.patch("/staff/{user_id}")
async def api_update_staff(
    user_id: UUID,
    payload: StaffUpdate,
    ctx: CurrentContext = Depends(require_roles("owner", "chain_manager", "branch_manager")),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    staff_user = (
        await db.execute(
            select(User).where(User.id == user_id, User.tenant_id == ctx.tenant_id)
        )
    ).scalar_one_or_none()
    if staff_user is None:
        raise HTTPException(status_code=404, detail="Staff member not found")

    data = payload.model_dump(exclude_unset=True)
    if "password" in data and data["password"]:
        staff_user.password_hash = hash_password(data.pop("password"))
    else:
        data.pop("password", None)

    if "pos_pin" in data and data["pos_pin"]:
        staff_user.pos_pin_hash = hash_pin(data.pop("pos_pin"))
    else:
        data.pop("pos_pin", None)

    data.pop("role_code", None)
    data.pop("branch_id", None)

    for k, v in data.items():
        setattr(staff_user, k, v)

    await log_audit_event(
        db=db,
        tenant_id=ctx.tenant_id,
        actor_user_id=ctx.user_id,
        actor_role_snapshot=ctx.role,
        action="staff.updated",
        entity_type="user",
        entity_id=staff_user.id,
        new_values=data,
    )
    await db.commit()
    await db.refresh(staff_user)
    return UserOut.model_validate(staff_user).model_dump(mode="json")


@router.delete("/staff/{user_id}")
async def api_deactivate_staff(
    user_id: UUID,
    ctx: CurrentContext = Depends(require_roles("owner", "chain_manager")),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    staff_user = (
        await db.execute(
            select(User).where(User.id == user_id, User.tenant_id == ctx.tenant_id)
        )
    ).scalar_one_or_none()
    if staff_user is None:
        raise HTTPException(status_code=404, detail="Staff member not found")
    if staff_user.is_tenant_owner:
        raise HTTPException(status_code=400, detail="Cannot deactivate tenant owner")

    staff_user.status = "deactivated"
    await log_audit_event(
        db=db,
        tenant_id=ctx.tenant_id,
        actor_user_id=ctx.user_id,
        actor_role_snapshot=ctx.role,
        action="staff.deactivated",
        entity_type="user",
        entity_id=staff_user.id,
    )
    await db.commit()
    return {"ok": True, "id": str(staff_user.id), "status": "deactivated"}


# ============================================================================
# 5. CASHIER SHIFTS, CASH DRAWER & Z-REPORT (/api/v1/shifts/*)
# ============================================================================


@router.get("/shifts")
async def api_list_shifts(
    branch_id: Optional[UUID] = Query(default=None),
    status_filter: Optional[str] = Query(default=None, alias="status"),
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> list[dict[str, Any]]:
    stmt = (
        select(CashDrawerSession, Shift)
        .outerjoin(Shift, Shift.id == CashDrawerSession.shift_id)
        .where(CashDrawerSession.tenant_id == ctx.tenant_id)
        .order_by(CashDrawerSession.opened_at.desc())
    )
    if branch_id:
        stmt = stmt.where(CashDrawerSession.branch_id == branch_id)
    if status_filter:
        stmt = stmt.where(CashDrawerSession.status == status_filter)

    rows = (await db.execute(stmt.limit(50))).all()
    return [
        {
            "shift_id": str(drawer.shift_id or drawer.id),
            "drawer_session_id": str(drawer.id),
            "branch_id": str(drawer.branch_id),
            "terminal_code": drawer.terminal_code,
            "opened_by_user_id": str(drawer.opened_by_user_id),
            "opening_cash_minor": drawer.opening_cash_minor,
            "cash_sales_minor": drawer.cash_sales_minor,
            "paid_in_minor": drawer.paid_in_minor,
            "paid_out_minor": drawer.paid_out_minor,
            "expected_cash_minor": drawer.expected_closing_cash_minor,
            "actual_cash_minor": drawer.actual_closing_cash_minor,
            "variance_minor": drawer.variance_minor,
            "z_report_number": drawer.z_report_number,
            "status": drawer.status,
            "opened_at": drawer.opened_at.isoformat(),
            "closed_at": drawer.closed_at.isoformat() if drawer.closed_at else None,
        }
        for drawer, _shift in rows
    ]


@router.post("/shifts/open", status_code=status.HTTP_201_CREATED)
async def api_open_shift(
    payload: ShiftOpenRequest,
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    res = await open_cashier_shift(
        db=db,
        tenant_id=ctx.tenant_id,
        user_id=ctx.user_id,
        role=ctx.role,
        default_branch_id=ctx.branch_id,
        payload=payload,
    )
    return {
        **res,
        "shift_id": str(res["shift_id"]),
        "drawer_session_id": str(res["drawer_session_id"]),
        "branch_id": str(res["branch_id"]),
        "opened_at": res["opened_at"].isoformat(),
    }


@router.post("/shifts/{shift_id}/cash-movement")
async def api_shift_cash_movement(
    shift_id: UUID,
    payload: CashMovementRequest,
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    res = await record_cash_drawer_movement(
        db=db,
        tenant_id=ctx.tenant_id,
        user_id=ctx.user_id,
        role=ctx.role,
        shift_id=shift_id,
        payload=payload,
    )
    return {
        **res,
        "shift_id": str(res["shift_id"]) if res["shift_id"] else None,
        "drawer_session_id": str(res["drawer_session_id"]),
    }


@router.post("/shifts/{shift_id}/close")
async def api_close_shift(
    shift_id: UUID,
    payload: ShiftCloseRequest,
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    return await close_shift_and_generate_z_report(
        db=db,
        tenant_id=ctx.tenant_id,
        user_id=ctx.user_id,
        role=ctx.role,
        shift_id=shift_id,
        payload=payload,
    )


@router.get("/shifts/{shift_id}/z-report")
async def api_get_z_report(
    shift_id: UUID,
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    drawer = (
        await db.execute(
            select(CashDrawerSession).where(
                CashDrawerSession.tenant_id == ctx.tenant_id,
                (CashDrawerSession.shift_id == shift_id)
                | (CashDrawerSession.id == shift_id),
            )
        )
    ).scalar_one_or_none()
    if drawer is None or not drawer.z_report_snapshot:
        raise HTTPException(status_code=404, detail="Z-Report not found for this shift")
    return drawer.z_report_snapshot


# ============================================================================
# 6. SAAS BILLING, PLANS & FEATURE FLAGS (/api/v1/subscriptions/*)
# ============================================================================


@router.get("/subscriptions/plans", response_model=list[PlanOut])
async def api_list_plans(
    db: AsyncSession = Depends(get_db),
) -> list[Plan]:
    await ensure_platform_catalog(db)
    await db.commit()
    plans = (
        await db.execute(
            select(Plan)
            .where(Plan.is_active.is_(True))
            .order_by(Plan.monthly_price_minor.asc())
        )
    ).scalars().all()
    return list(plans)


@router.get("/subscriptions/current")
async def api_get_current_subscription(
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    row = (
        await db.execute(
            select(TenantSubscription, Plan)
            .join(Plan, Plan.id == TenantSubscription.plan_id)
            .where(TenantSubscription.tenant_id == ctx.tenant_id)
            .order_by(TenantSubscription.created_at.desc())
            .limit(1)
        )
    ).first()
    if not row:
        raise HTTPException(status_code=404, detail="No active subscription found")

    sub, plan = row[0], row[1]
    effective_flags = {**(plan.feature_flags or {}), **(sub.feature_flags_override or {})}
    return {
        "id": str(sub.id),
        "tenant_id": str(sub.tenant_id),
        "status": sub.status,
        "billing_cycle": sub.billing_cycle,
        "price_snapshot_minor": sub.price_snapshot_minor,
        "currency": sub.currency,
        "trial_ends_at": sub.trial_ends_at.isoformat() if sub.trial_ends_at else None,
        "current_period_start": sub.current_period_start.isoformat(),
        "current_period_end": sub.current_period_end.isoformat(),
        "orders_used_in_period": sub.orders_used_in_period,
        "ai_tokens_used_in_period": sub.ai_tokens_used_in_period,
        "plan": PlanOut.model_validate(plan).model_dump(mode="json"),
        "effective_feature_flags": effective_flags,
    }


@router.post("/subscriptions/upgrade")
async def api_upgrade_subscription(
    payload: SubscriptionUpgradeRequest,
    ctx: CurrentContext = Depends(require_roles("owner")),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    plans_map = await ensure_platform_catalog(db)
    target_plan = plans_map.get(payload.plan_code.lower().strip())
    if target_plan is None:
        raise HTTPException(status_code=404, detail=f"Unknown plan '{payload.plan_code}'")

    sub = (
        await db.execute(
            select(TenantSubscription)
            .where(TenantSubscription.tenant_id == ctx.tenant_id)
            .order_by(TenantSubscription.created_at.desc())
            .limit(1)
        )
    ).scalar_one_or_none()

    now = datetime.now(timezone.utc)
    cycle = payload.billing_cycle.lower().strip()
    price_minor = (
        target_plan.annual_price_minor
        if cycle == "annual"
        else target_plan.monthly_price_minor
    )
    period_days = 365 if cycle == "annual" else 30

    if sub is None:
        sub = TenantSubscription(
            tenant_id=ctx.tenant_id,
            plan_id=target_plan.id,
            status="active",
            billing_cycle=cycle,
            price_snapshot_minor=price_minor,
            currency="EGP",
            current_period_start=now,
            current_period_end=now + timedelta(days=period_days),
        )
        db.add(sub)
        await db.flush()
    else:
        sub.plan_id = target_plan.id
        sub.status = "active"
        sub.billing_cycle = cycle
        sub.price_snapshot_minor = price_minor
        sub.current_period_start = now
        sub.current_period_end = now + timedelta(days=period_days)

    vat_minor = round(price_minor * 0.14)
    invoice = SubscriptionInvoice(
        tenant_id=ctx.tenant_id,
        subscription_id=sub.id,
        invoice_number=f"INV-{now.strftime('%Y%m%d')}-{uuid.uuid4().hex[:6].upper()}",
        subtotal_minor=price_minor,
        vat_minor=vat_minor,
        total_minor=price_minor + vat_minor,
        currency="EGP",
        status="paid",
        due_at=now,
        paid_at=now,
    )
    db.add(invoice)

    await log_audit_event(
        db=db,
        tenant_id=ctx.tenant_id,
        actor_user_id=ctx.user_id,
        actor_role_snapshot=ctx.role,
        action="subscription.upgraded",
        entity_type="tenant_subscription",
        entity_id=sub.id,
        new_values={
            "plan_code": target_plan.code,
            "billing_cycle": cycle,
            "price_minor": price_minor,
            "invoice_number": invoice.invoice_number,
        },
    )
    await db.commit()
    return {
        "subscription_id": str(sub.id),
        "plan_code": target_plan.code,
        "status": sub.status,
        "invoice_number": invoice.invoice_number,
        "total_minor": invoice.total_minor,
    }


@router.get("/subscriptions/feature-check/{feature_key}")
async def api_check_feature_flag(
    feature_key: str,
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    enabled = await check_feature_flag(db, ctx.tenant_id, feature_key)
    return {"feature_key": feature_key, "enabled": enabled}


@router.get("/subscriptions/invoices")
async def api_list_subscription_invoices(
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> list[dict[str, Any]]:
    invoices = (
        await db.execute(
            select(SubscriptionInvoice)
            .where(SubscriptionInvoice.tenant_id == ctx.tenant_id)
            .order_by(SubscriptionInvoice.created_at.desc())
        )
    ).scalars().all()
    return [
        {
            "id": str(inv.id),
            "invoice_number": inv.invoice_number,
            "subtotal_minor": inv.subtotal_minor,
            "vat_minor": inv.vat_minor,
            "total_minor": inv.total_minor,
            "currency": inv.currency,
            "status": inv.status,
            "due_at": inv.due_at.isoformat(),
            "paid_at": inv.paid_at.isoformat() if inv.paid_at else None,
        }
        for inv in invoices
    ]


# ============================================================================
# 7. IMMUTABLE AUDIT LOGS (/api/v1/audit-logs)
# ============================================================================


@router.get("/audit-logs", response_model=list[AuditLogOut])
async def api_list_audit_logs(
    action: Optional[str] = Query(default=None),
    entity_type: Optional[str] = Query(default=None),
    branch_id: Optional[UUID] = Query(default=None),
    limit: int = Query(default=100, ge=1, le=500),
    ctx: CurrentContext = Depends(require_roles("owner", "chain_manager", "branch_manager", "accountant")),
    db: AsyncSession = Depends(get_db),
) -> list[AuditLog]:
    stmt = (
        select(AuditLog)
        .where(AuditLog.tenant_id == ctx.tenant_id)
        .order_by(AuditLog.created_at.desc())
        .limit(limit)
    )
    if action:
        stmt = stmt.where(AuditLog.action == action)
    if entity_type:
        stmt = stmt.where(AuditLog.entity_type == entity_type)
    if branch_id:
        stmt = stmt.where(AuditLog.branch_id == branch_id)
    rows = (await db.execute(stmt)).scalars().all()
    return list(rows)


@router.patch("/audit-logs/{log_id}")
@router.put("/audit-logs/{log_id}")
@router.delete("/audit-logs/{log_id}")
async def api_reject_audit_log_mutation(
    log_id: UUID,
    _ctx: CurrentContext = Depends(get_current_context),
) -> dict[str, Any]:
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail=f"Audit log {log_id} is immutable; UPDATE and DELETE are strictly prohibited.",
    )


# ============================================================================
# 8. OWNER DASHBOARD OVERVIEW (/api/v1/analytics/overview)
# ============================================================================


@router.get("/analytics/overview")
async def api_owner_dashboard_overview(
    branch_id: Optional[UUID] = Query(default=None),
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    return await get_owner_dashboard_overview(db, ctx.tenant_id, branch_id)
