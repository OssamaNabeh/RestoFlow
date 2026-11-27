"""FastAPI Router for Domain 5: Egyptian Payments, Hardened InstaPay OCR, Notifications & Practical AI Suite."""

from __future__ import annotations

import hashlib
import json
import random
import uuid
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from typing import Any, Optional

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request, status
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import log_audit_event
from app.core.config import settings
from app.core.database import get_db
from app.core.deps import CurrentContext, get_current_context
from app.modules.payments_ai import adapters, ai_service
from app.modules.payments_ai.models import (
    AIJob,
    InstaPayVerification,
    NotificationLog,
    Payment,
    PaymentEvent,
    PaymentProviderRecord,
    Refund,
    TenantPaymentSetting,
)
from app.modules.payments_ai.schemas import (
    AIBiAskRequest,
    AIBiAskResponse,
    AIInvoiceOcrRequest,
    AIInvoiceOcrResponse,
    AIMenuOnboardingRequest,
    AIMenuOnboardingResponse,
    AIUpsellRequest,
    AIUpsellResponse,
    AIWhatsAppOrderRequest,
    AIWhatsAppOrderResponse,
    FraudAnomalyAlertOut,
    InstaPayReviewDecisionRequest,
    InstaPayVerificationOut,
    InstaPayVerifyRequest,
    MenuEngineeringMatrixOut,
    NotificationLogOut,
    PaymentIntentCreate,
    PaymentOut,
    PaymentProviderOut,
    PwaPushNotifyRequest,
    ReconciliationResultOut,
    RefundCreateRequest,
    RefundOut,
    RushHourForecastOut,
    SmsOtpSendRequest,
    SmsOtpVerifyRequest,
    TenantPaymentSettingMaskedOut,
    TenantPaymentSettingUpsert,
    WebhookProcessResult,
    WhatsAppNotifyRequest,
)

router = APIRouter(tags=["payments_notifications_ai"])

# Ephemeral salted OTP hash store: key = (tenant_id_str, phone) -> (otp_sha256, expires_at)
_SMS_OTP_STORE: dict[tuple[str, str], tuple[str, datetime]] = {}


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _payment_to_out(p: Payment) -> PaymentOut:
    meta = p.payment_metadata or {}
    return PaymentOut(
        id=p.id,
        tenant_id=p.tenant_id,
        branch_id=p.branch_id,
        order_id=p.order_id,
        order_split_id=p.order_split_id,
        provider_id=p.provider_id,
        method=p.method,
        amount_minor=p.amount_minor,
        gateway_fee_minor=p.gateway_fee_minor,
        currency=p.currency,
        status=p.status,
        provider_ref=p.provider_ref,
        fawry_reference_code=p.fawry_reference_code,
        idempotency_key=p.idempotency_key,
        reconciliation_status=p.reconciliation_status,
        expires_at=p.expires_at,
        paid_at=p.paid_at,
        checkout_url=meta.get("checkout_url"),
        instapay_ipa_address=meta.get("instapay_ipa_address"),
        metadata=meta,
        created_at=p.created_at,
    )


def _instapay_to_out(v: InstaPayVerification) -> InstaPayVerificationOut:
    out = InstaPayVerificationOut.model_validate(v)
    out.amount_matches = (
        v.ocr_extracted_amount_minor is not None
        and int(v.ocr_extracted_amount_minor) == int(v.expected_amount_minor)
    )
    out.unique_reference_verified = v.status != "rejected_duplicate"
    return out


async def _safe_audit(
    db: AsyncSession,
    tenant_id: uuid.UUID,
    actor_user_id: Optional[uuid.UUID],
    action: str,
    entity_type: str,
    entity_id: Optional[uuid.UUID | str] = None,
    new_values: Optional[dict[str, Any]] = None,
    branch_id: Optional[uuid.UUID] = None,
) -> None:
    try:
        await log_audit_event(
            db=db,
            tenant_id=tenant_id,
            actor_user_id=actor_user_id,
            action=action,
            entity_type=entity_type,
            entity_id=str(entity_id) if entity_id else None,
            new_values=new_values,
            branch_id=branch_id,
        )
    except Exception:
        pass


# ============================================================================
# PART A: EGYPTIAN PAYMENTS & HARDENED INSTAPAY (`/api/v1/payments/*`)
# ============================================================================


