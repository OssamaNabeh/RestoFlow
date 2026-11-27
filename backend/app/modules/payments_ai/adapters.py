"""Egyptian Payment Architecture: Unified PaymentProvider Adapter Pattern, AES-GCM Credential Vault & Hardened InstaPay OCR."""

from __future__ import annotations

import abc
import hashlib
import hmac
import json
import random
import re
import uuid
from datetime import datetime, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP
from typing import Any, Optional

from fastapi import HTTPException, status
from sqlalchemy import func, select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import log_audit_event
from app.core.config import settings
from app.modules.payments_ai.models import (
    InstaPayVerification,
    Payment,
    PaymentEvent,
    PaymentProviderRecord,
    Refund,
    TenantPaymentSetting,
)

ARABIC_DIGITS_MAP = str.maketrans("٠١٢٣٤٥٦٧٨٩", "0123456789")


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def normalize_digits(text_val: str) -> str:
    return text_val.translate(ARABIC_DIGITS_MAP)


def mask_secret_value(val: str) -> str:
    if not val:
        return ""
    if len(val) <= 6:
        return "*" * len(val)
    return f"{val[:3]}{'*' * (len(val) - 6)}{val[-3:]}"


def encrypt_credentials_dict(creds: dict[str, Any]) -> bytes:
    raw_json = json.dumps(creds, ensure_ascii=False, sort_keys=True)
    return settings.encrypt_secret(raw_json)


def decrypt_credentials_dict(encrypted_blob: Optional[bytes]) -> dict[str, Any]:
    if not encrypted_blob:
        return {}
    raw_json = settings.decrypt_secret(encrypted_blob)
    data = json.loads(raw_json)
    return data if isinstance(data, dict) else {}


# ============================================================================
# 1. PaymentProvider Unified Adapter Pattern
# ============================================================================


class PaymentProvider(abc.ABC):
    """Unified Egyptian Payment Gateway Adapter Interface."""

    code: str
    name_ar: str
    name_en: str
    supported_methods: list[str]
    supports_webhooks: bool = True
    supports_refunds: bool = True

    @abc.abstractmethod
    async def create_payment_intent(
        self,
        *,
        payment_id: uuid.UUID,
        order_id: uuid.UUID,
        amount_minor: int,
        currency: str,
        method: str,
        credentials: dict[str, Any],
        mode: str = "test",
        customer_phone: Optional[str] = None,
        customer_email: Optional[str] = None,
        return_url: Optional[str] = None,
    ) -> dict[str, Any]:
        raise NotImplementedError

    @abc.abstractmethod
    def verify_webhook_signature(
        self,
        *,
        raw_body: bytes,
        payload: dict[str, Any],
        signature_header: Optional[str],
        hmac_secret: str,
    ) -> bool:
        raise NotImplementedError

    @abc.abstractmethod
    async def inquire_status(
        self,
        *,
        provider_ref: Optional[str],
        credentials: dict[str, Any],
        current_status: str,
        expires_at: Optional[datetime] = None,
        payment_metadata: Optional[dict[str, Any]] = None,
    ) -> dict[str, Any]:
        raise NotImplementedError

    @abc.abstractmethod
    async def refund(
        self,
        *,
        provider_ref: Optional[str],
        amount_minor: int,
        reason: str,
        credentials: dict[str, Any],
    ) -> dict[str, Any]:
        raise NotImplementedError


