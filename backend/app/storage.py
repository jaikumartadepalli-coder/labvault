import base64
import hashlib
import hmac
import json
import secrets
import time
from abc import ABC, abstractmethod
from pathlib import Path
from typing import Dict

from fastapi import HTTPException, status

from .config import get_settings

ALLOWED_IMAGE_TYPES = {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
}
MAX_UPLOAD_BYTES = 8 * 1024 * 1024  # 8 MB


class StorageBackend(ABC):
    """Abstract storage provider easily swappable with AWS S3 or Cloudinary."""

    @abstractmethod
    def create_presigned_upload(self, content_type: str, folder: str = "conditions") -> Dict:
        ...

    @abstractmethod
    def complete_signed_upload(self, token: str, data: bytes, actual_content_type: str) -> str:
        ...


class LocalPresignedStorage(StorageBackend):
    def __init__(self, upload_dir: Path, signing_secret: str, base_url: str):
        self.upload_dir = upload_dir
        self.upload_dir.mkdir(parents=True, exist_ok=True)
        self.signing_secret = signing_secret.encode("utf-8")
        self.base_url = base_url.rstrip("/")

    def _sign(self, payload_b64: str) -> str:
        return hmac.new(
            self.signing_secret, payload_b64.encode("utf-8"), hashlib.sha256
        ).hexdigest()

    def create_presigned_upload(self, content_type: str, folder: str = "conditions") -> Dict:
        if content_type not in ALLOWED_IMAGE_TYPES:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Unsupported content type '{content_type}'. Allowed: {', '.join(ALLOWED_IMAGE_TYPES)}",
            )
        ext = ALLOWED_IMAGE_TYPES[content_type]
        safe_folder = "".join(c for c in folder if c.isalnum() or c in ("-", "_")) or "conditions"
        filename = f"{safe_folder}/{int(time.time())}_{secrets.token_hex(8)}{ext}"
        payload = {
            "key": filename,
            "content_type": content_type,
            "exp": int(time.time()) + 300,  # 5 min presigned URL
        }
        payload_b64 = base64.urlsafe_b64encode(json.dumps(payload).encode("utf-8")).decode("utf-8")
        sig = self._sign(payload_b64)
        token = f"{payload_b64}.{sig}"
        return {
            "upload_token": token,
            "upload_url": f"/api/uploads/direct/{token}",
            "public_url": f"/uploads/{filename}",
            "expires_in": 300,
            "method": "PUT",
            "provider": "local-presigned",
        }

    def verify_upload_token(self, token: str) -> Dict:
        parts = token.split(".")
        if len(parts) != 2:
            raise HTTPException(status_code=400, detail="Malformed upload token")
        payload_b64, sig = parts
        expected = self._sign(payload_b64)
        if not hmac.compare_digest(sig, expected):
            raise HTTPException(status_code=403, detail="Invalid upload signature")
        try:
            payload = json.loads(base64.urlsafe_b64decode(payload_b64.encode("utf-8")))
        except Exception as exc:
            raise HTTPException(status_code=400, detail="Corrupted upload token") from exc
        if int(time.time()) > int(payload["exp"]):
            raise HTTPException(status_code=403, detail="Presigned upload URL expired")
        return payload

    def complete_signed_upload(self, token: str, data: bytes, actual_content_type: str) -> str:
        payload = self.verify_upload_token(token)
        if len(data) == 0:
            raise HTTPException(status_code=400, detail="Empty file uploaded")
        if len(data) > MAX_UPLOAD_BYTES:
            raise HTTPException(status_code=413, detail="File exceeds 8 MB limit")

        expected_ct = payload["content_type"]
        if actual_content_type and actual_content_type.split(";")[0].strip() != expected_ct:
            # Allow octet-stream fallback from raw PUT if signature valid
            if actual_content_type != "application/octet-stream":
                raise HTTPException(
                    status_code=400,
                    detail=f"Content-Type mismatch: expected {expected_ct}, got {actual_content_type}",
                )

        target_path = (self.upload_dir / payload["key"]).resolve()
        if not str(target_path).startswith(str(self.upload_dir.resolve())):
            raise HTTPException(status_code=400, detail="Invalid upload path")
        target_path.parent.mkdir(parents=True, exist_ok=True)
        target_path.write_bytes(data)
        return f"/uploads/{payload['key']}"


def get_storage_backend() -> StorageBackend:
    settings = get_settings()
    return LocalPresignedStorage(
        upload_dir=Path(settings.UPLOAD_DIR),
        signing_secret=settings.UPLOAD_SIGNING_SECRET,
        base_url=settings.BASE_URL,
    )
