import secrets
import uuid
from datetime import datetime, timedelta

from flask import Blueprint, current_app, jsonify, request

from app.constants import CLERK_PERMISSION_LABELS, CLERK_PERMISSIONS, JAMAICA_PARISHES, PAYMENT_METHODS
from app.extensions import db
from app.models.audit_log import AuditLog
from app.models.user import User
from app.services.admin_stats_service import (
    get_bank_transfer_proof_submission_stats,
    get_customer_signup_stats,
    get_recent_customer_signups,
    get_delivery_request_submission_stats,
    get_monthly_growth,
    get_overview,
    get_packages_by_status,
    get_packages_timeline,
    get_pre_alerts_vs_receives,
    get_weight_distribution,
)
from app.services.auth_service import hash_password, normalize_phone
from app.services.clerk_permission_service import normalize_clerk_permissions
from app.services.email_service import EmailServiceError, send_clerk_invite_email
from app.services.rate_limit_service import RateLimitExceeded, assert_clerk_invite_resend_allowed
from app.services.reset_token_service import build_reset_url, generate_reset_token, store_invite_token
from app.services.payment_service import list_admin_invoices
from app.services.notification_settings_service import (
    get_customer_email_notification_settings,
    set_customer_email_notifications_enabled,
)
from app.services.staff_id_service import generate_staff_shipping_id
from app.services.logistics_job_service import (
    assign_logistics_clerk,
    get_logistics_job,
    list_all_logistics_jobs,
    list_logistics_job_history,
    list_logistics_jobs_by_status,
    list_open_logistics_jobs,
    list_pending_logistics_jobs,
    reject_logistics_job,
)
from app.services.token_service import bump_token_version
from app.utils.auth_decorators import admin_required, get_user_from_jwt, permission_required
from app.utils.datetime_format import jamaica_date_start_utc

admin_bp = Blueprint("admin", __name__)


def _error(message: str, status: int = 400):
    return jsonify({"error": message}), status


def _clerk_dict(user: User) -> dict:
    return user.to_dict(include_clerk_fields=True)


def _send_clerk_invite(user: User) -> None:
    raw_token, token_hash = generate_reset_token()
    store_invite_token(str(user.id), token_hash)
    invite_url = build_reset_url(raw_token, invite=True)
    send_clerk_invite_email(user.email, user.first_name, invite_url)


@admin_bp.route("/admin/stats/overview", methods=["GET"])
@admin_required()
def stats_overview():
    return jsonify(get_overview())


@admin_bp.route("/admin/stats/customer-signups", methods=["GET"])
@admin_required()
def stats_customer_signups():
    return jsonify(get_customer_signup_stats())


@admin_bp.route("/admin/stats/recent-signups", methods=["GET"])
@admin_required()
def stats_recent_signups():
    days = request.args.get("days", 7, type=int)
    limit = request.args.get("limit", 5, type=int)
    offset = request.args.get("offset", 0, type=int)
    if days is None or limit is None or offset is None:
        return jsonify({"error": "Invalid pagination"}), 400
    return jsonify(get_recent_customer_signups(days, limit, offset))


@admin_bp.route("/admin/stats/delivery-requests", methods=["GET"])
@admin_required()
def stats_delivery_requests():
    return jsonify(get_delivery_request_submission_stats())


@admin_bp.route("/admin/stats/bank-transfer-proofs", methods=["GET"])
@admin_required()
def stats_bank_transfer_proofs():
    return jsonify(get_bank_transfer_proof_submission_stats())


@admin_bp.route("/admin/stats/packages-timeline", methods=["GET"])
@admin_required()
def stats_packages_timeline():
    days = request.args.get("days", 30, type=int)
    days = max(7, min(days, 90))
    return jsonify({"timeline": get_packages_timeline(days)})


@admin_bp.route("/admin/stats/by-status", methods=["GET"])
@admin_required()
def stats_by_status():
    return jsonify({"statuses": get_packages_by_status()})


@admin_bp.route("/admin/stats/weight-distribution", methods=["GET"])
@admin_required()
def stats_weight_distribution():
    return jsonify({"distribution": get_weight_distribution()})


@admin_bp.route("/admin/stats/pre-alerts-vs-receives", methods=["GET"])
@admin_required()
def stats_pre_alerts_vs_receives():
    days = request.args.get("days", 30, type=int)
    days = max(7, min(days, 90))
    return jsonify({"series": get_pre_alerts_vs_receives(days)})


@admin_bp.route("/admin/stats/monthly-growth", methods=["GET"])
@admin_required()
def stats_monthly_growth():
    months = request.args.get("months", 12, type=int)
    months = max(3, min(months, 24))
    return jsonify(get_monthly_growth(months))