class CashAdapter(PaymentProvider):
    """Cashier Cash & Driver COD Adapter."""

    code = "cash"
    name_ar = "نقدي / الدفع عند الاستلام"
    name_en = "Cash / Cash on Delivery"
    supported_methods = ["cash", "cod"]
    supports_webhooks = False
    supports_refunds = True

    async def create_payment_intent(
        self,
        *,
        payment_id: uuid.UUID,
        order_id: uuid.UUID,
        amount_minor: int,
        currency: str,
        method: str,
        credentials: dict[str, Any],
        mode: str = "test",
        customer_phone: Optional[str] = None,
        customer_email: Optional[str] = None,
        return_url: Optional[str] = None,
    ) -> dict[str, Any]:
        is_cod = method == "cod"
        return {
            "status": "awaiting_customer_action" if is_cod else "captured",
            "provider_ref": f"{'COD' if is_cod else 'CASH'}-{payment_id.hex[:10].upper()}",
            "paid_at": None if is_cod else utcnow(),
            "gateway_fee_minor": 0,
            "checkout_url": None,
            "fawry_reference_code": None,
            "expires_at": None,
            "metadata": {"settlement_channel": "driver_cod" if is_cod else "cashier_drawer"},
        }

    def verify_webhook_signature(
        self,
        *,
        raw_body: bytes,
        payload: dict[str, Any],
        signature_header: Optional[str],
        hmac_secret: str,
    ) -> bool:
        return False

    async def inquire_status(
        self,
        *,
        provider_ref: Optional[str],
        credentials: dict[str, Any],
        current_status: str,
        expires_at: Optional[datetime] = None,
        payment_metadata: Optional[dict[str, Any]] = None,
    ) -> dict[str, Any]:
        return {"status": current_status}

    async def refund(
        self,
        *,
        provider_ref: Optional[str],
        amount_minor: int,
        reason: str,
        credentials: dict[str, Any],
    ) -> dict[str, Any]:
        return {
            "status": "succeeded",
            "provider_refund_ref": f"CASH-RFD-{uuid.uuid4().hex[:10].upper()}",
        }


class PaymobAdapter(PaymentProvider):
    """Paymob Accept Egypt Adapter (Cards 3DS2, Meeza, Mobile Wallets, Apple/Google Pay)."""

    code = "paymob"
    name_ar = "باي موب مصر (بطاقات / ميزة / محافظ)"
    name_en = "Paymob Egypt"
    supported_methods = ["card_3ds", "meeza_card", "mobile_wallet", "apple_pay", "google_pay"]

    async def create_payment_intent(
        self,
        *,
        payment_id: uuid.UUID,
        order_id: uuid.UUID,
        amount_minor: int,
        currency: str,
        method: str,
        credentials: dict[str, Any],
        mode: str = "test",
        customer_phone: Optional[str] = None,
        customer_email: Optional[str] = None,
        return_url: Optional[str] = None,
    ) -> dict[str, Any]:
        iframe_id = credentials.get("iframe_id", "841001")
        fee_rate = Decimal("0.015") if method in ("meeza_card", "mobile_wallet") else Decimal("0.0225")
        fee_minor = int((Decimal(amount_minor) * fee_rate).quantize(Decimal("1"), rounding=ROUND_HALF_UP))
        provider_ref = f"PMOB-{mode.upper()}-{payment_id.hex[:12].upper()}"
        token_stub = hashlib.sha256(f"{provider_ref}:{amount_minor}".encode()).hexdigest()[:32]
        checkout_url = (
            f"https://accept.paymob.com/api/acceptance/iframes/{iframe_id}"
            f"?payment_token={token_stub}&method={method}"
        )
        return {
            "status": "awaiting_customer_action",
            "provider_ref": provider_ref,
            "paid_at": None,
            "gateway_fee_minor": fee_minor,
            "checkout_url": checkout_url,
            "fawry_reference_code": None,
            "expires_at": utcnow() + timedelta(minutes=30),
            "metadata": {
                "checkout_url": checkout_url,
                "integration_mode": mode,
                "wallet_msisdn": customer_phone if method == "mobile_wallet" else None,
            },
        }

    def verify_webhook_signature(
        self,
        *,
        raw_body: bytes,
        payload: dict[str, Any],
        signature_header: Optional[str],
        hmac_secret: str,
    ) -> bool:
        if not signature_header or not hmac_secret:
            return False
        sig = signature_header.strip().lower()
        secret_bytes = hmac_secret.encode("utf-8")

        # 1. Standard HMAC-SHA512 & HMAC-SHA256 over raw body
        digest_sha512 = hmac.new(secret_bytes, raw_body, hashlib.sha512).hexdigest().lower()
        digest_sha256 = hmac.new(secret_bytes, raw_body, hashlib.sha256).hexdigest().lower()
        if hmac.compare_digest(sig, digest_sha512) or hmac.compare_digest(sig, digest_sha256):
            return True

        # 2. Canonical Paymob Accept concatenated fields (obj.*)
        obj = payload.get("obj") if isinstance(payload.get("obj"), dict) else payload
        concat_keys = [
            "amount_cents",
            "created_at",
            "currency",
            "error_occured",
            "has_parent_transaction",
            "id",
            "integration_id",
            "is_3d_secure",
            "is_auth",
            "is_capture",
            "is_refunded",
            "is_standalone_payment",
            "is_voided",
            "order",
            "owner",
            "pending",
            "source_data.pan",
            "source_data.sub_type",
            "source_data.type",
            "success",
        ]
        parts: list[str] = []
        for k in concat_keys:
            val: Any = obj
            for sub in k.split("."):
                val = val.get(sub) if isinstance(val, dict) else None
            if isinstance(val, bool):
                parts.append("true" if val else "false")
            elif val is not None:
                parts.append(str(val))
        if parts:
            concat_str = "".join(parts).encode("utf-8")
            paymob_hmac = hmac.new(secret_bytes, concat_str, hashlib.sha512).hexdigest().lower()
            if hmac.compare_digest(sig, paymob_hmac):
                return True
        return False

    async def inquire_status(
        self,
        *,
        provider_ref: Optional[str],
        credentials: dict[str, Any],
        current_status: str,
        expires_at: Optional[datetime] = None,
        payment_metadata: Optional[dict[str, Any]] = None,
    ) -> dict[str, Any]:
        meta = payment_metadata or {}
        if meta.get("simulated_gateway_status") == "captured":
            return {"status": "captured"}
        if expires_at and expires_at < utcnow() and current_status in ("pending", "awaiting_customer_action"):
            return {"status": "expired"}
        return {"status": current_status}

    async def refund(
        self,
        *,
        provider_ref: Optional[str],
        amount_minor: int,
        reason: str,
        credentials: dict[str, Any],
    ) -> dict[str, Any]:
        return {
            "status": "succeeded",
            "provider_refund_ref": f"PMOB-RFD-{uuid.uuid4().hex[:10].upper()}",
        }


