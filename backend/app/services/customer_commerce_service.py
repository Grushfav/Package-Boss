"""Wallet, points, in-app notifications, and local delivery requests."""

from __future__ import annotations

from datetime import datetime
from decimal import Decimal, ROUND_HALF_UP

from sqlalchemy import func
from sqlalchemy.exc import SQLAlchemyError

from app.extensions import db
from app.models.app_setting import AppSetting
from app.models.customer_commerce import (
    LOCAL_DELIVERY_SETTING_KEY,
    LOCAL_DELIVERY_SIZES,
    POINTS_PERCENT,
    CustomerNotification,
    LocalDelivery,
    PointLedger,
    WalletLedger,
)
from app.models.user import User

_tables_ready = False


class LocalDeliveryDisabled(Exception):
    pass


class InsufficientWallet(Exception):
    def __init__(self, balance: Decimal, fee: Decimal):
        self.balance = balance
        self.fee = fee
        super().__init__("Add funds to your wallet to pay for this delivery.")


def ensure_commerce_tables() -> None:
    global _tables_ready
    if _tables_ready:
        return
    from sqlalchemy import inspect

    names = set(inspect(db.engine).get_table_names())
    if "local_deliveries" not in names or "wallet_ledger" not in names:
        db.create_all()
        db.session.rollback()
    _tables_ready = True


def _money(value: Decimal | int | float | None) -> float:
    return float(Decimal(value or 0).quantize(Decimal("0.01")))


def _parse_bool(value: str | None, *, default: bool) -> bool:
    if value is None:
        return default
    normalized = value.strip().lower()
    if normalized in ("1", "true", "yes", "on"):
        return True
    if normalized in ("0", "false", "no", "off"):
        return False
    return default


def local_delivery_enabled() -> bool:
    try:
        ensure_commerce_tables()
        row = db.session.get(AppSetting, LOCAL_DELIVERY_SETTING_KEY)
    except SQLAlchemyError:
        db.session.rollback()
        return True
    if row is None:
        return True
    return _parse_bool(row.value, default=True)


def get_local_delivery_settings() -> dict:
    enabled = local_delivery_enabled()
    row = db.session.get(AppSetting, LOCAL_DELIVERY_SETTING_KEY)
    return {
        "local_delivery_enabled": enabled,
        "updated_at": row.updated_at.isoformat() if row and row.updated_at else None,
    }


def set_local_delivery_enabled(enabled: bool, updated_by: User | None = None) -> dict:
    ensure_commerce_tables()
    row = db.session.get(AppSetting, LOCAL_DELIVERY_SETTING_KEY)
    value = "true" if enabled else "false"
    now = datetime.utcnow()
    if row is None:
        row = AppSetting(
            key=LOCAL_DELIVERY_SETTING_KEY,
            value=value,
            updated_at=now,
            updated_by_id=updated_by.id if updated_by else None,
        )
        db.session.add(row)
    else:
        row.value = value
        row.updated_at = now
        if updated_by:
            row.updated_by_id = updated_by.id
    db.session.commit()
    return get_local_delivery_settings()


def size_catalog() -> list[dict]:
    return [
        {
            "id": item["id"],
            "label": item["label"],
            "detail": item["detail"],
            "fee_jmd": _money(item["fee_jmd"]),
            "points": points_for_fee(item["fee_jmd"]),
        }
        for item in LOCAL_DELIVERY_SIZES
    ]


def fee_for_size(size: str) -> Decimal:
    for item in LOCAL_DELIVERY_SIZES:
        if item["id"] == size:
            return item["fee_jmd"]
    raise ValueError("Choose a package size")


def points_for_fee(fee: Decimal) -> int:
    earned = (Decimal(fee) * Decimal(POINTS_PERCENT) / Decimal(100)).quantize(
        Decimal("1"),
        rounding=ROUND_HALF_UP,
    )
    return int(earned)


def wallet_balance(customer_id) -> Decimal:
    ensure_commerce_tables()
    total = (
        db.session.query(func.coalesce(func.sum(WalletLedger.amount_jmd), 0))
        .filter(WalletLedger.customer_id == customer_id)
        .scalar()
    )
    return Decimal(total or 0)


def points_balance(customer_id) -> int:
    ensure_commerce_tables()
    total = (
        db.session.query(func.coalesce(func.sum(PointLedger.points), 0))
        .filter(PointLedger.customer_id == customer_id)
        .scalar()
    )
    return int(total or 0)