@admin_bp.route("/admin/activity", methods=["GET"])
@permission_required("activity")
def list_activity():
    limit = request.args.get("limit", 50, type=int)
    offset = request.args.get("offset", 0, type=int)
    action = (request.args.get("action") or "").strip()

    limit = max(1, min(limit, 100))
    offset = max(0, offset)

    query = AuditLog.query.filter(AuditLog.entity_type == "package")
    if action:
        query = query.filter_by(action=action)

    total = query.count()
    logs = (
        query.order_by(AuditLog.created_at.desc())
        .offset(offset)
        .limit(limit)
        .all()
    )
    return jsonify({"activity": [log.to_dict() for log in logs], "total": total})


@admin_bp.route("/admin/clerk-permissions", methods=["GET"])
@admin_required()
def list_clerk_permission_options():
    return jsonify(
        {
            "permissions": [
                {"code": code, "label": CLERK_PERMISSION_LABELS[code]}
                for code in CLERK_PERMISSIONS
            ]
        }
    )


@admin_bp.route("/admin/clerks", methods=["GET"])
@admin_required()
def list_clerks():
    include_suspended = request.args.get("include_suspended", "true").lower() in ("1", "true", "yes")
    query = User.query.filter_by(role="clerk")
    if not include_suspended:
        query = query.filter_by(is_active=True)
    clerks = query.order_by(User.is_active.desc(), User.created_at.desc()).all()
    return jsonify({"clerks": [_clerk_dict(u) for u in clerks]})


@admin_bp.route("/admin/clerks", methods=["POST"])
@admin_required()
def create_clerk():
    data = request.get_json(silent=True) or {}
    email = (data.get("email") or "").strip().lower()

    required = ["first_name", "last_name", "email"]
    missing = [f for f in required if not data.get(f)]
    if missing:
        return _error(f"Missing required fields: {', '.join(missing)}")

    if User.query.filter_by(email=email).first():
        return _error("An account with this email already exists", 409)

    contact_number = ""
    if data.get("contact_number"):
        try:
            contact_number = normalize_phone(data["contact_number"])
        except ValueError as exc:
            return _error(str(exc))

    parish = (data.get("parish") or "").strip()
    if parish and parish not in JAMAICA_PARISHES:
        return _error("Invalid parish")

    permissions = normalize_clerk_permissions(data.get("permissions"))

    unusable_secret = secrets.token_urlsafe(32)
    user = User(
        email=email,
        password_hash=hash_password(unusable_secret),
        first_name=data["first_name"].strip(),
        last_name=data["last_name"].strip(),
        contact_number=contact_number,
        parish=parish or None,
        trn=None,
        shipping_id=generate_staff_shipping_id(),
        role="clerk",
        clerk_permissions=permissions,
        must_set_password=True,
        is_active=True,
    )

    db.session.add(user)
    db.session.commit()

    try:
        _send_clerk_invite(user)
    except (RuntimeError, EmailServiceError) as exc:
        current_app.logger.error("Clerk invite email failed for %s: %s", email, exc)
        return _error("Clerk created but invite email could not be sent", 503)

    return jsonify({"user": _clerk_dict(user)}), 201


@admin_bp.route("/admin/clerks/<user_id>", methods=["PATCH"])
@admin_required()
def update_clerk(user_id: str):
    try:
        uid = uuid.UUID(user_id)
    except ValueError:
        return _error("Invalid user ID")

    user = User.query.get(uid)
    if not user or user.role != "clerk":
        return _error("Clerk not found", 404)

    data = request.get_json(silent=True) or {}
    bump_tokens = False

    if "permissions" in data:
        permissions = normalize_clerk_permissions(data.get("permissions"))
        if permissions != user.clerk_permissions:
            user.clerk_permissions = permissions
            bump_tokens = True

    if "first_name" in data:
        user.first_name = (data["first_name"] or "").strip()
    if "last_name" in data:
        user.last_name = (data["last_name"] or "").strip()
    if "contact_number" in data:
        if data["contact_number"]:
            try:
                user.contact_number = normalize_phone(data["contact_number"])
            except ValueError as exc:
                return _error(str(exc))
        else:
            user.contact_number = ""
    if "parish" in data:
        parish = (data.get("parish") or "").strip()
        if parish and parish not in JAMAICA_PARISHES:
            return _error("Invalid parish")
        user.parish = parish or None

    if "is_active" in data:
        is_active = bool(data.get("is_active"))
        if is_active != user.is_active:
            user.is_active = is_active
            if not is_active:
                bump_tokens = True

    if bump_tokens:
        bump_token_version(user, commit=False)

    db.session.commit()
    return jsonify({"user": _clerk_dict(user)})