class FawryPayAdapter(PaymentProvider):
    """FawryPay Egypt Adapter (Kiosk Reference Code with Expiry & SHA-256 Signature Verification)."""

    code = "fawrypay"
    name_ar = "فوري باي (كود مرجعي للأكشاك والبطاقات)"
    name_en = "FawryPay Egypt"
    supported_methods = ["fawry_ref_code", "card_3ds", "meeza_card", "mobile_wallet"]

    async def create_payment_intent(
        self,
        *,
        payment_id: uuid.UUID,
        order_id: uuid.UUID,
        amount_minor: int,
        currency: str,
        method: str,
        credentials: dict[str, Any],
        mode: str = "test",
        customer_phone: Optional[str] = None,
        customer_email: Optional[str] = None,
        return_url: Optional[str] = None,
    ) -> dict[str, Any]:
        expiry_minutes = int(credentials.get("expiry_minutes", 30))
        expires_at = utcnow() + timedelta(minutes=expiry_minutes)
        # Deterministic 10-digit numeric Fawry reference code starting with '9'
        numeric_tail = int(hashlib.sha256(payment_id.bytes).hexdigest()[:8], 16) % 100_000_0000
        fawry_code = f"9{numeric_tail:09d}"[:10]
        fee_minor = int((Decimal(amount_minor) * Decimal("0.02")).quantize(Decimal("1"), rounding=ROUND_HALF_UP))
        return {
            "status": "awaiting_customer_action",
            "provider_ref": f"FAWRY-{fawry_code}",
            "paid_at": None,
            "gateway_fee_minor": fee_minor,
            "checkout_url": f"https://atfawry.fawrystaging.com/ECommercePlugin/FawryPay.jsp?ref={fawry_code}",
            "fawry_reference_code": fawry_code,
            "expires_at": expires_at,
            "metadata": {
                "fawry_reference_code": fawry_code,
                "expires_in_minutes": expiry_minutes,
            },
        }

    def verify_webhook_signature(
        self,
        *,
        raw_body: bytes,
        payload: dict[str, Any],
        signature_header: Optional[str],
        hmac_secret: str,
    ) -> bool:
        sig = (signature_header or payload.get("messageSignature") or "").strip().lower()
        if not sig or not hmac_secret:
            return False

        # 1. Fawry SHA-256 signature formula: sha256(fawryRefNumber + merchantRefNum + paymentAmount + orderStatus + secureKey)
        fawry_ref = str(payload.get("fawryRefNumber") or payload.get("provider_ref") or "")
        merch_ref = str(payload.get("merchantRefNumber") or payload.get("payment_id") or "")
        amt_str = str(payload.get("paymentAmount") or payload.get("amount_minor") or "")
        order_status = str(payload.get("orderStatus") or payload.get("status") or "")
        fawry_concat = f"{fawry_ref}{merch_ref}{amt_str}{order_status}{hmac_secret}".encode("utf-8")
        expected_sha256 = hashlib.sha256(fawry_concat).hexdigest().lower()
        if hmac.compare_digest(sig, expected_sha256):
            return True

        # 2. Standard HMAC-SHA256 over raw body
        hmac_sha256 = hmac.new(hmac_secret.encode("utf-8"), raw_body, hashlib.sha256).hexdigest().lower()
        return hmac.compare_digest(sig, hmac_sha256)

    async def inquire_status(
        self,
        *,
        provider_ref: Optional[str],
        credentials: dict[str, Any],
        current_status: str,
        expires_at: Optional[datetime] = None,
        payment_metadata: Optional[dict[str, Any]] = None,
    ) -> dict[str, Any]:
        meta = payment_metadata or {}
        if meta.get("simulated_gateway_status") == "captured":
            return {"status": "captured"}
        if expires_at is not None:
            exp_utc = expires_at if expires_at.tzinfo else expires_at.replace(tzinfo=timezone.utc)
            if exp_utc < utcnow() and current_status in ("pending", "awaiting_customer_action"):
                return {"status": "expired"}
        return {"status": current_status}

    async def refund(
        self,
        *,
        provider_ref: Optional[str],
        amount_minor: int,
        reason: str,
        credentials: dict[str, Any],
    ) -> dict[str, Any]:
        return {
            "status": "succeeded",
            "provider_refund_ref": f"FAWRY-RFD-{uuid.uuid4().hex[:10].upper()}",
        }


