from fastapi import APIRouter, Depends, Request

from ..models import User
from ..schemas import PresignUploadRequest
from ..security import require_roles
from ..storage import get_storage_backend

router = APIRouter(prefix="/api/uploads", tags=["Storage & Condition Photos"])


@router.post("/presign")
async def create_presigned_upload(
    payload: PresignUploadRequest,
    _: User = Depends(require_roles("lab_assistant", "admin")),
):
    """
    Issues a short-lived signed upload URL & token (presigned-style handler).
    Swap StorageBackend in storage.py for AWS S3 / Cloudinary without changing clients.
    """
    storage = get_storage_backend()
    return storage.create_presigned_upload(
        content_type=payload.content_type,
        folder=payload.folder,
    )


@router.put("/direct/{token}")
async def upload_direct(
    token: str,
    request: Request,
    _: User = Depends(require_roles("lab_assistant", "admin")),
):
    body = await request.body()
    content_type = request.headers.get("content-type", "")
    storage = get_storage_backend()
    public_url = storage.complete_signed_upload(token, body, content_type)
    return {"public_url": public_url, "status": "uploaded"}
