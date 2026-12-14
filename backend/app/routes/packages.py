import uuid

from flask import Blueprint, Response, jsonify, request
from flask_jwt_extended import jwt_required

from app.constants import ALLOWED_INVOICE_TYPES, CUSTOMER_BILL_VISIBLE_STATUSES, INVOICE_UPLOAD_EXCLUDED_STATUSES
from app.models.package import Package
from app.models.user import User
from app.services.billing_service import attach_package_invoice
from app.services.bill_invoice_service import render_bill_invoice_html, render_checkout_invoice_html
from app.services.payment_service import get_package_checkout_item
from app.services.image_upload_service import (
    ImageUploadError,
    create_upload_presign,
    is_storage_configured,
    parse_presign_fields,
)
from app.services.rate_limit_service import RateLimitExceeded, assert_upload_presign_allowed
from app.services.customer_package_list_service import list_customer_package_page
from app.utils.auth_decorators import resolve_jwt_user

packages_bp = Blueprint("packages", __name__)


def _get_customer_package(user: User, package_id: str) -> Package | None:
    try:
        pid = uuid.UUID(package_id)
    except ValueError:
        return None
    return Package.query.filter_by(id=pid, customer_id=user.id).first()


@packages_bp.route("/me/packages", methods=["GET"])
@jwt_required()
def list_my_packages():
    user, auth_err = resolve_jwt_user()
    if auth_err:
        return auth_err

    scope = (request.args.get("scope") or "").strip().lower()
    if not scope:
        return jsonify({"error": "scope, limit, and offset are required"}), 400
    if request.args.get("limit") is None or request.args.get("offset") is None:
        return jsonify({"error": "scope, limit, and offset are required"}), 400
    limit = request.args.get("limit", type=int)
    offset = request.args.get("offset", type=int)
    if limit is None or offset is None:
        return jsonify({"error": "Invalid pagination"}), 400
    try:
        return jsonify(list_customer_package_page(user, scope, limit, offset))
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400


@packages_bp.route("/me/packages/<package_id>", methods=["GET"])
@jwt_required()
def get_my_package(package_id: str):
    user, auth_err = resolve_jwt_user()
    if auth_err:
        return auth_err

    package = _get_customer_package(user, package_id)
    if not package:
        return jsonify({"error": "Package not found"}), 404

    from app.services.package_service import get_tracking_timeline

    data = package.to_dict(include_events=True, include_photos=True)
    data["timeline"] = get_tracking_timeline(package)
    return jsonify({"package": data})


@packages_bp.route("/me/packages/<package_id>/bill-invoice", methods=["GET"])
@jwt_required()
def my_package_bill_invoice(package_id: str):
    user, auth_err = resolve_jwt_user()
    if auth_err:
        return auth_err

    package = _get_customer_package(user, package_id)
    if not package:
        return jsonify({"error": "Package not found"}), 404

    if package.status not in CUSTOMER_BILL_VISIBLE_STATUSES:
        return jsonify({"error": "Bill is not available for this package yet"}), 400

    if package.billing_status not in ("ready", "paid"):
        return jsonify({"error": "Bill has not been published yet"}), 400

    if package.total_due_jmd is None:
        return jsonify({"error": "No bill amount on this package"}), 400

    item = get_package_checkout_item(package)
    checkout = item.checkout if item else None
    if checkout and len(checkout.items) > 1:
        packages = [i.package for i in checkout.items if i.package]
        html = render_checkout_invoice_html(checkout, user, packages)
    else:
        html = render_bill_invoice_html(package, user, checkout)
    return Response(html, mimetype="text/html")


@packages_bp.route("/me/packages/<package_id>/invoice/presign", methods=["POST"])
@jwt_required()
def presign_package_invoice(package_id: str):
    user, auth_err = resolve_jwt_user()
    if auth_err:
        return auth_err

    try:
        assert_upload_presign_allowed(str(user.id))
    except RateLimitExceeded as exc:
        return jsonify({"error": str(exc)}), 429

    package = _get_customer_package(user, package_id)
    if not package:
        return jsonify({"error": "Package not found"}), 404

    if package.status != "received" and package.invoice_status not in ("pending", "requested"):
        return jsonify({"error": "Invoice upload is not required for this package"}), 400

    if package.status in INVOICE_UPLOAD_EXCLUDED_STATUSES:
        return jsonify({"error": "Invoice upload is not available at this stage"}), 400

    if not is_storage_configured():
        return jsonify({"error": "Invoice storage is not configured"}), 503

    data = request.get_json(silent=True) or {}
    try:
        filename, content_type, content_length = parse_presign_fields(
            data,
            default_filename="invoice.pdf",
            default_content_type="application/pdf",
        )
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400

    if content_type not in ALLOWED_INVOICE_TYPES:
        return jsonify({"error": "Only JPEG, PNG, WebP, and PDF files are allowed"}), 400

    try:
        return jsonify(
            create_upload_presign(
                content_type=content_type,
                content_length=content_length,
                prefix="invoices",
            )
        )
    except ImageUploadError as exc:
        return jsonify({"error": str(exc)}), exc.status_code or 503
    except Exception:
        from flask import current_app

        current_app.logger.exception("Failed to generate package invoice upload URL")
        return jsonify({"error": "Something went wrong. Please try again."}), 500


@packages_bp.route("/me/packages/<package_id>/invoice", methods=["POST"])
@jwt_required()
def submit_package_invoice(package_id: str):
    user, auth_err = resolve_jwt_user()
    if auth_err:
        return auth_err

    package = _get_customer_package(user, package_id)
    if not package:
        return jsonify({"error": "Package not found"}), 404

    if package.status in INVOICE_UPLOAD_EXCLUDED_STATUSES:
        return jsonify({"error": "Invoice upload is not available at this stage"}), 400

    data = request.get_json(silent=True) or {}
    invoice_key = (data.get("invoice_object_key") or "").strip()
    if not invoice_key:
        return jsonify({"error": "invoice_object_key is required"}), 400

    declared_value = data.get("declared_value_usd")
    if declared_value is not None:
        try:
            declared_value = float(declared_value)
        except (TypeError, ValueError):
            return jsonify({"error": "declared_value_usd must be a number"}), 400

    try:
        package = attach_package_invoice(package, invoice_key, declared_value)
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400

    return jsonify({"package": package.to_dict()})
