from __future__ import annotations

import os
from collections.abc import AsyncGenerator
from pathlib import Path

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

# Disable auto-seeding into prod dev DB during isolated tests unless explicitly invoked
os.environ.setdefault("AUTO_SEED_DEMO", "false")

from app.core.config import settings
from app.core.database import Base, build_async_engine, get_db
from app.main import create_app
from app.models_registry import import_all_models


@pytest_asyncio.fixture()
async def db_session(tmp_path: Path) -> AsyncGenerator[AsyncSession, None]:
    settings.AUTO_SEED_DEMO = False
    import_all_models()
    db_file = tmp_path / "test_restoflow.db"
    test_engine = build_async_engine(f"sqlite+aiosqlite:///{db_file.as_posix()}")

    async with test_engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    session_factory = async_sessionmaker(
        bind=test_engine,
        class_=AsyncSession,
        expire_on_commit=False,
        autoflush=False,
    )
    async with session_factory() as session:
        yield session

    await test_engine.dispose()


@pytest_asyncio.fixture()
async def client(db_session: AsyncSession) -> AsyncGenerator[AsyncClient, None]:
    settings.AUTO_SEED_DEMO = False
    test_app = create_app()

    async def _override_get_db() -> AsyncGenerator[AsyncSession, None]:
        yield db_session

    test_app.dependency_overrides[get_db] = _override_get_db
    transport = ASGITransport(app=test_app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as ac:
        yield ac
    test_app.dependency_overrides.clear()


@pytest_asyncio.fixture()
async def async_client(client: AsyncClient) -> AsyncClient:
    return client
