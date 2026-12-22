import uuid
from datetime import datetime

from app.extensions import db


OUTBOX_STATUSES = ("pending", "processing", "sent", "failed", "skipped")


class EmailOutbox(db.Model):
    """Durable queue for customer emails that must survive worker restarts."""

    __tablename__ = "email_outbox"

    id = db.Column(db.UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    kind = db.Column(db.String(40), nullable=False, default="package_status")
    status = db.Column(db.String(20), nullable=False, default="pending", index=True)
    payload = db.Column(db.JSON, nullable=False)
    attempts = db.Column(db.Integer, nullable=False, default=0)
    max_attempts = db.Column(db.Integer, nullable=False, default=8)
    last_error = db.Column(db.String(500))
    available_at = db.Column(db.DateTime, nullable=False, default=datetime.utcnow, index=True)
    claimed_at = db.Column(db.DateTime)
    claimed_by = db.Column(db.String(120))
    sent_at = db.Column(db.DateTime)
    created_at = db.Column(db.DateTime, default=datetime.utcnow, nullable=False, index=True)
    updated_at = db.Column(
        db.DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False
    )

    def to_dict(self) -> dict:
        return {
            "id": str(self.id),
            "kind": self.kind,
            "status": self.status,
            "payload": self.payload or {},
            "attempts": self.attempts,
            "max_attempts": self.max_attempts,
            "last_error": self.last_error,
            "available_at": self.available_at.isoformat() if self.available_at else None,
            "claimed_at": self.claimed_at.isoformat() if self.claimed_at else None,
            "sent_at": self.sent_at.isoformat() if self.sent_at else None,
            "created_at": self.created_at.isoformat() if self.created_at else None,
        }
