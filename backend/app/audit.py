from typing import Any, Dict, Optional
from sqlalchemy.ext.asyncio import AsyncSession
from .models import AuditLog, User


def record_audit_log(
    db: AsyncSession,
    *,
    action: str,
    entity_type: str,
    entity_id: int,
    actor: Optional[User] = None,
    actor_name: str = "System",
    actor_role: str = "system",
    before_snapshot: Optional[Dict[str, Any]] = None,
    after_snapshot: Optional[Dict[str, Any]] = None,
    metadata_json: Optional[Dict[str, Any]] = None,
) -> AuditLog:
    entry = AuditLog(
        action=action,
        entity_type=entity_type,
        entity_id=entity_id,
        actor_id=actor.id if actor else None,
        actor_name=actor.full_name if actor else actor_name,
        actor_role=actor.role if actor else actor_role,
        before_snapshot=before_snapshot,
        after_snapshot=after_snapshot,
        metadata_json=metadata_json,
    )
    db.add(entry)
    return entry
