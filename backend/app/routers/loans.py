import math
from datetime import timedelta
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from ..audit import record_audit_log
from ..database import get_db, locked_transaction
from ..models import (
    Asset,
    Category,
    Fine,
    Loan,
    Reservation,
    User,
    WaitlistEntry,
    utcnow,
)
from ..schemas import (
    CheckoutRequest,
    KitComponentResponse,
    LoanResponse,
    ReservationCreateRequest,
    ReservationResponse,
    ReturnRequest,
    WaitlistJoinRequest,
    WaitlistResponse,
)
from ..security import (
    get_current_user,
    require_roles,
    verify_asset_qr_token,
    verify_user_qr_token,
)
from ..ws import ws_manager

router = APIRouter(prefix="/api", tags=["Reservations, Waitlist & Dual-QR Loans"])


def compute_overdue_metrics(loan: Loan, daily_fine_rate: float) -> tuple[bool, int, float]:
    ref_time = loan.returned_at or utcnow()
    if ref_time <= loan.due_at:
        return False, 0, 0.0
    seconds = (ref_time - loan.due_at).total_seconds()
    days = max(1, math.ceil(seconds / 86400.0))
    return True, days, round(days * daily_fine_rate, 2)


def serialize_loan(loan: Loan) -> LoanResponse:
    rate = loan.asset.category.daily_fine_rate if (loan.asset and loan.asset.category) else 50.0
    cat_name = loan.asset.category.name if (loan.asset and loan.asset.category) else "General"
    is_overdue, overdue_days, accrued_fine = compute_overdue_metrics(loan, rate)
    return LoanResponse(
        id=loan.id,
        asset_id=loan.asset_id,
        asset_code=loan.asset.asset_code,
        asset_name=loan.asset.name,
        asset_qr_token=loan.asset.asset_qr_token,
        is_composite=loan.asset.is_composite,
        category_name=cat_name,
        daily_fine_rate=rate,
        user_id=loan.user_id,
        user_name=loan.user.full_name,
        campus_id=loan.user.campus_id,
        issued_by_name=loan.issued_by.full_name if loan.issued_by else "Staff",
        returned_to_name=loan.returned_to.full_name if loan.returned_to else None,
        status=loan.status,
        issued_at=loan.issued_at,
        due_at=loan.due_at,
        returned_at=loan.returned_at,
        checkout_photo_url=loan.checkout_photo_url,
        checkin_photo_url=loan.checkin_photo_url,
        checkout_notes=loan.checkout_notes,
        return_notes=loan.return_notes,
        component_checklist_json=loan.component_checklist_json,
        has_damage=loan.has_damage,
        is_overdue=is_overdue,
        overdue_days=overdue_days,
        accrued_fine=accrued_fine,
    )


def serialize_reservation(res: Reservation) -> ReservationResponse:
    return ReservationResponse(
        id=res.id,
        asset_id=res.asset_id,
        asset_code=res.asset.asset_code,
        asset_name=res.asset.name,
        asset_location=res.asset.location,
        user_id=res.user_id,
        user_name=res.user.full_name,
        campus_id=res.user.campus_id,
        status=res.status,
        source=res.source,
        created_at=res.created_at,
        expires_at=res.expires_at,
        fulfilled_at=res.fulfilled_at,
    )


