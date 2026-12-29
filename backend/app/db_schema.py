import os

from sqlalchemy import inspect, text

from app.extensions import db


def _decrypt_trn(encrypted: str) -> str | None:
    key = os.environ.get("TRN_ENCRYPTION_KEY", "").strip()
    if not key or not encrypted:
        return None
    try:
        from cryptography.fernet import Fernet

        fernet = Fernet(key.encode() if isinstance(key, str) else key)
        return fernet.decrypt(encrypted.encode("utf-8")).decode("utf-8")
    except Exception:
        return None


def _migrate_trn_columns(app, columns: set[str]) -> None:
    if "trn" not in columns:
        db.session.execute(text("ALTER TABLE users ADD COLUMN trn VARCHAR(11)"))
        db.session.commit()
        app.logger.info("Added missing users.trn column")
        columns.add("trn")

    if "trn_encrypted" not in columns:
        return

    rows = db.session.execute(
        text("SELECT id, trn_encrypted FROM users WHERE trn_encrypted IS NOT NULL")
    ).fetchall()
    for row in rows:
        plain = _decrypt_trn(row.trn_encrypted)
        if plain:
            db.session.execute(
                text("UPDATE users SET trn = :trn WHERE id = :id"),
                {"trn": plain, "id": row.id},
            )
    db.session.commit()

    if db.engine.dialect.name == "postgresql":
        db.session.execute(text("DROP INDEX IF EXISTS ix_users_trn_hash"))
    db.session.execute(text("ALTER TABLE users DROP COLUMN IF EXISTS trn_hash"))
    db.session.execute(text("ALTER TABLE users DROP COLUMN IF EXISTS trn_encrypted"))
    db.session.commit()
    app.logger.info("Migrated users TRN to plain-text column")


