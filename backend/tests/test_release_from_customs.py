from sqlalchemy import event

from app.extensions import db
from app.models.audit_log import AuditLog
from app.models.email_outbox import EmailOutbox
from app.models.package import Package
from app.services.audit_service import ACTION_PACKAGE_BILLING_UPDATED
from app.services.email_outbox_service import process_email_outbox
from tests.conftest import make_customs_package


def test_release_from_customs_requires_items(client, auth_header):
    response = client.post(
        "/api/staff/packages/release-from-customs",
        json={"items": []},
        headers=auth_header,
    )
    assert response.status_code == 400


def test_release_from_customs_single_package_writes_audit_and_outbox(
    app, client, auth_header, customs_package, customer_user
):
    package_id = str(customs_package.id)
    tracking = customs_package.tracking_number

    response = client.post(
        "/api/staff/packages/release-from-customs",
        json={
            "items": [
                {
                    "package_id": package_id,
                    "estimated_freight_jmd": 1500,
                    "duties_jmd": 200,
                }
            ]
        },
        headers=auth_header,
    )

    assert response.status_code == 200, response.get_json()
    payload = response.get_json()
    assert payload["released"] == 1
    assert payload["failed"] == []
    assert payload["packages"][0]["status"] == "ready_for_pickup"
    assert payload["packages"][0]["billing_status"] == "ready"
    assert payload["packages"][0]["tracking_number"] == tracking

    package = db.session.get(Package, customs_package.id)
    assert package.status == "ready_for_pickup"
    assert package.billing_status == "ready"
    assert float(package.total_due_jmd) == 1700.0

    logs = AuditLog.query.filter_by(
        action=ACTION_PACKAGE_BILLING_UPDATED, entity_id=package_id
    ).all()
    assert len(logs) == 1
    assert tracking in logs[0].summary
    assert logs[0].metadata_json["to_status"] == "ready_for_pickup"
    assert logs[0].metadata_json["total_due_jmd"] == 1700.0

    jobs = EmailOutbox.query.all()
    assert len(jobs) == 1
    assert jobs[0].status == "pending"
    assert jobs[0].payload["customer_id"] == str(customer_user.id)
    assert jobs[0].payload["package_ids"] == [package_id]
    assert jobs[0].payload["status"] == "ready_for_pickup"


def test_release_from_customs_bulk_batches_audit_commit(
    app, client, auth_header, customer_user
):
    first = make_customs_package(customer_user, "PB-2026-000101")
    second = make_customs_package(customer_user, "PB-2026-000102")
    commits = {"count": 0}

    def _after_commit(_session):
        commits["count"] += 1

    event.listen(db.session, "after_commit", _after_commit)
    try:
        response = client.post(
            "/api/staff/packages/release-from-customs",
            json={
                "items": [
                    {"package_id": str(first.id), "estimated_freight_jmd": 1200},
                    {"package_id": str(second.id), "estimated_freight_jmd": 1300},
                ]
            },
            headers=auth_header,
        )
    finally:
        event.remove(db.session, "after_commit", _after_commit)

    assert response.status_code == 200, response.get_json()
    payload = response.get_json()
    assert payload["released"] == 2
    assert {row["tracking_number"] for row in payload["packages"]} == {
        "PB-2026-000101",
        "PB-2026-000102",
    }

    logs = AuditLog.query.filter_by(action=ACTION_PACKAGE_BILLING_UPDATED).all()
    assert len(logs) == 2
    assert all(log.metadata_json.get("bulk") is True for log in logs)

    jobs = EmailOutbox.query.all()
    assert len(jobs) == 1
    assert set(jobs[0].payload["package_ids"]) == {str(first.id), str(second.id)}

    # Release commit + batched audit commit. Per-item audit commits would add more.
    assert commits["count"] <= 3


def test_release_from_customs_audit_does_not_reload_expired_packages(
    app, client, auth_header, customer_user
):
    package = make_customs_package(customer_user, "PB-2026-000201")
    package_selects = []

    def _before_cursor_execute(conn, cursor, statement, parameters, context, executemany):
        sql = " ".join(statement.split()).lower()
        if sql.startswith("select") and "from packages" in sql:
            package_selects.append(sql)

    event.listen(db.engine, "before_cursor_execute", _before_cursor_execute)
    try:
        response = client.post(
            "/api/staff/packages/release-from-customs",
            json={"items": [{"package_id": str(package.id), "estimated_freight_jmd": 1100}]},
            headers=auth_header,
        )
    finally:
        event.remove(db.engine, "before_cursor_execute", _before_cursor_execute)

    assert response.status_code == 200, response.get_json()
    # Auth user lookup does not select packages. Reloads should be the initial
    # fetch, the post-commit eager reload, and not a per-attribute audit reload.
    assert len(package_selects) <= 4


def test_release_from_customs_partial_failure(client, auth_header, customer_user, customs_package):
    other = make_customs_package(customer_user, "PB-2026-000301")
    other.status = "received"
    db.session.commit()

    response = client.post(
        "/api/staff/packages/release-from-customs",
        json={
            "items": [
                {"package_id": str(customs_package.id), "estimated_freight_jmd": 1000},
                {"package_id": str(other.id), "estimated_freight_jmd": 1000},
                {"package_id": "not-a-uuid"},
            ]
        },
        headers=auth_header,
    )
    assert response.status_code == 200, response.get_json()
    payload = response.get_json()
    assert payload["released"] == 1
    assert len(payload["failed"]) == 2


def test_release_emails_survive_without_in_process_send(
    app, client, auth_header, customs_package
):
    response = client.post(
        "/api/staff/packages/release-from-customs",
        json={"items": [{"package_id": str(customs_package.id), "estimated_freight_jmd": 1400}]},
        headers=auth_header,
    )
    assert response.status_code == 200

    job = EmailOutbox.query.one()
    assert job.status == "pending"

    result = process_email_outbox()
    assert result["sent"] == 1
    db.session.refresh(job)
    assert job.status == "sent"
    assert job.sent_at is not None


def test_bulk_status_update_writes_batched_audit_logs(
    app, client, auth_header, customer_user
):
    package = make_customs_package(customer_user, "PB-2026-000401")
    package.status = "in_transit"
    db.session.commit()

    response = client.patch(
        "/api/staff/packages/bulk-status",
        json={"package_ids": [str(package.id)], "status": "customs", "note": "Arrived"},
        headers=auth_header,
    )
    assert response.status_code == 200, response.get_json()
    payload = response.get_json()
    assert payload["updated"] == 1
    assert payload["packages"][0]["status"] == "customs"

    logs = AuditLog.query.filter_by(entity_id=str(package.id)).all()
    assert any(log.action == "package.status_updated" for log in logs)
    job = EmailOutbox.query.one()
    assert job.payload["status"] == "customs"