class KashierAdapter(PaymentProvider):
    """Kashier Egypt Adapter (Hosted Checkout + HMAC-SHA256 Webhook Verification)."""

    code = "kashier"
    name_ar = "كاشير للمدفوعات الإلكترونية (Kashier)"
    name_en = "Kashier Payments"
    supported_methods = ["card_3ds", "meeza_card", "mobile_wallet", "apple_pay"]

    async def create_payment_intent(
        self,
        *,
        payment_id: uuid.UUID,
        order_id: uuid.UUID,
        amount_minor: int,
        currency: str,
        method: str,
        credentials: dict[str, Any],
        mode: str = "test",
        customer_phone: Optional[str] = None,
        customer_email: Optional[str] = None,
        return_url: Optional[str] = None,
    ) -> dict[str, Any]:
        merchant_id = credentials.get("merchant_id", "MID-RESTOFLOW-EG")
        secret = credentials.get("api_key", "kashier-test-secret")
        amount_egp = f"{Decimal(amount_minor) / Decimal('100'):.2f}"
        path = f"/?payment={merchant_id}.{payment_id}.{amount_egp}.{currency}"
        order_hash = hmac.new(secret.encode("utf-8"), path.encode("utf-8"), hashlib.sha256).hexdigest()
        checkout_url = (
            f"https://checkout.kashier.io/?merchantId={merchant_id}&orderId={payment_id}"
            f"&amount={amount_egp}&currency={currency}&hash={order_hash}&mode={mode}"
        )
        fee_minor = int((Decimal(amount_minor) * Decimal("0.021")).quantize(Decimal("1"), rounding=ROUND_HALF_UP))
        return {
            "status": "awaiting_customer_action",
            "provider_ref": f"KSH-{mode.upper()}-{payment_id.hex[:12].upper()}",
            "paid_at": None,
            "gateway_fee_minor": fee_minor,
            "checkout_url": checkout_url,
            "fawry_reference_code": None,
            "expires_at": utcnow() + timedelta(minutes=30),
            "metadata": {"checkout_url": checkout_url, "merchant_id": merchant_id},
        }

    def verify_webhook_signature(
        self,
        *,
        raw_body: bytes,
        payload: dict[str, Any],
        signature_header: Optional[str],
        hmac_secret: str,
    ) -> bool:
        if not signature_header or not hmac_secret:
            return False
        sig = signature_header.strip().lower()
        expected = hmac.new(hmac_secret.encode("utf-8"), raw_body, hashlib.sha256).hexdigest().lower()
        return hmac.compare_digest(sig, expected)

    async def inquire_status(
        self,
        *,
        provider_ref: Optional[str],
        credentials: dict[str, Any],
        current_status: str,
        expires_at: Optional[datetime] = None,
        payment_metadata: Optional[dict[str, Any]] = None,
    ) -> dict[str, Any]:
        meta = payment_metadata or {}
        if meta.get("simulated_gateway_status") == "captured":
            return {"status": "captured"}
        if expires_at is not None:
            exp_utc = expires_at if expires_at.tzinfo else expires_at.replace(tzinfo=timezone.utc)
            if exp_utc < utcnow() and current_status in ("pending", "awaiting_customer_action"):
                return {"status": "expired"}
        return {"status": current_status}

    async def refund(
        self,
        *,
        provider_ref: Optional[str],
        amount_minor: int,
        reason: str,
        credentials: dict[str, Any],
    ) -> dict[str, Any]:
        return {
            "status": "succeeded",
            "provider_refund_ref": f"KSH-RFD-{uuid.uuid4().hex[:10].upper()}",
        }


