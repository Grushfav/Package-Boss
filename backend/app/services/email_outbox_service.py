"""Durable outbox for customer status emails.

Jobs are written in the same transaction as the package status change, then
claimed and sent by a worker. If a Gunicorn process is killed mid-send, another
worker (or the next boot) can retry without losing the notification.
"""

from __future__ import annotations

import os
import socket
import threading
import time
import uuid
from datetime import datetime, timedelta

from flask import current_app, has_app_context
from sqlalchemy import and_, or_
from sqlalchemy.exc import SQLAlchemyError

from app.constants import UNIDENTIFIED_HOLDER_SHIPPING_ID
from app.extensions import db
from app.models.email_outbox import EmailOutbox
from app.models.package import Package
from app.models.user import User

CLAIM_TIMEOUT = timedelta(minutes=5)
POLL_INTERVAL_SECONDS = 15
DEFAULT_MAX_ATTEMPTS = 8
_SECRET_CONFIG_KEYS = (
    "EMAIL_API_KEY",
    "IMAGE_API_KEY",
    "IMAGE_UPLOAD_API_KEY",
    "SECRET_KEY",
    "JWT_SECRET_KEY",
    "FYGARO_API_KEY",
    "FYGARO_SECRET_KEY",
    "WHATSAPP_ACCESS_TOKEN",
    "FACEBOOK_APP_SECRET",
)

_processor_lock = threading.Lock()
_processor_running = False
_poller_started_for: set[int] = set()
_hooks_registered = False


def _worker_id() -> str:
    return f"{socket.gethostname()}:{os.getpid()}:{threading.get_ident()}"


def _safe_error_message(exc: BaseException) -> str:
    text = str(exc) or exc.__class__.__name__
    if has_app_context():
        for key in _SECRET_CONFIG_KEYS:
            secret = current_app.config.get(key)
            if secret:
                text = text.replace(str(secret), "[redacted]")
    return text[:500]


def _backoff_delay(attempts: int) -> timedelta:
    seconds = min(2 ** max(attempts, 1), 300)
    return timedelta(seconds=seconds)


def enqueue_package_status_email(
    *,
    customer_id,
    package_ids: list,
    status: str,
    note: str | None,
) -> EmailOutbox | None:
    """Queue a status email in the current transaction. Does not send."""
    if not customer_id or not package_ids:
        return None

    job = EmailOutbox(
        kind="package_status",
        status="pending",
        payload={
            "customer_id": str(customer_id),
            "package_ids": [str(pid) for pid in package_ids],
            "status": status,
            "note": note,
        },
        attempts=0,
        max_attempts=DEFAULT_MAX_ATTEMPTS,
        available_at=datetime.utcnow(),
    )
    db.session.add(job)
    db.session.info["email_outbox_enqueued"] = True
    return job


def _claim_next_job(worker_id: str) -> EmailOutbox | None:
    now = datetime.utcnow()
    stale_before = now - CLAIM_TIMEOUT
    candidate = (
        EmailOutbox.query.filter(
            EmailOutbox.available_at <= now,
            or_(
                EmailOutbox.status == "pending",
                and_(
                    EmailOutbox.status == "processing",
                    EmailOutbox.claimed_at.isnot(None),
                    EmailOutbox.claimed_at < stale_before,
                ),
            ),
        )
        .order_by(EmailOutbox.created_at.asc())
        .first()
    )
    if candidate is None:
        return None

    updated = (
        EmailOutbox.query.filter(
            EmailOutbox.id == candidate.id,
            or_(
                EmailOutbox.status == "pending",
                and_(
                    EmailOutbox.status == "processing",
                    EmailOutbox.claimed_at.isnot(None),
                    EmailOutbox.claimed_at < stale_before,
                ),
            ),
        ).update(
            {
                "status": "processing",
                "claimed_at": now,
                "claimed_by": worker_id,
                "attempts": EmailOutbox.attempts + 1,
                "updated_at": now,
            },
            synchronize_session=False,
        )
    )
    db.session.commit()
    if updated != 1:
        return None
    return db.session.get(EmailOutbox, candidate.id)


