"""Customer email notifications for package status changes (single or batched)."""

from __future__ import annotations

from collections import defaultdict

from app.constants import UNIDENTIFIED_HOLDER_SHIPPING_ID
from app.extensions import db
from app.models.package import Package
from app.models.user import User
from app.services.email_outbox_service import enqueue_package_status_email


def _snapshot_entry(package: Package, note: str | None) -> tuple | None:
    if not package.customer_id:
        return None
    return (package.id, package.customer_id, package.status, note, package.tracking_number)


def _record_in_app_notifications(customer: User, packages: list[Package], status: str) -> None:
    try:
        from app.services.customer_commerce_service import record_package_status_notifications

        record_package_status_notifications(customer, packages, status, commit=False)
    except Exception as exc:
        from flask import current_app

        current_app.logger.warning(
            "In-app package notification failed for customer %s: %s",
            customer.id,
            exc,
        )


def enqueue_customers_of_status_batch(
    entries: list[tuple[Package, str | None]],
    status: str,
    *,
    verify_status: bool = True,
) -> int:
    """Persist status-email jobs and in-app notifications in the current transaction."""
    seen_package_ids: set = set()
    groups: dict[tuple, list[Package]] = defaultdict(list)
    for package, note in entries:
        snapshot = _snapshot_entry(package, note)
        if snapshot is None:
            continue
        package_id, customer_id, package_status, note, _tracking = snapshot
        if package_id in seen_package_ids:
            continue
        if verify_status and package_status != status:
            continue
        seen_package_ids.add(package_id)
        groups[(customer_id, note)].append(package)

    queued = 0
    for (customer_id, note), packages in groups.items():
        customer = packages[0].customer or db.session.get(User, customer_id)
        if not customer or customer.shipping_id == UNIDENTIFIED_HOLDER_SHIPPING_ID:
            continue
        enqueue_package_status_email(
            customer_id=customer.id,
            package_ids=[pkg.id for pkg in packages],
            status=status,
            note=note,
        )
        _record_in_app_notifications(customer, packages, status)
        queued += 1
    return queued


def schedule_notify_customers_of_status_batch(
    entries: list[tuple[Package, str | None]],
    status: str,
) -> None:
    """Queue status emails durably. Call before the status-change commit."""
    enqueue_customers_of_status_batch(entries, status, verify_status=True)


def notify_customers_of_status_batch(
    entries: list[tuple[Package, str | None]],
    status: str,
    *,
    verify_status: bool = True,
) -> None:
    """Queue one email per customer (per shared note) when packages change together."""
    enqueue_customers_of_status_batch(entries, status, verify_status=verify_status)


def _notify_package_status_batch_email(
    customer: User,
    packages: list[Package],
    status: str,
    note: str | None,
) -> None:
    """Queue a batch status email. Kept for callers that still import this helper."""
    enqueue_package_status_email(
        customer_id=customer.id,
        package_ids=[pkg.id for pkg in packages],
        status=status,
        note=note,
    )
