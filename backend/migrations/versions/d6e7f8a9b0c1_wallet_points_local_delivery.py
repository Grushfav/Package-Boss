"""Wallet, points, in-app notifications, and local delivery requests."""

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

revision = "d6e7f8a9b0c1"
down_revision = "c5d6e7f8a9b0"
branch_labels = None
depends_on = None


def upgrade():
    bind = op.get_bind()
    inspector = inspect(bind)
    tables = set(inspector.get_table_names())

    if "wallet_ledger" not in tables:
        op.create_table(
            "wallet_ledger",
            sa.Column("id", sa.UUID(), nullable=False),
            sa.Column("customer_id", sa.UUID(), nullable=False),
            sa.Column("amount_jmd", sa.Numeric(precision=12, scale=2), nullable=False),
            sa.Column("kind", sa.String(length=30), nullable=False),
            sa.Column("memo", sa.String(length=200), nullable=False),
            sa.Column("local_delivery_id", sa.UUID(), nullable=True),
            sa.Column("created_at", sa.DateTime(), nullable=False),
            sa.ForeignKeyConstraint(["customer_id"], ["users.id"]),
            sa.PrimaryKeyConstraint("id"),
        )
        op.create_index("ix_wallet_ledger_customer_id", "wallet_ledger", ["customer_id"])

    if "point_ledger" not in tables:
        op.create_table(
            "point_ledger",
            sa.Column("id", sa.UUID(), nullable=False),
            sa.Column("customer_id", sa.UUID(), nullable=False),
            sa.Column("points", sa.Integer(), nullable=False),
            sa.Column("kind", sa.String(length=30), nullable=False),
            sa.Column("memo", sa.String(length=200), nullable=False),
            sa.Column("local_delivery_id", sa.UUID(), nullable=True),
            sa.Column("created_at", sa.DateTime(), nullable=False),
            sa.ForeignKeyConstraint(["customer_id"], ["users.id"]),
            sa.PrimaryKeyConstraint("id"),
        )
        op.create_index("ix_point_ledger_customer_id", "point_ledger", ["customer_id"])

    if "customer_notifications" not in tables:
        op.create_table(
            "customer_notifications",
            sa.Column("id", sa.UUID(), nullable=False),
            sa.Column("customer_id", sa.UUID(), nullable=False),
            sa.Column("title", sa.String(length=120), nullable=False),
            sa.Column("body", sa.String(length=300), nullable=False),
            sa.Column("kind", sa.String(length=40), nullable=False),
            sa.Column("read_at", sa.DateTime(), nullable=True),
            sa.Column("created_at", sa.DateTime(), nullable=False),
            sa.ForeignKeyConstraint(["customer_id"], ["users.id"]),
            sa.PrimaryKeyConstraint("id"),
        )
        op.create_index("ix_customer_notifications_customer_id", "customer_notifications", ["customer_id"])
        op.create_index("ix_customer_notifications_created_at", "customer_notifications", ["created_at"])

    if "local_deliveries" not in tables:
        op.create_table(
            "local_deliveries",
            sa.Column("id", sa.UUID(), nullable=False),
            sa.Column("reference", sa.String(length=20), nullable=False),
            sa.Column("customer_id", sa.UUID(), nullable=False),
            sa.Column("pickup_label", sa.String(length=80), nullable=False),
            sa.Column("pickup_line", sa.String(length=255), nullable=False),
            sa.Column("dropoff_label", sa.String(length=80), nullable=False),
            sa.Column("dropoff_line", sa.String(length=255), nullable=False),
            sa.Column("size", sa.String(length=20), nullable=False),
            sa.Column("notes", sa.String(length=500), nullable=True),
            sa.Column("fee_jmd", sa.Numeric(precision=12, scale=2), nullable=False),
            sa.Column("points_earned", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("status", sa.String(length=20), nullable=False, server_default="confirmed"),
            sa.Column("created_at", sa.DateTime(), nullable=False),
            sa.Column("picked_up_at", sa.DateTime(), nullable=True),
            sa.Column("en_route_at", sa.DateTime(), nullable=True),
            sa.Column("delivered_at", sa.DateTime(), nullable=True),
            sa.ForeignKeyConstraint(["customer_id"], ["users.id"]),
            sa.PrimaryKeyConstraint("id"),
            sa.UniqueConstraint("reference"),
        )
        op.create_index("ix_local_deliveries_customer_id", "local_deliveries", ["customer_id"])
        op.create_index("ix_local_deliveries_status", "local_deliveries", ["status"])


def downgrade():
    bind = op.get_bind()
    inspector = inspect(bind)
    tables = set(inspector.get_table_names())
    for table in ("local_deliveries", "customer_notifications", "point_ledger", "wallet_ledger"):
        if table in tables:
            op.drop_table(table)
