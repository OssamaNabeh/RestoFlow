"""Pydantic v2 schemas for Egyptian Payments, Hardened InstaPay OCR, Notifications & Practical AI Suite."""

from __future__ import annotations

import uuid
from datetime import datetime
from decimal import Decimal
from typing import Any, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field


# ============================================================================
# 1. Egyptian Payment Gateways & Encrypted Model A Settings
# ============================================================================


class PaymentProviderOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    code: str
    name_ar: str
    name_en: str
    supported_methods: list[str]
    supports_webhooks: bool
    supports_refunds: bool
    is_active: bool


class TenantPaymentSettingUpsert(BaseModel):
    provider_code: Optional[Literal["paymob", "fawrypay", "kashier", "instapay", "cash"]] = None
    gateway_id: Optional[str] = None
    branch_id: Optional[uuid.UUID] = None
    settlement_model: Literal["model_a_byo", "model_c_submerchant"] = "model_a_byo"
    mode: Literal["test", "live"] = "test"
    credentials: dict[str, str] = Field(
        default_factory=dict,
        description="Merchant API Key, Secret Key, Integration IDs (encrypted at rest, never returned in raw form!)",
    )
    api_key: Optional[str] = None
    hmac_secret: Optional[str] = None
    webhook_hmac_secret: Optional[str] = None
    instapay_ipa_address: Optional[str] = Field(default=None, max_length=120)
    platform_submerchant_id: Optional[str] = None
    is_active: bool = True


class TenantPaymentSettingMaskedOut(BaseModel):
    """Masked response: NEVER exposes raw merchant API keys or HMAC secrets!"""

    id: uuid.UUID
    tenant_id: uuid.UUID
    branch_id: Optional[uuid.UUID] = None
    provider_id: uuid.UUID
    provider_code: str
    settlement_model: str
    mode: str
    credentials_masked: dict[str, str]
    has_webhook_hmac: bool
    encryption_key_version: str
    instapay_ipa_address: Optional[str] = None
    platform_submerchant_id: Optional[str] = None
    is_active: bool
    updated_at: datetime


class PaymentIntentCreate(BaseModel):
    branch_id: uuid.UUID
    order_id: uuid.UUID
    order_split_id: Optional[uuid.UUID] = None
    provider_code: Literal["cash", "paymob", "fawrypay", "kashier", "instapay"] = "cash"
    method: Literal[
        "cash",
        "cod",
        "card_3ds",
        "meeza_card",
        "mobile_wallet",
        "fawry_ref_code",
        "instapay",
        "apple_pay",
        "google_pay",
    ] = "cash"
    amount_minor: int = Field(..., gt=0)
    idempotency_key: str = Field(..., min_length=4, max_length=128)
    customer_phone: Optional[str] = None
    customer_email: Optional[str] = None
    return_url: Optional[str] = None


class PaymentOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    tenant_id: uuid.UUID
    branch_id: uuid.UUID
    order_id: uuid.UUID
    order_split_id: Optional[uuid.UUID] = None
    provider_id: Optional[uuid.UUID] = None
    method: str
    amount_minor: int
    gateway_fee_minor: int
    currency: str
    status: str
    provider_ref: Optional[str] = None
    fawry_reference_code: Optional[str] = None
    idempotency_key: str
    reconciliation_status: str
    expires_at: Optional[datetime] = None
    paid_at: Optional[datetime] = None
    checkout_url: Optional[str] = None
    instapay_ipa_address: Optional[str] = None
    metadata: dict[str, Any] = Field(default_factory=dict)
    created_at: datetime


class WebhookProcessResult(BaseModel):
    event_id: uuid.UUID
    event_idempotency_key: str
    signature_valid: bool
    processing_status: str
    payment_id: Optional[uuid.UUID] = None
    payment_status: Optional[str] = None


class RefundCreateRequest(BaseModel):
    payment_id: uuid.UUID
    amount_minor: Optional[int] = Field(
        default=None, gt=0, description="Omit for full refund, or specify minor piasters for partial refund"
    )
    reason: str = Field(..., min_length=2, max_length=255)
    idempotency_key: str = Field(..., min_length=4, max_length=128)


class RefundOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    tenant_id: uuid.UUID
    branch_id: uuid.UUID
    payment_id: uuid.UUID
    order_id: uuid.UUID
    amount_minor: int
    currency: str
    reason: str
    status: str
    provider_refund_ref: Optional[str] = None
    idempotency_key: str
    processed_at: Optional[datetime] = None
    created_at: datetime


class ReconciliationResultOut(BaseModel):
    scanned_count: int
    expired_count: int
    captured_count: int
    matched_count: int


# ============================================================================
# 2. Hardened InstaPay OCR & Anti-Fraud Reference Deduplication
# ============================================================================


class InstaPayVerifyRequest(BaseModel):
    payment_id: Optional[uuid.UUID] = None
    branch_id: Optional[uuid.UUID] = None
    order_id: Optional[uuid.UUID] = None
    order_number: Optional[str] = None
    expected_amount_minor: int = Field(..., gt=0)
    receipt_image_url: str = Field(default="https://cdn.restoflow.eg/receipts/instapay_sample.jpg")
    receipt_text_or_ocr_hint: Optional[str] = Field(
        default=None,
        description="Raw OCR text from receipt screenshot or manual entry containing reference number & EGP amount",
    )
    reference_number: Optional[str] = Field(default=None)
    extracted_amount_minor: Optional[int] = Field(default=None, ge=0)
    ocr_extracted_amount_minor: Optional[int] = Field(default=None, ge=0)
    sender_ipa: Optional[str] = None
    receiver_ipa: Optional[str] = None
    image_base64_or_bytes_hint: Optional[str] = None


class InstaPayReviewDecisionRequest(BaseModel):
    decision: Literal["approve", "approved", "reject", "rejected_mismatch"]
    rejection_reason: Optional[str] = None


class InstaPayVerificationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    tenant_id: uuid.UUID
    branch_id: uuid.UUID
    payment_id: uuid.UUID
    reference_number: str
    sender_ipa_masked: Optional[str] = None
    receiver_ipa_extracted: Optional[str] = None
    expected_amount_minor: int
    ocr_extracted_amount_minor: Optional[int] = None
    amount_matches: bool = False
    unique_reference_verified: bool = True
    ocr_confidence: Optional[Decimal] = None
    receipt_image_url: str
    receipt_image_sha256: Optional[str] = None
    status: str
    verified_by: Optional[uuid.UUID] = None
    verified_at: Optional[datetime] = None
    rejection_reason: Optional[str] = None
    created_at: datetime


# ============================================================================
# 3. Multi-Channel Notifications (WhatsApp Business, SMS OTP, PWA Push)
# ============================================================================


class WhatsAppNotifyRequest(BaseModel):
    branch_id: Optional[uuid.UUID] = None
    order_id: Optional[uuid.UUID] = None
    customer_id: Optional[uuid.UUID] = None
    recipient_phone: str = Field(..., min_length=8, max_length=30)
    template_code: Literal[
        "order_confirmed_ar",
        "order_in_oven_ar",
        "driver_en_route_ar",
        "digital_receipt_ar",
        "winback_promo_ar",
    ] = "order_confirmed_ar"
    variables: dict[str, Any] = Field(default_factory=dict)


class SmsOtpSendRequest(BaseModel):
    phone: str = Field(..., min_length=8, max_length=30)
    purpose: str = "checkout_verify"


class SmsOtpVerifyRequest(BaseModel):
    phone: str = Field(..., min_length=8, max_length=30)
    otp_code: str = Field(..., min_length=4, max_length=8)


class PwaPushNotifyRequest(BaseModel):
    recipient_token_or_user: str
    title_ar: str
    body_ar: str
    order_id: Optional[uuid.UUID] = None


class NotificationLogOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    tenant_id: uuid.UUID
    order_id: Optional[uuid.UUID] = None
    channel: str
    template_code: str
    recipient: str
    payload: dict[str, Any]
    cost_minor: int
    provider_message_id: Optional[str] = None
    status: str
    sent_at: Optional[datetime] = None
    created_at: datetime


# ============================================================================
# 4. Practical AI Suite Schemas
# ============================================================================


