from typing import List, Optional
from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..database import get_db, get_db_dialect
from ..models import Asset, AuditLog, Fine, Loan, Reservation, User, WaitlistEntry
from ..schemas import AuditLogResponse
from ..security import get_current_user, require_roles

router = APIRouter(prefix="/api", tags=["Audit Logs & Dashboard"])


@router.get("/audit-logs", response_model=List[AuditLogResponse])
async def list_audit_logs(
    action: Optional[str] = Query(default=None),
    entity_type: Optional[str] = Query(default=None),
    limit: int = Query(default=100, ge=1, le=500),
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_roles("admin", "lab_assistant")),
):
    stmt = select(AuditLog).order_by(AuditLog.id.desc()).limit(limit)
    if action:
        stmt = stmt.where(AuditLog.action == action)
    if entity_type:
        stmt = stmt.where(AuditLog.entity_type == entity_type)
    rows = (await db.execute(stmt)).scalars().all()
    return [AuditLogResponse.model_validate(r) for r in rows]


@router.get("/dashboard/stats")
async def get_dashboard_stats(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    total_units = (
        await db.execute(select(func.coalesce(func.sum(Asset.total_qty), 0)).where(Asset.is_retired == False))  # noqa: E712
    ).scalar_one()
    available_units = (
        await db.execute(select(func.coalesce(func.sum(Asset.available_qty), 0)).where(Asset.is_retired == False))  # noqa: E712
    ).scalar_one()
    maintenance_units = (
        await db.execute(select(func.coalesce(func.sum(Asset.maintenance_qty), 0)).where(Asset.is_retired == False))  # noqa: E712
    ).scalar_one()
    active_loans = (
        await db.execute(select(func.count(Loan.id)).where(Loan.status == "ISSUED"))
    ).scalar_one()
    active_reservations = (
        await db.execute(select(func.count(Reservation.id)).where(Reservation.status == "ACTIVE"))
    ).scalar_one()
    waiting_count = (
        await db.execute(select(func.count(WaitlistEntry.id)).where(WaitlistEntry.status == "WAITING"))
    ).scalar_one()
    pending_waivers = (
        await db.execute(select(func.count(Fine.id)).where(Fine.status == "WAIVER_REQUESTED"))
    ).scalar_one()
    unpaid_fines_total = (
        await db.execute(
            select(func.coalesce(func.sum(Fine.amount), 0.0)).where(
                Fine.status.in_(["UNPAID", "WAIVER_REQUESTED"])
            )
        )
    ).scalar_one()

    return {
        "db_dialect": get_db_dialect(),
        "total_units": int(total_units or 0),
        "available_units": int(available_units or 0),
        "maintenance_units": int(maintenance_units or 0),
        "active_loans": int(active_loans or 0),
        "active_reservations": int(active_reservations or 0),
        "waiting_count": int(waiting_count or 0),
        "pending_waivers": int(pending_waivers or 0),
        "unpaid_fines_total": float(unpaid_fines_total or 0.0),
        "viewer_role": current_user.role,
    }