@router.get("/payments/providers", response_model=list[PaymentProviderOut])
async def list_payment_providers(
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> list[PaymentProviderOut]:
    by_code = await adapters.ensure_payment_providers(db)
    await db.commit()
    return [PaymentProviderOut.model_validate(p) for p in by_code.values()]


@router.get("/payments/settings", response_model=list[TenantPaymentSettingMaskedOut])
async def list_tenant_payment_settings(
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> list[TenantPaymentSettingMaskedOut]:
    by_code = await adapters.ensure_payment_providers(db)
    by_id = {p.id: p.code for p in by_code.values()}
    rows = (
        await db.execute(
            select(TenantPaymentSetting).where(TenantPaymentSetting.tenant_id == ctx.tenant_id)
        )
    ).scalars().all()

    out_list: list[TenantPaymentSettingMaskedOut] = []
    for s in rows:
        decrypted = adapters.decrypt_credentials_dict(s.credentials_encrypted)
        masked_creds = {str(k): adapters.mask_secret_value(str(v)) for k, v in decrypted.items()}
        out_list.append(
            TenantPaymentSettingMaskedOut(
                id=s.id,
                tenant_id=s.tenant_id,
                branch_id=s.branch_id,
                provider_id=s.provider_id,
                provider_code=by_id.get(s.provider_id, "unknown"),
                settlement_model=s.settlement_model,
                mode=s.mode,
                credentials_masked=masked_creds,
                has_webhook_hmac=bool(s.webhook_hmac_encrypted),
                encryption_key_version=s.encryption_key_version,
                instapay_ipa_address=s.instapay_ipa_address,
                platform_submerchant_id=s.platform_submerchant_id,
                is_active=s.is_active,
                updated_at=s.updated_at,
            )
        )
    return out_list


@router.post(
    "/payments/settings",
    response_model=TenantPaymentSettingMaskedOut,
    status_code=status.HTTP_201_CREATED,
)
async def upsert_tenant_payment_setting(
    payload: TenantPaymentSettingUpsert,
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> TenantPaymentSettingMaskedOut:
    """
    Model A BYO Encrypted Merchant Vault:
    Encrypts API keys & webhook HMAC secrets with AES-256-GCM at rest and NEVER returns raw secrets!
    """
    by_code = await adapters.ensure_payment_providers(db)
    resolved_code = payload.provider_code
    if not resolved_code and payload.gateway_id:
        gw_clean = payload.gateway_id.lower().replace("gw-", "").strip()
        resolved_code = "fawrypay" if gw_clean == "fawry" else gw_clean  # type: ignore[assignment]
    provider = by_code.get(resolved_code or "")
    if provider is None:
        raise HTTPException(status_code=400, detail=f"Unknown provider {resolved_code or payload.gateway_id}")

    merged_creds = dict(payload.credentials)
    if payload.api_key:
        merged_creds["api_key"] = payload.api_key
    hmac_sec = payload.webhook_hmac_secret or payload.hmac_secret

    existing = (
        await db.execute(
            select(TenantPaymentSetting).where(
                TenantPaymentSetting.tenant_id == ctx.tenant_id,
                TenantPaymentSetting.provider_id == provider.id,
                TenantPaymentSetting.mode == payload.mode,
            )
        )
    ).scalars().first()

    enc_creds = adapters.encrypt_credentials_dict(merged_creds)
    enc_hmac = (
        settings.encrypt_secret(hmac_sec)
        if hmac_sec
        else (existing.webhook_hmac_encrypted if existing else None)
    )

    if existing is None:
        setting = TenantPaymentSetting(
            tenant_id=ctx.tenant_id,
            branch_id=payload.branch_id,
            provider_id=provider.id,
            settlement_model=payload.settlement_model,
            mode=payload.mode,
            credentials_encrypted=enc_creds,
            webhook_hmac_encrypted=enc_hmac,
            instapay_ipa_address=payload.instapay_ipa_address,
            platform_submerchant_id=payload.platform_submerchant_id,
            is_active=payload.is_active,
        )
        db.add(setting)
    else:
        setting = existing
        setting.credentials_encrypted = enc_creds
        setting.webhook_hmac_encrypted = enc_hmac
        setting.settlement_model = payload.settlement_model
        setting.instapay_ipa_address = payload.instapay_ipa_address
        setting.platform_submerchant_id = payload.platform_submerchant_id
        setting.is_active = payload.is_active
        setting.updated_at = utcnow()

    await db.commit()
    await db.refresh(setting)

    masked_creds = {str(k): adapters.mask_secret_value(str(v)) for k, v in merged_creds.items()}
    return TenantPaymentSettingMaskedOut(
        id=setting.id,
        tenant_id=setting.tenant_id,
        branch_id=setting.branch_id,
        provider_id=setting.provider_id,
        provider_code=provider.code,
        settlement_model=setting.settlement_model,
        mode=setting.mode,
        credentials_masked=masked_creds,
        has_webhook_hmac=bool(setting.webhook_hmac_encrypted),
        encryption_key_version=setting.encryption_key_version,
        instapay_ipa_address=setting.instapay_ipa_address,
        platform_submerchant_id=setting.platform_submerchant_id,
        is_active=setting.is_active,
        updated_at=setting.updated_at,
    )


@router.get("/payments", response_model=list[PaymentOut])
async def list_payments(
    order_id: Optional[uuid.UUID] = Query(default=None),
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> list[PaymentOut]:
    stmt = select(Payment).where(Payment.tenant_id == ctx.tenant_id)
    if order_id:
        stmt = stmt.where(Payment.order_id == order_id)
    stmt = stmt.order_by(Payment.created_at.desc())
    rows = (await db.execute(stmt)).scalars().all()
    return [_payment_to_out(p) for p in rows]


@router.post("/payments/intents", response_model=PaymentOut, status_code=status.HTTP_201_CREATED)
@router.post("/payments", response_model=PaymentOut, status_code=status.HTTP_201_CREATED)
async def create_idempotent_payment_intent(
    payload: PaymentIntentCreate,
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> PaymentOut:
    """Idempotent payment intent creation across Cash, Paymob, FawryPay, Kashier, and InstaPay."""
    existing = (
        await db.execute(
            select(Payment).where(
                Payment.tenant_id == ctx.tenant_id,
                Payment.idempotency_key == payload.idempotency_key,
            )
        )
    ).scalar_one_or_none()
    if existing is not None:
        return _payment_to_out(existing)

    by_code = await adapters.ensure_payment_providers(db)
    provider = by_code[payload.provider_code]
    adapter = adapters.get_payment_adapter(payload.provider_code)

    tps = (
        await db.execute(
            select(TenantPaymentSetting).where(
                TenantPaymentSetting.tenant_id == ctx.tenant_id,
                TenantPaymentSetting.provider_id == provider.id,
                TenantPaymentSetting.is_active.is_(True),
            )
        )
    ).scalars().first()
    creds = adapters.decrypt_credentials_dict(tps.credentials_encrypted) if tps else {}
    if tps and tps.instapay_ipa_address:
        creds["instapay_ipa_address"] = tps.instapay_ipa_address
    mode = tps.mode if tps else "test"

    payment_id = uuid.uuid4()
    intent_data = await adapter.create_payment_intent(
        payment_id=payment_id,
        order_id=payload.order_id,
        amount_minor=payload.amount_minor,
        currency="EGP",
        method=payload.method,
        credentials=creds,
        mode=mode,
        customer_phone=payload.customer_phone,
        customer_email=payload.customer_email,
        return_url=payload.return_url,
    )

    payment = Payment(
        id=payment_id,
        tenant_id=ctx.tenant_id,
        branch_id=payload.branch_id,
        order_id=payload.order_id,
        order_split_id=payload.order_split_id,
        provider_id=provider.id,
        method=payload.method,
        amount_minor=payload.amount_minor,
        gateway_fee_minor=intent_data.get("gateway_fee_minor", 0),
        status=intent_data["status"],
        provider_ref=intent_data.get("provider_ref"),
        fawry_reference_code=intent_data.get("fawry_reference_code"),
        idempotency_key=payload.idempotency_key,
        reconciliation_status="matched" if intent_data["status"] == "captured" else "unreconciled",
        reconciled_at=utcnow() if intent_data["status"] == "captured" else None,
        expires_at=intent_data.get("expires_at"),
        paid_at=intent_data.get("paid_at"),
        payment_metadata=intent_data.get("metadata") or {},
    )
    db.add(payment)
    await db.flush()

    if payment.status == "captured":
        try:
            await db.execute(
                text("UPDATE orders SET payment_status = 'paid' WHERE id = :oid OR id = :oid_hex"),
                {"oid": str(payload.order_id), "oid_hex": payload.order_id.hex},
            )
        except Exception:
            pass

    await db.commit()
    await db.refresh(payment)
    return _payment_to_out(payment)


@router.post("/payments/webhooks/{provider_code}", response_model=WebhookProcessResult)
async def handle_gateway_webhook(
    provider_code: str,
    request: Request,
    hmac_query: Optional[str] = Query(default=None, alias="hmac"),
    x_webhook_signature: Optional[str] = Header(default=None, alias="X-Webhook-Signature"),
    x_paymob_hmac: Optional[str] = Header(default=None, alias="X-Paymob-Hmac"),
    x_kashier_signature: Optional[str] = Header(default=None, alias="X-Kashier-Signature"),
    x_event_id: Optional[str] = Header(default=None, alias="X-Event-Id"),
    db: AsyncSession = Depends(get_db),
) -> WebhookProcessResult:
    """
    HMAC-Verified Idempotent Payment Gateway Webhook Endpoint:
    1. Deduplicates `event_idempotency_key` before mutating payment state.
    2. Verifies cryptographic HMAC/SHA256 signature using tenant's encrypted secret.
    3. Logs every attempt (valid, duplicate, or invalid signature) in `payment_events`.
    """
    raw_body = await request.body()
    try:
        payload: dict[str, Any] = json.loads(raw_body.decode("utf-8") or "{}")
    except Exception as exc:
        raise HTTPException(status_code=400, detail="Invalid webhook JSON payload") from exc

    by_code = await adapters.ensure_payment_providers(db)
    provider = by_code.get(provider_code.lower().strip())
    if provider is None:
        raise HTTPException(status_code=404, detail=f"Unknown payment provider '{provider_code}'")
    adapter = adapters.get_payment_adapter(provider.code)

    # Resolve target Payment by payment_id or provider_ref or fawryRefNumber
    payment: Optional[Payment] = None
    raw_pid = payload.get("payment_id") or payload.get("merchantRefNumber") or payload.get("orderId")
    if raw_pid:
        try:
            pid_uuid = uuid.UUID(str(raw_pid))
            payment = (await db.execute(select(Payment).where(Payment.id == pid_uuid))).scalar_one_or_none()
        except Exception:
            payment = None

    if payment is None:
        pref = payload.get("provider_ref") or payload.get("fawryRefNumber")
        if pref:
            payment = (
                await db.execute(
                    select(Payment).where(
                        (Payment.provider_ref == str(pref)) | (Payment.fawry_reference_code == str(pref))
                    )
                )
            ).scalars().first()

    if payment is None:
        raise HTTPException(status_code=404, detail="Target payment record not found for webhook")

    tenant_id = payment.tenant_id
    event_idem_key = (
        x_event_id
        or str(payload.get("event_id") or payload.get("id") or "")
        or f"{provider.code}:{hashlib.sha256(raw_body).hexdigest()[:32]}"
    )
    if not event_idem_key.startswith(provider.code):
        event_idem_key = f"{provider.code}:{event_idem_key}"

    # Check idempotency ONLY against previously verified (signature_valid=True) events
    # so unauthenticated/forged requests can NEVER poison legitimate gateway event IDs!
    existing_event = (
        await db.execute(
            select(PaymentEvent).where(
                PaymentEvent.event_idempotency_key == event_idem_key,
                PaymentEvent.signature_valid.is_(True),
            )
        )
    ).scalar_one_or_none()
    if existing_event is not None:
        return WebhookProcessResult(
            event_id=existing_event.id,
            event_idempotency_key=existing_event.event_idempotency_key,
            signature_valid=existing_event.signature_valid,
            processing_status="ignored_duplicate",
            payment_id=payment.id,
            payment_status=payment.status,
        )

    tps = (
        await db.execute(
            select(TenantPaymentSetting).where(
                TenantPaymentSetting.tenant_id == tenant_id,
                TenantPaymentSetting.provider_id == provider.id,
                TenantPaymentSetting.is_active.is_(True),
            )
        )
    ).scalars().first()

    hmac_secret = ""
    if tps and tps.webhook_hmac_encrypted:
        hmac_secret = settings.decrypt_secret(tps.webhook_hmac_encrypted)
    elif tps:
        creds = adapters.decrypt_credentials_dict(tps.credentials_encrypted)
        hmac_secret = str(creds.get("hmac_secret") or creds.get("api_key") or "")

    sig_header = x_webhook_signature or x_paymob_hmac or x_kashier_signature or hmac_query
    is_sig_valid = adapter.verify_webhook_signature(
        raw_body=raw_body,
        payload=payload,
        signature_header=sig_header,
        hmac_secret=hmac_secret,
    )

    event_type = str(payload.get("event_type") or payload.get("type") or "payment.webhook")
    stored_idem_key = event_idem_key if is_sig_valid else f"{event_idem_key}:invalid:{uuid.uuid4().hex[:8]}"
    ev = PaymentEvent(
        tenant_id=tenant_id,
        payment_id=payment.id,
        provider_id=provider.id,
        event_type=event_type,
        event_idempotency_key=stored_idem_key,
        signature_valid=is_sig_valid,
        signature_header=sig_header,
        payload=payload,
        processing_status="processed" if is_sig_valid else "failed_signature",
        processed_at=utcnow() if is_sig_valid else None,
        error_message=None if is_sig_valid else "HMAC signature verification failed",
    )
    db.add(ev)

    if not is_sig_valid:
        await db.commit()
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid webhook HMAC signature",
        )

    # Apply valid payment status transition atomically
    success_flag = payload.get("success")
    status_str = str(payload.get("status") or payload.get("orderStatus") or "").upper()
    if success_flag is True or status_str in ("PAID", "CAPTURED", "SUCCESS", "SUCCEEDED"):
        payment.status = "captured"
        payment.paid_at = payment.paid_at or utcnow()
        payment.reconciliation_status = "matched"
        payment.reconciled_at = utcnow()
        try:
            await db.execute(
                text("UPDATE orders SET payment_status = 'paid' WHERE id = :oid OR id = :oid_hex"),
                {"oid": str(payment.order_id), "oid_hex": payment.order_id.hex},
            )
        except Exception:
            pass
    elif success_flag is False or status_str in ("FAILED", "DECLINED", "EXPIRED"):
        payment.status = "expired" if status_str == "EXPIRED" else "failed"
        payment.failure_message = str(payload.get("message") or "Gateway reported failure")

    await db.commit()
    await db.refresh(ev)
    return WebhookProcessResult(
        event_id=ev.id,
        event_idempotency_key=ev.event_idempotency_key,
        signature_valid=True,
        processing_status=ev.processing_status,
        payment_id=payment.id,
        payment_status=payment.status,
    )


@router.get("/payments/events", response_model=list[dict[str, Any]])
async def list_payment_events(
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> list[dict[str, Any]]:
    rows = (
        await db.execute(
            select(PaymentEvent)
            .where(PaymentEvent.tenant_id == ctx.tenant_id)
            .order_by(PaymentEvent.created_at.desc())
            .limit(100)
        )
    ).scalars().all()
    return [
        {
            "id": str(r.id),
            "payment_id": str(r.payment_id) if r.payment_id else None,
            "event_type": r.event_type,
            "event_idempotency_key": r.event_idempotency_key,
            "signature_valid": r.signature_valid,
            "processing_status": r.processing_status,
            "created_at": r.created_at.isoformat(),
        }
        for r in rows
    ]


@router.post("/payments/reconcile", response_model=ReconciliationResultOut)
async def reconcile_pending_payments(
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> ReconciliationResultOut:
    by_code = await adapters.ensure_payment_providers(db)
    by_id = {p.id: p.code for p in by_code.values()}

    pending_rows = (
        await db.execute(
            select(Payment).where(
                Payment.tenant_id == ctx.tenant_id,
                Payment.reconciliation_status != "matched",
            )
        )
    ).scalars().all()

    expired_cnt = 0
    captured_cnt = 0
    matched_cnt = 0

    for p in pending_rows:
        p_code = by_id.get(p.provider_id, "cash") if p.provider_id else "cash"
        adapter = adapters.get_payment_adapter(p_code)
        inq = await adapter.inquire_status(
            provider_ref=p.provider_ref,
            credentials={},
            current_status=p.status,
            expires_at=p.expires_at,
            payment_metadata=p.payment_metadata,
        )
        new_st = inq.get("status", p.status)
        if new_st == "expired" and p.status != "expired":
            p.status = "expired"
            p.reconciliation_status = "matched"
            p.reconciled_at = utcnow()
            expired_cnt += 1
            matched_cnt += 1
        elif new_st == "captured":
            if p.status != "captured":
                p.status = "captured"
                p.paid_at = p.paid_at or utcnow()
                captured_cnt += 1
            p.reconciliation_status = "matched"
            p.reconciled_at = utcnow()
            matched_cnt += 1

    await db.commit()
    return ReconciliationResultOut(
        scanned_count=len(pending_rows),
        expired_count=expired_cnt,
        captured_count=captured_cnt,
        matched_count=matched_cnt,
    )


@router.post("/payments/refunds", response_model=RefundOut, status_code=status.HTTP_201_CREATED)
async def create_payment_refund(
    payload: RefundCreateRequest,
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> RefundOut:
    existing = (
        await db.execute(
            select(Refund).where(
                Refund.tenant_id == ctx.tenant_id,
                Refund.idempotency_key == payload.idempotency_key,
            )
        )
    ).scalar_one_or_none()
    if existing is not None:
        return RefundOut.model_validate(existing)

    payment = (
        await db.execute(
            select(Payment).where(
                Payment.id == payload.payment_id,
                Payment.tenant_id == ctx.tenant_id,
            )
        )
    ).scalar_one_or_none()
    if payment is None:
        raise HTTPException(status_code=404, detail="Payment not found")
    if payment.status not in ("captured", "partially_refunded"):
        raise HTTPException(status_code=400, detail=f"Cannot refund payment in status '{payment.status}'")

    prev_refunded_sum = int(
        (
            await db.execute(
                select(func.coalesce(func.sum(Refund.amount_minor), 0)).where(
                    Refund.payment_id == payment.id, Refund.status == "succeeded"
                )
            )
        ).scalar()
        or 0
    )
    refundable_remaining = int(payment.amount_minor) - prev_refunded_sum
    refund_amt = payload.amount_minor if payload.amount_minor is not None else refundable_remaining
    if refund_amt <= 0 or refund_amt > refundable_remaining:
        raise HTTPException(
            status_code=400,
            detail=f"Refund amount ({refund_amt}) exceeds remaining refundable balance ({refundable_remaining})",
        )

    by_code = await adapters.ensure_payment_providers(db)
    by_id = {p.id: p.code for p in by_code.values()}
    p_code = by_id.get(payment.provider_id, "cash") if payment.provider_id else "cash"
    adapter = adapters.get_payment_adapter(p_code)
    gw_res = await adapter.refund(
        provider_ref=payment.provider_ref,
        amount_minor=refund_amt,
        reason=payload.reason,
        credentials={},
    )

    valid_user: Optional[uuid.UUID] = None
    try:
        u_chk = await db.execute(
            text("SELECT id FROM users WHERE id = :uid OR id = :uid_hex LIMIT 1"),
            {"uid": str(ctx.user_id), "uid_hex": ctx.user_id.hex},
        )
        if u_chk.first() is not None:
            valid_user = ctx.user_id
    except Exception:
        valid_user = None

    refund = Refund(
        tenant_id=ctx.tenant_id,
        branch_id=payment.branch_id,
        payment_id=payment.id,
        order_id=payment.order_id,
        amount_minor=refund_amt,
        reason=payload.reason,
        status=gw_res["status"],
        provider_refund_ref=gw_res.get("provider_refund_ref"),
        idempotency_key=payload.idempotency_key,
        requested_by_user_id=valid_user,
        approved_by_user_id=valid_user,
        processed_at=utcnow(),
    )
    db.add(refund)

    new_total_refunded = prev_refunded_sum + refund_amt
    payment.status = "refunded" if new_total_refunded >= payment.amount_minor else "partially_refunded"
    order_pay_st = "refunded" if payment.status == "refunded" else "partially_refunded"
    try:
        await db.execute(
            text("UPDATE orders SET payment_status = :pst WHERE id = :oid OR id = :oid_hex"),
            {"pst": order_pay_st, "oid": str(payment.order_id), "oid_hex": payment.order_id.hex},
        )
    except Exception:
        pass

    await _safe_audit(
        db,
        tenant_id=ctx.tenant_id,
        actor_user_id=ctx.user_id,
        action="payment.refunded",
        entity_type="refund",
        entity_id=refund.id,
        new_values={"amount_minor": refund_amt, "reason": payload.reason, "payment_status": payment.status},
        branch_id=payment.branch_id,
    )
    await db.commit()
    await db.refresh(refund)
    return RefundOut.model_validate(refund)


@router.get("/payments/refunds", response_model=list[RefundOut])
async def list_refunds(
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> list[RefundOut]:
    rows = (
        await db.execute(
            select(Refund).where(Refund.tenant_id == ctx.tenant_id).order_by(Refund.created_at.desc())
        )
    ).scalars().all()
    return [RefundOut.model_validate(r) for r in rows]


@router.post(
    "/payments/instapay/verify",
    response_model=InstaPayVerificationOut,
    status_code=status.HTTP_201_CREATED,
)
async def verify_instapay_receipt_endpoint(
    payload: InstaPayVerifyRequest,
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> InstaPayVerificationOut:
    eff_branch = payload.branch_id or ctx.branch_id
    eff_order = payload.order_id
    if eff_order is None and payload.order_number:
        row = (
            await db.execute(
                text(
                    "SELECT id, branch_id FROM orders "
                    "WHERE (tenant_id = :tid OR tenant_id = :tid_hex) AND order_number = :onum LIMIT 1"
                ),
                {"tid": str(ctx.tenant_id), "tid_hex": ctx.tenant_id.hex, "onum": payload.order_number},
            )
        ).first()
        if row:
            eff_order = uuid.UUID(str(row[0]))
            eff_branch = eff_branch or uuid.UUID(str(row[1]))

    if eff_order is None:
        latest_o = (
            await db.execute(
                text(
                    "SELECT id, branch_id FROM orders "
                    "WHERE (tenant_id = :tid OR tenant_id = :tid_hex) ORDER BY created_at DESC LIMIT 1"
                ),
                {"tid": str(ctx.tenant_id), "tid_hex": ctx.tenant_id.hex},
            )
        ).first()
        if latest_o:
            eff_order = uuid.UUID(str(latest_o[0]))
            eff_branch = eff_branch or uuid.UUID(str(latest_o[1]))

    if eff_branch is None or eff_order is None:
        raise HTTPException(status_code=400, detail="branch_id and order_id are required")

    extracted_minor = (
        payload.extracted_amount_minor
        if payload.extracted_amount_minor is not None
        else payload.ocr_extracted_amount_minor
    )

    ver = await adapters.verify_and_record_instapay_receipt(
        db,
        tenant_id=ctx.tenant_id,
        branch_id=eff_branch,
        order_id=eff_order,
        expected_amount_minor=payload.expected_amount_minor,
        receipt_image_url=payload.receipt_image_url,
        payment_id=payload.payment_id,
        raw_ocr_text=payload.receipt_text_or_ocr_hint,
        explicit_reference=payload.reference_number,
        explicit_amount_minor=extracted_minor,
        sender_ipa=payload.sender_ipa,
        receiver_ipa=payload.receiver_ipa,
        image_hint=payload.image_base64_or_bytes_hint,
        actor_user_id=ctx.user_id,
    )
    await db.commit()
    await db.refresh(ver)
    return _instapay_to_out(ver)


@router.get("/payments/instapay/queue", response_model=list[InstaPayVerificationOut])
async def list_instapay_verifications(
    status_filter: Optional[str] = Query(default=None, alias="status"),
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> list[InstaPayVerificationOut]:
    stmt = select(InstaPayVerification).where(InstaPayVerification.tenant_id == ctx.tenant_id)
    if status_filter:
        stmt = stmt.where(InstaPayVerification.status == status_filter)
    stmt = stmt.order_by(InstaPayVerification.created_at.desc())
    rows = (await db.execute(stmt)).scalars().all()
    return [_instapay_to_out(v) for v in rows]


@router.post("/payments/instapay/{verification_id}/review", response_model=InstaPayVerificationOut)
@router.post("/payments/instapay/{verification_id}/decision", response_model=InstaPayVerificationOut)
async def review_instapay_verification(
    verification_id: uuid.UUID,
    payload: InstaPayReviewDecisionRequest,
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> InstaPayVerificationOut:
    ver = (
        await db.execute(
            select(InstaPayVerification).where(
                InstaPayVerification.id == verification_id,
                InstaPayVerification.tenant_id == ctx.tenant_id,
            )
        )
    ).scalar_one_or_none()
    if ver is None:
        raise HTTPException(status_code=404, detail="InstaPay verification record not found")

    payment = (
        await db.execute(select(Payment).where(Payment.id == ver.payment_id))
    ).scalar_one_or_none()

    valid_user: Optional[uuid.UUID] = None
    try:
        u_chk = await db.execute(
            text("SELECT id FROM users WHERE id = :uid OR id = :uid_hex LIMIT 1"),
            {"uid": str(ctx.user_id), "uid_hex": ctx.user_id.hex},
        )
        if u_chk.first() is not None:
            valid_user = ctx.user_id
    except Exception:
        valid_user = None

    ver.verified_by = valid_user
    ver.verified_at = utcnow()

    if payload.decision in ("approve", "approved"):
        ver.status = "approved_manual"
        ver.rejection_reason = None
        if payment:
            payment.status = "captured"
            payment.paid_at = utcnow()
            payment.reconciliation_status = "matched"
            payment.reconciled_at = utcnow()
            try:
                await db.execute(
                    text("UPDATE orders SET payment_status = 'paid' WHERE id = :oid OR id = :oid_hex"),
                    {"oid": str(payment.order_id), "oid_hex": payment.order_id.hex},
                )
            except Exception:
                pass
    else:
        ver.status = "rejected_mismatch"
        ver.rejection_reason = payload.rejection_reason or "تم رفض إيصال إنستاباي بواسطة الكاشير"
        if payment:
            payment.status = "failed"
            payment.failure_message = ver.rejection_reason

    await _safe_audit(
        db,
        tenant_id=ctx.tenant_id,
        actor_user_id=ctx.user_id,
        action=f"instapay.{payload.decision}",
        entity_type="instapay_verification",
        entity_id=ver.id,
        new_values={"reference_number": ver.reference_number, "status": ver.status},
        branch_id=ver.branch_id,
    )
    await db.commit()
    await db.refresh(ver)
    return _instapay_to_out(ver)


# ============================================================================
# PART B: MULTI-CHANNEL NOTIFICATIONS (`/api/v1/notifications/*`)
# ============================================================================

WHATSAPP_ARABIC_TEMPLATES: dict[str, str] = {
    "order_confirmed_ar": "أهلاً {customer_name}! تم تأكيد طلبك رقم #{order_number} وجارٍ التحضير فوراً 🔥",
    "order_in_oven_ar": "طلبك رقم #{order_number} في المطبخ الآن وسيكون جاهزاً خلال دقائق 👨‍🍳",
    "driver_en_route_ar": "الطيار في الطريق إليك الآن بطلبك رقم #{order_number}! رابط التتبع: {tracking_url} 🛵",
    "digital_receipt_ar": "شكراً لاختيارك مطعمنا! فاتورتك الرقمية للطلب #{order_number} بإجمالي {total_egp} ج.م 🧾",
    "winback_promo_ar": "وحشتنا! استخدم كود {promo_code} لخصم 15% على طلبك المباشر القادم 🎁",
}


@router.post(
    "/notifications/whatsapp",
    response_model=NotificationLogOut,
    status_code=status.HTTP_201_CREATED,
)
async def send_whatsapp_template_notification(
    payload: WhatsAppNotifyRequest,
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> NotificationLogOut:
    tpl = WHATSAPP_ARABIC_TEMPLATES.get(payload.template_code, WHATSAPP_ARABIC_TEMPLATES["order_confirmed_ar"])
    vars_safe = {
        "customer_name": payload.variables.get("customer_name", "عميلنا العزيز"),
        "order_number": payload.variables.get("order_number", "1001"),
        "tracking_url": payload.variables.get("tracking_url", "https://restoflow.eg/track"),
        "total_egp": payload.variables.get("total_egp", "0.00"),
        "promo_code": payload.variables.get("promo_code", "DIRECT15"),
    }
    rendered_ar = tpl.format(**vars_safe)

    log = NotificationLog(
        tenant_id=ctx.tenant_id,
        branch_id=payload.branch_id or ctx.branch_id,
        customer_id=payload.customer_id,
        order_id=payload.order_id,
        channel="whatsapp",
        template_code=payload.template_code,
        recipient=payload.recipient_phone,
        payload={"rendered_text_ar": rendered_ar, "variables": payload.variables},
        cost_minor=85,  # 0.85 EGP WhatsApp Business utility template cost
        provider_message_id=f"wamid.EG.{uuid.uuid4().hex[:16]}",
        status="sent",
        sent_at=utcnow(),
    )
    db.add(log)
    await db.commit()
    await db.refresh(log)
    return NotificationLogOut.model_validate(log)


@router.post("/notifications/sms/send-otp", status_code=status.HTTP_201_CREATED)
async def send_sms_otp(
    payload: SmsOtpSendRequest,
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    otp_code = f"{random.randint(100000, 999999)}"
    otp_hash = hashlib.sha256(f"{settings.SECRET_KEY}:{ctx.tenant_id}:{payload.phone}:{otp_code}".encode()).hexdigest()
    expires_at = utcnow() + timedelta(minutes=5)
    _SMS_OTP_STORE[(str(ctx.tenant_id), payload.phone.strip())] = (otp_hash, expires_at)

    log = NotificationLog(
        tenant_id=ctx.tenant_id,
        branch_id=ctx.branch_id,
        channel="sms",
        template_code=f"otp_{payload.purpose}",
        recipient=payload.phone.strip(),
        payload={"purpose": payload.purpose, "otp_masked": "******"},
        cost_minor=45,
        provider_message_id=f"sms.EG.{uuid.uuid4().hex[:12]}",
        status="sent",
        sent_at=utcnow(),
    )
    db.add(log)
    await db.commit()
    resp: dict[str, Any] = {
        "notification_id": str(log.id),
        "status": "sent",
        "expires_in_seconds": 300,
    }
    if settings.ENVIRONMENT == "development" or settings.DEBUG:
        resp["dev_otp_preview"] = otp_code
    return resp


@router.post("/notifications/sms/verify-otp")
async def verify_sms_otp(
    payload: SmsOtpVerifyRequest,
    ctx: CurrentContext = Depends(get_current_context),
) -> dict[str, Any]:
    key = (str(ctx.tenant_id), payload.phone.strip())
    record = _SMS_OTP_STORE.get(key)
    if record is None:
        raise HTTPException(status_code=400, detail="No active OTP found for this phone number")
    stored_hash, exp = record
    if utcnow() > exp:
        _SMS_OTP_STORE.pop(key, None)
        raise HTTPException(status_code=400, detail="OTP has expired")

    candidate_hash = hashlib.sha256(
        f"{settings.SECRET_KEY}:{ctx.tenant_id}:{payload.phone.strip()}:{payload.otp_code.strip()}".encode()
    ).hexdigest()
    if candidate_hash != stored_hash:
        raise HTTPException(status_code=400, detail="Invalid OTP code")

    _SMS_OTP_STORE.pop(key, None)
    return {"verified": True, "phone": payload.phone.strip()}


@router.post(
    "/notifications/push",
    response_model=NotificationLogOut,
    status_code=status.HTTP_201_CREATED,
)
async def send_pwa_push_notification(
    payload: PwaPushNotifyRequest,
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> NotificationLogOut:
    log = NotificationLog(
        tenant_id=ctx.tenant_id,
        branch_id=ctx.branch_id,
        order_id=payload.order_id,
        channel="pwa_push",
        template_code="pwa_web_push",
        recipient=payload.recipient_token_or_user,
        payload={"title_ar": payload.title_ar, "body_ar": payload.body_ar},
        cost_minor=0,
        provider_message_id=f"push.{uuid.uuid4().hex[:12]}",
        status="delivered",
        sent_at=utcnow(),
        delivered_at=utcnow(),
    )
    db.add(log)
    await db.commit()
    await db.refresh(log)
    return NotificationLogOut.model_validate(log)


@router.get("/notifications/logs", response_model=list[NotificationLogOut])
async def list_notification_logs(
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> list[NotificationLogOut]:
    rows = (
        await db.execute(
            select(NotificationLog)
            .where(NotificationLog.tenant_id == ctx.tenant_id)
            .order_by(NotificationLog.created_at.desc())
            .limit(100)
        )
    ).scalars().all()
    return [NotificationLogOut.model_validate(r) for r in rows]


# ============================================================================
# PART C: PRACTICAL AI SUITE (`/api/v1/ai/*`)
# ============================================================================


@router.post("/ai/menu-onboarding", response_model=AIMenuOnboardingResponse)
async def ai_menu_onboarding_endpoint(
    payload: AIMenuOnboardingRequest,
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> AIMenuOnboardingResponse:
    res = await ai_service.parse_menu_onboarding(
        db,
        tenant_id=ctx.tenant_id,
        branch_id=ctx.branch_id,
        user_id=ctx.user_id,
        payload=payload,
    )
    await db.commit()
    return res


@router.post("/ai/invoice-ocr", response_model=AIInvoiceOcrResponse)
async def ai_invoice_ocr_endpoint(
    payload: AIInvoiceOcrRequest,
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> AIInvoiceOcrResponse:
    if payload.branch_id is None and ctx.branch_id is not None:
        payload.branch_id = ctx.branch_id
    res = await ai_service.parse_supplier_invoice_ocr(
        db,
        tenant_id=ctx.tenant_id,
        user_id=ctx.user_id,
        payload=payload,
    )
    await db.commit()
    return res


@router.post("/ai/whatsapp-order-parse", response_model=AIWhatsAppOrderResponse)
async def ai_whatsapp_order_parse_endpoint(
    payload: AIWhatsAppOrderRequest,
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> AIWhatsAppOrderResponse:
    res = await ai_service.parse_whatsapp_egyptian_order(
        db,
        tenant_id=ctx.tenant_id,
        branch_id=payload.branch_id or ctx.branch_id,
        user_id=ctx.user_id,
        payload=payload,
    )
    await db.commit()
    return res


@router.post("/ai/upsell", response_model=AIUpsellResponse)
async def ai_cart_upsell_endpoint(
    payload: AIUpsellRequest,
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> AIUpsellResponse:
    res = await ai_service.recommend_cart_upsells(
        db,
        tenant_id=ctx.tenant_id,
        branch_id=payload.branch_id or ctx.branch_id,
        user_id=ctx.user_id,
        payload=payload,
    )
    await db.commit()
    return res


@router.get("/ai/menu-engineering", response_model=MenuEngineeringMatrixOut)
async def ai_menu_engineering_endpoint(
    branch_id: Optional[uuid.UUID] = Query(default=None),
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> MenuEngineeringMatrixOut:
    return await ai_service.compute_menu_engineering_matrix(
        db, tenant_id=ctx.tenant_id, branch_id=branch_id
    )


@router.get("/ai/staffing-forecast", response_model=RushHourForecastOut)
async def ai_staffing_forecast_endpoint(
    branch_id: Optional[uuid.UUID] = Query(default=None),
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> RushHourForecastOut:
    return await ai_service.generate_rush_hour_forecast(
        db, tenant_id=ctx.tenant_id, branch_id=branch_id or ctx.branch_id
    )


@router.get("/ai/anomalies", response_model=list[FraudAnomalyAlertOut])
async def ai_anomalies_endpoint(
    branch_id: Optional[uuid.UUID] = Query(default=None),
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> list[FraudAnomalyAlertOut]:
    return await ai_service.detect_operational_anomalies(
        db, tenant_id=ctx.tenant_id, branch_id=branch_id or ctx.branch_id
    )


@router.post("/ai/bi-ask", response_model=AIBiAskResponse)
async def ai_bi_ask_endpoint(
    payload: AIBiAskRequest,
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> AIBiAskResponse:
    try:
        res = await ai_service.ask_readonly_bi_assistant(
            db,
            tenant_id=ctx.tenant_id,
            branch_id=payload.branch_id or ctx.branch_id,
            user_id=ctx.user_id,
            payload=payload,
        )
        await db.commit()
        return res
    except HTTPException:
        await db.commit()
        raise


@router.get("/ai/jobs")
async def list_ai_jobs_and_quota(
    ctx: CurrentContext = Depends(get_current_context),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    quota, used, _ = await ai_service._get_tenant_ai_quota_state(db, ctx.tenant_id)
    rows = (
        await db.execute(
            select(AIJob)
            .where(AIJob.tenant_id == ctx.tenant_id)
            .order_by(AIJob.created_at.desc())
            .limit(50)
        )
    ).scalars().all()
    return {
        "monthly_tokens_quota": quota,
        "tokens_used_in_period": used,
        "remaining_tokens": max(0, quota - used),
        "jobs": [
            {
                "id": str(j.id),
                "job_type": j.job_type,
                "status": j.status,
                "model_provider": j.model_provider,
                "total_tokens": int(j.prompt_tokens or 0) + int(j.completion_tokens or 0),
                "pii_masked": j.pii_masked,
                "latency_ms": j.latency_ms,
                "created_at": j.created_at.isoformat(),
            }
            for j in rows
        ],
    }
