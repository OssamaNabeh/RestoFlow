"""Initial RestoFlow Multi-Tenant Schema & PostgreSQL RLS Policies

Revision ID: 0001_initial_schema
Revises:
Create Date: 2026-11-27 00:00:00
"""

from __future__ import annotations

from pathlib import Path
from typing import Sequence, Union

from alembic import op

from app.core.database import Base
from app.models_registry import import_all_models

revision: str = "0001_initial_schema"
down_revision: Union[str, None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    dialect = bind.dialect.name

    if dialect == "postgresql":
        schema_path = Path(__file__).resolve().parents[3] / "docs" / "schema.sql"
        if schema_path.exists():
            sql_text = schema_path.read_text(encoding="utf-8")
            # Strip outer BEGIN;/COMMIT; since Alembic manages the migration transaction
            cleaned_lines = [
                line
                for line in sql_text.splitlines()
                if line.strip().upper() not in ("BEGIN;", "COMMIT;")
            ]
            op.execute("\n".join(cleaned_lines))
            return

    import_all_models()
    Base.metadata.create_all(bind=bind)


def downgrade() -> None:
    import_all_models()
    bind = op.get_bind()
    Base.metadata.drop_all(bind=bind)
