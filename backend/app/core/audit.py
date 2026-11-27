from __future__ import annotations

import json
from typing import Any, Optional
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession


def _json_safe(data: Optional[dict[str, Any]]) -> Optional[dict[str, Any]]:
    if data is None:
        return None
    return json.loads(json.dumps(data, default=str))


async def log_audit_event(
    db: AsyncSession,
    tenant_id: UUID,
    actor_user_id: Optional[UUID],
    action: str,
    entity_type: str,
    entity_id: Optional[str | UUID] = None,
    old_values: Optional[dict] = None,
    new_values: Optional[dict] = None,
    branch_id: Optional[UUID] = None,
    actor_role_snapshot: Optional[str] = None,
    reason: Optional[str] = None,
    ip_address: Optional[str] = None,
    user_agent: Optional[str] = None,
):
    """
    Appends an immutable security/financial audit record to `audit_logs`.
    """
    from app.modules.platform.models import AuditLog

    parsed_entity_uuid: Optional[UUID] = None
    safe_new = _json_safe(new_values)
    if entity_id is not None:
        if isinstance(entity_id, UUID):
            parsed_entity_uuid = entity_id
        else:
            try:
                parsed_entity_uuid = UUID(str(entity_id))
            except ValueError:
                safe_new = dict(safe_new or {})
                safe_new.setdefault("entity_ref", str(entity_id))

    entry = AuditLog(
        tenant_id=UUID(str(tenant_id)),
        branch_id=UUID(str(branch_id)) if branch_id else None,
        actor_user_id=UUID(str(actor_user_id)) if actor_user_id else None,
        actor_role_snapshot=actor_role_snapshot,
        action=action,
        entity_type=entity_type,
        entity_id=parsed_entity_uuid,
        reason=reason,
        old_values=_json_safe(old_values),
        new_values=safe_new,
        ip_address=ip_address,
        user_agent=user_agent,
    )
    db.add(entry)
    await db.flush()
    return entry
