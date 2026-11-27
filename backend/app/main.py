from __future__ import annotations

import importlib
import logging
from contextlib import asynccontextmanager
from typing import AsyncGenerator

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import func, select

from app.core.config import settings
from app.core.database import AsyncSessionLocal, Base, engine
from app.models_registry import import_all_models

logger = logging.getLogger("restoflow")

ROUTER_MODULES: tuple[str, ...] = (
    "app.modules.platform.router",
    "app.modules.catalog.router",
    "app.modules.orders.router",
    "app.modules.inventory.router",
    "app.modules.payments_ai.router",
)


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncGenerator[None, None]:
    import_all_models()
    if settings.AUTO_CREATE_TABLES:
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)

    if settings.AUTO_SEED_DEMO:
        try:
            from app.modules.platform.models import Tenant

            async with AsyncSessionLocal() as session:
                count = (
                    await session.execute(select(func.count(Tenant.id)))
                ).scalar() or 0
                if int(count) == 0:
                    from seed_demo import seed_demo_restaurant

                    await seed_demo_restaurant(session)
        except Exception as exc:
            logger.warning("Skipping automatic demo seed: %s", exc)

    yield


def create_app() -> FastAPI:
    import_all_models()

    application = FastAPI(
        title=settings.APP_NAME,
        version=settings.APP_VERSION,
        description="RestoFlow Multi-Tenant Restaurant Management & Direct Ordering OS (Egypt & MENA)",
        lifespan=lifespan,
    )

    application.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    mounted_modules: list[str] = []
    for router_mod_name in ROUTER_MODULES:
        try:
            mod = importlib.import_module(router_mod_name)
            module_router = getattr(mod, "router", None)
            if module_router is not None:
                application.include_router(module_router, prefix=settings.API_V1_STR)
                mounted_modules.append(router_mod_name)
        except ModuleNotFoundError as exc:
            if exc.name and exc.name.startswith("app.modules."):
                continue
            logger.warning("Router module %s missing dependency: %s", router_mod_name, exc)
        except Exception as exc:
            logger.error("Failed mounting %s: %s", router_mod_name, exc)
            raise

    @application.get("/health", tags=["Health"])
    async def health_check() -> dict:
        return {
            "status": "ok",
            "service": settings.APP_NAME,
            "version": settings.APP_VERSION,
            "currency": settings.DEFAULT_CURRENCY,
            "mounted_routers": mounted_modules,
        }

    return application


app = create_app()
