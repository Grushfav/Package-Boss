from datetime import date, datetime, timedelta

from sqlalchemy import case, func

from app.constants import (
    BANK_TRANSFER_PROOF_OPEN_STATUSES,
    DELIVERY_REQUEST_OPEN_STATUSES,
    LOGISTICS_JOB_OPEN_STATUSES,
    STATUS_LABELS,
    UNIDENTIFIED_HOLDER_SHIPPING_ID,
)
from app.extensions import db
from app.models.bank_transfer_proof import BankTransferProof
from app.models.delivery_request import DeliveryRequest
from app.models.logistics_job import LogisticsJob
from app.models.package import Package
from app.models.payment import PaymentCheckout
from app.models.pre_alert import PreAlert
from app.models.user import User
from app.utils.datetime_format import jamaica_date_start_utc, jamaica_day_start_utc, jamaica_local_date


def _utc_now() -> datetime:
    return datetime.utcnow()


def _today_start() -> datetime:
    return jamaica_day_start_utc(_utc_now())


def _customer_signups_query():
    return User.query.filter(
        User.role == "customer",
        User.shipping_id != UNIDENTIFIED_HOLDER_SHIPPING_ID,
    )


def _signup_row(user: User) -> dict:
    from app.utils.datetime_format import utc_isoformat

    return {
        "id": str(user.id),
        "full_name": user.full_name,
        "contact_number": user.contact_number,
        "email": user.email,
        "created_at": utc_isoformat(user.created_at),
    }


def _recent_signups_query(start: datetime):
    return (
        _customer_signups_query()
        .filter(User.created_at >= start)
        .order_by(User.created_at.desc())
    )


def get_customer_signup_stats() -> dict:
    today_start = _today_start()
    week_start = today_start - timedelta(days=7)
    customer_filter = (
        User.role == "customer",
        User.shipping_id != UNIDENTIFIED_HOLDER_SHIPPING_ID,
    )
    row = (
        db.session.query(
            func.count(case((User.created_at >= today_start, 1))).label("today"),
            func.count(case((User.created_at >= week_start, 1))).label("week"),
            func.count(User.id).label("total"),
        )
        .filter(*customer_filter)
        .one()
    )
    return {
        "customers_today": row.today,
        "customers_7d": row.week,
        "customers_total": row.total,
    }


def get_recent_customer_signups(days: int = 7, limit: int = 5, offset: int = 0) -> dict:
    """One page of customers who signed up in the last ``days`` Jamaica calendar days."""
    days = max(1, min(int(days), 31))
    limit = max(1, min(int(limit), 50))
    offset = max(0, int(offset))
    start = _today_start() - timedelta(days=days)
    query = _recent_signups_query(start)
    total = query.count()
    rows = query.offset(offset).limit(limit).all()
    return {
        "customers": [_signup_row(user) for user in rows],
        "total": total,
        "limit": limit,
        "offset": offset,
    }


def get_delivery_request_submission_stats() -> dict:
    today_start = _today_start()
    week_start = today_start - timedelta(days=7)
    row = db.session.query(
        func.count(
            case((DeliveryRequest.status.in_(DELIVERY_REQUEST_OPEN_STATUSES), 1))
        ).label("active"),
        func.count(case((DeliveryRequest.requested_at >= today_start, 1))).label("today"),
        func.count(case((DeliveryRequest.requested_at >= week_start, 1))).label("week"),
        func.count(DeliveryRequest.id).label("total"),
    ).one()
    return {
        "delivery_requests_active": row.active,
        "delivery_requests_today": row.today,
        "delivery_requests_7d": row.week,
        "delivery_requests_total": row.total,
    }


def get_logistics_job_submission_stats() -> dict:
    today_start = _today_start()
    week_start = today_start - timedelta(days=7)
    row = db.session.query(
        func.count(
            case((LogisticsJob.status.in_(LOGISTICS_JOB_OPEN_STATUSES), 1))
        ).label("active"),
        func.count(case((LogisticsJob.requested_at >= today_start, 1))).label("today"),
        func.count(case((LogisticsJob.requested_at >= week_start, 1))).label("week"),
        func.count(LogisticsJob.id).label("total"),
    ).one()
    return {
        "logistics_jobs_active": row.active,
        "logistics_jobs_today": row.today,
        "logistics_jobs_7d": row.week,
        "logistics_jobs_total": row.total,
    }