def _mark_job(job: EmailOutbox, *, status: str, error: str | None = None) -> None:
    now = datetime.utcnow()
    job.status = status
    job.last_error = error
    job.updated_at = now
    job.claimed_at = None
    job.claimed_by = None
    if status == "sent":
        job.sent_at = now
        job.available_at = now
    elif status == "pending":
        job.available_at = now + _backoff_delay(job.attempts)
    db.session.add(job)
    db.session.commit()


def _load_packages(package_ids: list[str]) -> list[Package]:
    parsed: list[uuid.UUID] = []
    for raw in package_ids:
        try:
            parsed.append(uuid.UUID(str(raw)))
        except (TypeError, ValueError):
            continue
    if not parsed:
        return []
    packages = Package.query.filter(Package.id.in_(parsed)).all()
    by_id = {pkg.id: pkg for pkg in packages}
    return [by_id[pid] for pid in parsed if pid in by_id]


def _deliver_job(job: EmailOutbox) -> None:
    payload = job.payload or {}
    status = payload.get("status")
    note = payload.get("note")
    customer_id_raw = payload.get("customer_id")
    package_ids = payload.get("package_ids") or []

    try:
        customer_id = uuid.UUID(str(customer_id_raw))
    except (TypeError, ValueError):
        _mark_job(job, status="failed", error="Invalid customer_id in outbox payload")
        current_app.logger.error(
            "Email outbox job %s failed permanently: invalid customer_id",
            job.id,
        )
        return

    customer = db.session.get(User, customer_id)
    packages = _load_packages(package_ids)
    if not customer or customer.shipping_id == UNIDENTIFIED_HOLDER_SHIPPING_ID:
        _mark_job(job, status="skipped", error="No notifiable customer")
        current_app.logger.warning(
            "Email outbox job %s skipped: customer missing or unidentified holder",
            job.id,
        )
        return
    if not packages:
        _mark_job(job, status="failed", error="No packages found for outbox job")
        current_app.logger.error(
            "Email outbox job %s failed permanently: packages not found",
            job.id,
        )
        return

    from app.services.email_service import EmailServiceError
    from app.services.notification_settings_service import customer_email_notifications_enabled

    if not customer_email_notifications_enabled():
        _mark_job(job, status="skipped", error="Customer email notifications disabled")
        current_app.logger.warning(
            "Email outbox job %s skipped: customer email notifications disabled",
            job.id,
        )
        return

    try:
        if len(packages) == 1:
            from app.constants import SHIPPER_LABELS
            from app.services.email_service import send_package_status_email

            package = packages[0]
            shipper_label = (
                SHIPPER_LABELS.get(package.shipper, package.shipper) if package.shipper else None
            )
            send_package_status_email(
                customer.email,
                customer.first_name,
                package.tracking_number,
                status,
                package_id=str(package.id),
                note=note,
                carrier_tracking=package.carrier_tracking,
                shipper_label=shipper_label,
                async_send=False,
            )
        else:
            from app.services.email_service import send_package_status_batch_email

            send_package_status_batch_email(
                customer.email,
                customer.first_name,
                packages,
                status,
                note=note,
                async_send=False,
            )
    except EmailServiceError as exc:
        safe = _safe_error_message(exc)
        current_app.logger.error(
            "Status email send failed for outbox job %s (attempt %s/%s) to %s: %s",
            job.id,
            job.attempts,
            job.max_attempts,
            customer.email,
            safe,
        )
        if job.attempts >= job.max_attempts:
            _mark_job(job, status="failed", error=safe)
        else:
            _mark_job(job, status="pending", error=safe)
        return
    except Exception as exc:
        safe = _safe_error_message(exc)
        current_app.logger.error(
            "Unexpected status email failure for outbox job %s (attempt %s/%s): %s",
            job.id,
            job.attempts,
            job.max_attempts,
            safe,
        )
        if job.attempts >= job.max_attempts:
            _mark_job(job, status="failed", error=safe)
        else:
            _mark_job(job, status="pending", error=safe)
        return

    _mark_job(job, status="sent")
    current_app.logger.info(
        "Status email delivered for outbox job %s (%d package(s), status=%s)",
        job.id,
        len(packages),
        status,
    )