class AIMenuOnboardingRequest(BaseModel):
    raw_menu_text: Optional[str] = Field(
        default=None,
        description="OCR text or pasted Egyptian restaurant paper menu lines",
    )
    raw_text: Optional[str] = None
    input_media_url: Optional[str] = None
    commit_to_catalog: bool = False


class AIMenuOnboardingResponse(BaseModel):
    job_id: uuid.UUID
    categories: list[dict[str, Any]]
    total_products_extracted: int
    committed_to_catalog: bool = False
    committed_product_ids: list[str] = Field(default_factory=list)
    tokens_used: int


class AIInvoiceOcrRequest(BaseModel):
    branch_id: Optional[uuid.UUID] = None
    raw_invoice_text: str = Field(..., min_length=5)
    supplier_id: Optional[uuid.UUID] = None
    input_media_url: Optional[str] = None
    create_draft_po: bool = False


class AIInvoiceOcrResponse(BaseModel):
    job_id: uuid.UUID
    invoice_number_extracted: Optional[str] = None
    lines: list[dict[str, Any]]
    subtotal_minor: int
    draft_purchase_order_id: Optional[uuid.UUID] = None
    price_spike_warnings: list[str] = Field(default_factory=list)


class AIWhatsAppOrderRequest(BaseModel):
    branch_id: Optional[uuid.UUID] = None
    message_text: Optional[str] = Field(
        default=None,
        description="Colloquial Egyptian text or ASR transcript e.g. عايز 2 شاورما فراخ سوري واحد سبايسي...",
    )
    message: Optional[str] = None
    is_voice_note: bool = False
    customer_phone: Optional[str] = None


class AIWhatsAppOrderResponse(BaseModel):
    job_id: uuid.UUID
    detected_dialect: str = "ar-EG"
    cart_items: list[dict[str, Any]]
    items: list[dict[str, Any]] = Field(default_factory=list)
    unmatched_phrases: list[str] = Field(default_factory=list)
    clarification_needed_ar: Optional[str] = None
    extracted_address: Optional[dict[str, Any]] = None
    delivery_address: Optional[str] = None
    subtotal_minor: int
    delivery_fee_minor: int
    estimated_total_minor: int
    total_minor: int = 0
    reply_message_ar: str
    checkout_link: str
    checkout_url: str = ""


class AIUpsellRequest(BaseModel):
    branch_id: Optional[uuid.UUID] = None
    cart_product_ids: list[uuid.UUID] = Field(default_factory=list)
    cart_item_names: list[str] = Field(default_factory=list)


class AIUpsellResponse(BaseModel):
    recommendations: list[dict[str, Any]]


class MenuEngineeringItemOut(BaseModel):
    product_id: str
    name_ar: str
    name_en: str
    units_sold: Decimal
    unit_price_minor: int
    unit_cost_minor: int
    unit_margin_minor: int
    total_profit_minor: int
    quadrant: Literal["Stars", "Plowhorses", "Puzzles", "Dogs"]
    quadrant_label_ar: str
    recommendation_ar: str


class MenuEngineeringMatrixOut(BaseModel):
    popularity_benchmark_units: Decimal
    margin_benchmark_minor: int
    items: list[MenuEngineeringItemOut]
    summary_counts: dict[str, int]


class RushHourForecastOut(BaseModel):
    branch_id: Optional[uuid.UUID] = None
    forecast_date: str
    hourly_buckets: list[dict[str, Any]]
    prep_recommendations_ar: list[str]


class FraudAnomalyAlertOut(BaseModel):
    severity: Literal["low", "medium", "high", "critical"]
    category: str
    title_ar: str
    details_ar: str
    metric_value: Any


class AIBiAskRequest(BaseModel):
    question: str = Field(..., min_length=3, max_length=500)
    branch_id: Optional[uuid.UUID] = None


class AIBiAskResponse(BaseModel):
    job_id: Optional[uuid.UUID] = None
    question: str
    whitelisted_function_called: str
    function_called: str = ""
    raw_sql_generated: bool = False
    pii_masked: bool = True
    cached: bool = False
    answer_ar: str
    data: dict[str, Any]
    tokens_used: int
    remaining_monthly_tokens: int
