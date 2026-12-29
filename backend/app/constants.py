from decimal import Decimal

JAMAICA_PARISHES = [
    "Kingston",
    "St. Andrew",
    "St. Thomas",
    "Portland",
    "St. Mary",
    "St. Ann",
    "Trelawny",
    "St. James",
    "Hanover",
    "Westmoreland",
    "St. Elizabeth",
    "Manchester",
    "Clarendon",
    "St. Catherine",
]

UNIDENTIFIED_HOLDER_EMAIL = "unidentified@package-boss.internal"
UNIDENTIFIED_HOLDER_SHIPPING_ID = "BOSS-00000"

# Maximum weight clerks may enter at receive (above MAX_AUTO_RATE_LBS = custom quote).
MAX_RECEIVE_LBS = 750

# Clerk workflow — linear: received → in_transit → customs → ready_for_pickup → delivered
WORKFLOW_STATUSES = [
    "received",
    "in_transit",
    "customs",
    "ready_for_pickup",
    "delivered",
]

WORKFLOW_TRANSITIONS = {
    ("unidentified", "received"),
    ("received", "in_transit"),
    ("in_transit", "customs"),
    ("ready_for_pickup", "delivered"),
}

PACKAGE_STATUSES = [
    "unidentified",
    "awaiting_receipt",
    *WORKFLOW_STATUSES,
]

UPDATABLE_STATUSES = list(WORKFLOW_STATUSES)

# Label fields may be corrected while the package is still at or leaving the FL warehouse.
LABEL_EDITABLE_STATUSES = frozenset({"received", "unidentified", "in_transit"})

STATUS_LABELS = {
    "unidentified": "Unidentified — Awaiting Owner",
    "awaiting_receipt": "Awaiting Receipt",
    "received": "Received",
    "in_transit": "In Transit",
    "customs": "Customs",
    "ready_for_pickup": "Ready for Pickup",
    "delivered": "Delivered",
}

# Customer-facing bill amounts only after release from customs
CUSTOMER_BILL_VISIBLE_STATUSES = ("ready_for_pickup", "delivered")
PAYMENT_ELIGIBLE_STATUS = "ready_for_pickup"

ALLOWED_IMAGE_TYPES = {"image/jpeg", "image/png", "image/webp"}
ALLOWED_INVOICE_TYPES = {
    "image/jpeg",
    "image/png",
    "image/webp",
    "application/pdf",
}
MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024
MAX_INVOICE_SIZE_BYTES = 10 * 1024 * 1024

PRE_ALERT_STATUSES = ["pending", "matched", "received", "cancelled"]

PRE_ALERT_STATUS_LABELS = {
    "pending": "Awaiting Receipt",
    "matched": "Matched",
    "received": "Received",
    "cancelled": "Cancelled",
}

USER_ROLES = ["customer", "clerk", "admin"]

ROLE_LABELS = {
    "customer": "Customer",
    "clerk": "Clerk",
    "admin": "Admin",
}

WAREHOUSE_ROLES = ("clerk", "admin")
ADMIN_ROLES = ("admin",)

SHIPPERS = [
    {"code": "usps", "label": "USPS"},
    {"code": "ups", "label": "UPS"},
    {"code": "fedex", "label": "FedEx"},
    {"code": "dhl", "label": "DHL"},
    {"code": "amazon", "label": "Amazon"},
    {"code": "gofo_express", "label": "GoFo Express"},
    {"code": "lasership", "label": "Lasership"},
    {"code": "uniuni", "label": "UniUni"},
    {"code": "swift", "label": "Swift"},
    {"code": "veho", "label": "Veho"},
    {"code": "yanwen", "label": "Yanwen"},
    {"code": "other", "label": "Other"},
]

SHIPPER_CODES = {s["code"] for s in SHIPPERS}
SHIPPER_LABELS = {s["code"]: s["label"] for s in SHIPPERS}

