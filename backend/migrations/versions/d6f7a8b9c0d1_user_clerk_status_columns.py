"""Add users.clerk_permissions, is_active, and must_set_password."""

Revision ID: d6f7a8b9c0d1
Revises: c5d6e7f8a9b0
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect
from sqlalchemy.dialects.postgresql import JSONB

revision = "d6f7a8b9c0d1"
down_revision = "c5d6e7f8a9b0"
branch_labels = None
depends_on = None


def upgrade():
    bind = op.get_bind()
    inspector = inspect(bind)
    if "users" not in set(inspector.get_table_names()):
        return

    columns = {col["name"] for col in inspector.get_columns("users")}
    json_type = JSONB() if bind.dialect.name == "postgresql" else sa.JSON()

    if "clerk_permissions" not in columns:
        op.add_column("users", sa.Column("clerk_permissions", json_type, nullable=True))
    if "is_active" not in columns:
        op.add_column(
            "users",
            sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        )
    if "must_set_password" not in columns:
        op.add_column(
            "users",
            sa.Column(
                "must_set_password",
                sa.Boolean(),
                nullable=False,
                server_default=sa.false(),
            ),
        )

    parish = next((col for col in inspector.get_columns("users") if col["name"] == "parish"), None)
    if parish is not None and parish.get("nullable") is False:
        op.alter_column("users", "parish", existing_type=sa.String(length=50), nullable=True)


def downgrade():
    bind = op.get_bind()
    inspector = inspect(bind)
    if "users" not in set(inspector.get_table_names()):
        return

    columns = {col["name"] for col in inspector.get_columns("users")}
    if "must_set_password" in columns:
        op.drop_column("users", "must_set_password")
    if "is_active" in columns:
        op.drop_column("users", "is_active")
    if "clerk_permissions" in columns:
        op.drop_column("users", "clerk_permissions")
