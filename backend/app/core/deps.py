from __future__ import annotations

from typing import Optional
from uuid import UUID

from fastapi import Depends, Header, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import get_db, set_rls_tenant
from app.core.security import decode_token

bearer_scheme = HTTPBearer(auto_error=False)


class CurrentContext(BaseModel):
    user_id: UUID
    tenant_id: UUID
    branch_id: Optional[UUID] = None
    role: str = "owner"
    permissions: list[str] = Field(default_factory=list)
    full_name: str = ""


async def get_current_context(
    db: AsyncSession = Depends(get_db),
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(bearer_scheme),
    x_branch_id: Optional[str] = Header(default=None, alias="X-Branch-Id"),
    x_tenant_slug: Optional[str] = Header(default=None, alias="X-Tenant-Slug"),
    x_demo_mode: Optional[str] = Header(default=None, alias="X-Demo-Mode"),
) -> CurrentContext:
    """
    Validates Bearer JWT token (or dev/demo tenant headers when enabled),
    injects PostgreSQL RLS session context (`SET LOCAL app.current_tenant_id`),
    and returns `CurrentContext`.
    """
    if credentials and credentials.credentials:
        try:
            payload = decode_token(credentials.credentials)
            if payload.get("token_type") not in (None, "access"):
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail="Invalid token type",
                )
            tenant_id = UUID(str(payload["tenant_id"]))
            user_id = UUID(str(payload["sub"]))
            branch_id_raw = x_branch_id or payload.get("branch_id")
            branch_id = UUID(str(branch_id_raw)) if branch_id_raw else None

            ctx = CurrentContext(
                user_id=user_id,
                tenant_id=tenant_id,
                branch_id=branch_id,
                role=str(payload.get("role") or "owner"),
                permissions=list(payload.get("permissions") or []),
                full_name=str(payload.get("full_name") or ""),
            )
            await set_rls_tenant(db, ctx.tenant_id)
            return ctx
        except HTTPException:
            raise
        except Exception as exc:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid or expired authentication token",
            ) from exc

    if settings.ALLOW_DEMO_AUTH_BYPASS and (
        x_tenant_slug or (x_demo_mode and x_demo_mode.lower() in ("true", "1", "yes"))
    ):
        from app.modules.platform.models import Branch, Tenant, User

        slug = x_tenant_slug or "demo-grill"
        tenant_res = await db.execute(select(Tenant).where(Tenant.slug == slug))
        tenant = tenant_res.scalar_one_or_none()
        if tenant is None and x_demo_mode:
            fallback_res = await db.execute(select(Tenant).limit(1))
            tenant = fallback_res.scalar_one_or_none()

        if tenant is not None:
            await set_rls_tenant(db, tenant.id)
            user_res = await db.execute(
                select(User)
                .where(User.tenant_id == tenant.id)
                .order_by(User.is_tenant_owner.desc())
                .limit(1)
            )
            user = user_res.scalar_one_or_none()

            branch_id_val: Optional[UUID] = None
            if x_branch_id:
                try:
                    branch_id_val = UUID(x_branch_id)
                except ValueError:
                    branch_id_val = None
            if branch_id_val is None:
                branch_res = await db.execute(
                    select(Branch)
                    .where(Branch.tenant_id == tenant.id)
                    .order_by(Branch.is_main_branch.desc())
                    .limit(1)
                )
                branch = branch_res.scalar_one_or_none()
                branch_id_val = branch.id if branch else None

            if user is not None:
                return CurrentContext(
                    user_id=user.id,
                    tenant_id=tenant.id,
                    branch_id=branch_id_val,
                    role="owner" if user.is_tenant_owner else "manager",
                    permissions=["*"],
                    full_name=user.full_name_ar,
                )

    raise HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Authentication required",
    )


def require_roles(*roles: str):
    """FastAPI dependency checking `ctx.role in roles or ctx.role == 'owner'`."""
    allowed = {r.lower() for r in roles}

    async def _role_guard(
        ctx: CurrentContext = Depends(get_current_context),
    ) -> CurrentContext:
        current_role = (ctx.role or "").lower()
        if current_role == "owner" or not allowed or current_role in allowed:
            return ctx
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Role '{ctx.role}' is not authorized for this action",
        )

    return _role_guard