# Kingston & Portmore delivery area
DELIVERY_PARISHES = ["Kingston", "St. Andrew", "St. Catherine"]
MAX_DELIVERY_ADDRESSES = 4
DELIVERY_FEE_KINGSTON_JMD = Decimal("800.00")
DELIVERY_FEE_PORTMORE_JMD = Decimal("1000.00")
MULTI_PACKAGE_HANDLING_FEE_JMD = Decimal("300.00")
# Default / legacy alias (Kingston & St. Andrew rate)
DELIVERY_FEE_JMD = DELIVERY_FEE_KINGSTON_JMD

DELIVERY_REQUEST_STATUSES = ["pending", "in_progress", "completed", "cancelled"]
DELIVERY_REQUEST_STATUS_LABELS = {
    "pending": "Pending",
    "in_progress": "In progress",
    "completed": "Delivered",
    "cancelled": "Cancelled",
}
DELIVERY_REQUEST_OPEN_STATUSES = ("pending", "in_progress")

# Islandwide local delivery (standalone logistics service)
LOGISTICS_JOB_STATUSES = ["pending", "picked_up", "in_transit", "completed", "cancelled", "rejected"]
LOGISTICS_JOB_STATUS_LABELS = {
    "pending": "Searching for driver",
    "picked_up": "Picked up",
    "in_transit": "In transit",
    "completed": "Delivered",
    "cancelled": "Cancelled",
    "rejected": "Rejected",
}
LOGISTICS_JOB_OPEN_STATUSES = ("pending", "picked_up", "in_transit")
LOGISTICS_JOB_TRACKING_STEPS = [
    {"key": "pending", "label": "Searching for driver"},
    {"key": "picked_up", "label": "Picked up"},
    {"key": "in_transit", "label": "In transit"},
    {"key": "completed", "label": "Delivered"},
]
LOGISTICS_IN_HOUSE_PARISHES = DELIVERY_PARISHES
LOGISTICS_IN_HOUSE_FEE_JMD = Decimal("800.00")
LOGISTICS_ISLAND_FEE_JMD = Decimal("1500.00")

LOGISTICS_ITEM_CATEGORIES = ["food", "clothing", "electronics", "documents", "medicine", "other"]
LOGISTICS_ITEM_CATEGORY_LABELS = {
    "food": "Food",
    "clothing": "Clothing",
    "electronics": "Electronics",
    "documents": "Documents",
    "medicine": "Medicine",
    "other": "Other",
}

LOGISTICS_VEHICLE_TYPES = ["bike", "car", "truck"]
LOGISTICS_VEHICLE_TYPE_LABELS = {
    "bike": "Bike rider",
    "car": "Car",
    "truck": "Truck",
}
LOGISTICS_VEHICLE_TYPE_WEIGHT_LABELS = {
    "bike": "1–10 lbs",
    "car": "10+ lbs",
    "truck": "Heavy / bulk",
}

LOGISTICS_DELIVERY_SPEEDS = ["immediate", "next_day"]
LOGISTICS_DELIVERY_SPEED_LABELS = {
    "immediate": "Immediate",
    "next_day": "Next day",
}
LOGISTICS_DELIVERY_SPEED_DESCRIPTIONS = {
    "immediate": "As soon as possible",
    "next_day": "Delivered the following business day",
}

LOGISTICS_PAYMENT_METHODS = ["cash", "online"]
LOGISTICS_PAYMENT_METHOD_LABELS = {
    "cash": "Cash",
    "online": "Online payment",
}
LOGISTICS_ENABLED_PAYMENT_METHODS = ("cash",)

FULFILLMENT_TYPES = ["delivery", "pickup"]
FULFILLMENT_TYPE_LABELS = {
    "delivery": "Home delivery",
    "pickup": "Pickup",
}
PICKUP_LOCATION_LABEL = "Tropical Plaza parking lot, Half Way Tree"
PICKUP_HOURS_SUMMARY = "Wednesdays, Thursdays, and Saturdays"

MAX_AUTHORIZED_PICKUPS = 5

PICKUP_RELATIONSHIPS = ["spouse", "family", "friend", "colleague", "other"]

