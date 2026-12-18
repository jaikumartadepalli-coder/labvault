import hashlib
import hmac
import secrets
import time
from datetime import datetime, timedelta, timezone
from typing import Iterable, Optional

import bcrypt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jose import JWTError, jwt
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from .config import get_settings
from .database import get_db
from .models import User

bearer_scheme = HTTPBearer(auto_error=False)


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")


def verify_password(plain_password: str, hashed_password: str) -> bool:
    try:
        return bcrypt.checkpw(
            plain_password.encode("utf-8"), hashed_password.encode("utf-8")
        )
    except Exception:
        return False


def create_access_token(user: User) -> str:
    settings = get_settings()
    now = datetime.now(timezone.utc)
    expire = now + timedelta(minutes=settings.JWT_EXPIRE_MINUTES)
    payload = {
        "sub": str(user.id),
        "email": user.email,
        "role": user.role,
        "campus_id": user.campus_id,
        "exp": expire,
        "iat": now,
    }
    return jwt.encode(payload, settings.JWT_SECRET, algorithm=settings.JWT_ALGORITHM)


def decode_access_token(token: str) -> dict:
    settings = get_settings()
    try:
        return jwt.decode(
            token, settings.JWT_SECRET, algorithms=[settings.JWT_ALGORITHM]
        )
    except JWTError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired authentication token",
        ) from exc


async def get_current_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(bearer_scheme),
    db: AsyncSession = Depends(get_db),
) -> User:
    if not credentials or not credentials.credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required",
        )
    payload = decode_access_token(credentials.credentials)
    user_id = payload.get("sub")
    if not user_id:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Malformed token subject",
        )
    result = await db.execute(select(User).where(User.id == int(user_id)))
    user = result.scalar_one_or_none()
    if db.in_transaction():
        await db.commit()
    if not user or not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Account not found or inactive",
        )
    return user


def require_roles(*allowed_roles: Iterable[str]):
    allowed = set(allowed_roles)

    async def _guard(current_user: User = Depends(get_current_user)) -> User:
        if current_user.role not in allowed:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Requires role: {', '.join(sorted(allowed))}",
            )
        return current_user

    return _guard


# ---------------------------------------------------------------------------
# Cryptographic Dual-QR Handshake (HMAC-SHA256)
# ---------------------------------------------------------------------------


def _hmac_hex(message: str) -> str:
    secret = get_settings().QR_SIGNING_SECRET.encode("utf-8")
    return hmac.new(secret, message.encode("utf-8"), hashlib.sha256).hexdigest()


def sign_asset_qr_token(asset_code: str) -> str:
    """
    Permanent cryptographic QR token embedded on physical asset labels.
    Format: LV1:ASSET:<asset_code>:<hmac_sha256_32hex>
    """
    canonical = f"ASSET:{asset_code}"
    sig = _hmac_hex(canonical)[:32]
    return f"LV1:ASSET:{asset_code}:{sig}"


def verify_asset_qr_token(token: str) -> str:
    """Validates an asset QR token and returns the verified asset_code."""
    parts = token.strip().split(":")
    if len(parts) != 4 or parts[0] != "LV1" or parts[1] != "ASSET":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid asset QR format. Expected signed LabVault asset QR.",
        )
    _, _, asset_code, provided_sig = parts
    expected_sig = _hmac_hex(f"ASSET:{asset_code}")[:32]
    if not hmac.compare_digest(provided_sig, expected_sig):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Asset QR cryptographic signature verification failed.",
        )
    return asset_code


def generate_user_qr_token(user: User) -> dict:
    """
    Generates a time-bound HMAC-SHA256 QR token valid for USER_QR_TTL_SECONDS (60s).
    Format: LV1:USER:<user_id>:<issued_at_unix>:<nonce>:<hmac_sha256_32hex>
    """
    settings = get_settings()
    issued_at = int(time.time())
    ttl = settings.USER_QR_TTL_SECONDS
    nonce = secrets.token_hex(6)
    canonical = f"USER:{user.id}:{issued_at}:{nonce}"
    sig = _hmac_hex(canonical)[:32]
    token = f"LV1:USER:{user.id}:{issued_at}:{nonce}:{sig}"
    return {
        "user_qr_token": token,
        "issued_at": issued_at,
        "expires_at": issued_at + ttl,
        "ttl_seconds": ttl,
        "user_id": user.id,
        "campus_id": user.campus_id,
    }


def verify_user_qr_token(token: str) -> int:
    """
    Validates a dynamic student QR pass: checks format, HMAC-SHA256 signature,
    and ensures age <= USER_QR_TTL_SECONDS (60s) so screenshots cannot be spoofed.
    Returns verified user_id.
    """
    settings = get_settings()
    parts = token.strip().split(":")
    if len(parts) != 6 or parts[0] != "LV1" or parts[1] != "USER":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid student QR pass format.",
        )
    _, _, user_id_str, issued_at_str, nonce, provided_sig = parts
    try:
        user_id = int(user_id_str)
        issued_at = int(issued_at_str)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Malformed student QR payload.",
        ) from exc

    canonical = f"USER:{user_id}:{issued_at}:{nonce}"
    expected_sig = _hmac_hex(canonical)[:32]
    if not hmac.compare_digest(provided_sig, expected_sig):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Student QR pass cryptographic signature invalid.",
        )

    now = int(time.time())
    age = now - issued_at
    if age < -5:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Student QR pass timestamp is in the future.",
        )
    if age > settings.USER_QR_TTL_SECONDS:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=f"Student QR pass expired ({age}s old, max {settings.USER_QR_TTL_SECONDS}s). Ask student to refresh QR.",
        )
    return user_id