def process_email_outbox(*, limit: int = 50) -> dict:
    """Claim and send due outbox jobs. Safe to call from multiple workers."""
    processed = 0
    sent = 0
    failed = 0
    worker_id = _worker_id()

    for _ in range(max(1, limit)):
        try:
            job = _claim_next_job(worker_id)
        except SQLAlchemyError as exc:
            db.session.rollback()
            current_app.logger.error(
                "Email outbox claim failed: %s",
                _safe_error_message(exc),
            )
            break
        if job is None:
            break
        processed += 1
        try:
            before = job.status
            _deliver_job(job)
            db.session.refresh(job)
            if job.status == "sent":
                sent += 1
            elif job.status in ("failed", "pending") and before == "processing":
                failed += 1
        except Exception as exc:
            db.session.rollback()
            current_app.logger.error(
                "Email outbox job %s crashed during delivery: %s",
                job.id,
                _safe_error_message(exc),
            )
            failed += 1
            try:
                fresh = db.session.get(EmailOutbox, job.id)
                if fresh and fresh.status == "processing":
                    if fresh.attempts >= fresh.max_attempts:
                        _mark_job(fresh, status="failed", error=_safe_error_message(exc))
                    else:
                        _mark_job(fresh, status="pending", error=_safe_error_message(exc))
            except Exception:
                db.session.rollback()

    return {"processed": processed, "sent": sent, "failed": failed}


def kick_email_outbox_processor(app=None) -> None:
    """Start a background drain of the outbox without blocking the request."""
    if app is None:
        if not has_app_context():
            return
        app = current_app._get_current_object()

    if app.config.get("TESTING") or not app.config.get("EMAIL_OUTBOX_WORKERS", True):
        return

    global _processor_running
    with _processor_lock:
        if _processor_running:
            return
        _processor_running = True

    def _run() -> None:
        global _processor_running
        try:
            with app.app_context():
                try:
                    process_email_outbox()
                except Exception as exc:
                    app.logger.error(
                        "Email outbox processor failed: %s",
                        _safe_error_message(exc),
                    )
        finally:
            with _processor_lock:
                _processor_running = False

    thread = threading.Thread(target=_run, name="email-outbox-processor", daemon=True)
    thread.start()


def start_email_outbox_poller(app) -> None:
    """Recover pending jobs after restarts and retry failed sends."""
    if app.config.get("TESTING") or not app.config.get("EMAIL_OUTBOX_WORKERS", True):
        return
    app_id = id(app)
    if app_id in _poller_started_for:
        return
    _poller_started_for.add(app_id)

    interval = int(app.config.get("EMAIL_OUTBOX_POLL_SECONDS", POLL_INTERVAL_SECONDS))

    def _loop() -> None:
        while True:
            time.sleep(max(5, interval))
            with app.app_context():
                try:
                    process_email_outbox()
                except Exception as exc:
                    app.logger.error(
                        "Email outbox poller failed: %s",
                        _safe_error_message(exc),
                    )

    thread = threading.Thread(target=_loop, name="email-outbox-poller", daemon=True)
    thread.start()
    app.logger.info("Started email outbox poller (interval=%ss)", interval)


def register_email_outbox_hooks(app) -> None:
    global _hooks_registered
    if _hooks_registered:
        return

    from sqlalchemy import event
    from sqlalchemy.orm import Session

    @event.listens_for(Session, "after_commit")
    def _kick_after_commit(session: Session) -> None:
        if not session.info.pop("email_outbox_enqueued", False):
            return
        try:
            kick_email_outbox_processor(app)
        except Exception as exc:
            app.logger.error(
                "Failed to kick email outbox processor after commit: %s",
                _safe_error_message(exc),
            )

    _hooks_registered = True
