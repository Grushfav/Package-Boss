import uuid
from datetime import datetime
from decimal import Decimal

from app.extensions import db

LOCAL_DELIVERY_SETTING_KEY = "local_delivery_enabled"

LOCAL_DELIVERY_SIZES = (
    {"id": "small", "label": "Small", "detail": "Up to 5 kg", "fee_jmd": Decimal("500.00")},
    {"id": "medium", "label": "Medium", "detail": "5–15 kg", "fee_jmd": Decimal("800.00")},
    {"id": "large", "label": "Large", "detail": "Over 15 kg", "fee_jmd": Decimal("1200.00")},
)

LOCAL_DELIVERY_STATUSES = ("confirmed", "picked_up", "en_route", "delivered", "cancelled")

POINTS_PERCENT = 5


class WalletLedger(db.Model):
    __tablename__ = "wallet_ledger"

    id = db.Column(db.UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    customer_id = db.Column(db.UUID(as_uuid=True), db.ForeignKey("users.id"), nullable=False, index=True)
    amount_jmd = db.Column(db.Numeric(12, 2), nullable=False)
    kind = db.Column(db.String(30), nullable=False)
    memo = db.Column(db.String(200), nullable=False)
    local_delivery_id = db.Column(db.UUID(as_uuid=True), nullable=True)
    created_at = db.Column(db.DateTime, default=datetime.utcnow, nullable=False)


class PointLedger(db.Model):
    __tablename__ = "point_ledger"

    id = db.Column(db.UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    customer_id = db.Column(db.UUID(as_uuid=True), db.ForeignKey("users.id"), nullable=False, index=True)
    points = db.Column(db.Integer, nullable=False)
    kind = db.Column(db.String(30), nullable=False)
    memo = db.Column(db.String(200), nullable=False)
    local_delivery_id = db.Column(db.UUID(as_uuid=True), nullable=True)
    created_at = db.Column(db.DateTime, default=datetime.utcnow, nullable=False)


class CustomerNotification(db.Model):
    __tablename__ = "customer_notifications"

    id = db.Column(db.UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    customer_id = db.Column(db.UUID(as_uuid=True), db.ForeignKey("users.id"), nullable=False, index=True)
    title = db.Column(db.String(120), nullable=False)
    body = db.Column(db.String(300), nullable=False)
    kind = db.Column(db.String(40), nullable=False)
    read_at = db.Column(db.DateTime, nullable=True)
    created_at = db.Column(db.DateTime, default=datetime.utcnow, nullable=False, index=True)


class LocalDelivery(db.Model):
    __tablename__ = "local_deliveries"

    id = db.Column(db.UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    reference = db.Column(db.String(20), unique=True, nullable=False)
    customer_id = db.Column(db.UUID(as_uuid=True), db.ForeignKey("users.id"), nullable=False, index=True)
    pickup_label = db.Column(db.String(80), nullable=False)
    pickup_line = db.Column(db.String(255), nullable=False)
    dropoff_label = db.Column(db.String(80), nullable=False)
    dropoff_line = db.Column(db.String(255), nullable=False)
    size = db.Column(db.String(20), nullable=False)
    notes = db.Column(db.String(500), nullable=True)
    fee_jmd = db.Column(db.Numeric(12, 2), nullable=False)
    points_earned = db.Column(db.Integer, nullable=False, default=0)
    status = db.Column(db.String(20), nullable=False, default="confirmed", index=True)
    created_at = db.Column(db.DateTime, default=datetime.utcnow, nullable=False)
    picked_up_at = db.Column(db.DateTime, nullable=True)
    en_route_at = db.Column(db.DateTime, nullable=True)
    delivered_at = db.Column(db.DateTime, nullable=True)
