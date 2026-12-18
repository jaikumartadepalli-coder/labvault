import asyncio
import logging
from contextlib import asynccontextmanager
from typing import AsyncGenerator
from sqlalchemy import text
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from .config import get_settings
from .models import Base

logger = logging.getLogger("labvault.db")

_engine: AsyncEngine | None = None
_session_maker: async_sessionmaker[AsyncSession] | None = None
_db_dialect: str = "mysql"
# Used only when falling back to SQLite where row-level SELECT ... FOR UPDATE is unavailable
_sqlite_tx_lock = asyncio.Lock()


def get_db_dialect() -> str:
    return _db_dialect


def is_mysql() -> bool:
    return _db_dialect == "mysql"


async def init_engine() -> AsyncEngine:
    global _engine, _session_maker, _db_dialect
    if _engine is not None:
        return _engine

    settings = get_settings()
    primary_url = settings.DATABASE_URL

    if primary_url.startswith("mysql"):
        try:
            engine = create_async_engine(
                primary_url,
                echo=False,
                pool_pre_ping=True,
                pool_recycle=1800,
                connect_args={"connect_timeout": 3},
            )
            async with engine.connect() as conn:
                await conn.execute(text("SELECT 1"))
            _engine = engine
            _db_dialect = "mysql"
            _session_maker = async_sessionmaker(
                _engine, class_=AsyncSession, expire_on_commit=False
            )
            logger.info("Connected to primary MySQL database.")
            return _engine
        except Exception as exc:
            if not settings.ALLOW_SQLITE_FALLBACK:
                raise
            logger.warning(
                "MySQL unreachable (%s). Falling back cleanly to SQLite (%s).",
                exc,
                settings.SQLITE_FALLBACK_URL,
            )

    fallback_url = (
        settings.SQLITE_FALLBACK_URL
        if primary_url.startswith("mysql")
        else primary_url
    )
    engine = create_async_engine(
        fallback_url,
        echo=False,
        connect_args={"check_same_thread": False},
    )
    _engine = engine
    _db_dialect = "sqlite" if fallback_url.startswith("sqlite") else "other"
    _session_maker = async_sessionmaker(
        _engine, class_=AsyncSession, expire_on_commit=False
    )
    logger.info("Using database dialect=%s url=%s", _db_dialect, fallback_url)
    return _engine


async def create_tables_and_seed() -> None:
    engine = await init_engine()
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    from .seed import seed_database

    assert _session_maker is not None
    async with _session_maker() as session:
        await seed_database(session)


async def get_db() -> AsyncGenerator[AsyncSession, None]:
    if _session_maker is None:
        await init_engine()
    assert _session_maker is not None
    async with _session_maker() as session:
        yield session


@asynccontextmanager
async def locked_transaction(session: AsyncSession):
    """
    Executes an ACID database transaction.
    On MySQL, relies on InnoDB row-level locks (`SELECT ... FOR UPDATE`).
    On SQLite fallback, serializes critical asset-locking transactions with an asyncio lock.
    """
    if _db_dialect == "sqlite":
        async with _sqlite_tx_lock:
            if session.in_transaction():
                await session.commit()
            async with session.begin():
                yield
    else:
        if session.in_transaction():
            await session.commit()
        async with session.begin():
            yield


async def close_engine() -> None:
    global _engine
    if _engine is not None:
        await _engine.dispose()
        _engine = None
