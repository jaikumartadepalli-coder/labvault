import logging
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from .config import get_settings
from .database import close_engine, create_tables_and_seed, get_db_dialect
from .routers import assets, audit, auth, fines, loans, uploads
from .ws import ws_manager

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("labvault.main")


@asynccontextmanager
async def lifespan(app: FastAPI):
    settings = get_settings()
    Path(settings.UPLOAD_DIR).mkdir(parents=True, exist_ok=True)
    await create_tables_and_seed()
    logger.info("LabVault API started (db_dialect=%s).", get_db_dialect())
    yield
    await close_engine()


settings = get_settings()
app = FastAPI(
    title="LabVault — QR-Based Lab Equipment & Library Asset Lifecycle System",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

upload_path = Path(settings.UPLOAD_DIR)
upload_path.mkdir(parents=True, exist_ok=True)
app.mount("/uploads", StaticFiles(directory=str(upload_path)), name="uploads")

app.include_router(auth.router)
app.include_router(assets.router)
app.include_router(loans.router)
app.include_router(fines.router)
app.include_router(uploads.router)
app.include_router(audit.router)


@app.get("/api/health")
async def health():
    return {
        "status": "ok",
        "service": "labvault-api",
        "db_dialect": get_db_dialect(),
    }


@app.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket):
    await ws_manager.connect(websocket)
    try:
        while True:
            msg = await websocket.receive_text()
            if msg == "ping":
                await websocket.send_text('{"type":"PONG"}')
    except WebSocketDisconnect:
        ws_manager.disconnect(websocket)
    except Exception:
        ws_manager.disconnect(websocket)