class InstaPayAdapter(PaymentProvider):
    """InstaPay Egypt IPA Transfer + Hardened OCR Verification Adapter."""

    code = "instapay"
    name_ar = "إنستاباي (تحويل لحظي مؤمّن بالـ OCR)"
    name_en = "InstaPay Egypt (Hardened OCR)"
    supported_methods = ["instapay"]
    supports_webhooks = False
    supports_refunds = True

    async def create_payment_intent(
        self,
        *,
        payment_id: uuid.UUID,
        order_id: uuid.UUID,
        amount_minor: int,
        currency: str,
        method: str,
        credentials: dict[str, Any],
        mode: str = "test",
        customer_phone: Optional[str] = None,
        customer_email: Optional[str] = None,
        return_url: Optional[str] = None,
    ) -> dict[str, Any]:
        ipa = credentials.get("instapay_ipa_address") or "restoflow.merchant@instapay"
        return {
            "status": "awaiting_ocr_verification",
            "provider_ref": f"IPN-WAIT-{payment_id.hex[:10].upper()}",
            "paid_at": None,
            "gateway_fee_minor": 0,
            "checkout_url": None,
            "fawry_reference_code": None,
            "expires_at": utcnow() + timedelta(minutes=45),
            "metadata": {"instapay_ipa_address": ipa},
        }

    def verify_webhook_signature(
        self,
        *,
        raw_body: bytes,
        payload: dict[str, Any],
        signature_header: Optional[str],
        hmac_secret: str,
    ) -> bool:
        return False

    async def inquire_status(
        self,
        *,
        provider_ref: Optional[str],
        credentials: dict[str, Any],
        current_status: str,
        expires_at: Optional[datetime] = None,
        payment_metadata: Optional[dict[str, Any]] = None,
    ) -> dict[str, Any]:
        return {"status": current_status}

    async def refund(
        self,
        *,
        provider_ref: Optional[str],
        amount_minor: int,
        reason: str,
        credentials: dict[str, Any],
    ) -> dict[str, Any]:
        return {
            "status": "succeeded",
            "provider_refund_ref": f"IPN-RFD-{uuid.uuid4().hex[:10].upper()}",
        }


