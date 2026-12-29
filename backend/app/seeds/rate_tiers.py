import uuid

from app.data.revised_rate_table import MAX_AUTO_RATE_LBS, REVISED_RATE_USD_BY_LBS
from app.extensions import db
from app.models.shipping_rate_tier import ShippingRateTier


def _build_rate_tier_seed():
    return [
        (
            f"{lbs} lb" if lbs == 1 else f"{lbs} lbs",
            lbs,
            lbs,
            "flat",
            REVISED_RATE_USD_BY_LBS[lbs],
            None,
        )
        for lbs in range(1, MAX_AUTO_RATE_LBS + 1)
    ]


RATE_TIER_SEED = _build_rate_tier_seed()


def seed_rate_tiers():
    if ShippingRateTier.query.count() > 0:
        return

    _insert_rate_tiers()


def replace_rate_tiers(connection=None):
    """Replace all rate tiers.

    Pass Alembic's connection from migrations. Flask-SQLAlchemy's session uses a
    separate connection and cannot see tables created earlier in the same
    uncommitted `flask db upgrade` transaction.
    """
    if connection is not None:
        _replace_rate_tiers_on_connection(connection)
        return

    ShippingRateTier.query.delete()
    db.session.commit()
    _insert_rate_tiers()


def _rate_tier_rows():
    return [
        {
            "id": uuid.uuid4(),
            "display_label": label,
            "min_weight_lbs": min_w,
            "max_weight_lbs": max_w,
            "pricing_type": ptype,
            "flat_rate_usd": flat,
            "rate_per_lb_usd": per_lb,
            "sort_order": i,
            "is_active": True,
        }
        for i, (label, min_w, max_w, ptype, flat, per_lb) in enumerate(RATE_TIER_SEED, start=1)
    ]


def _replace_rate_tiers_on_connection(connection) -> None:
    table = ShippingRateTier.__table__
    connection.execute(table.delete())
    connection.execute(table.insert(), _rate_tier_rows())


def _insert_rate_tiers():
    for i, (label, min_w, max_w, ptype, flat, per_lb) in enumerate(RATE_TIER_SEED, start=1):
        tier = ShippingRateTier(
            display_label=label,
            min_weight_lbs=min_w,
            max_weight_lbs=max_w,
            pricing_type=ptype,
            flat_rate_usd=flat,
            rate_per_lb_usd=per_lb,
            sort_order=i,
            is_active=True,
        )
        db.session.add(tier)

    db.session.commit()