def add_wallet_funds(customer: User, amount: Decimal) -> dict:
    ensure_commerce_tables()
    if amount <= 0 or amount > Decimal("100000"):
        raise ValueError("Enter an amount between J$1 and J$100,000")
    amount = amount.quantize(Decimal("0.01"))
    db.session.add(
        WalletLedger(
            customer_id=customer.id,
            amount_jmd=amount,
            kind="purchase",
            memo="Wallet purchase",
        )
    )
    db.session.commit()
    return commerce_summary(customer)


def record_notification(customer_id, title: str, body: str, kind: str) -> None:
    ensure_commerce_tables()
    db.session.add(
        CustomerNotification(
            customer_id=customer_id,
            title=title[:120],
            body=body[:300],
            kind=kind[:40],
        )
    )


def list_notifications(customer: User, limit: int = 20) -> list[dict]:
    ensure_commerce_tables()
    rows = (
        CustomerNotification.query.filter_by(customer_id=customer.id)
        .order_by(CustomerNotification.created_at.desc())
        .limit(limit)
        .all()
    )
    return [_notification_dict(row) for row in rows]


def mark_notifications_read(customer: User) -> None:
    ensure_commerce_tables()
    now = datetime.utcnow()
    CustomerNotification.query.filter_by(customer_id=customer.id, read_at=None).update(
        {CustomerNotification.read_at: now}
    )
    db.session.commit()


def _notification_dict(row: CustomerNotification) -> dict:
    return {
        "id": str(row.id),
        "title": row.title,
        "body": row.body,
        "kind": row.kind,
        "read": row.read_at is not None,
        "created_at": row.created_at.isoformat() if row.created_at else None,
    }


def _delivery_dict(row: LocalDelivery) -> dict:
    return {
        "id": str(row.id),
        "reference": row.reference,
        "pickup_label": row.pickup_label,
        "pickup_line": row.pickup_line,
        "dropoff_label": row.dropoff_label,
        "dropoff_line": row.dropoff_line,
        "size": row.size,
        "notes": row.notes or "",
        "fee_jmd": _money(row.fee_jmd),
        "points_earned": row.points_earned,
        "status": row.status,
        "created_at": row.created_at.isoformat() if row.created_at else None,
        "picked_up_at": row.picked_up_at.isoformat() if row.picked_up_at else None,
        "en_route_at": row.en_route_at.isoformat() if row.en_route_at else None,
        "delivered_at": row.delivered_at.isoformat() if row.delivered_at else None,
    }


def list_local_deliveries(customer: User, limit: int = 8) -> list[dict]:
    ensure_commerce_tables()
    rows = (
        LocalDelivery.query.filter_by(customer_id=customer.id)
        .order_by(LocalDelivery.created_at.desc())
        .limit(limit)
        .all()
    )
    return [_delivery_dict(row) for row in rows]


def commerce_summary(customer: User) -> dict:
    ensure_commerce_tables()
    unread = CustomerNotification.query.filter_by(customer_id=customer.id, read_at=None).count()
    deliveries = list_local_deliveries(customer, limit=5)
    active = next((item for item in deliveries if item["status"] != "delivered" and item["status"] != "cancelled"), None)
    ledger = (
        WalletLedger.query.filter_by(customer_id=customer.id)
        .order_by(WalletLedger.created_at.desc())
        .limit(10)
        .all()
    )
    return {
        "local_delivery_enabled": local_delivery_enabled(),
        "wallet_balance_jmd": _money(wallet_balance(customer.id)),
        "points_balance": points_balance(customer.id),
        "points_percent": POINTS_PERCENT,
        "unread_notifications": unread,
        "notifications": list_notifications(customer, limit=6),
        "sizes": size_catalog(),
        "active_delivery": active,
        "recent_deliveries": deliveries,
        "wallet_activity": [
            {
                "id": str(row.id),
                "amount_jmd": _money(row.amount_jmd),
                "kind": row.kind,
                "memo": row.memo,
                "created_at": row.created_at.isoformat() if row.created_at else None,
            }
            for row in ledger
        ],
    }


def _next_reference() -> str:
    count = db.session.query(func.count(LocalDelivery.id)).scalar() or 0
    return f"LD-{int(count) + 1:04d}"


def _clean_line(value: str, label: str) -> str:
    text = (value or "").strip()
    if len(text) < 3:
        raise ValueError(f"Enter a {label}")
    return text[:255]