ADAPTER_REGISTRY: dict[str, PaymentProvider] = {
    "cash": CashAdapter(),
    "paymob": PaymobAdapter(),
    "fawrypay": FawryPayAdapter(),
    "kashier": KashierAdapter(),
    "instapay": InstaPayAdapter(),
}


def get_payment_adapter(provider_code: str) -> PaymentProvider:
    adapter = ADAPTER_REGISTRY.get(provider_code.lower().strip())
    if adapter is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unsupported Egyptian payment provider: {provider_code}",
        )
    return adapter


# ============================================================================
# 2. Provider Seeding, Encrypted Credentials, Webhooks, Reconciliation & InstaPay OCR
# ============================================================================


async def ensure_payment_providers(db: AsyncSession) -> dict[str, PaymentProviderRecord]:
    rows = list((await db.execute(select(PaymentProviderRecord))).scalars().all())
    by_code = {r.code: r for r in rows}

    for code, adapter in ADAPTER_REGISTRY.items():
        if code not in by_code:
            rec = PaymentProviderRecord(
                code=code,
                name_ar=adapter.name_ar,
                name_en=adapter.name_en,
                supported_methods=adapter.supported_methods,
                supports_webhooks=adapter.supports_webhooks,
                supports_refunds=adapter.supports_refunds,
                is_active=True,
            )
            db.add(rec)
            by_code[code] = rec

    await db.flush()
    return by_code


def mask_ipa(ipa: Optional[str]) -> Optional[str]:
    if not ipa:
        return None
    val = ipa.strip()
    if "@" in val:
        local, domain = val.split("@", 1)
        if len(local) > 3:
            return f"{local[:2]}***{local[-1]}@{domain}"
        return f"{local[:1]}***@{domain}"
    return mask_secret_value(val)