async def _promote_next_waitlist_or_restore(
    db: AsyncSession,
    *,
    asset: Asset,
    actor: User,
) -> Optional[dict]:
    """
    Inside an active locked transaction:
    Promotes the oldest WAITING student in FIFO order to an ACTIVE Reservation,
    or increments asset.available_qty if the waitlist is empty.
    """
    next_waiter = (
        await db.execute(
            select(WaitlistEntry)
            .options(selectinload(WaitlistEntry.user))
            .where(
                WaitlistEntry.asset_id == asset.id,
                WaitlistEntry.status == "WAITING",
            )
            .order_by(WaitlistEntry.created_at.asc(), WaitlistEntry.id.asc())
            .limit(1)
            .with_for_update()
        )
    ).scalar_one_or_none()

    if next_waiter:
        now = utcnow()
        next_waiter.status = "PROMOTED"
        next_waiter.promoted_at = now
        promoted_res = Reservation(
            asset_id=asset.id,
            user_id=next_waiter.user_id,
            status="ACTIVE",
            source="WAITLIST_PROMOTED",
            expires_at=now + timedelta(hours=24),
        )
        db.add(promoted_res)
        await db.flush()
        record_audit_log(
            db,
            action="WAITLIST_PROMOTED",
            entity_type="waitlist",
            entity_id=next_waiter.id,
            actor=actor,
            before_snapshot={"status": "WAITING", "user_id": next_waiter.user_id},
            after_snapshot={
                "status": "PROMOTED",
                "reservation_id": promoted_res.id,
                "user_id": next_waiter.user_id,
            },
            metadata_json={"asset_code": asset.asset_code},
        )
        record_audit_log(
            db,
            action="RESERVED",
            entity_type="reservation",
            entity_id=promoted_res.id,
            actor=actor,
            after_snapshot={
                "asset_code": asset.asset_code,
                "user_id": next_waiter.user_id,
                "source": "WAITLIST_PROMOTED",
            },
        )
        return {
            "waitlist_id": next_waiter.id,
            "reservation_id": promoted_res.id,
            "user_id": next_waiter.user_id,
            "user_name": next_waiter.user.full_name,
            "asset_id": asset.id,
            "asset_code": asset.asset_code,
            "asset_name": asset.name,
        }

    asset.available_qty += 1
    return None


# ---------------------------------------------------------------------------
# Reservations
# ---------------------------------------------------------------------------


