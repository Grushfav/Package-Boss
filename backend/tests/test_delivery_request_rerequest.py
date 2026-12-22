from datetime import datetime
import uuid

import pytest

from app.extensions import db
from app.models.delivery_request import DeliveryRequest, DeliveryRequestPackage
from app.models.package import Package, PackageEvent
from app.services.delivery_request_service import (
    cancel_delivery_request,
    create_delivery_request,
)


def make_ready_package(customer, tracking_number: str) -> Package:
    package = Package(
        tracking_number=tracking_number,
        customer_id=customer.id,
        actual_weight_lbs=2.0,
        billable_weight_lbs=2,
        status="ready_for_pickup",
        billing_status="ready",
        invoice_status="pending",
        total_due_jmd=1700,
        received_at=datetime.utcnow(),
    )
    db.session.add(package)
    db.session.flush()
    db.session.add(PackageEvent(package_id=package.id, status="ready_for_pickup", note="Released"))
    db.session.commit()
    return package


def _create_pickup_request(customer, package) -> DeliveryRequest:
    return create_delivery_request(
        customer,
        package_ids=[package.id],
        fulfillment_type="pickup",
    )


def test_admin_cancel_then_rerequest_same_package_succeeds(app, customer_user):
    package = make_ready_package(customer_user, f"PB-2026-{uuid.uuid4().hex[:6].upper()}")

    created = _create_pickup_request(customer_user, package)
    request_id = created.id

    cancelled = cancel_delivery_request(created, by_customer=False)
    assert cancelled.status == "cancelled"

    cancelled_request = db.session.get(DeliveryRequest, request_id)
    assert cancelled_request is not None
    assert cancelled_request.status == "cancelled"
    assert DeliveryRequestPackage.query.filter_by(package_id=package.id).count() == 0

    events = PackageEvent.query.filter_by(package_id=package.id).all()
    assert any(event.note == "Pickup request cancelled" for event in events)

    rerequest = _create_pickup_request(customer_user, package)
    assert rerequest.id != request_id
    assert rerequest.status == "pending"
    link = DeliveryRequestPackage.query.filter_by(package_id=package.id).one()
    assert link.delivery_request_id == rerequest.id


def test_leftover_cancelled_links_are_cleared_and_rerequest_succeeds(app, customer_user):
    package = make_ready_package(customer_user, f"PB-2026-{uuid.uuid4().hex[:6].upper()}")

    created = _create_pickup_request(customer_user, package)
    request_id = created.id

    leftover_request = db.session.get(DeliveryRequest, request_id)
    leftover_request.status = "cancelled"
    leftover_request.cancelled_at = datetime.utcnow()
    db.session.commit()

    assert (
        DeliveryRequestPackage.query.filter_by(
            delivery_request_id=leftover_request.id, package_id=package.id
        ).count()
        == 1
    )

    rerequest = _create_pickup_request(customer_user, package)
    assert rerequest.id != request_id

    leftover_request = db.session.get(DeliveryRequest, request_id)
    assert leftover_request.status == "cancelled"
    assert DeliveryRequestPackage.query.filter_by(delivery_request_id=leftover_request.id).count() == 0
    link = DeliveryRequestPackage.query.filter_by(package_id=package.id).one()
    assert link.delivery_request_id == rerequest.id


def test_second_request_blocked_while_delivery_request_is_active(app, customer_user):
    package = make_ready_package(customer_user, f"PB-2026-{uuid.uuid4().hex[:6].upper()}")

    created = _create_pickup_request(customer_user, package)
    request_id = created.id

    with pytest.raises(ValueError, match="already has an active delivery request"):
        _create_pickup_request(customer_user, package)

    assert DeliveryRequest.query.filter_by(customer_id=customer_user.id).count() == 1
    link = DeliveryRequestPackage.query.filter_by(package_id=package.id).one()
    assert link.delivery_request_id == request_id
