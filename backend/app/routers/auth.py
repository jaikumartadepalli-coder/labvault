from typing import List
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..audit import record_audit_log
from ..database import get_db
from ..models import User
from ..schemas import (
    AdminUpdateRoleRequest,
    AuthTokenResponse,
    UserLoginRequest,
    UserQRPassResponse,
    UserRegisterRequest,
    UserResponse,
)
from ..security import (
    create_access_token,
    generate_user_qr_token,
    get_current_user,
    hash_password,
    require_roles,
    verify_password,
)

router = APIRouter(prefix="/api/auth", tags=["Authentication & RBAC"])


@router.post("/login", response_model=AuthTokenResponse)
async def login(payload: UserLoginRequest, db: AsyncSession = Depends(get_db)):
    result = await db.execute(
        select(User).where(User.email == payload.email.lower().strip())
    )
    user = result.scalar_one_or_none()
    if not user or not verify_password(payload.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password",
        )
    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="User account is deactivated",
        )
    token = create_access_token(user)
    return AuthTokenResponse(
        access_token=token,
        user=UserResponse.model_validate(user),
    )


@router.post("/register", response_model=AuthTokenResponse, status_code=status.HTTP_201_CREATED)
async def register(payload: UserRegisterRequest, db: AsyncSession = Depends(get_db)):
    email = payload.email.lower().strip()
    campus_id = payload.campus_id.strip().upper()

    existing = (
        await db.execute(
            select(User).where(or_(User.email == email, User.campus_id == campus_id))
        )
    ).scalar_one_or_none()
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email or campus ID already exists",
        )

    # Strict RBAC: public registration always provisions 'student' role only.
    user = User(
        email=email,
        full_name=payload.full_name.strip(),
        campus_id=campus_id,
        role="student",
        department=payload.department.strip(),
        password_hash=hash_password(payload.password),
    )
    db.add(user)
    await db.flush()

    record_audit_log(
        db,
        action="USER_REGISTERED",
        entity_type="user",
        entity_id=user.id,
        actor=user,
        after_snapshot={"email": user.email, "campus_id": user.campus_id, "role": user.role},
    )
    await db.commit()
    await db.refresh(user)

    token = create_access_token(user)
    return AuthTokenResponse(
        access_token=token,
        user=UserResponse.model_validate(user),
    )


@router.get("/me", response_model=UserResponse)
async def me(current_user: User = Depends(get_current_user)):
    return UserResponse.model_validate(current_user)


@router.get("/qr-pass", response_model=UserQRPassResponse)
async def get_dynamic_qr_pass(current_user: User = Depends(get_current_user)):
    """Generates a 60-second time-bound HMAC-SHA256 QR token for the logged-in user."""
    return UserQRPassResponse(**generate_user_qr_token(current_user))


@router.get("/users", response_model=List[UserResponse])
async def list_users(
    db: AsyncSession = Depends(get_db),
    _: User = Depends(require_roles("admin", "lab_assistant")),
):
    rows = (await db.execute(select(User).order_by(User.id.asc()))).scalars().all()
    return [UserResponse.model_validate(u) for u in rows]


@router.patch("/users/{user_id}/role", response_model=UserResponse)
async def update_user_role(
    user_id: int,
    payload: AdminUpdateRoleRequest,
    db: AsyncSession = Depends(get_db),
    admin_user: User = Depends(require_roles("admin")),
):
    user = (await db.execute(select(User).where(User.id == user_id))).scalar_one_or_none()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    before = {"role": user.role}
    user.role = payload.role
    record_audit_log(
        db,
        action="USER_ROLE_UPDATED",
        entity_type="user",
        entity_id=user.id,
        actor=admin_user,
        before_snapshot=before,
        after_snapshot={"role": user.role},
    )
    await db.commit()
    await db.refresh(user)
    return UserResponse.model_validate(user)
