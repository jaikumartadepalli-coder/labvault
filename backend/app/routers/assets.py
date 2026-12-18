import re
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from ..audit import record_audit_log
from ..database import get_db
from ..models import Asset, Category, KitComponent, Reservation, User, WaitlistEntry
from ..schemas import (
    AssetCreateRequest,
    AssetResponse,
    AssetUpdateRequest,
    CategoryCreateRequest,
    CategoryResponse,
    CategoryUpdateRequest,
    KitComponentResponse,
)
from ..security import get_current_user, require_roles, sign_asset_qr_token, verify_asset_qr_token
from ..ws import ws_manager

router = APIRouter(prefix="/api", tags=["Categories & Assets"])


def _slugify(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")


async def serialize_asset(db: AsyncSession, asset: Asset) -> AssetResponse:
    waitlist_count = (
        await db.execute(
            select(func.count(WaitlistEntry.id)).where(
                WaitlistEntry.asset_id == asset.id,
                WaitlistEntry.status == "WAITING",
            )
        )
    ).scalar_one()
    active_res_count = (
        await db.execute(
            select(func.count(Reservation.id)).where(
                Reservation.asset_id == asset.id,
                Reservation.status == "ACTIVE",
            )
        )
    ).scalar_one()
    return AssetResponse(
        id=asset.id,
        asset_code=asset.asset_code,
        name=asset.name,
        description=asset.description,
        category_id=asset.category_id,
        category_name=asset.category.name if asset.category else "Uncategorized",
        loan_duration_hours=asset.category.loan_duration_hours if asset.category else 48,
        daily_fine_rate=asset.category.daily_fine_rate if asset.category else 50.0,
        location=asset.location,
        serial_number=asset.serial_number,
        total_qty=asset.total_qty,
        available_qty=asset.available_qty,
        maintenance_qty=asset.maintenance_qty,
        is_composite=asset.is_composite,
        is_retired=asset.is_retired,
        asset_qr_token=asset.asset_qr_token,
        waitlist_count=waitlist_count,
        active_reservations_count=active_res_count,
        kit_components=[
            KitComponentResponse.model_validate(kc) for kc in asset.kit_components
        ],
        created_at=asset.created_at,
        updated_at=asset.updated_at,
    )


# --- Categories ---
@router.get("/categories", response_model=List[CategoryResponse])
async def list_categories(db: AsyncSession = Depends(get_db)):
    rows = (await db.execute(select(Category).order_by(Category.id.asc()))).scalars().all()
    return [CategoryResponse.model_validate(c) for c in rows]


@router.post("/categories", response_model=CategoryResponse, status_code=status.HTTP_201_CREATED)
async def create_category(
    payload: CategoryCreateRequest,
    db: AsyncSession = Depends(get_db),
    admin_user: User = Depends(require_roles("admin")),
):
    slug = _slugify(payload.name)
    exists = (
        await db.execute(select(Category).where(Category.slug == slug))
    ).scalar_one_or_none()
    if exists:
        raise HTTPException(status_code=409, detail="Category already exists")

    cat = Category(
        name=payload.name.strip(),
        slug=slug,
        description=payload.description.strip(),
        loan_duration_hours=payload.loan_duration_hours,
        daily_fine_rate=payload.daily_fine_rate,
        max_active_loans=payload.max_active_loans,
    )
    db.add(cat)
    await db.flush()
    record_audit_log(
        db,
        action="CATEGORY_CREATED",
        entity_type="category",
        entity_id=cat.id,
        actor=admin_user,
        after_snapshot={
            "name": cat.name,
            "loan_duration_hours": cat.loan_duration_hours,
            "daily_fine_rate": cat.daily_fine_rate,
        },
    )
    await db.commit()
    await db.refresh(cat)
    await ws_manager.broadcast("CATEGORY_UPDATED", {"category_id": cat.id, "name": cat.name})
    return CategoryResponse.model_validate(cat)


@router.patch("/categories/{category_id}", response_model=CategoryResponse)
async def update_category(
    category_id: int,
    payload: CategoryUpdateRequest,
    db: AsyncSession = Depends(get_db),
    admin_user: User = Depends(require_roles("admin")),
):
    cat = (
        await db.execute(select(Category).where(Category.id == category_id))
    ).scalar_one_or_none()
    if not cat:
        raise HTTPException(status_code=404, detail="Category not found")

    before = {
        "name": cat.name,
        "loan_duration_hours": cat.loan_duration_hours,
        "daily_fine_rate": cat.daily_fine_rate,
        "max_active_loans": cat.max_active_loans,
    }
    if payload.name is not None:
        cat.name = payload.name.strip()
        cat.slug = _slugify(cat.name)
    if payload.description is not None:
        cat.description = payload.description.strip()
    if payload.loan_duration_hours is not None:
        cat.loan_duration_hours = payload.loan_duration_hours
    if payload.daily_fine_rate is not None:
        cat.daily_fine_rate = payload.daily_fine_rate
    if payload.max_active_loans is not None:
        cat.max_active_loans = payload.max_active_loans

    record_audit_log(
        db,
        action="CATEGORY_UPDATED",
        entity_type="category",
        entity_id=cat.id,
        actor=admin_user,
        before_snapshot=before,
        after_snapshot={
            "name": cat.name,
            "loan_duration_hours": cat.loan_duration_hours,
            "daily_fine_rate": cat.daily_fine_rate,
            "max_active_loans": cat.max_active_loans,
        },
    )
    await db.commit()
    await db.refresh(cat)
    await ws_manager.broadcast("CATEGORY_UPDATED", {"category_id": cat.id, "name": cat.name})
    return CategoryResponse.model_validate(cat)


# --- Assets ---
@router.get("/assets", response_model=List[AssetResponse])
async def list_assets(
    search: Optional[str] = Query(default=None),
    category_id: Optional[int] = Query(default=None),
    include_retired: bool = Query(default=False),
    db: AsyncSession = Depends(get_db),
    _: User = Depends(get_current_user),
):
    stmt = (
        select(Asset)
        .options(selectinload(Asset.category), selectinload(Asset.kit_components))
        .order_by(Asset.id.asc())
    )
    if not include_retired:
        stmt = stmt.where(Asset.is_retired == False)  # noqa: E712
    if category_id is not None:
        stmt = stmt.where(Asset.category_id == category_id)
    if search:
        pattern = f"%{search.strip()}%"
        stmt = stmt.where(
            Asset.name.ilike(pattern)
            | Asset.asset_code.ilike(pattern)
            | Asset.location.ilike(pattern)
        )

    assets = (await db.execute(stmt)).scalars().all()
    return [await serialize_asset(db, a) for a in assets]


@router.get("/assets/verify-qr", response_model=AssetResponse)
async def verify_asset_qr(
    token: str = Query(...),
    db: AsyncSession = Depends(get_db),
    _: User = Depends(get_current_user),
):
    asset_code = verify_asset_qr_token(token)
    asset = (
        await db.execute(
            select(Asset)
            .options(selectinload(Asset.category), selectinload(Asset.kit_components))
            .where(Asset.asset_code == asset_code)
        )
    ).scalar_one_or_none()
    if not asset:
        raise HTTPException(status_code=404, detail=f"Asset '{asset_code}' not found")
    return await serialize_asset(db, asset)


@router.post("/assets", response_model=AssetResponse, status_code=status.HTTP_201_CREATED)
async def create_asset(
    payload: AssetCreateRequest,
    db: AsyncSession = Depends(get_db),
    admin_user: User = Depends(require_roles("admin")),
):
    code = payload.asset_code.strip().upper()
    existing = (
        await db.execute(select(Asset).where(Asset.asset_code == code))
    ).scalar_one_or_none()
    if existing:
        raise HTTPException(status_code=409, detail=f"Asset code '{code}' already exists")

    cat = (
        await db.execute(select(Category).where(Category.id == payload.category_id))
    ).scalar_one_or_none()
    if not cat:
        raise HTTPException(status_code=404, detail="Category not found")

    is_composite = payload.is_composite or len(payload.kit_components) > 0
    asset = Asset(
        asset_code=code,
        name=payload.name.strip(),
        description=payload.description.strip(),
        category_id=payload.category_id,
        location=payload.location.strip(),
        serial_number=payload.serial_number.strip() if payload.serial_number else None,
        total_qty=payload.total_qty,
        available_qty=payload.total_qty,
        maintenance_qty=0,
        is_composite=is_composite,
        is_retired=False,
        asset_qr_token=sign_asset_qr_token(code),
    )
    db.add(asset)
    await db.flush()

    for comp in payload.kit_components:
        db.add(
            KitComponent(
                parent_asset_id=asset.id,
                name=comp.name.strip(),
                part_code=comp.part_code.strip().upper(),
                quantity=comp.quantity,
                is_critical=comp.is_critical,
            )
        )

    record_audit_log(
        db,
        action="ASSET_CREATED",
        entity_type="asset",
        entity_id=asset.id,
        actor=admin_user,
        after_snapshot={
            "asset_code": asset.asset_code,
            "name": asset.name,
            "total_qty": asset.total_qty,
            "is_composite": asset.is_composite,
        },
    )
    await db.commit()

    loaded = (
        await db.execute(
            select(Asset)
            .options(selectinload(Asset.category), selectinload(Asset.kit_components))
            .where(Asset.id == asset.id)
        )
    ).scalar_one()
    res = await serialize_asset(db, loaded)
    await ws_manager.broadcast("INVENTORY_UPDATED", {"asset_id": res.id, "asset_code": res.asset_code})
    return res


@router.patch("/assets/{asset_id}", response_model=AssetResponse)
async def update_asset(
    asset_id: int,
    payload: AssetUpdateRequest,
    db: AsyncSession = Depends(get_db),
    admin_user: User = Depends(require_roles("admin")),
):
    asset = (
        await db.execute(
            select(Asset)
            .options(selectinload(Asset.category), selectinload(Asset.kit_components))
            .where(Asset.id == asset_id)
        )
    ).scalar_one_or_none()
    if not asset:
        raise HTTPException(status_code=404, detail="Asset not found")

    before = {
        "name": asset.name,
        "location": asset.location,
        "total_qty": asset.total_qty,
        "available_qty": asset.available_qty,
        "maintenance_qty": asset.maintenance_qty,
        "is_retired": asset.is_retired,
    }

    if payload.name is not None:
        asset.name = payload.name.strip()
    if payload.description is not None:
        asset.description = payload.description.strip()
    if payload.category_id is not None:
        cat = (
            await db.execute(select(Category).where(Category.id == payload.category_id))
        ).scalar_one_or_none()
        if not cat:
            raise HTTPException(status_code=404, detail="Category not found")
        asset.category_id = payload.category_id
    if payload.location is not None:
        asset.location = payload.location.strip()
    if payload.serial_number is not None:
        asset.serial_number = payload.serial_number.strip() or None
    if payload.total_qty is not None:
        diff = payload.total_qty - asset.total_qty
        asset.total_qty = payload.total_qty
        asset.available_qty = max(0, asset.available_qty + diff)
    if payload.available_qty is not None:
        asset.available_qty = min(payload.available_qty, asset.total_qty)
    if payload.maintenance_qty is not None:
        asset.maintenance_qty = payload.maintenance_qty
    if payload.is_composite is not None:
        asset.is_composite = payload.is_composite
    if payload.is_retired is not None:
        asset.is_retired = payload.is_retired

    if payload.kit_components is not None:
        asset.kit_components.clear()
        await db.flush()
        for comp in payload.kit_components:
            asset.kit_components.append(
                KitComponent(
                    parent_asset_id=asset.id,
                    name=comp.name.strip(),
                    part_code=comp.part_code.strip().upper(),
                    quantity=comp.quantity,
                    is_critical=comp.is_critical,
                )
            )
        if len(payload.kit_components) > 0:
            asset.is_composite = True

    action = "ASSET_RETIRED" if (payload.is_retired and not before["is_retired"]) else "ASSET_UPDATED"
    record_audit_log(
        db,
        action=action,
        entity_type="asset",
        entity_id=asset.id,
        actor=admin_user,
        before_snapshot=before,
        after_snapshot={
            "name": asset.name,
            "location": asset.location,
            "total_qty": asset.total_qty,
            "available_qty": asset.available_qty,
            "maintenance_qty": asset.maintenance_qty,
            "is_retired": asset.is_retired,
        },
    )
    await db.commit()

    loaded = (
        await db.execute(
            select(Asset)
            .options(selectinload(Asset.category), selectinload(Asset.kit_components))
            .where(Asset.id == asset.id)
        )
    ).scalar_one()
    res = await serialize_asset(db, loaded)
    await ws_manager.broadcast("INVENTORY_UPDATED", {"asset_id": res.id, "asset_code": res.asset_code})
    return res