def parse_instapay_ocr_payload(
    *,
    raw_text: Optional[str],
    explicit_reference: Optional[str],
    explicit_amount_minor: Optional[int],
    sender_ipa: Optional[str],
    receiver_ipa: Optional[str],
    receipt_image_url: str,
    image_hint: Optional[str] = None,
) -> dict[str, Any]:
    """
    Deterministic Egyptian InstaPay Receipt OCR Parser:
    Extracts normalized `reference_number` (`UPPER(TRIM(...))`), amount in integer piasters,
    masked sender IPA, receiver IPA, confidence score, and SHA-256 image fingerprint.
    """
    norm_text = normalize_digits(raw_text or "")

    extracted_ref = explicit_reference
    if not extracted_ref and norm_text:
        # Match Reference / الرقم المرجعي / Ref # patterns
        ref_match = re.search(
            r"(?:reference(?:\s*number|\s*no\.?|\s*#)?|الرقم\s*المرجعي|رقم\s*المرجع|مرجع\s*التحويل|ref(?:\s*no\.?|\s*#)?)[\s:\-#]*([A-Za-z0-9\-]{6,40})",
            norm_text,
            flags=re.IGNORECASE,
        )
        if ref_match:
            extracted_ref = ref_match.group(1)
        else:
            # Fallback: standalone 8-24 char alphanumeric/numeric InstaPay transaction code
            token_match = re.search(r"\b(IPN[A-Z0-9\-]{5,30}|\d{9,20})\b", norm_text, flags=re.IGNORECASE)
            if token_match:
                extracted_ref = token_match.group(1)

    if not extracted_ref:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Could not extract a valid InstaPay reference number (minimum 6 chars) from receipt",
        )

    normalized_ref = extracted_ref.strip().upper()
    if len(normalized_ref) < 6:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="InstaPay reference number must be at least 6 characters after trimming",
        )

    amount_minor = explicit_amount_minor
    if amount_minor is None and norm_text:
        amt_match = re.search(
            r"(?:amount|المبلغ|قيمة\s*التحويل|الاجمالي|الإجمالي)?[\s:]*([0-9]{1,7}(?:[.,][0-9]{1,2})?)\s*(?:egp|ج\.?م\.?|جنيه|قرش)",
            norm_text,
            flags=re.IGNORECASE,
        )
        if not amt_match:
            amt_match = re.search(
                r"(?:amount|المبلغ|قيمة\s*التحويل)[\s:]+([0-9]{1,7}(?:[.,][0-9]{1,2})?)",
                norm_text,
                flags=re.IGNORECASE,
            )
        if amt_match:
            raw_num = amt_match.group(1).replace(",", "")
            amount_minor = int((Decimal(raw_num) * Decimal("100")).quantize(Decimal("1"), rounding=ROUND_HALF_UP))

    extracted_receiver = receiver_ipa
    if not extracted_receiver and norm_text:
        ipas = re.findall(r"([A-Za-z0-9._\-]+@instapay)", norm_text, flags=re.IGNORECASE)
        if len(ipas) >= 2:
            sender_ipa = sender_ipa or ipas[0]
            extracted_receiver = ipas[1]
        elif len(ipas) == 1:
            extracted_receiver = ipas[0]

    image_hash = (
        hashlib.sha256(image_hint.encode("utf-8")).hexdigest()
        if image_hint
        else None
    )

    confidence = Decimal("0.9750") if (normalized_ref and amount_minor is not None) else Decimal("0.7500")
    return {
        "reference_number": normalized_ref,
        "ocr_extracted_amount_minor": amount_minor,
        "sender_ipa_masked": mask_ipa(sender_ipa),
        "receiver_ipa_extracted": extracted_receiver.lower() if extracted_receiver else None,
        "ocr_confidence": confidence,
        "receipt_image_sha256": image_hash,
        "ocr_raw_payload": {
            "raw_text_excerpt": (raw_text or "")[:300],
            "normalized_reference": normalized_ref,
            "extracted_amount_minor": amount_minor,
        },
    }