def create_local_delivery(customer: User, data: dict) -> dict:
    ensure_commerce_tables()
    if customer.role not in (None, "customer"):
        raise ValueError("Local delivery is for customer accounts")
    if not local_delivery_enabled():
        raise LocalDeliveryDisabled()

    size = str(data.get("size") or "").strip().lower()
    fee = fee_for_size(size)
    pickup_line = _clean_line(str(data.get("pickup_line") or ""), "pickup address")
    dropoff_line = _clean_line(str(data.get("dropoff_line") or ""), "drop-off address")
    if pickup_line.casefold() == dropoff_line.casefold():
        raise ValueError("Pickup and drop-off need to be different places")
    notes = str(data.get("notes") or "").strip()[:500]
    balance = wallet_balance(customer.id)
    if balance < fee:
        raise InsufficientWallet(balance, fee)

    points = points_for_fee(fee)
    delivery = LocalDelivery(
        reference=_next_reference(),
        customer_id=customer.id,
        pickup_label=str(data.get("pickup_label") or "Pickup").strip()[:80] or "Pickup",
        pickup_line=pickup_line,
        dropoff_label=str(data.get("dropoff_label") or "Drop-off").strip()[:80] or "Drop-off",
        dropoff_line=dropoff_line,
        size=size,
        notes=notes or None,
        fee_jmd=fee,
        points_earned=points,
        status="confirmed",
    )
    db.session.add(delivery)
    db.session.flush()
    db.session.add(
        WalletLedger(
            customer_id=customer.id,
            amount_jmd=-fee,
            kind="delivery_payment",
            memo=f"Local delivery {delivery.reference}",
            local_delivery_id=delivery.id,
        )
    )
    db.session.add(
        PointLedger(
            customer_id=customer.id,
            points=points,
            kind="earn",
            memo=f"{POINTS_PERCENT}% of {delivery.reference}",
            local_delivery_id=delivery.id,
        )
    )
    record_notification(
        customer.id,
        "Local delivery confirmed",
        f"{delivery.reference} is confirmed. We'll pick up from {pickup_line}.",
        "local_delivery",
    )
    db.session.commit()
    return _delivery_dict(delivery)


_STATUS_ORDER = ("confirmed", "picked_up", "en_route", "delivered")
_STATUS_TITLES = {
    "picked_up": "Package picked up",
    "en_route": "Package on the way",
    "delivered": "Delivery complete",
}


def list_open_local_deliveries(limit: int = 30) -> list[dict]:
    ensure_commerce_tables()
    rows = (
        LocalDelivery.query.filter(LocalDelivery.status.in_(("confirmed", "picked_up", "en_route")))
        .order_by(LocalDelivery.created_at.desc())
        .limit(limit)
        .all()
    )
    return [_delivery_dict(row) for row in rows]


def advance_local_delivery(delivery_id: str, status: str) -> dict:
    ensure_commerce_tables()
    import uuid

    try:
        row = db.session.get(LocalDelivery, uuid.UUID(delivery_id))
    except ValueError as exc:
        raise ValueError("Delivery not found") from exc
    if row is None:
        raise ValueError("Delivery not found")
    if status not in _STATUS_ORDER:
        raise ValueError("Choose a valid status")
    current = _STATUS_ORDER.index(row.status) if row.status in _STATUS_ORDER else -1
    target = _STATUS_ORDER.index(status)
    if target != current + 1:
        raise ValueError("Move the delivery to the next step")
    now = datetime.utcnow()
    row.status = status
    if status == "picked_up":
        row.picked_up_at = now
    elif status == "en_route":
        row.en_route_at = now
    elif status == "delivered":
        row.delivered_at = now
    title = _STATUS_TITLES.get(status, "Local delivery update")
    record_notification(row.customer_id, title, f"{row.reference}: {row.dropoff_line}", "local_delivery")
    db.session.commit()
    return _delivery_dict(row)


def record_package_status_notifications(
    customer: User, packages, status: str, *, commit: bool = True
) -> None:
    from app.constants import STATUS_LABELS

    label = STATUS_LABELS.get(status, status.replace("_", " ").title())
    numbers = ", ".join(pkg.tracking_number for pkg in packages[:3])
    extra = ""
    if len(packages) > 3:
        extra = f" and {len(packages) - 3} more"
    record_notification(
        customer.id,
        label,
        f"{numbers}{extra}",
        "package_status",
    )
    if commit:
        db.session.commit()
