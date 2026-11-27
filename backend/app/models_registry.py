"""
Central SQLAlchemy Model Registry.
Auto-imports all domain `models` modules that exist so `Base.metadata` and Alembic
discover every table across `platform`, `catalog`, `orders`, `inventory`, and `payments_ai`.
"""

from __future__ import annotations

import importlib

from app.core.database import Base

MODEL_MODULES: tuple[str, ...] = (
    "app.modules.platform.models",
    "app.modules.catalog.models",
    "app.modules.orders.models",
    "app.modules.inventory.models",
    "app.modules.payments_ai.models",
)


def import_all_models() -> list[str]:
    loaded: list[str] = []
    for mod_name in MODEL_MODULES:
        try:
            importlib.import_module(mod_name)
            loaded.append(mod_name)
        except ModuleNotFoundError as exc:
            # Peer module may not be created yet during incremental build
            if exc.name and exc.name.startswith("app.modules."):
                continue
            raise
    return loaded


__all__ = ["Base", "MODEL_MODULES", "import_all_models"]