@router.get("/reservations", response_model=List[ReservationResponse])
async def list_reservations(
    status_filter: Optional[str] = Query(default=None, alias="status"),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    stmt = (
        select(Reservation)
        .options(selectinload(Reservation.asset), selectinload(Reservation.user))
        .order_by(Reservation.id.desc())
    )
    if current_user.role == "student":
        stmt = stmt.where(Reservation.user_id == current_user.id)
    if status_filter:
        stmt = stmt.where(Reservation.status == status_filter)
    rows = (await db.execute(stmt)).scalars().all()
    return [serialize_reservation(r) for r in rows]


@router.post("/reservations", response_model=ReservationResponse, status_code=status.HTTP_201_CREATED)
async def create_reservation(
    payload: ReservationCreateRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    now = utcnow()
    async with locked_transaction(db):
        asset = (
            await db.execute(
                select(Asset)
                .options(selectinload(Asset.category))
                .where(Asset.id == payload.asset_id)
                .with_for_update()
            )
        ).scalar_one_or_none()
        if not asset or asset.is_retired:
            raise HTTPException(status_code=404, detail="Asset not found or retired")

        existing_res = (
            await db.execute(
                select(Reservation).where(
                    Reservation.asset_id == asset.id,
                    Reservation.user_id == current_user.id,
                    Reservation.status == "ACTIVE",
                    Reservation.expires_at > now,
                )
            )
        ).scalar_one_or_none()
        if existing_res:
            raise HTTPException(
                status_code=409,
                detail="You already have an active reservation for this asset",
            )

        if asset.available_qty <= 0:
            raise HTTPException(
                status_code=409,
                detail="No stock currently available. Please join the FIFO waitlist.",
            )

        before_qty = asset.available_qty
        asset.available_qty -= 1

        reservation = Reservation(
            asset_id=asset.id,
            user_id=current_user.id,
            status="ACTIVE",
            source="DIRECT",
            expires_at=now + timedelta(hours=24),
        )
        db.add(reservation)
        await db.flush()

        record_audit_log(
            db,
            action="RESERVED",
            entity_type="reservation",
            entity_id=reservation.id,
            actor=current_user,
            before_snapshot={"available_qty": before_qty},
            after_snapshot={
                "available_qty": asset.available_qty,
                "reservation_id": reservation.id,
                "asset_code": asset.asset_code,
            },
        )

    loaded = (
        await db.execute(
            select(Reservation)
            .options(selectinload(Reservation.asset), selectinload(Reservation.user))
            .where(Reservation.id == reservation.id)
        )
    ).scalar_one()
    res = serialize_reservation(loaded)
    await ws_manager.broadcast(
        "RESERVATION_CREATED",
        {"reservation_id": res.id, "asset_id": res.asset_id, "asset_code": res.asset_code, "user_id": res.user_id},
    )
    await ws_manager.broadcast("INVENTORY_UPDATED", {"asset_id": asset.id, "asset_code": asset.asset_code})
    return res


@router.post("/reservations/{reservation_id}/cancel", response_model=ReservationResponse)
async def cancel_reservation(
    reservation_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    promoted_info = None
    async with locked_transaction(db):
        reservation = (
            await db.execute(
                select(Reservation)
                .where(Reservation.id == reservation_id)
                .with_for_update()
            )
        ).scalar_one_or_none()
        if not reservation:
            raise HTTPException(status_code=404, detail="Reservation not found")
        if current_user.role == "student" and reservation.user_id != current_user.id:
            raise HTTPException(status_code=403, detail="Cannot cancel another user's reservation")
        if reservation.status != "ACTIVE":
            raise HTTPException(status_code=409, detail=f"Reservation is already {reservation.status}")

        asset = (
            await db.execute(
                select(Asset).where(Asset.id == reservation.asset_id).with_for_update()
            )
        ).scalar_one()

        before = {"status": reservation.status, "available_qty": asset.available_qty}
        reservation.status = "CANCELLED"
        promoted_info = await _promote_next_waitlist_or_restore(
            db, asset=asset, actor=current_user
        )
        record_audit_log(
            db,
            action="RESERVATION_CANCELLED",
            entity_type="reservation",
            entity_id=reservation.id,
            actor=current_user,
            before_snapshot=before,
            after_snapshot={"status": "CANCELLED", "available_qty": asset.available_qty},
        )

    loaded = (
        await db.execute(
            select(Reservation)
            .options(selectinload(Reservation.asset), selectinload(Reservation.user))
            .where(Reservation.id == reservation_id)
        )
    ).scalar_one()
    res = serialize_reservation(loaded)
    if promoted_info:
        await ws_manager.broadcast("WAITLIST_PROMOTED", promoted_info)
    await ws_manager.broadcast("RESERVATION_CANCELLED", {"reservation_id": res.id, "asset_id": res.asset_id})
    await ws_manager.broadcast("INVENTORY_UPDATED", {"asset_id": res.asset_id, "asset_code": res.asset_code})
    return res


# ---------------------------------------------------------------------------
# FIFO Waitlist
# ---------------------------------------------------------------------------


@router.get("/waitlist", response_model=List[WaitlistResponse])
async def list_waitlist(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    stmt = (
        select(WaitlistEntry)
        .options(selectinload(WaitlistEntry.asset), selectinload(WaitlistEntry.user))
        .where(WaitlistEntry.status.in_(["WAITING", "PROMOTED"]))
        .order_by(WaitlistEntry.created_at.asc(), WaitlistEntry.id.asc())
    )
    all_entries = (await db.execute(stmt)).scalars().all()

    # Compute FIFO position per asset for WAITING entries
    positions: dict[int, int] = {}
    asset_counters: dict[int, int] = {}
    for entry in all_entries:
        if entry.status == "WAITING":
            asset_counters[entry.asset_id] = asset_counters.get(entry.asset_id, 0) + 1
            positions[entry.id] = asset_counters[entry.asset_id]
        else:
            positions[entry.id] = 0

    visible = [
        e for e in all_entries
        if current_user.role != "student" or e.user_id == current_user.id
    ]
    return [
        WaitlistResponse(
            id=e.id,
            asset_id=e.asset_id,
            asset_code=e.asset.asset_code,
            asset_name=e.asset.name,
            user_id=e.user_id,
            user_name=e.user.full_name,
            campus_id=e.user.campus_id,
            status=e.status,
            position=positions.get(e.id, 0),
            created_at=e.created_at,
            promoted_at=e.promoted_at,
        )
        for e in visible
    ]


@router.post("/waitlist", response_model=WaitlistResponse, status_code=status.HTTP_201_CREATED)
async def join_waitlist(
    payload: WaitlistJoinRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    async with locked_transaction(db):
        asset = (
            await db.execute(
                select(Asset).where(Asset.id == payload.asset_id).with_for_update()
            )
        ).scalar_one_or_none()
        if not asset or asset.is_retired:
            raise HTTPException(status_code=404, detail="Asset not found or retired")

        if asset.available_qty > 0:
            raise HTTPException(
                status_code=409,
                detail="Asset has available stock! You can reserve it directly instead of joining the waitlist.",
            )

        existing = (
            await db.execute(
                select(WaitlistEntry).where(
                    WaitlistEntry.asset_id == asset.id,
                    WaitlistEntry.user_id == current_user.id,
                    WaitlistEntry.status == "WAITING",
                )
            )
        ).scalar_one_or_none()
        if existing:
            raise HTTPException(status_code=409, detail="You are already on the waitlist for this asset")

        entry = WaitlistEntry(
            asset_id=asset.id,
            user_id=current_user.id,
            status="WAITING",
        )
        db.add(entry)
        await db.flush()

        pos = (
            await db.execute(
                select(func.count(WaitlistEntry.id)).where(
                    WaitlistEntry.asset_id == asset.id,
                    WaitlistEntry.status == "WAITING",
                    WaitlistEntry.id <= entry.id,
                )
            )
        ).scalar_one()

        record_audit_log(
            db,
            action="WAITLIST_JOINED",
            entity_type="waitlist",
            entity_id=entry.id,
            actor=current_user,
            after_snapshot={"asset_code": asset.asset_code, "position": pos},
        )

    await ws_manager.broadcast(
        "WAITLIST_JOINED",
        {"asset_id": asset.id, "asset_code": asset.asset_code, "user_id": current_user.id, "position": pos},
    )
    await ws_manager.broadcast("INVENTORY_UPDATED", {"asset_id": asset.id, "asset_code": asset.asset_code})

    return WaitlistResponse(
        id=entry.id,
        asset_id=asset.id,
        asset_code=asset.asset_code,
        asset_name=asset.name,
        user_id=current_user.id,
        user_name=current_user.full_name,
        campus_id=current_user.campus_id,
        status=entry.status,
        position=pos,
        created_at=entry.created_at,
        promoted_at=None,
    )


@router.delete("/waitlist/{entry_id}")
async def leave_waitlist(
    entry_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    entry = (
        await db.execute(
            select(WaitlistEntry)
            .options(selectinload(WaitlistEntry.asset))
            .where(WaitlistEntry.id == entry_id)
        )
    ).scalar_one_or_none()
    if not entry:
        raise HTTPException(status_code=404, detail="Waitlist entry not found")
    if current_user.role == "student" and entry.user_id != current_user.id:
        raise HTTPException(status_code=403, detail="Forbidden")
    if entry.status != "WAITING":
        raise HTTPException(status_code=409, detail="Entry is no longer waiting")

    entry.status = "CANCELLED"
    record_audit_log(
        db,
        action="WAITLIST_CANCELLED",
        entity_type="waitlist",
        entity_id=entry.id,
        actor=current_user,
        after_snapshot={"status": "CANCELLED", "asset_code": entry.asset.asset_code},
    )
    await db.commit()
    await ws_manager.broadcast("INVENTORY_UPDATED", {"asset_id": entry.asset_id, "asset_code": entry.asset.asset_code})
    return {"status": "cancelled", "id": entry_id}


# ---------------------------------------------------------------------------
# Loans & Dual-QR Handshake
# ---------------------------------------------------------------------------


@router.get("/loans", response_model=List[LoanResponse])
async def list_loans(
    status_filter: Optional[str] = Query(default=None, alias="status"),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    stmt = (
        select(Loan)
        .options(
            selectinload(Loan.asset).selectinload(Asset.category),
            selectinload(Loan.user),
            selectinload(Loan.issued_by),
            selectinload(Loan.returned_to),
        )
        .order_by(Loan.id.desc())
    )
    if current_user.role == "student":
        stmt = stmt.where(Loan.user_id == current_user.id)
    if status_filter:
        stmt = stmt.where(Loan.status == status_filter)
    rows = (await db.execute(stmt)).scalars().all()
    return [serialize_loan(l) for l in rows]


@router.post("/loans/inspect-qr")
async def inspect_qr_token(
    user_qr_token: Optional[str] = Query(default=None),
    asset_qr_token: Optional[str] = Query(default=None),
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_roles("lab_assistant", "admin")),
):
    """
    Kiosk helper: verifies a scanned student QR pass and/or asset QR label
    and returns live context (active reservations, active loans, kit components).
    """
    result: dict = {}

    if user_qr_token:
        student_id = verify_user_qr_token(user_qr_token)
        student = (
            await db.execute(select(User).where(User.id == student_id))
        ).scalar_one_or_none()
        if not student:
            raise HTTPException(status_code=404, detail="Student account not found")
        active_res = (
            await db.execute(
                select(Reservation)
                .options(selectinload(Reservation.asset), selectinload(Reservation.user))
                .where(
                    Reservation.user_id == student.id,
                    Reservation.status == "ACTIVE",
                )
            )
        ).scalars().all()
        result["student"] = {
            "id": student.id,
            "full_name": student.full_name,
            "campus_id": student.campus_id,
            "email": student.email,
            "department": student.department,
            "active_reservations": [serialize_reservation(r) for r in active_res],
        }

    if asset_qr_token:
        asset_code = verify_asset_qr_token(asset_qr_token)
        asset = (
            await db.execute(
                select(Asset)
                .options(selectinload(Asset.category), selectinload(Asset.kit_components))
                .where(Asset.asset_code == asset_code)
            )
        ).scalar_one_or_none()
        if not asset:
            raise HTTPException(status_code=404, detail=f"Asset '{asset_code}' not found")

        active_loans = (
            await db.execute(
                select(Loan)
                .options(
                    selectinload(Loan.asset).selectinload(Asset.category),
                    selectinload(Loan.user),
                    selectinload(Loan.issued_by),
                    selectinload(Loan.returned_to),
                )
                .where(Loan.asset_id == asset.id, Loan.status == "ISSUED")
                .order_by(Loan.issued_at.asc())
            )
        ).scalars().all()

        result["asset"] = {
            "id": asset.id,
            "asset_code": asset.asset_code,
            "name": asset.name,
            "location": asset.location,
            "category_name": asset.category.name if asset.category else "General",
            "loan_duration_hours": asset.category.loan_duration_hours if asset.category else 48,
            "daily_fine_rate": asset.category.daily_fine_rate if asset.category else 50.0,
            "available_qty": asset.available_qty,
            "total_qty": asset.total_qty,
            "is_composite": asset.is_composite,
            "is_retired": asset.is_retired,
            "kit_components": [
                KitComponentResponse.model_validate(c).model_dump()
                for c in asset.kit_components
            ],
            "active_loans": [serialize_loan(l).model_dump() for l in active_loans],
        }

    return result


@router.post("/loans/checkout", response_model=LoanResponse, status_code=status.HTTP_201_CREATED)
async def dual_qr_checkout(
    payload: CheckoutRequest,
    db: AsyncSession = Depends(get_db),
    staff: User = Depends(require_roles("lab_assistant", "admin")),
):
    """
    Cryptographic Dual-QR Handshake Checkout:
    1. Verifies 60-second HMAC-SHA256 student QR pass.
    2. Verifies permanent HMAC-SHA256 physical asset QR label.
    3. Locks Asset (and Reservation) inside an ACID transaction (`SELECT ... FOR UPDATE`).
    4. Creates Loan + immutable AuditLog (`ISSUED`) and broadcasts WebSocket updates.
    """
    student_id = verify_user_qr_token(payload.user_qr_token)
    asset_code = verify_asset_qr_token(payload.asset_qr_token)
    now = utcnow()

    async with locked_transaction(db):
        student = (
            await db.execute(select(User).where(User.id == student_id))
        ).scalar_one_or_none()
        if not student or not student.is_active:
            raise HTTPException(status_code=404, detail="Student account not found or inactive")

        asset = (
            await db.execute(
                select(Asset)
                .options(selectinload(Asset.category))
                .where(Asset.asset_code == asset_code)
                .with_for_update()
            )
        ).scalar_one_or_none()
        if not asset or asset.is_retired:
            raise HTTPException(status_code=404, detail="Asset not found or retired")

        category: Category = asset.category
        active_cat_loans = (
            await db.execute(
                select(func.count(Loan.id))
                .join(Asset, Loan.asset_id == Asset.id)
                .where(
                    Loan.user_id == student.id,
                    Loan.status == "ISSUED",
                    Asset.category_id == category.id,
                )
            )
        ).scalar_one()
        if active_cat_loans >= category.max_active_loans:
            raise HTTPException(
                status_code=409,
                detail=f"Student already has {active_cat_loans}/{category.max_active_loans} active loans in '{category.name}'.",
            )

        # Check if student holds an active reservation for this asset
        reservation = (
            await db.execute(
                select(Reservation)
                .where(
                    Reservation.asset_id == asset.id,
                    Reservation.user_id == student.id,
                    Reservation.status == "ACTIVE",
                    Reservation.expires_at > now,
                )
                .order_by(Reservation.created_at.asc())
                .limit(1)
                .with_for_update()
            )
        ).scalar_one_or_none()

        before_state = {
            "available_qty": asset.available_qty,
            "reservation_id": reservation.id if reservation else None,
        }

        if reservation:
            reservation.status = "FULFILLED"
            reservation.fulfilled_at = now
        else:
            if asset.available_qty <= 0:
                raise HTTPException(
                    status_code=409,
                    detail="Asset out of stock (available_qty=0) and student has no active reservation.",
                )
            asset.available_qty -= 1

        due_at = now + timedelta(hours=category.loan_duration_hours)
        loan = Loan(
            asset_id=asset.id,
            user_id=student.id,
            issued_by_id=staff.id,
            reservation_id=reservation.id if reservation else None,
            status="ISSUED",
            issued_at=now,
            due_at=due_at,
            checkout_photo_url=payload.checkout_photo_url,
            checkout_notes=payload.checkout_notes.strip(),
        )
        db.add(loan)
        await db.flush()

        record_audit_log(
            db,
            action="ISSUED",
            entity_type="loan",
            entity_id=loan.id,
            actor=staff,
            before_snapshot=before_state,
            after_snapshot={
                "loan_id": loan.id,
                "status": "ISSUED",
                "available_qty": asset.available_qty,
                "borrower_id": student.id,
                "borrower_campus_id": student.campus_id,
                "due_at": due_at.isoformat(),
            },
            metadata_json={
                "asset_code": asset.asset_code,
                "dual_qr_verified": True,
                "reservation_fulfilled": bool(reservation),
            },
        )

    loaded = (
        await db.execute(
            select(Loan)
            .options(
                selectinload(Loan.asset).selectinload(Asset.category),
                selectinload(Loan.user),
                selectinload(Loan.issued_by),
                selectinload(Loan.returned_to),
            )
            .where(Loan.id == loan.id)
        )
    ).scalar_one()
    res = serialize_loan(loaded)
    await ws_manager.broadcast(
        "LOAN_ISSUED",
        {
            "loan_id": res.id,
            "asset_id": res.asset_id,
            "asset_code": res.asset_code,
            "asset_name": res.asset_name,
            "user_id": res.user_id,
            "user_name": res.user_name,
        },
    )
    await ws_manager.broadcast("INVENTORY_UPDATED", {"asset_id": res.asset_id, "asset_code": res.asset_code})
    return res


@router.post("/loans/return", response_model=LoanResponse)
async def return_loan(
    payload: ReturnRequest,
    db: AsyncSession = Depends(get_db),
    staff: User = Depends(require_roles("lab_assistant", "admin")),
):
    """
    Processes asset return with composite kit sub-component verification,
    condition photo attachment, dynamic overdue fine generation, and FIFO waitlist promotion.
    """
    asset_code = verify_asset_qr_token(payload.asset_qr_token)
    student_id_filter: Optional[int] = None
    if payload.user_qr_token:
        student_id_filter = verify_user_qr_token(payload.user_qr_token)

    now = utcnow()
    promoted_info = None
    fine_created_info = None

    async with locked_transaction(db):
        asset = (
            await db.execute(
                select(Asset)
                .options(selectinload(Asset.category), selectinload(Asset.kit_components))
                .where(Asset.asset_code == asset_code)
                .with_for_update()
            )
        ).scalar_one_or_none()
        if not asset:
            raise HTTPException(status_code=404, detail=f"Asset '{asset_code}' not found")

        loan_stmt = select(Loan).where(Loan.asset_id == asset.id, Loan.status == "ISSUED")
        if payload.loan_id:
            loan_stmt = loan_stmt.where(Loan.id == payload.loan_id)
        elif student_id_filter:
            loan_stmt = loan_stmt.where(Loan.user_id == student_id_filter)
        loan_stmt = loan_stmt.order_by(Loan.issued_at.asc()).with_for_update()

        matching_loans = (await db.execute(loan_stmt)).scalars().all()
        if not matching_loans:
            raise HTTPException(status_code=404, detail="No matching active loan found for this asset")
        if len(matching_loans) > 1 and not payload.loan_id:
            raise HTTPException(
                status_code=409,
                detail="Multiple active loans exist for this asset. Select the specific loan or scan the borrower's QR.",
            )
        loan = matching_loans[0]

        # Enforce composite kit sub-component verification
        if asset.is_composite and asset.kit_components:
            provided_ids = {item.component_id for item in payload.component_checklist}
            required_ids = {comp.id for comp in asset.kit_components}
            missing_checks = required_ids - provided_ids
            if missing_checks:
                raise HTTPException(
                    status_code=400,
                    detail="Composite kit return requires verifying all sub-components before check-in.",
                )

        checklist_dicts = [item.model_dump() for item in payload.component_checklist]
        component_issues = [
            item for item in payload.component_checklist if item.status in ("MISSING", "DAMAGED")
        ]
        is_damaged = bool(payload.has_damage or len(component_issues) > 0)

        before_state = {
            "loan_status": loan.status,
            "available_qty": asset.available_qty,
            "maintenance_qty": asset.maintenance_qty,
        }

        loan.returned_at = now
        loan.returned_to_id = staff.id
        loan.checkin_photo_url = payload.checkin_photo_url
        loan.return_notes = payload.return_notes.strip()
        loan.component_checklist_json = checklist_dicts if checklist_dicts else None
        loan.has_damage = is_damaged
        loan.status = "DAMAGED" if is_damaged else "RETURNED"

        # Dynamic overdue fine calculation
        rate = asset.category.daily_fine_rate if asset.category else 50.0
        is_overdue, overdue_days, overdue_fine_amount = compute_overdue_metrics(loan, rate)
        if is_overdue and overdue_fine_amount > 0:
            fine = Fine(
                loan_id=loan.id,
                user_id=loan.user_id,
                amount=overdue_fine_amount,
                currency="INR",
                reason=f"Overdue by {overdue_days} day(s) @ ₹{rate:.2f}/day ({asset.name})",
                status="UNPAID",
            )
            db.add(fine)
            await db.flush()
            fine_created_info = {"fine_id": fine.id, "amount": fine.amount, "user_id": loan.user_id}
            record_audit_log(
                db,
                action="FINE_ASSESSED",
                entity_type="fine",
                entity_id=fine.id,
                actor=staff,
                after_snapshot={"amount": fine.amount, "reason": fine.reason, "status": "UNPAID"},
            )

        if is_damaged and payload.damage_fee > 0:
            dmg_details = ", ".join(f"{c.name} ({c.status})" for c in component_issues) or "Equipment damage"
            dmg_fine = Fine(
                loan_id=loan.id,
                user_id=loan.user_id,
                amount=round(payload.damage_fee, 2),
                currency="INR",
                reason=f"Damage/Missing Parts: {dmg_details}",
                status="UNPAID",
            )
            db.add(dmg_fine)
            await db.flush()
            fine_created_info = {"fine_id": dmg_fine.id, "amount": dmg_fine.amount, "user_id": loan.user_id}

        if is_damaged:
            asset.maintenance_qty += 1
        else:
            promoted_info = await _promote_next_waitlist_or_restore(
                db, asset=asset, actor=staff
            )

        record_audit_log(
            db,
            action="DAMAGED" if is_damaged else "RETURNED",
            entity_type="loan",
            entity_id=loan.id,
            actor=staff,
            before_snapshot=before_state,
            after_snapshot={
                "loan_status": loan.status,
                "available_qty": asset.available_qty,
                "maintenance_qty": asset.maintenance_qty,
                "has_damage": is_damaged,
                "overdue_fine": overdue_fine_amount,
            },
            metadata_json={
                "asset_code": asset.asset_code,
                "component_issues": [c.model_dump() for c in component_issues],
            },
        )

    loaded = (
        await db.execute(
            select(Loan)
            .options(
                selectinload(Loan.asset).selectinload(Asset.category),
                selectinload(Loan.user),
                selectinload(Loan.issued_by),
                selectinload(Loan.returned_to),
            )
            .where(Loan.id == loan.id)
        )
    ).scalar_one()
    res = serialize_loan(loaded)

    await ws_manager.broadcast(
        "LOAN_DAMAGED" if res.has_damage else "LOAN_RETURNED",
        {
            "loan_id": res.id,
            "asset_id": res.asset_id,
            "asset_code": res.asset_code,
            "asset_name": res.asset_name,
            "user_id": res.user_id,
            "has_damage": res.has_damage,
        },
    )
    if promoted_info:
        await ws_manager.broadcast("WAITLIST_PROMOTED", promoted_info)
    if fine_created_info:
        await ws_manager.broadcast("FINE_UPDATED", fine_created_info)
    await ws_manager.broadcast("INVENTORY_UPDATED", {"asset_id": res.asset_id, "asset_code": res.asset_code})
    return res
