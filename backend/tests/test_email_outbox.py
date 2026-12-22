from datetime import datetime, timedelta
from unittest.mock import patch

from app.extensions import db
from app.models.email_outbox import EmailOutbox
from app.services.email_outbox_service import process_email_outbox
from app.services.email_service import EmailServiceError
from app.services.package_status_notification_service import (
    schedule_notify_customers_of_status_batch,
)


def _enqueue_ready_job(customer, package, note="Released"):
    package.status = "ready_for_pickup"
    db.session.commit()
    schedule_notify_customers_of_status_batch([(package, note)], "ready_for_pickup")
    db.session.commit()
    return EmailOutbox.query.one()


def test_outbox_retry_after_send_failure(app, customer_user, customs_package):
    job = _enqueue_ready_job(customer_user, customs_package)

    with patch(
        "app.services.email_service.send_package_status_email",
        side_effect=EmailServiceError("provider unavailable"),
    ):
        result = process_email_outbox()

    assert result["processed"] == 1
    db.session.refresh(job)
    assert job.status == "pending"
    assert job.attempts == 1
    assert "provider unavailable" in (job.last_error or "")
    assert job.available_at > datetime.utcnow()

    job.available_at = datetime.utcnow() - timedelta(seconds=1)
    db.session.commit()

    result = process_email_outbox()
    assert result["sent"] == 1
    db.session.refresh(job)
    assert job.status == "sent"


def test_outbox_marks_failed_after_max_attempts(app, customer_user, customs_package):
    job = _enqueue_ready_job(customer_user, customs_package)
    job.max_attempts = 1
    db.session.commit()

    with patch(
        "app.services.email_service.send_package_status_email",
        side_effect=EmailServiceError("still down"),
    ):
        process_email_outbox()

    db.session.refresh(job)
    assert job.status == "failed"
    assert job.attempts == 1


def test_stale_processing_claim_is_retried(app, customer_user, customs_package):
    job = _enqueue_ready_job(customer_user, customs_package)
    job.status = "processing"
    job.claimed_at = datetime.utcnow() - timedelta(minutes=10)
    job.claimed_by = "dead-worker"
    job.attempts = 1
    db.session.commit()

    result = process_email_outbox()
    assert result["sent"] == 1
    db.session.refresh(job)
    assert job.status == "sent"
    assert job.attempts == 2


def test_fresh_processing_claim_is_not_stolen(app, customer_user, customs_package):
    job = _enqueue_ready_job(customer_user, customs_package)
    job.status = "processing"
    job.claimed_at = datetime.utcnow()
    job.claimed_by = "other-worker"
    db.session.commit()

    result = process_email_outbox()
    assert result["processed"] == 0
    db.session.refresh(job)
    assert job.status == "processing"
    assert job.claimed_by == "other-worker"


def test_outbox_send_failure_is_logged_at_error(app, customer_user, customs_package, caplog):
    _enqueue_ready_job(customer_user, customs_package)

    with patch(
        "app.services.email_service.send_package_status_email",
        side_effect=EmailServiceError("gateway timeout"),
    ):
        with caplog.at_level("ERROR"):
            process_email_outbox()

    assert any("Status email send failed" in record.message for record in caplog.records)
    assert any(record.levelname == "ERROR" for record in caplog.records)
    joined = " ".join(record.message for record in caplog.records)
    assert "EMAIL_API_KEY" not in joined
    assert "test-jwt-secret-key" not in joined


def test_disabled_notifications_skip_without_retry(app, customer_user, customs_package):
    from app.models.app_setting import CUSTOMER_EMAIL_NOTIFICATIONS_KEY, AppSetting

    db.session.add(
        AppSetting(
            key=CUSTOMER_EMAIL_NOTIFICATIONS_KEY,
            value="false",
            updated_at=datetime.utcnow(),
        )
    )
    db.session.commit()
    job = _enqueue_ready_job(customer_user, customs_package)

    result = process_email_outbox()
    db.session.refresh(job)
    assert job.status == "skipped"
    assert result["sent"] == 0