def ensure_schema(app) -> None:
    """Apply lightweight schema patches for databases created before Phase 3."""
    inspector = inspect(db.engine)
    tables = set(inspector.get_table_names())

    # `flask db upgrade` boots the Flask app before Alembic runs. A fresh
    # database has no `users` table yet, so startup must not create dependent
    # tables (data_deletion_requests FKs to users) or call create_all().
    # Migrations own the first schema; these patches only backfill existing DBs.
    if "users" not in tables:
        return

    if "users" in inspector.get_table_names():
        columns = {col["name"] for col in inspector.get_columns("users")}
        if "role" not in columns:
            db.session.execute(
                text(
                    "ALTER TABLE users ADD COLUMN role VARCHAR(20) NOT NULL DEFAULT 'customer'"
                )
            )
            db.session.commit()
            app.logger.info("Added missing users.role column")

        # Migrate legacy staff role → clerk
        db.session.execute(
            text("UPDATE users SET role = 'clerk' WHERE role = 'staff'")
        )
        db.session.commit()

        user_patches = [
            ("clerk_permissions", "JSONB" if db.engine.dialect.name == "postgresql" else "TEXT"),
            ("is_active", "BOOLEAN NOT NULL DEFAULT TRUE"),
            ("must_set_password", "BOOLEAN NOT NULL DEFAULT FALSE"),
            ("token_version", "INTEGER NOT NULL DEFAULT 0"),
        ]
        for col_name, col_type in user_patches:
            if col_name not in columns:
                db.session.execute(
                    text(f"ALTER TABLE users ADD COLUMN {col_name} {col_type}")
                )
                db.session.commit()
                app.logger.info("Added missing users.%s column", col_name)
                columns.add(col_name)

        if db.engine.dialect.name == "postgresql":
            db.session.execute(text("ALTER TABLE users ALTER COLUMN parish DROP NOT NULL"))
            db.session.commit()

        if "google_id" not in columns:
            db.session.execute(text("ALTER TABLE users ADD COLUMN google_id VARCHAR(255)"))
            db.session.commit()
            app.logger.info("Added missing users.google_id column")
            columns.add("google_id")
            if db.engine.dialect.name == "postgresql":
                db.session.execute(
                    text(
                        "CREATE UNIQUE INDEX IF NOT EXISTS ix_users_google_id "
                        "ON users (google_id)"
                    )
                )
                db.session.commit()

        if "facebook_id" not in columns:
            db.session.execute(text("ALTER TABLE users ADD COLUMN facebook_id VARCHAR(255)"))
            db.session.commit()
            app.logger.info("Added missing users.facebook_id column")
            columns.add("facebook_id")
            if db.engine.dialect.name == "postgresql":
                db.session.execute(
                    text(
                        "CREATE UNIQUE INDEX IF NOT EXISTS ix_users_facebook_id "
                        "ON users (facebook_id)"
                    )
                )
                db.session.commit()

        _migrate_trn_columns(app, columns)

        if "account_type" not in columns:
            db.session.execute(
                text(
                    "ALTER TABLE users ADD COLUMN account_type VARCHAR(20) "
                    "NOT NULL DEFAULT 'personal'"
                )
            )
            db.session.commit()
            app.logger.info("Added missing users.account_type column")
            columns.add("account_type")

        if "company_name" not in columns:
            db.session.execute(text("ALTER TABLE users ADD COLUMN company_name VARCHAR(160)"))
            db.session.commit()
            app.logger.info("Added missing users.company_name column")
            columns.add("company_name")

    if "data_deletion_requests" not in inspector.get_table_names():
        if db.engine.dialect.name == "postgresql":
            db.session.execute(
                text(
                    """
                    CREATE TABLE IF NOT EXISTS data_deletion_requests (
                        confirmation_code VARCHAR(64) PRIMARY KEY,
                        facebook_user_id VARCHAR(255),
                        user_id UUID REFERENCES users(id),
                        status VARCHAR(32) NOT NULL DEFAULT 'completed',
                        created_at TIMESTAMP NOT NULL,
                        completed_at TIMESTAMP,
                        notes VARCHAR(500)
                    )
                    """
                )
            )
            db.session.execute(
                text(
                    "CREATE INDEX IF NOT EXISTS ix_data_deletion_requests_facebook_user_id "
                    "ON data_deletion_requests (facebook_user_id)"
                )
            )
        else:
            db.session.execute(
                text(
                    """
                    CREATE TABLE IF NOT EXISTS data_deletion_requests (
                        confirmation_code VARCHAR(64) PRIMARY KEY,
                        facebook_user_id VARCHAR(255),
                        user_id CHAR(36),
                        status VARCHAR(32) NOT NULL DEFAULT 'completed',
                        created_at DATETIME NOT NULL,
                        completed_at DATETIME,
                        notes VARCHAR(500)
                    )
                    """
                )
            )
        db.session.commit()
        app.logger.info("Created data_deletion_requests table")
        inspector = inspect(db.engine)

    if "packages" in inspector.get_table_names():
        pkg_columns = {col["name"] for col in inspector.get_columns("packages")}
        if "shipper" not in pkg_columns:
            db.session.execute(text("ALTER TABLE packages ADD COLUMN shipper VARCHAR(30)"))
            db.session.commit()
            app.logger.info("Added missing packages.shipper column")

    if "payment_checkouts" in inspector.get_table_names():
        checkout_cols = {col["name"] for col in inspector.get_columns("payment_checkouts")}
        if "processing_fee_jmd" not in checkout_cols:
            db.session.execute(
                text("ALTER TABLE payment_checkouts ADD COLUMN processing_fee_jmd NUMERIC(12, 2)")
            )
            db.session.commit()
            app.logger.info("Added missing payment_checkouts.processing_fee_jmd column")

    if "bank_transfer_proofs" in inspector.get_table_names():
        proof_cols = {col["name"] for col in inspector.get_columns("bank_transfer_proofs")}
        if "include_delivery_fee" not in proof_cols:
            db.session.execute(
                text(
                    "ALTER TABLE bank_transfer_proofs "
                    "ADD COLUMN include_delivery_fee BOOLEAN NOT NULL DEFAULT FALSE"
                )
            )
            db.session.commit()
            app.logger.info("Added missing bank_transfer_proofs.include_delivery_fee column")

    if "announcements" in inspector.get_table_names():
        ann_cols = {col["name"] for col in inspector.get_columns("announcements")}
        if "target_mode" not in ann_cols:
            db.session.execute(
                text(
                    "ALTER TABLE announcements "
                    "ADD COLUMN target_mode VARCHAR(20) NOT NULL DEFAULT 'broadcast'"
                )
            )
            db.session.commit()
            app.logger.info("Added missing announcements.target_mode column")
            ann_cols.add("target_mode")
        if "target_criteria" not in ann_cols:
            json_type = "JSONB" if db.engine.dialect.name == "postgresql" else "TEXT"
            db.session.execute(
                text(f"ALTER TABLE announcements ADD COLUMN target_criteria {json_type}")
            )
            db.session.commit()
            app.logger.info("Added missing announcements.target_criteria column")

    # Migrations own new tables; create_all only backfills models without migrations.
    announcement_tables = {
        "announcements",
        "announcement_dismissals",
        "announcement_reads",
        "announcement_recipients",
        "broadcast_jobs",
    }
    if "broadcast_jobs" in inspector.get_table_names():
        job_cols = {col["name"] for col in inspector.get_columns("broadcast_jobs")}
        if "scheduled_for" not in job_cols:
            db.session.execute(
                text("ALTER TABLE broadcast_jobs ADD COLUMN scheduled_for TIMESTAMP")
            )
            db.session.commit()
            app.logger.info("Added missing broadcast_jobs.scheduled_for column")

    bootstrap_tables = announcement_tables | {"app_settings"}
    existing = set(inspector.get_table_names())
    if not bootstrap_tables.issubset(existing):
        db.create_all()
