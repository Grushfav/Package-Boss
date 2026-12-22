import os
import uuid
from datetime import datetime

import pytest
from sqlalchemy.pool import StaticPool

from app.config import Config
from app.extensions import db
from app.models.package import Package, PackageEvent
from app.models.user import User
from app.services.auth_service import hash_password
from app.services.token_service import access_token_for_user


class TestConfig(Config):
    TESTING = True
    DEBUG = False
    SECRET_KEY = "test-secret-key-32-bytes-minimum"
    JWT_SECRET_KEY = "test-jwt-secret-key-32-bytes-min"
    SQLALCHEMY_DATABASE_URI = "sqlite://"
    SQLALCHEMY_ENGINE_OPTIONS = {
        "connect_args": {"check_same_thread": False},
        "poolclass": StaticPool,
    }
    EMAIL_PROVIDER = "console"
    EMAIL_OUTBOX_WORKERS = False
    WHATSAPP_PROVIDER = "console"
    FRONTEND_URL = "http://localhost:5173"


@pytest.fixture()
def app():
    os.environ["FLASK_ENV"] = "development"
    from app import create_app

    application = create_app(TestConfig)
    with application.app_context():
        db.create_all()
        yield application
        db.session.remove()
        db.drop_all()


@pytest.fixture()
def client(app):
    return app.test_client()


@pytest.fixture()
def admin_user(app):
    user = User(
        email="admin@package-boss.test",
        password_hash=hash_password("Password1!"),
        first_name="Ada",
        last_name="Admin",
        contact_number="+18765550100",
        parish="Kingston",
        shipping_id="BOSS-90001",
        role="admin",
    )
    db.session.add(user)
    db.session.commit()
    return user


@pytest.fixture()
def customer_user(app):
    user = User(
        email="customer@package-boss.test",
        password_hash=hash_password("Password1!"),
        first_name="Cara",
        last_name="Customer",
        contact_number="+18765550101",
        parish="Kingston",
        shipping_id="BOSS-10001",
        role="customer",
    )
    db.session.add(user)
    db.session.commit()
    return user


@pytest.fixture()
def auth_header(admin_user):
    token = access_token_for_user(admin_user)
    return {"Authorization": f"Bearer {token}"}


def make_customs_package(customer: User, tracking_number: str, weight: float = 2.0) -> Package:
    package = Package(
        tracking_number=tracking_number,
        customer_id=customer.id,
        actual_weight_lbs=weight,
        billable_weight_lbs=int(weight),
        status="customs",
        billing_status="pending",
        invoice_status="pending",
        received_at=datetime.utcnow(),
    )
    db.session.add(package)
    db.session.flush()
    db.session.add(PackageEvent(package_id=package.id, status="received", note="Received"))
    db.session.add(PackageEvent(package_id=package.id, status="in_transit", note="Departed"))
    db.session.add(PackageEvent(package_id=package.id, status="customs", note="Arrived in customs"))
    db.session.commit()
    return package


@pytest.fixture()
def customs_package(customer_user):
    return make_customs_package(customer_user, f"PB-2026-{uuid.uuid4().hex[:6].upper()}")
