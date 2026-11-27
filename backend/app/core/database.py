from __future__ import annotations

from collections.abc import AsyncGenerator
from typing import Any
from uuid import UUID

from sqlalchemy import JSON, event, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.orm import DeclarativeBase
from sqlalchemy.pool import StaticPool

from app.core.config import settings

# Portable JSON column type: native JSONB on PostgreSQL 16, JSON on SQLite
PortableJSON = JSON().with_variant(JSONB(), "postgresql")


class Base(DeclarativeBase):
    """Declarative base shared by all RestoFlow domain models."""


def build_async_engine(database_url: str | None = None) -> AsyncEngine:
    url = database_url or settings.DATABASE_URL
    kwargs: dict[str, Any] = {
        "echo": False,
        "future": True,
    }
    if url.startswith("sqlite"):
        kwargs["connect_args"] = {"check_same_thread": False}
        if ":memory:" in url:
            kwargs["poolclass"] = StaticPool
    else:
        kwargs["pool_pre_ping"] = True

    eng = create_async_engine(url, **kwargs)

    if url.startswith("sqlite"):
        @event.listens_for(eng.sync_engine, "connect")
        def _configure_sqlite(dbapi_conn: Any, _connection_record: Any) -> None:
            cursor = dbapi_conn.cursor()
            cursor.execute("PRAGMA busy_timeout = 5000;")
            cursor.close()

    return eng


engine: AsyncEngine = build_async_engine()

AsyncSessionLocal = async_sessionmaker(
    bind=engine,
    class_=AsyncSession,
    expire_on_commit=False,
    autoflush=False,
)


async def set_rls_tenant(session: AsyncSession, tenant_id: UUID | str) -> None:
    """
    Injects the tenant UUID into the current DB transaction context.
    On PostgreSQL 16+, executes `SET LOCAL app.current_tenant_id = '<uuid>'`
    to enforce strict Row-Level Security (RLS) across all tenant tables.
    Also records `current_tenant_id` in `session.info` for cross-dialect inspection.
    """
    normalized_uuid = UUID(str(tenant_id))
    session.info["current_tenant_id"] = normalized_uuid

    bind = getattr(session, "bind", None)
    if bind is None:
        try:
            bind = session.get_bind()
        except Exception:
            bind = None

    dialect_name = bind.dialect.name if bind is not None else ""
    if dialect_name == "postgresql":
        await session.execute(
            text(f"SET LOCAL app.current_tenant_id = '{normalized_uuid}'")
        )


async def get_db() -> AsyncGenerator[AsyncSession, None]:
    """FastAPI dependency yielding an async SQLAlchemy session."""
    async with AsyncSessionLocal() as session:
        try:
            yield session
        finally:
            await session.close()