@admin_bp.route("/admin/clerks/<user_id>/resend-invite", methods=["POST"])
@admin_required()
def resend_clerk_invite(user_id: str):
    admin = get_user_from_jwt()
    if not admin:
        return _error("Admin access required", 403)

    try:
        assert_clerk_invite_resend_allowed(str(admin.id))
    except RateLimitExceeded as exc:
        return _error(str(exc), 429)

    try:
        uid = uuid.UUID(user_id)
    except ValueError:
        return _error("Invalid user ID")

    user = User.query.get(uid)
    if not user or user.role != "clerk" or not user.is_active:
        return _error("Clerk not found", 404)

    try:
        _send_clerk_invite(user)
    except (RuntimeError, EmailServiceError) as exc:
        current_app.logger.error("Clerk invite resend failed for %s: %s", user.email, exc)
        return _error("Invite email could not be sent", 503)

    return jsonify({"message": "Invite email sent"})


@admin_bp.route("/admin/clerks/<user_id>/reactivate", methods=["POST"])
@admin_required()
def reactivate_clerk(user_id: str):
    try:
        uid = uuid.UUID(user_id)
    except ValueError:
        return _error("Invalid user ID")

    user = User.query.get(uid)
    if not user or user.role != "clerk":
        return _error("Clerk not found", 404)

    user.is_active = True
    db.session.commit()
    return jsonify({"user": _clerk_dict(user)})


@admin_bp.route("/admin/clerks/<user_id>", methods=["DELETE"])
@admin_required()
def deactivate_clerk(user_id: str):
    try:
        uid = uuid.UUID(user_id)
    except ValueError:
        return _error("Invalid user ID")

    user = User.query.get(uid)
    if not user:
        return _error("User not found", 404)
    if user.role != "clerk":
        return _error("User is not a clerk", 400)

    user.is_active = False
    bump_token_version(user, commit=False)
    db.session.commit()
    return jsonify({"user": _clerk_dict(user)})


@admin_bp.route("/admin/announcements", methods=["GET"])
@admin_required()
def list_announcements():
    from app.services.announcement_service import latest_broadcast_job, list_admin_announcements

    rows = list_admin_announcements()
    return jsonify(
        {
            "announcements": [
                a.to_dict(job=latest_broadcast_job(a)) for a in rows
            ]
        }
    )


@admin_bp.route("/admin/announcements", methods=["POST"])
@admin_required()
def create_announcement_route():
    from app.services.announcement_service import create_announcement

    actor = get_user_from_jwt()
    data = request.get_json(silent=True) or {}
    try:
        announcement = create_announcement(actor, data)
    except ValueError as exc:
        return _error(str(exc))

    from app.services.announcement_service import latest_broadcast_job

    return jsonify({"announcement": announcement.to_dict(job=latest_broadcast_job(announcement))}), 201


@admin_bp.route("/admin/announcements/<announcement_id>", methods=["PATCH"])
@admin_required()
def update_announcement_route(announcement_id: str):
    from app.services.announcement_service import get_announcement, latest_broadcast_job, update_announcement

    try:
        aid = uuid.UUID(announcement_id)
    except ValueError:
        return _error("Invalid announcement ID")

    announcement = get_announcement(aid)
    if not announcement:
        return _error("Announcement not found", 404)

    actor = get_user_from_jwt()
    data = request.get_json(silent=True) or {}
    try:
        announcement = update_announcement(announcement, actor, data)
    except ValueError as exc:
        return _error(str(exc))

    return jsonify({"announcement": announcement.to_dict(job=latest_broadcast_job(announcement))})


@admin_bp.route("/admin/announcements/<announcement_id>", methods=["DELETE"])
@admin_required()
def delete_announcement_route(announcement_id: str):
    from app.services.announcement_service import delete_announcement, get_announcement

    try:
        aid = uuid.UUID(announcement_id)
    except ValueError:
        return _error("Invalid announcement ID")

    announcement = get_announcement(aid)
    if not announcement:
        return _error("Announcement not found", 404)

    delete_announcement(announcement, get_user_from_jwt())
    return jsonify({"message": "Deleted"})


@admin_bp.route("/admin/announcements/preview-recipients", methods=["POST"])
@admin_required()
def preview_announcement_recipients_route():
    from app.services.announcement_service import preview_target_recipients

    data = request.get_json(silent=True) or {}
    criteria = data.get("target_criteria") or data
    try:
        preview = preview_target_recipients(criteria)
    except ValueError as exc:
        return _error(str(exc))

    return jsonify({"preview": preview})


