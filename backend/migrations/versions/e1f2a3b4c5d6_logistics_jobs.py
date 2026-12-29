"""Add islandwide local delivery logistics jobs."""

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

revision = "e1f2a3b4c5d6"
down_revision = "c5d6e7f8a9b0"
branch_labels = None
depends_on = None


def upgrade():
    bind = op.get_bind()
    inspector = inspect(bind)
    tables = set(inspector.get_table_names())
    if "logistics_jobs" in tables:
        return
    if "users" not in tables or "delivery_addresses" not in tables:
        return

    op.create_table(
        "logistics_jobs",
        sa.Column("id", sa.UUID(), nullable=False),
        sa.Column("reference", sa.String(length=20), nullable=False),
        sa.Column("customer_id", sa.UUID(), nullable=False),
        sa.Column("pickup_address_id", sa.UUID(), nullable=False),
        sa.Column("dropoff_address_id", sa.UUID(), nullable=False),
        sa.Column("item_description", sa.String(length=500), nullable=False),
        sa.Column("vehicle_type", sa.String(length=20), nullable=True),
        sa.Column("delivery_speed", sa.String(length=20), nullable=True),
        sa.Column("weight_lbs", sa.Numeric(precision=8, scale=2), nullable=True),
        sa.Column("notes", sa.String(length=500), nullable=True),
        sa.Column("status", sa.String(length=20), nullable=False, server_default="pending"),
        sa.Column("quoted_fee_jmd", sa.Numeric(precision=12, scale=2), nullable=True),
        sa.Column("fee_pending_quote", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("requested_at", sa.DateTime(), nullable=False),
        sa.Column("in_progress_at", sa.DateTime(), nullable=True),
        sa.Column("in_progress_by_id", sa.UUID(), nullable=True),
        sa.Column("picked_up_at", sa.DateTime(), nullable=True),
        sa.Column("picked_up_by_id", sa.UUID(), nullable=True),
        sa.Column("in_transit_at", sa.DateTime(), nullable=True),
        sa.Column("in_transit_by_id", sa.UUID(), nullable=True),
        sa.Column("completed_at", sa.DateTime(), nullable=True),
        sa.Column("completed_by_id", sa.UUID(), nullable=True),
        sa.Column("driver_name", sa.String(length=160), nullable=True),
        sa.Column("driver_contact_number", sa.String(length=20), nullable=True),
        sa.Column("driver_confirmed_at", sa.DateTime(), nullable=True),
        sa.Column("driver_confirmed_by_id", sa.UUID(), nullable=True),
        sa.Column("payment_method", sa.String(length=20), nullable=False, server_default="cash"),
        sa.Column("assigned_clerk_id", sa.UUID(), nullable=True),
        sa.Column("assigned_at", sa.DateTime(), nullable=True),
        sa.Column("assigned_by_id", sa.UUID(), nullable=True),
        sa.Column("rejected_at", sa.DateTime(), nullable=True),
        sa.Column("rejected_by_id", sa.UUID(), nullable=True),
        sa.Column("rejection_reason", sa.String(length=500), nullable=True),
        sa.Column("customer_receipt_confirmed_at", sa.DateTime(), nullable=True),
        sa.Column("cancelled_at", sa.DateTime(), nullable=True),
        sa.ForeignKeyConstraint(["assigned_by_id"], ["users.id"]),
        sa.ForeignKeyConstraint(["assigned_clerk_id"], ["users.id"]),
        sa.ForeignKeyConstraint(["completed_by_id"], ["users.id"]),
        sa.ForeignKeyConstraint(["customer_id"], ["users.id"]),
        sa.ForeignKeyConstraint(["driver_confirmed_by_id"], ["users.id"]),
        sa.ForeignKeyConstraint(["dropoff_address_id"], ["delivery_addresses.id"]),
        sa.ForeignKeyConstraint(["in_progress_by_id"], ["users.id"]),
        sa.ForeignKeyConstraint(["in_transit_by_id"], ["users.id"]),
        sa.ForeignKeyConstraint(["picked_up_by_id"], ["users.id"]),
        sa.ForeignKeyConstraint(["pickup_address_id"], ["delivery_addresses.id"]),
        sa.ForeignKeyConstraint(["rejected_by_id"], ["users.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("reference"),
    )
    op.create_index("ix_logistics_jobs_reference", "logistics_jobs", ["reference"], unique=True)
    op.create_index("ix_logistics_jobs_customer_id", "logistics_jobs", ["customer_id"], unique=False)
    op.create_index("ix_logistics_jobs_status", "logistics_jobs", ["status"], unique=False)


def downgrade():
    bind = op.get_bind()
    inspector = inspect(bind)
    if "logistics_jobs" not in set(inspector.get_table_names()):
        return
    op.drop_index("ix_logistics_jobs_status", table_name="logistics_jobs")
    op.drop_index("ix_logistics_jobs_customer_id", table_name="logistics_jobs")
    op.drop_index("ix_logistics_jobs_reference", table_name="logistics_jobs")
    op.drop_table("logistics_jobs")