def get_bank_transfer_proof_submission_stats() -> dict:
    today_start = _today_start()
    week_start = today_start - timedelta(days=7)
    row = db.session.query(
        func.count(
            case((BankTransferProof.status.in_(BANK_TRANSFER_PROOF_OPEN_STATUSES), 1))
        ).label("active"),
        func.count(case((BankTransferProof.submitted_at >= today_start, 1))).label("today"),
        func.count(case((BankTransferProof.submitted_at >= week_start, 1))).label("week"),
        func.count(BankTransferProof.id).label("total"),
    ).one()
    return {
        "bank_transfer_proofs_active": row.active,
        "bank_transfer_proofs_today": row.today,
        "bank_transfer_proofs_7d": row.week,
        "bank_transfer_proofs_total": row.total,
    }


def get_overview() -> dict:
    today_start = _today_start()
    week_start = today_start - timedelta(days=7)
    month_start = today_start - timedelta(days=30)

    package_stats = db.session.query(
        func.count(case((Package.received_at >= today_start, 1))).label("today"),
        func.count(case((Package.received_at >= week_start, 1))).label("week"),
        func.count(case((Package.received_at >= month_start, 1))).label("month"),
        func.count(Package.id).label("total"),
        func.count(case((Package.status == "in_transit", 1))).label("in_transit"),
        func.count(case((Package.status == "ready_for_pickup", 1))).label("ready"),
        func.count(case((Package.status == "delivered", 1))).label("delivered"),
        func.coalesce(
            func.sum(
                case(
                    (
                        (Package.status == "ready_for_pickup")
                        & (Package.billing_status == "ready"),
                        Package.total_due_jmd,
                    ),
                    else_=0,
                )
            ),
            0,
        ).label("ready_due"),
        func.coalesce(
            func.sum(
                case(
                    (
                        Package.received_at >= month_start,
                        case(
                            (
                                Package.billing_status.in_(["ready", "paid"]),
                                Package.total_due_jmd,
                            ),
                            else_=Package.estimated_freight_jmd,
                        ),
                    ),
                    else_=0,
                )
            ),
            0,
        ).label("revenue"),
    ).one()
    pending_pre_alerts = PreAlert.query.filter_by(status="pending").count()
    active_clerks = User.query.filter_by(role="clerk", is_active=True).count()

    customer_stats = get_customer_signup_stats()
    delivery_request_stats = get_delivery_request_submission_stats()
    logistics_job_stats = get_logistics_job_submission_stats()
    bank_transfer_proof_stats = get_bank_transfer_proof_submission_stats()

    return {
        "packages_today": package_stats.today,
        "packages_7d": package_stats.week,
        "packages_30d": package_stats.month,
        "packages_total": package_stats.total,
        "pending_pre_alerts": pending_pre_alerts,
        "in_transit": package_stats.in_transit,
        "ready_for_pickup_count": package_stats.ready,
        "ready_for_pickup_due_jmd": float(package_stats.ready_due or 0),
        "delivered_count": package_stats.delivered,
        "active_clerks": active_clerks,
        **customer_stats,
        **delivery_request_stats,
        **logistics_job_stats,
        **bank_transfer_proof_stats,
        "revenue_30d_jmd": float(package_stats.revenue or 0),
    }


def _jamaica_day_series(days: int) -> list[str]:
    end_date = jamaica_local_date(_utc_now())
    start_date = end_date - timedelta(days=days - 1)
    series: list[str] = []
    current = start_date
    while current <= end_date:
        series.append(str(current))
        current += timedelta(days=1)
    return series


def _add_months(month_start: date, delta: int) -> date:
    """Shift a first-of-month date by ``delta`` calendar months."""
    year = month_start.year + (month_start.month - 1 + delta) // 12
    month = (month_start.month - 1 + delta) % 12 + 1
    return date(year, month, 1)


def _month_key(value: date) -> str:
    return f"{value.year:04d}-{value.month:02d}"


def _month_label(value: date) -> str:
    return value.strftime("%b %Y")