@admin_bp.route("/admin/announcements/<announcement_id>/broadcast", methods=["POST"])
@admin_required()
def broadcast_announcement_route(announcement_id: str):
    from app.services.announcement_service import broadcast_announcement, get_announcement

    try:
        aid = uuid.UUID(announcement_id)
    except ValueError:
        return _error("Invalid announcement ID")

    announcement = get_announcement(aid)
    if not announcement:
        return _error("Announcement not found", 404)

    data = request.get_json(silent=True) or {}
    channels = data.get("channels") or ["in_app"]
    also_show_banner = bool(data.get("also_show_banner"))

    try:
        job = broadcast_announcement(
            announcement,
            get_user_from_jwt(),
            channels=channels,
            also_show_banner=also_show_banner,
        )
    except ValueError as exc:
        return _error(str(exc))

    from app.services.announcement_service import latest_broadcast_job

    return jsonify(
        {
            "announcement": announcement.to_dict(job=job),
            "broadcast_job": job.to_dict(),
        }
    )


@admin_bp.route("/admin/settings/customer-email-notifications", methods=["GET"])
@admin_required()
def get_customer_email_notifications_setting():
    return jsonify(get_customer_email_notification_settings())


@admin_bp.route("/admin/settings/customer-email-notifications", methods=["PATCH"])
@admin_required()
def update_customer_email_notifications_setting():
    data = request.get_json(silent=True) or {}
    if "enabled" not in data:
        return _error("enabled is required")

    enabled = data.get("enabled")
    if not isinstance(enabled, bool):
        return _error("enabled must be a boolean")

    admin = get_user_from_jwt()
    settings = set_customer_email_notifications_enabled(enabled, updated_by=admin)
    return jsonify(settings)


def _parse_invoice_day(value: str | None, *, end: bool = False) -> datetime | None:
    """Jamaica calendar day as a naive UTC instant for recorded_at filters.

    ``end=True`` is exclusive: midnight Jamaica on the day after ``value``.
    """
    raw = (value or "").strip()
    if not raw:
        return None
    try:
        day = datetime.strptime(raw, "%Y-%m-%d").date()
    except ValueError as exc:
        raise ValueError("Dates must use YYYY-MM-DD") from exc
    if end:
        day = day + timedelta(days=1)
    return jamaica_date_start_utc(day)


@admin_bp.route("/admin/invoices", methods=["GET"])
@admin_required()
def list_invoices():
    method = (request.args.get("method") or "").strip().lower() or None
    if method and method not in PAYMENT_METHODS:
        return _error("Invalid payment method")

    try:
        date_from = _parse_invoice_day(request.args.get("from"))
        date_to = _parse_invoice_day(request.args.get("to"), end=True)
    except ValueError as exc:
        return _error(str(exc))

    try:
        limit = int(request.args.get("limit") or 25)
        offset = int(request.args.get("offset") or 0)
    except ValueError:
        return _error("limit and offset must be integers")

    if limit < 1 or limit > 100:
        return _error("limit must be between 1 and 100")
    if offset < 0:
        return _error("offset must be zero or greater")

    payload = list_admin_invoices(
        date_from=date_from,
        date_to=date_to,
        method=method,
        query=request.args.get("q"),
        limit=limit,
        offset=offset,
    )
    return jsonify(payload)


@admin_bp.route("/admin/logistics-jobs", methods=["GET"])
@admin_required()
def list_admin_logistics_jobs():
    status = (request.args.get("status") or "active").strip().lower()
    if status == "pending":
        jobs = list_pending_logistics_jobs()
    elif status == "active":
        jobs = list_open_logistics_jobs()
    elif status == "all":
        jobs = list_all_logistics_jobs()
    elif status == "history":
        jobs = list_logistics_job_history()
    elif status in ("rejected", "cancelled", "completed"):
        jobs = list_logistics_jobs_by_status(status)
    else:
        jobs = list_logistics_jobs_by_status(status)
    return jsonify({"logistics_jobs": [job.to_dict() for job in jobs]})


@admin_bp.route("/admin/logistics-jobs/<job_id>/assign-clerk", methods=["POST"])
@admin_required()
def assign_admin_logistics_clerk(job_id: str):
    job = get_logistics_job(job_id)
    if not job:
        return _error("Local delivery request not found", 404)

    data = request.get_json(silent=True) or {}
    clerk_id = data.get("clerk_id")
    if not clerk_id:
        return _error("clerk_id is required")

    admin = get_user_from_jwt()
    try:
        job = assign_logistics_clerk(job, admin, clerk_id=clerk_id)
    except ValueError as exc:
        return _error(str(exc))

    return jsonify({"logistics_job": job.to_dict()})


@admin_bp.route("/admin/logistics-jobs/<job_id>/reject", methods=["POST"])
@admin_required()
def reject_admin_logistics_job(job_id: str):
    job = get_logistics_job(job_id)
    if not job:
        return _error("Local delivery request not found", 404)

    data = request.get_json(silent=True) or {}
    admin = get_user_from_jwt()
    try:
        job = reject_logistics_job(job, admin, reason=data.get("reason"))
    except ValueError as exc:
        return _error(str(exc))

    return jsonify({"logistics_job": job.to_dict()})
