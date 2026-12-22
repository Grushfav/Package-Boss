"""Add durable email outbox for status-update delivery.

Revision ID: a1c2e3f4b5d6
Revises: d6e7f8a9b0c1
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

revision = "a1c2e3f4b5d6"
down_revision = "d6e7f8a9b0c1"
branch_labels = None
depends_on = None


def upgrade():
    bind = op.get_bind()
    inspector = inspect(bind)
    if "email_outbox" in inspector.get_table_names():
        return

    op.create_table(
        "email_outbox",
        sa.Column("id", sa.UUID(), nullable=False),
        sa.Column("kind", sa.String(length=40), nullable=False),
        sa.Column("status", sa.String(length=20), nullable=False),
        sa.Column("payload", sa.JSON(), nullable=False),
        sa.Column("attempts", sa.Integer(), nullable=False),
        sa.Column("max_attempts", sa.Integer(), nullable=False),
        sa.Column("last_error", sa.String(length=500), nullable=True),
        sa.Column("available_at", sa.DateTime(), nullable=False),
        sa.Column("claimed_at", sa.DateTime(), nullable=True),
        sa.Column("claimed_by", sa.String(length=120), nullable=True),
        sa.Column("sent_at", sa.DateTime(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_email_outbox_status", "email_outbox", ["status"])
    op.create_index("ix_email_outbox_available_at", "email_outbox", ["available_at"])
    op.create_index("ix_email_outbox_created_at", "email_outbox", ["created_at"])
    op.create_index(
        "ix_email_outbox_status_available_at",
        "email_outbox",
        ["status", "available_at"],
    )


def downgrade():
    bind = op.get_bind()
    inspector = inspect(bind)
    if "email_outbox" not in inspector.get_table_names():
        return
    op.drop_index("ix_email_outbox_status_available_at", table_name="email_outbox")
    op.drop_index("ix_email_outbox_created_at", table_name="email_outbox")
    op.drop_index("ix_email_outbox_available_at", table_name="email_outbox")
    op.drop_index("ix_email_outbox_status", table_name="email_outbox")
    op.drop_table("email_outbox")
