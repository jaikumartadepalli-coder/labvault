from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from ..audit import record_audit_log
from ..database import get_db
from ..models import Fine, Loan, User, utcnow
from ..schemas import (
    FineResponse,
    FineWaiverDecisionBody,
    FineWaiverRequestBody,
)
from ..security import get_current_user, require_roles
from ..ws import ws_manager

router = APIRouter(prefix="/api/fines", tags=["Fines & Waivers"])


def serialize_fine(fine: Fine) -> FineResponse:
    return FineResponse(
        id=fine.id,
        loan_id=fine.loan_id,
        asset_name=fine.loan.asset.name if (fine.loan and fine.loan.asset) else "Unknown Asset",
        asset_code=fine.loan.asset.asset_code if (fine.loan and fine.loan.asset) else "",
        user_id=fine.user_id,
        user_name=fine.user.full_name if fine.user else "Unknown",
        campus_id=fine.user.campus_id if fine.user else "",
        amount=fine.amount,
        currency=fine.currency,
        reason=fine.reason,
        status=fine.status,
        waiver_request_reason=fine.waiver_request_reason,
        waived_by_name=fine.waived_by.full_name if fine.waived_by else None,
        waiver_decision_note=fine.waiver_decision_note,
        created_at=fine.created_at,
        resolved_at=fine.resolved_at,
    )


async def _load_fine(db: AsyncSession, fine_id: int) -> Fine:
    fine = (
        await db.execute(
            select(Fine)
            .options(
                selectinload(Fine.loan).selectinload(Loan.asset),
                selectinload(Fine.user),
                selectinload(Fine.waived_by),
            )
            .where(Fine.id == fine_id)
        )
    ).scalar_one_or_none()
    if not fine:
        raise HTTPException(status_code=404, detail="Fine not found")
    return fine


@router.get("", response_model=List[FineResponse])
async def list_fines(
    status_filter: Optional[str] = Query(default=None, alias="status"),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    stmt = (
        select(Fine)
        .options(
            selectinload(Fine.loan).selectinload(Loan.asset),
            selectinload(Fine.user),
            selectinload(Fine.waived_by),
        )
        .order_by(Fine.id.desc())
    )
    if current_user.role == "student":
        stmt = stmt.where(Fine.user_id == current_user.id)
    if status_filter:
        stmt = stmt.where(Fine.status == status_filter)
    rows = (await db.execute(stmt)).scalars().all()
    return [serialize_fine(f) for f in rows]


@router.post("/{fine_id}/request-waiver", response_model=FineResponse)
async def request_waiver(
    fine_id: int,
    payload: FineWaiverRequestBody,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    fine = await _load_fine(db, fine_id)
    if current_user.role == "student" and fine.user_id != current_user.id:
        raise HTTPException(status_code=403, detail="Cannot request waiver for another student's fine")
    if fine.status != "UNPAID":
        raise HTTPException(status_code=409, detail=f"Cannot request waiver when fine status is {fine.status}")

    before = {"status": fine.status}
    fine.status = "WAIVER_REQUESTED"
    fine.waiver_request_reason = payload.reason.strip()
    record_audit_log(
        db,
        action="FINE_WAIVER_REQUESTED",
        entity_type="fine",
        entity_id=fine.id,
        actor=current_user,
        before_snapshot=before,
        after_snapshot={"status": fine.status, "reason": fine.waiver_request_reason},
    )
    await db.commit()
    loaded = await _load_fine(db, fine.id)
    res = serialize_fine(loaded)
    await ws_manager.broadcast("FINE_UPDATED", {"fine_id": res.id, "status": res.status, "user_id": res.user_id})
    return res


@router.post("/{fine_id}/waive", response_model=FineResponse)
async def approve_waiver(
    fine_id: int,
    payload: FineWaiverDecisionBody,
    db: AsyncSession = Depends(get_db),
    admin_user: User = Depends(require_roles("admin")),
):
    fine = await _load_fine(db, fine_id)
    if fine.status not in ("UNPAID", "WAIVER_REQUESTED"):
        raise HTTPException(status_code=409, detail=f"Fine is already {fine.status}")

    before = {"status": fine.status, "amount": fine.amount}
    fine.status = "WAIVED"
    fine.waived_by_id = admin_user.id
    fine.waiver_decision_note = payload.note.strip() or "Approved by Lab Administrator"
    fine.resolved_at = utcnow()

    record_audit_log(
        db,
        action="FINE_WAIVED",
        entity_type="fine",
        entity_id=fine.id,
        actor=admin_user,
        before_snapshot=before,
        after_snapshot={"status": "WAIVED", "note": fine.waiver_decision_note},
    )
    await db.commit()
    loaded = await _load_fine(db, fine.id)
    res = serialize_fine(loaded)
    await ws_manager.broadcast("FINE_WAIVED", {"fine_id": res.id, "user_id": res.user_id, "amount": res.amount})
    await ws_manager.broadcast("FINE_UPDATED", {"fine_id": res.id, "status": res.status, "user_id": res.user_id})
    return res


@router.post("/{fine_id}/reject-waiver", response_model=FineResponse)
async def reject_waiver(
    fine_id: int,
    payload: FineWaiverDecisionBody,
    db: AsyncSession = Depends(get_db),
    admin_user: User = Depends(require_roles("admin")),
):
    fine = await _load_fine(db, fine_id)
    if fine.status != "WAIVER_REQUESTED":
        raise HTTPException(status_code=409, detail="Fine does not have a pending waiver request")

    before = {"status": fine.status}
    fine.status = "UNPAID"
    fine.waived_by_id = admin_user.id
    fine.waiver_decision_note = payload.note.strip() or "Waiver request declined"

    record_audit_log(
        db,
        action="FINE_WAIVER_REJECTED",
        entity_type="fine",
        entity_id=fine.id,
        actor=admin_user,
        before_snapshot=before,
        after_snapshot={"status": "UNPAID", "note": fine.waiver_decision_note},
    )
    await db.commit()
    loaded = await _load_fine(db, fine.id)
    res = serialize_fine(loaded)
    await ws_manager.broadcast("FINE_UPDATED", {"fine_id": res.id, "status": res.status, "user_id": res.user_id})
    return res


@router.post("/{fine_id}/pay", response_model=FineResponse)
async def mark_fine_paid(
    fine_id: int,
    db: AsyncSession = Depends(get_db),
    staff: User = Depends(require_roles("lab_assistant", "admin")),
):
    fine = await _load_fine(db, fine_id)
    if fine.status not in ("UNPAID", "WAIVER_REQUESTED"):
        raise HTTPException(status_code=409, detail=f"Fine is already {fine.status}")

    before = {"status": fine.status}
    fine.status = "PAID"
    fine.resolved_at = utcnow()
    record_audit_log(
        db,
        action="FINE_PAID",
        entity_type="fine",
        entity_id=fine.id,
        actor=staff,
        before_snapshot=before,
        after_snapshot={"status": "PAID", "amount": fine.amount},
    )
    await db.commit()
    loaded = await _load_fine(db, fine.id)
    res = serialize_fine(loaded)
    await ws_manager.broadcast("FINE_UPDATED", {"fine_id": res.id, "status": res.status, "user_id": res.user_id})
    return res