PICKUP_RELATIONSHIP_LABELS = {
    "spouse": "Spouse",
    "family": "Family member",
    "friend": "Friend",
    "colleague": "Colleague",
    "other": "Other",
}

PICKUP_ID_TYPES = ["drivers_license", "passport", "national_id", "voter_id"]

PICKUP_ID_TYPE_LABELS = {
    "drivers_license": "Driver's licence",
    "passport": "Passport",
    "national_id": "National ID",
    "voter_id": "Voter ID",
}

INVOICE_UPLOAD_EXCLUDED_STATUSES = frozenset({"received", "ready_for_pickup", "delivered"})

INVOICE_STATUSES = ["not_required", "pending", "requested", "received"]
INVOICE_STATUS_LABELS = {
    "not_required": "Not Required",
    "pending": "Awaiting Invoice",
    "requested": "Invoice Requested",
    "received": "Invoice Received",
}

BILLING_CURRENCY = "JMD"
BILLING_CURRENCY_SYMBOL = "J$"

BILLING_STATUSES = ["pending", "ready", "paid"]
BILLING_STATUS_LABELS = {
    "pending": "Bill Pending",
    "ready": "Amount Due",
    "paid": "Paid",
}

PAYMENT_METHODS = ["cash", "card", "bank_transfer"]
PAYMENT_METHOD_LABELS = {
    "cash": "Cash",
    "card": "Card",
    "bank_transfer": "Bank Transfer",
}

BANK_TRANSFER_PROOF_STATUSES = ["pending", "in_progress", "confirmed", "rejected"]
BANK_TRANSFER_PROOF_STATUS_LABELS = {
    "pending": "Pending review",
    "in_progress": "In progress",
    "confirmed": "Confirmed",
    "rejected": "Rejected",
}
BANK_TRANSFER_PROOF_OPEN_STATUSES = ("pending", "in_progress")

SENDER_BANKS = [
    "ncb",
    "scotiabank",
    "jmmb",
    "sagicor",
    "cibc",
    "jn_bank",
    "vm_building_society",
    "other",
]
SENDER_BANK_LABELS = {
    "ncb": "NCB",
    "scotiabank": "Scotiabank",
    "jmmb": "JMMB",
    "sagicor": "Sagicor Bank",
    "cibc": "CIBC FirstCaribbean",
    "jn_bank": "JN Bank",
    "vm_building_society": "Victoria Mutual",
    "other": "Other",
}

INVOICE_REQUEST_CHANNELS = ["email", "whatsapp", "both"]

# Clerk granular permissions (admin assigns; defaults on create)
CLERK_PERMISSIONS = [
    "receive",
    "activity",
    "pre_alerts",
    "directory",
    "status_transit",
    "status_customs",
    "status_pickup",
    "billing",
    "invoice_request",
]

CLERK_PERMISSION_LABELS = {
    "receive": "Receive packages",
    "activity": "Activity log",
    "pre_alerts": "View pre-alerts",
    "directory": "Customer directory",
    "status_transit": "Status: received → in transit + departures (Fort Lauderdale)",
    "status_customs": "Status: customs updates",
    "status_pickup": "Status: ready for pickup / delivered",
    "billing": "Billing & payments",
    "invoice_request": "Request customer invoices",
}

DEFAULT_CLERK_PERMISSIONS = ["receive", "activity", "pre_alerts"]

RECEIVE_BATCH_STATUSES = ["open", "closed"]
RECEIVE_BATCH_STATUS_LABELS = {
    "open": "Open",
    "closed": "Closed",
}

SHIPMENT_STATUSES = ["open", "departed"]
SHIPMENT_STATUS_LABELS = {
    "open": "Open",
    "departed": "Departed",
}

# Allowed status transitions per permission (admin bypasses)
STATUS_TRANSITIONS_BY_PERMISSION = {
    "status_transit": {("received", "in_transit")},
    "status_customs": {("in_transit", "customs")},
    "status_pickup": {("ready_for_pickup", "delivered")},
    "billing": {("ready_for_pickup", "delivered")},
}

INVITE_TOKEN_TTL_SECONDS = 86400  # 24 hours