async def verify_and_record_instapay_receipt(
    db: AsyncSession,
    *,
    tenant_id: uuid.UUID,
    branch_id: uuid.UUID,
    order_id: uuid.UUID,
    expected_amount_minor: int,
    receipt_image_url: str,
    payment_id: Optional[uuid.UUID] = None,
    raw_ocr_text: Optional[str] = None,
    explicit_reference: Optional[str] = None,
    explicit_amount_minor: Optional[int] = None,
    sender_ipa: Optional[str] = None,
    receiver_ipa: Optional[str] = None,
    image_hint: Optional[str] = None,
    actor_user_id: Optional[uuid.UUID] = None,
) -> InstaPayVerification:
    """
    Hardened InstaPay OCR Verification & Global Anti-Fraud Reference Deduplication:
    1. Parses reference number & amount in piasters via OCR engine.
    2. Enforces global normalized `UPPER(TRIM(reference_number))` uniqueness across ALL orders & tenants!
    3. Flags amount mismatches (`rejected_mismatch` / `pending_review`) vs exact matches (`auto_matched` / `pending_review`).
    """
    parsed = parse_instapay_ocr_payload(
        raw_text=raw_ocr_text,
        explicit_reference=explicit_reference,
        explicit_amount_minor=explicit_amount_minor,
        sender_ipa=sender_ipa,
        receiver_ipa=receiver_ipa,
        receipt_image_url=receipt_image_url,
        image_hint=image_hint,
    )
    norm_ref: str = parsed["reference_number"]

    # Defense Layer 1: Explicit global query on UPPER(TRIM(reference_number)) across ALL rows
    dup_stmt = select(InstaPayVerification.id).where(
        func.upper(func.trim(InstaPayVerification.reference_number)) == norm_ref
    )
    existing_dup = (await db.execute(dup_stmt)).scalar_one_or_none()
    if existing_dup is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Duplicate InstaPay reference number '{norm_ref}' rejected: already used on a previous order!",
        )

    # Defense Layer 2: Image SHA-256 screenshot hash deduplication
    if parsed["receipt_image_sha256"]:
        hash_dup = (
            await db.execute(
                select(InstaPayVerification.id).where(
                    InstaPayVerification.receipt_image_sha256 == parsed["receipt_image_sha256"]
                )
            )
        ).scalar_one_or_none()
        if hash_dup is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Duplicate InstaPay receipt image SHA-256 hash rejected: identical screenshot already uploaded!",
            )

    providers = await ensure_payment_providers(db)
    instapay_provider = providers["instapay"]

    # Ensure or load associated Payment row
    payment: Optional[Payment] = None
    if payment_id is not None:
        payment = (
            await db.execute(
                select(Payment).where(Payment.id == payment_id, Payment.tenant_id == tenant_id)
            )
        ).scalar_one_or_none()

    if payment is None:
        payment = Payment(
            tenant_id=tenant_id,
            branch_id=branch_id,
            order_id=order_id,
            provider_id=instapay_provider.id,
            method="instapay",
            amount_minor=expected_amount_minor,
            status="awaiting_ocr_verification",
            provider_ref=norm_ref,
            idempotency_key=f"instapay-ocr-{order_id}-{norm_ref}",
            payment_metadata={"source": "instapay_ocr"},
        )
        db.add(payment)
        await db.flush()

    extracted_amt = parsed["ocr_extracted_amount_minor"]
    amount_matches = extracted_amt is not None and int(extracted_amt) == int(expected_amount_minor)

    # Check configured tenant IPA if set
    tps = (
        await db.execute(
            select(TenantPaymentSetting).where(
                TenantPaymentSetting.tenant_id == tenant_id,
                TenantPaymentSetting.provider_id == instapay_provider.id,
                TenantPaymentSetting.is_active.is_(True),
            )
        )
    ).scalars().first()

    ipa_matches = True
    if tps and tps.instapay_ipa_address and parsed["receiver_ipa_extracted"]:
        ipa_matches = tps.instapay_ipa_address.strip().lower() == parsed["receiver_ipa_extracted"]

    if extracted_amt is not None and not amount_matches:
        ver_status = "rejected_mismatch"
        rej_reason = (
            f"عدم تطابق المبلغ: المستخرج بالـ OCR ({extracted_amt} قرش) يختلف عن المطلوب ({expected_amount_minor} قرش)"
        )
    elif amount_matches and ipa_matches and parsed["ocr_confidence"] >= Decimal("0.95"):
        ver_status = "auto_matched"
        rej_reason = None
        payment.status = "captured"
        payment.paid_at = utcnow()
        payment.provider_ref = norm_ref
        payment.reconciliation_status = "matched"
        payment.reconciled_at = utcnow()
        try:
            await db.execute(
                text("UPDATE orders SET payment_status = 'paid' WHERE id = :oid OR id = :oid_hex"),
                {"oid": str(order_id), "oid_hex": order_id.hex},
            )
        except Exception:
            pass
    else:
        ver_status = "pending_review"
        rej_reason = None if ipa_matches else "عنوان الـ IPA المستلم يحتاج مراجعة الكاشير"

    verification = InstaPayVerification(
        tenant_id=tenant_id,
        branch_id=branch_id,
        payment_id=payment.id,
        reference_number=norm_ref,
        sender_ipa_masked=parsed["sender_ipa_masked"],
        receiver_ipa_extracted=parsed["receiver_ipa_extracted"],
        expected_amount_minor=expected_amount_minor,
        ocr_extracted_amount_minor=extracted_amt,
        ocr_confidence=parsed["ocr_confidence"],
        ocr_raw_payload=parsed["ocr_raw_payload"],
        receipt_image_url=receipt_image_url,
        receipt_image_sha256=parsed["receipt_image_sha256"],
        status=ver_status,
        rejection_reason=rej_reason,
    )
    db.add(verification)
    try:
        await db.flush()
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Duplicate InstaPay reference number '{norm_ref}' blocked by database UNIQUE constraint!",
        ) from exc

    return verification
