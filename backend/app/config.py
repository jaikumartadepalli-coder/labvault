from functools import lru_cache
from pathlib import Path
from typing import List
from pydantic_settings import BaseSettings, SettingsConfigDict


BASE_DIR = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(BASE_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    DATABASE_URL: str = "mysql+aiomysql://labvault_user:labvault_password@localhost:3306/labvault"
    ALLOW_SQLITE_FALLBACK: bool = True
    SQLITE_FALLBACK_URL: str = f"sqlite+aiosqlite:///{(BASE_DIR / 'labvault_fallback.db').as_posix()}"

    JWT_SECRET: str = "labvault-dev-jwt-secret-key-2026-hmac-sha256"
    JWT_ALGORITHM: str = "HS256"
    JWT_EXPIRE_MINUTES: int = 720

    QR_SIGNING_SECRET: str = "labvault-dev-qr-hmac-sha256-signing-secret-2026"
    USER_QR_TTL_SECONDS: int = 60

    STORAGE_PROVIDER: str = "local"
    UPLOAD_DIR: str = str(BASE_DIR / "uploads")
    UPLOAD_SIGNING_SECRET: str = "labvault-dev-upload-presigned-secret-2026"
    BASE_URL: str = "http://localhost:8000"

    CORS_ORIGINS: str = "http://localhost:5173,http://127.0.0.1:5173"

    @property
    def cors_origins_list(self) -> List[str]:
        return [origin.strip() for origin in self.CORS_ORIGINS.split(",") if origin.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