def get_monthly_growth(months: int = 12) -> dict:
    """Calendar-month active shippers, collected revenue, and weight (Jamaica time).

    Active customers = distinct customers with at least one package received
    that month (excludes unidentified holder and staff). Revenue = sum of
    payment_checkouts.total_jmd by recorded month. Weight = sum of billable
    (else actual) lbs for packages received that month.
    """
    months = max(3, min(int(months), 24))
    today = jamaica_local_date(_utc_now())
    current_month = today.replace(day=1)
    start_month = _add_months(current_month, -(months - 1))
    range_start = jamaica_date_start_utc(start_month)

    month_starts: list[date] = []
    cursor = start_month
    while cursor <= current_month:
        month_starts.append(cursor)
        cursor = _add_months(cursor, 1)

    customers_by_month: dict[str, set] = {_month_key(m): set() for m in month_starts}
    weight_by_month: dict[str, float] = {_month_key(m): 0.0 for m in month_starts}
    package_rows = (
        db.session.query(
            Package.customer_id,
            Package.received_at,
            Package.billable_weight_lbs,
            Package.actual_weight_lbs,
        )
        .join(User, User.id == Package.customer_id)
        .filter(
            Package.received_at >= range_start,
            User.role == "customer",
            User.shipping_id != UNIDENTIFIED_HOLDER_SHIPPING_ID,
        )
        .all()
    )
    for customer_id, received_at, billable_weight, actual_weight in package_rows:
        if customer_id is None or received_at is None:
            continue
        key = _month_key(jamaica_local_date(received_at))
        bucket = customers_by_month.get(key)
        if bucket is not None:
            bucket.add(customer_id)
        if key in weight_by_month:
            if billable_weight is not None:
                weight_by_month[key] += float(billable_weight)
            elif actual_weight is not None:
                weight_by_month[key] += float(actual_weight)

    revenue_by_month: dict[str, float] = {_month_key(m): 0.0 for m in month_starts}
    checkout_rows = (
        db.session.query(PaymentCheckout.total_jmd, PaymentCheckout.recorded_at)
        .filter(PaymentCheckout.recorded_at >= range_start)
        .all()
    )
    for total_jmd, recorded_at in checkout_rows:
        if recorded_at is None:
            continue
        key = _month_key(jamaica_local_date(recorded_at))
        if key in revenue_by_month:
            revenue_by_month[key] += float(total_jmd or 0)

    series = [
        {
            "month": _month_key(m),
            "label": _month_label(m),
            "active_customers": len(customers_by_month[_month_key(m)]),
            "revenue_jmd": round(revenue_by_month[_month_key(m)], 2),
            "weight_lbs": round(weight_by_month[_month_key(m)], 2),
        }
        for m in month_starts
    ]

    return {"months": months, "series": series}


def get_packages_timeline(days: int = 30) -> list[dict]:
    today_start = _today_start()
    range_start = today_start - timedelta(days=days - 1)

    received_at_values = (
        db.session.query(Package.received_at)
        .filter(Package.received_at >= range_start)
        .all()
    )

    counts_by_day: dict[str, int] = {}
    for (received_at,) in received_at_values:
        if received_at is None:
            continue
        key = str(jamaica_local_date(received_at))
        counts_by_day[key] = counts_by_day.get(key, 0) + 1

    return [
        {"date": day, "count": counts_by_day.get(day, 0)}
        for day in _jamaica_day_series(days)
    ]


def get_packages_by_status() -> list[dict]:
    rows = (
        db.session.query(Package.status, func.count(Package.id))
        .group_by(Package.status)
        .all()
    )
    return [
        {
            "status": status,
            "label": STATUS_LABELS.get(status, status),
            "count": count,
        }
        for status, count in rows
    ]


def get_weight_distribution() -> list[dict]:
    weights = (
        db.session.query(Package.billable_weight_lbs)
        .filter(Package.billable_weight_lbs.isnot(None))
        .all()
    )
    buckets = [
        {"label": "1–5 lbs", "min": 1, "max": 5, "count": 0},
        {"label": "6–10 lbs", "min": 6, "max": 10, "count": 0},
        {"label": "11–20 lbs", "min": 11, "max": 20, "count": 0},
        {"label": "21–50 lbs", "min": 21, "max": 50, "count": 0},
        {"label": "51+ lbs", "min": 51, "max": 9999, "count": 0},
    ]
    for (weight,) in weights:
        w = weight or 0
        for bucket in buckets:
            if bucket["min"] <= w <= bucket["max"]:
                bucket["count"] += 1
                break
    return [{"label": b["label"], "count": b["count"]} for b in buckets]


def get_pre_alerts_vs_receives(days: int = 30) -> list[dict]:
    today_start = _today_start()
    range_start = today_start - timedelta(days=days - 1)

    alert_rows = (
        db.session.query(PreAlert.created_at)
        .filter(PreAlert.created_at >= range_start)
        .all()
    )
    package_rows = (
        db.session.query(Package.received_at)
        .filter(Package.received_at >= range_start)
        .all()
    )

    alerts_by_day: dict[str, int] = {}
    for (created_at,) in alert_rows:
        if created_at is None:
            continue
        key = str(jamaica_local_date(created_at))
        alerts_by_day[key] = alerts_by_day.get(key, 0) + 1

    receives_by_day: dict[str, int] = {}
    for (received_at,) in package_rows:
        if received_at is None:
            continue
        key = str(jamaica_local_date(received_at))
        receives_by_day[key] = receives_by_day.get(key, 0) + 1

    return [
        {
            "date": day,
            "pre_alerts": alerts_by_day.get(day, 0),
            "received": receives_by_day.get(day, 0),
        }
        for day in _jamaica_day_series(days)
    ]
