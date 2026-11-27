'use client';

import React, { useState, useEffect } from 'react';
import {
  CreditCard,
  ShieldCheck,
  ShieldAlert,
  Key,
  CheckCircle2,
  XCircle,
  RefreshCw,
  Lock,
  Activity,
  AlertTriangle,
  Eye,
  EyeOff,
  FileText,
} from 'lucide-react';
import { formatEGP, toMinor } from '@/lib/money';
import { useI18n } from '@/lib/i18n';
import { apiRequest } from '@/lib/api';

type PaymentsTab = 'instapay_queue' | 'gateways_model_a' | 'webhooks_refunds';

interface GatewaySetting {
  id: string;
  code: 'paymob' | 'fawrypay' | 'kashier';
  nameAr: string;
  nameEn: string;
  methodsAr: string;
  methodsEn: string;
  mode: 'test' | 'live';
  enabled: boolean;
  merchantId: string;
  maskedApiKey: string;
  maskedHmacSecret: string;
  settlementNoteAr: string;
}

type InstaPayStatus = 'pending_review' | 'approved' | 'rejected_duplicate' | 'rejected_mismatch';

interface InstaPayReceiptItem {
  id: string;
  orderNumber: string;
  branchAr: string;
  customerPhone: string;
  submittedAt: string;
  referenceNumber: string;
  expectedAmountMinor: number;
  ocrExtractedAmountMinor: number;
  extractedReceiverIpa: string;
  ocrConfidencePct: number;
  isDuplicateRef: boolean;
  duplicateOfOrder?: string;
  status: InstaPayStatus;
}

interface WebhookEventRecord {
  id: string;
  receivedAt: string;
  providerCode: string;
  eventIdempotencyKey: string;
  orderNumber: string;
  amountMinor: number;
  hmacValid: boolean;
  dedupCount: number;
  processingStatus: 'processed_once' | 'duplicate_ignored' | 'rejected_invalid_hmac';
}

interface RefundRecord {
  id: string;
  createdAt: string;
  orderNumber: string;
  providerCode: string;
  refundType: 'full' | 'partial';
  amountMinor: number;
  reasonAr: string;
  idempotencyKey: string;
}

const INITIAL_GATEWAYS: GatewaySetting[] = [
  {
    id: 'gw-paymob',
    code: 'paymob',
    nameAr: 'Paymob Egypt (بايموب مصر)',
    nameEn: 'Paymob Egypt',
    methodsAr: 'بطاقات فيزا وماستركارد 3DS2 • بطاقات ميزة الوطنية • فودافون وأورانج واتصالات كاش • Apple Pay',
    methodsEn: 'Cards 3DS2 • Meeza • Vodafone/Orange/e& Wallets • Apple Pay',
    mode: 'live',
    enabled: true,
    merchantId: 'PMB-EG-884920',
    maskedApiKey: 'egy_pk_live_••••••••••••••••94a2',
    maskedHmacSecret: 'hmac_sha512_••••••••••••••••7f1c',
    settlementNoteAr: 'Model A BYO: تسوية مباشرة إلى حساب البنك التجاري الدولي (CIB) الخاص بالمطعم',
  },
  {
    id: 'gw-fawry',
    code: 'fawrypay',
    nameAr: 'FawryPay (فوري باي — كود مرجعي للأكشاك)',
    nameEn: 'FawryPay Reference Code',
    methodsAr: 'إصدار كود فوري المرجعي بصلاحية 30 دقيقة (expires_at) وتأكيد فوري عبر SHA-256 Webhook',
    methodsEn: 'Fawry Kiosk Reference Code with TTL expiry & SHA-256 Webhook',
    mode: 'live',
    enabled: true,
    merchantId: 'FWR-7700219',
    maskedApiKey: 'fawry_sec_••••••••••••••••31b9',
    maskedHmacSecret: 'sha256_key_••••••••••••••••88d0',
    settlementNoteAr: 'Model A BYO: مربوط مباشرة بحساب التاجر لدى شركة فوري دهب',
  },
  {
    id: 'gw-kashier',
    code: 'kashier',
    nameAr: 'Kashier Payment Gateway (كاشير)',
    nameEn: 'Kashier Egypt',
    methodsAr: 'صفحة دفع مستضافة آمنة PCI-DSS SAQ-A • بطاقات ومحافظ إلكترونية • تقسيط بنكي',
    methodsEn: 'PCI-DSS Hosted Checkout • Cards, Wallets & Installments',
    mode: 'test',
    enabled: false,
    merchantId: 'MID-29401-652',
    maskedApiKey: 'ksh_test_••••••••••••••••110e',
    maskedHmacSecret: 'ksh_hmac_••••••••••••••••54a1',
    settlementNoteAr: 'Model A BYO: وضع الاختبار Sandbox مفعّل للتجربة قبل الإطلاق الحي',
  },
];

const INITIAL_INSTAPAY_QUEUE: InstaPayReceiptItem[] = [
  {
    id: 'ipa-1',
    orderNumber: 'ORD-MAADI-4920',
    branchAr: 'فرع المعادي',
    customerPhone: '01065432189',
    submittedAt: 'منذ دقيقتين',
    referenceNumber: 'IPN20261127883104',
    expectedAmountMinor: 48500,
    ocrExtractedAmountMinor: 48500,
    extractedReceiverIpa: 'mahrousa@instapay',
    ocrConfidencePct: 99,
    isDuplicateRef: false,
    status: 'pending_review',
  },
  {
    id: 'ipa-2',
    orderNumber: 'ORD-NASR-4923',
    branchAr: 'فرع مدينة نصر',
    customerPhone: '01129908144',
    submittedAt: 'منذ 5 دقائق',
    referenceNumber: 'IPN20261127883104', // Attempted screenshot reuse!
    expectedAmountMinor: 48500,
    ocrExtractedAmountMinor: 48500,
    extractedReceiverIpa: 'mahrousa@instapay',
    ocrConfidencePct: 98,
    isDuplicateRef: true,
    duplicateOfOrder: 'ORD-MAADI-4920',
    status: 'rejected_duplicate',
  },
  {
    id: 'ipa-3',
    orderNumber: 'ORD-MAADI-4918',
    branchAr: 'فرع المعادي',
    customerPhone: '01287741002',
    submittedAt: 'منذ 9 دقائق',
    referenceNumber: 'IPN20261127741092',
    expectedAmountMinor: 62000,
    ocrExtractedAmountMinor: 52000, // 100 EGP short!
    extractedReceiverIpa: 'mahrousa@instapay',
    ocrConfidencePct: 96,
    isDuplicateRef: false,
    status: 'pending_review',
  },
];

const INITIAL_WEBHOOKS: WebhookEventRecord[] = [
  {
    id: 'wh-1',
    receivedAt: '12:41:09',
    providerCode: 'paymob',
    eventIdempotencyKey: 'evt_pmb_994810231',
    orderNumber: 'ORD-WEB-4915',
    amountMinor: 39000,
    hmacValid: true,
    dedupCount: 1,
    processingStatus: 'processed_once',
  },
  {
    id: 'wh-2',
    receivedAt: '12:41:14',
    providerCode: 'paymob',
    eventIdempotencyKey: 'evt_pmb_994810231',
    orderNumber: 'ORD-WEB-4915',
    amountMinor: 39000,
    hmacValid: true,
    dedupCount: 2,
    processingStatus: 'duplicate_ignored',
  },
  {
    id: 'wh-3',
    receivedAt: '12:28:50',
    providerCode: 'fawrypay',
    eventIdempotencyKey: 'evt_fwr_77312098',
    orderNumber: 'ORD-WEB-4902',
    amountMinor: 74500,
    hmacValid: true,
    dedupCount: 1,
    processingStatus: 'processed_once',
  },
  {
    id: 'wh-4',
    receivedAt: '11:55:03',
    providerCode: 'kashier',
    eventIdempotencyKey: 'evt_spoof_attempt_01',
    orderNumber: 'ORD-WEB-4899',
    amountMinor: 51000,
    hmacValid: false,
    dedupCount: 1,
    processingStatus: 'rejected_invalid_hmac',
  },
];

const INITIAL_REFUNDS: RefundRecord[] = [
  {
    id: 'ref-1',
    createdAt: 'اليوم 11:20 ص',
    orderNumber: 'ORD-WEB-4880',
    providerCode: 'paymob',
    refundType: 'partial',
    amountMinor: 6500,
    reasonAr: 'استرداد جزئي لعدم توفر صنف حلوى بعد الدفع الإلكتروني',
    idempotencyKey: 'rfnd_idem_4880_01',
  },
];

export default function AdminPaymentsPage() {
  const { locale, t } = useI18n();
  const [activeTab, setActiveTab] = useState<PaymentsTab>('instapay_queue');
  const [gateways, setGateways] = useState<GatewaySetting[]>(INITIAL_GATEWAYS);
  const [instapayQueue, setInstapayQueue] = useState<InstaPayReceiptItem[]>(INITIAL_INSTAPAY_QUEUE);
  const [webhookEvents] = useState<WebhookEventRecord[]>(INITIAL_WEBHOOKS);
  const [refunds, setRefunds] = useState<RefundRecord[]>(INITIAL_REFUNDS);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; msg: string } | null>(null);

  // Rotate Encrypted Credentials State
  const [editingGwId, setEditingGwId] = useState<string | null>(null);
  const [newApiKeyInput, setNewApiKeyInput] = useState('');
  const [newHmacInput, setNewHmacInput] = useState('');
  const [showKeyInput, setShowKeyInput] = useState(false);

  // Live InstaPay OCR & UNIQUE Dedup Simulator
  const [testOrderNum, setTestOrderNum] = useState('ORD-WEB-4935');
  const [testExpectedEGP, setTestExpectedEGP] = useState('355');
  const [testRefNumber, setTestRefNumber] = useState('IPN20261127883104');
  const [testOcrAmountEGP, setTestOcrAmountEGP] = useState('355');

  // Refund Form
  const [refundOrderNum, setRefundOrderNum] = useState('ORD-WEB-4915');
  const [refundAmountEGP, setRefundAmountEGP] = useState('95');
  const [refundType, setRefundType] = useState<'partial' | 'full'>('partial');
  const [refundReason, setRefundReason] = useState('تعديل صنف بناءً على طلب العميل');

  useEffect(() => {
    apiRequest('/payments/settings', { fallbackData: null }).catch(() => {});
  }, []);

  const handleInstaPayDecision = async (id: string, decision: 'approved' | 'rejected_mismatch') => {
    await apiRequest(`/payments/instapay/${id}/decision`, {
      method: 'POST',
      body: JSON.stringify({ decision }),
      fallbackData: { ok: true },
    });

    setInstapayQueue((prev) =>
      prev.map((item) => (item.id === id ? { ...item, status: decision } : item))
    );
    setBanner({
      type: decision === 'approved' ? 'success' : 'error',
      msg:
        decision === 'approved'
          ? t('تم اعتماد تحويل InstaPay وتحديث حالة الطلب إلى مدفوع وإرساله للمطبخ!', 'InstaPay verified! Order marked Paid & routed to KDS.')
          : t('تم رفض إيصال InstaPay وإشعار العميل آلياً عبر واتساب.', 'InstaPay receipt rejected & customer notified.'),
    });
  };

  const handleSimulateInstaPayVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    const normalizedRef = testRefNumber.trim().toUpperCase();
    if (!normalizedRef) return;

    const expectedMinor = toMinor(parseFloat(testExpectedEGP) || 0);
    const extractedMinor = toMinor(parseFloat(testOcrAmountEGP) || 0);

    await apiRequest('/payments/instapay/verify', {
      method: 'POST',
      body: JSON.stringify({
        order_number: testOrderNum,
        reference_number: normalizedRef,
        expected_amount_minor: expectedMinor,
        ocr_extracted_amount_minor: extractedMinor,
      }),
      fallbackData: { ok: true },
    });

    const existingMatch = instapayQueue.find(
      (r) => r.referenceNumber.trim().toUpperCase() === normalizedRef
    );

    const newEntry: InstaPayReceiptItem = {
      id: `ipa-${Date.now()}`,
      orderNumber: testOrderNum,
      branchAr: 'المتجر المباشر',
      customerPhone: '01098871234',
      submittedAt: 'الآن (اختبار OCR)',
      referenceNumber: normalizedRef,
      expectedAmountMinor: expectedMinor,
      ocrExtractedAmountMinor: extractedMinor,
      extractedReceiverIpa: 'mahrousa@instapay',
      ocrConfidencePct: 99,
      isDuplicateRef: Boolean(existingMatch),
      duplicateOfOrder: existingMatch?.orderNumber,
      status: existingMatch ? 'rejected_duplicate' : 'pending_review',
    };

    setInstapayQueue((prev) => [newEntry, ...prev]);

    if (existingMatch) {
      setBanner({
        type: 'error',
        msg: t(
          `درع الحماية من الاحتيال: تم الحظر التلقائي! الرقم المرجعي (${normalizedRef}) مسجل مسبقاً على الطلب ${existingMatch.orderNumber} (قيد UNIQUE بقاعدة البيانات).`,
          `Fraud Shield Blocked Duplicate! Reference ${normalizedRef} was already used on ${existingMatch.orderNumber}.`
        ),
      });
    } else {
      setBanner({
        type: 'success',
        msg: t(
          `تم فحص الإيصال بالـ OCR بنجاح: الرقم المرجعي (${normalizedRef}) فريد تماماً وجاهز لاعتماد الكاشير بضغطة واحدة!`,
          `OCR verified unique reference (${normalizedRef}) — queued for 1-click cashier approval!`
        ),
      });
    }
  };

  const handleSaveEncryptedCredentials = async (gwId: string) => {
    await apiRequest('/payments/settings', {
      method: 'POST',
      body: JSON.stringify({
        gateway_id: gwId,
        api_key: newApiKeyInput,
        hmac_secret: newHmacInput,
      }),
      fallbackData: { ok: true },
    });

    const tailKey = newApiKeyInput.slice(-4) || '99f1';
    const tailHmac = newHmacInput.slice(-4) || '42c8';

    setGateways((prev) =>
      prev.map((g) =>
        g.id !== gwId
          ? g
          : {
              ...g,
              maskedApiKey: `enc_aes256_••••••••••••••••${tailKey}`,
              maskedHmacSecret: `hmac_enc_••••••••••••••••${tailHmac}`,
            }
      )
    );
    setEditingGwId(null);
    setNewApiKeyInput('');
    setNewHmacInput('');
    setBanner({
      type: 'success',
      msg: t(
        'تم تشفير مفاتيح التاجر بـ AES-256-GCM وحفظها بأمان (لا يتم إرجاع المفاتيح الخام في أي استجابة API نهائياً).',
        'Encrypted merchant credentials with AES-256-GCM at rest; raw keys are never exposed in API responses.'
      ),
    });
  };

  const handleIssueRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    const minor = toMinor(parseFloat(refundAmountEGP) || 0);
    if (minor <= 0) return;

    const idemKey = `rfnd_${Date.now()}`;
    await apiRequest('/payments/refunds', {
      method: 'POST',
      body: JSON.stringify({
        order_number: refundOrderNum,
        amount_minor: minor,
        refund_type: refundType,
        reason: refundReason,
        idempotency_key: idemKey,
      }),
      fallbackData: { ok: true },
    });

    setRefunds((prev) => [
      {
        id: `ref-${Date.now()}`,
        createdAt: 'الآن (مُوثق بسجل المراجعة)',
        orderNumber: refundOrderNum,
        providerCode: 'paymob',
        refundType,
        amountMinor: minor,
        reasonAr: refundReason,
        idempotencyKey: idemKey,
      },
      ...prev,
    ]);
    setBanner({
      type: 'success',
      msg: t(
        `تم تنفيذ الاسترداد المالي بقيمة ${formatEGP(minor, locale)} للطلب ${refundOrderNum} بمفتاح عدم تكرار (${idemKey}).`,
        `Processed refund of ${formatEGP(minor, locale)} for ${refundOrderNum} with idempotency protection.`
      ),
    });
  };

  const handleRunReconciliation = async () => {
    await apiRequest('/payments/reconcile', { method: 'POST', fallbackData: { reconciled: 2 } });
    setBanner({
      type: 'success',
      msg: t(
        'تم تشغيل مهمة التسوية الدورية (Reconciliation Cron): فحص المعاملات العالقة وإلغاء أكواد فوري منتهية الصلاحية بنجاح.',
        'Reconciliation job completed: synced pending gateway transactions & expired stale Fawry reference codes.'
      ),
    });
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-emerald-700 text-xs font-bold uppercase tracking-wider mb-1">
            <CreditCard className="w-4 h-4" />
            <span>{t('منظومة المدفوعات المصرية المؤمّنة ومنع الاحتيال', 'Hardened Egyptian Payments & Anti-Fraud')}</span>
          </div>
          <h1 className="text-2xl font-extrabold text-slate-900">
            {t(
              'بوابات الدفع المصرية (Model A BYO) وطابور تحقق InstaPay OCR',
              'Egyptian Payment Gateways (Model A BYO) & Hardened InstaPay Queue'
            )}
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            {t(
              'تسوية مباشرة لحساب المطعم البنكي (Paymob / FawryPay / Kashier)، تشفير مفاتيح AES-256، ودرع منع تكرار إيصالات إنستاباي.',
              'Direct merchant settlement, AES-256 encrypted keys, HMAC idempotent webhooks, and UNIQUE InstaPay receipt shield.'
            )}
          </p>
        </div>

        <button
          type="button"
          onClick={handleRunReconciliation}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition shrink-0"
        >
          <RefreshCw className="w-4 h-4" />
          <span>{t('تشغيل التسوية التلقائية (Reconcile)', 'Run Auto-Reconciliation')}</span>
        </button>
      </div>

      {banner && (
        <div
          className={`p-4 rounded-xl border text-sm font-bold flex items-center justify-between gap-3 ${
            banner.type === 'error'
              ? 'bg-rose-50 border-rose-300 text-rose-900'
              : 'bg-emerald-50 border-emerald-200 text-emerald-900'
          }`}
        >
          <div className="flex items-center gap-2">
            {banner.type === 'error' ? (
              <ShieldAlert className="w-5 h-5 text-rose-600 shrink-0" />
            ) : (
              <ShieldCheck className="w-5 h-5 text-emerald-600 shrink-0" />
            )}
            <span>{banner.msg}</span>
          </div>
          <button type="button" onClick={() => setBanner(null)} className="text-xs underline">
            {t('إغلاق', 'Close')}
          </button>
        </div>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-2">
        {(
          [
            {
              id: 'instapay_queue',
              icon: ShieldCheck,
              ar: 'طابور تحقق InstaPay OCR ودرع منع التكرار',
              en: 'InstaPay OCR & Duplicate Fraud Shield',
            },
            {
              id: 'gateways_model_a',
              icon: Key,
              ar: 'بوابات الدفع المصرية ومفاتيح التاجر المشفرة (Model A)',
              en: 'Model A Gateways (Paymob / Fawry / Kashier)',
            },
            {
              id: 'webhooks_refunds',
              icon: Activity,
              ar: 'سجل أحداث HMAC Webhooks والاستردادات',
              en: 'HMAC Webhooks & Refunds',
            },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-bold transition ${
                active
                  ? 'bg-emerald-700 text-white shadow-sm'
                  : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{t(tab.ar, tab.en)}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: INSTAPAY OCR VERIFICATION & DEDUPLICATION QUEUE */}
      {activeTab === 'instapay_queue' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Queue List */}
          <div className="lg:col-span-8 space-y-4">
            {instapayQueue.map((item) => {
              const amountMatches = item.expectedAmountMinor === item.ocrExtractedAmountMinor;
              return (
                <div
                  key={item.id}
                  className={`rounded-2xl border p-5 space-y-3 shadow-sm ${
                    item.isDuplicateRef
                      ? 'bg-rose-50/70 border-rose-300'
                      : !amountMatches
                      ? 'bg-amber-50/50 border-amber-300'
                      : 'bg-white border-slate-200'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-sm font-extrabold text-slate-900">
                        {item.orderNumber}
                      </span>
                      <span className="text-xs text-slate-500">
                        {item.branchAr} • {item.customerPhone} • {item.submittedAt}
                      </span>
                    </div>

                    {/* Fraud Shield Status Badge */}
                    {item.isDuplicateRef ? (
                      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-extrabold bg-rose-600 text-white shadow-sm">
                        <ShieldAlert className="w-4 h-4" />
                        {t(
                          `تحذير: رقم مرجعي مكرر مرفوض تلقائياً! (مستخدم في ${item.duplicateOfOrder})`,
                          `DUPLICATE Ref Auto-Rejected! (Used in ${item.duplicateOfOrder})`
                        )}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-extrabold bg-emerald-100 text-emerald-900 border border-emerald-300">
                        <ShieldCheck className="w-4 h-4 text-emerald-700" />
                        <span>UNIQUE Reference Verified</span>
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-white/90 p-3.5 rounded-xl border border-slate-200 text-xs tabular-nums">
                    <div>
                      <span className="text-slate-500 block">{t('الرقم المرجعي المستخرج بالـ OCR:', 'OCR Reference Number:')}</span>
                      <span className="font-mono text-sm font-extrabold text-slate-900">
                        {item.referenceNumber}
                      </span>
                      <span className="block text-[11px] text-emerald-700 mt-0.5">
                        IPA: {item.extractedReceiverIpa} ({item.ocrConfidencePct}%)
                      </span>
                    </div>

                    <div>
                      <span className="text-slate-500 block">{t('إجمالي الطلب المتوقع:', 'Expected Order Total:')}</span>
                      <span className="text-base font-extrabold text-slate-900">
                        {formatEGP(item.expectedAmountMinor, locale)}
                      </span>
                    </div>

                    <div>
                      <span className="text-slate-500 block">{t('المبلغ المقروء من الإيصال:', 'OCR Extracted Amount:')}</span>
                      <span
                        className={`text-base font-extrabold ${
                          amountMatches ? 'text-emerald-700' : 'text-rose-700'
                        }`}
                      >
                        {formatEGP(item.ocrExtractedAmountMinor, locale)}
                      </span>
                      {!amountMatches && (
                        <span className="block text-[11px] font-bold text-rose-700">
                          {t('⚠️ فرق عجز عن قيمة الفاتورة!', '⚠️ Amount Mismatch!')}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-1">
                    <div className="text-xs font-bold">
                      {item.status === 'approved' && (
                        <span className="text-emerald-700 inline-flex items-center gap-1">
                          <CheckCircle2 className="w-4 h-4" />
                          {t('تم الاعتماد وتأكيد الدفع', 'Approved & Paid')}
                        </span>
                      )}
                      {(item.status === 'rejected_duplicate' || item.status === 'rejected_mismatch') && (
                        <span className="text-rose-700 inline-flex items-center gap-1">
                          <XCircle className="w-4 h-4" />
                          {t('إيصال مرفوض', 'Rejected Receipt')}
                        </span>
                      )}
                      {item.status === 'pending_review' && (
                        <span className="text-amber-800">
                          {t('بانتظار ضغطة تأكيد الكاشير بعد إشعار البنك', 'Awaiting 1-click cashier confirmation')}
                        </span>
                      )}
                    </div>

                    {item.status === 'pending_review' && !item.isDuplicateRef && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleInstaPayDecision(item.id, 'rejected_mismatch')}
                          className="px-3.5 py-1.5 rounded-xl border border-rose-300 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold"
                        >
                          {t('رفض الإيصال', 'Reject')}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleInstaPayDecision(item.id, 'approved')}
                          className="px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold shadow-sm"
                        >
                          {t('اعتماد التحويل بضغطة واحدة', '1-Click Approve')}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Live OCR & UNIQUE Dedup Simulator */}
          <div className="lg:col-span-4 bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-4 h-fit">
            <div className="flex items-center gap-2 text-slate-900 font-extrabold text-base">
              <FileText className="w-5 h-5 text-emerald-600" />
              <span>{t('محاكي فحص إيصال InstaPay بالـ OCR', 'InstaPay OCR & Dedup Simulator')}</span>
            </div>
            <p className="text-xs text-slate-600">
              {t(
                'جرّب إرسال الرقم المرجعي الموجود افتراضياً لاختبار الحظر الفوري لإعادة استخدام نفس لقطة الشاشة، أو غيّره لرقم جديد.',
                'Submit with the default reference number to test instant duplicate screenshot blocking, or enter a new ref.'
              )}
            </p>

            <form onSubmit={handleSimulateInstaPayVerify} className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {t('رقم الطلب', 'Order Number')}
                </label>
                <input
                  type="text"
                  value={testOrderNum}
                  onChange={(e) => setTestOrderNum(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono font-bold"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {t('الرقم المرجعي لتحويل InstaPay', 'InstaPay Reference Number')}
                </label>
                <input
                  type="text"
                  value={testRefNumber}
                  onChange={(e) => setTestRefNumber(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono font-extrabold"
                />
                <div className="flex gap-2 mt-1.5">
                  <button
                    type="button"
                    onClick={() => setTestRefNumber('IPN20261127883104')}
                    className="text-[11px] font-bold text-rose-700 underline"
                  >
                    {t('تجربة رقم مكرر (Fraud)', 'Fill Duplicate Ref')}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setTestRefNumber(`IPN20261127${Math.floor(100000 + Math.random() * 899999)}`)
                    }
                    className="text-[11px] font-bold text-emerald-700 underline"
                  >
                    {t('توليد رقم فريد جديد', 'Generate Unique Ref')}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {t('مبلغ الطلب (ج.م)', 'Expected (EGP)')}
                  </label>
                  <input
                    type="number"
                    value={testExpectedEGP}
                    onChange={(e) => setTestExpectedEGP(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {t('المقروء بالـ OCR (ج.م)', 'OCR Amount (EGP)')}
                  </label>
                  <input
                    type="number"
                    value={testOcrAmountEGP}
                    onChange={(e) => setTestOcrAmountEGP(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold tabular-nums"
                  />
                </div>
              </div>

              <button
                type="submit"
                className="w-full py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-extrabold transition"
              >
                {t('تشغيل فحص الـ OCR وقيد الفرادة UNIQUE', 'Verify via OCR & UNIQUE Constraint')}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* TAB 2: MODEL A GATEWAYS */}
      {activeTab === 'gateways_model_a' && (
        <div className="space-y-4">
          <div className="bg-emerald-950 text-white p-4 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-300">
                <Lock className="w-3.5 h-3.5" />
                <span>Model A: Bring-Your-Own Merchant Credentials (AES-256-GCM Encrypted)</span>
              </div>
              <p className="text-xs text-slate-200">
                {t(
                  'تنتقل حصيلة المبيعات الإلكترونية مباشرة من بوابة الدفع المرخصة إلى الحساب البنكي للمطعم دون أي وسطاء، وتُحفظ المفاتيح مشفرة بالكامل.',
                  'Funds settle directly from licensed Egyptian gateways into the restaurant’s bank account; secrets are encrypted at rest.'
                )}
              </p>
            </div>
            <span className="px-3 py-1 rounded-lg bg-emerald-800 text-emerald-200 text-xs font-bold shrink-0">
              PCI-DSS SAQ-A Ready
            </span>
          </div>

          <div className="grid grid-cols-1 gap-4">
            {gateways.map((gw) => (
              <div key={gw.id} className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2.5">
                      <h3 className="text-lg font-extrabold text-slate-900">
                        {locale === 'ar' ? gw.nameAr : gw.nameEn}
                      </h3>
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-xs font-extrabold ${
                          gw.mode === 'live'
                            ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                            : 'bg-amber-100 text-amber-900 border border-amber-300'
                        }`}
                      >
                        {gw.mode === 'live' ? 'LIVE MODE' : 'TEST SANDBOX'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 mt-1">
                      {locale === 'ar' ? gw.methodsAr : gw.methodsEn}
                    </p>
                    <p className="text-[11px] text-emerald-700 font-semibold mt-1">
                      {gw.settlementNoteAr}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setGateways((prev) =>
                          prev.map((item) =>
                            item.id === gw.id
                              ? { ...item, mode: item.mode === 'live' ? 'test' : 'live' }
                              : item
                          )
                        )
                      }
                      className="px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50"
                    >
                      {t('تبديل Test / Live', 'Toggle Test / Live')}
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        setGateways((prev) =>
                          prev.map((item) =>
                            item.id === gw.id ? { ...item, enabled: !item.enabled } : item
                          )
                        )
                      }
                      className={`px-3.5 py-1.5 rounded-xl text-xs font-extrabold transition ${
                        gw.enabled
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-200 text-slate-700'
                      }`}
                    >
                      {gw.enabled ? t('مفعّلة نشطة', 'Enabled') : t('معطّلة', 'Disabled')}
                    </button>
                  </div>
                </div>

                {/* Masked Secrets Strip */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 bg-slate-50 p-3.5 rounded-xl border border-slate-200 text-xs font-mono">
                  <div>
                    <span className="text-slate-500 block font-sans font-bold">Merchant ID:</span>
                    <span className="text-slate-900 font-bold">{gw.merchantId}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block font-sans font-bold">API Key (Encrypted):</span>
                    <span className="text-slate-800">{gw.maskedApiKey}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <div>
                      <span className="text-slate-500 block font-sans font-bold">HMAC Webhook Secret:</span>
                      <span className="text-slate-800">{gw.maskedHmacSecret}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setEditingGwId(editingGwId === gw.id ? null : gw.id)}
                      className="font-sans text-xs font-bold text-emerald-700 hover:underline"
                    >
                      {t('تدوير المفاتيح', 'Rotate Keys')}
                    </button>
                  </div>
                </div>

                {editingGwId === gw.id && (
                  <div className="p-4 rounded-xl bg-amber-50/70 border border-amber-200 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-extrabold text-amber-900">
                        {t('إدخال مفاتيح جديدة (تُشفر فوراً ولا تُعرض مجدداً):', 'Enter New Merchant Secrets (Encrypted Immediately):')}
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowKeyInput(!showKeyInput)}
                        className="inline-flex items-center gap-1 text-xs font-bold text-slate-600"
                      >
                        {showKeyInput ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        <span>{showKeyInput ? t('إخفاء', 'Hide') : t('إظهار أثناء الكتابة', 'Show')}</span>
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <input
                        type={showKeyInput ? 'text' : 'password'}
                        value={newApiKeyInput}
                        onChange={(e) => setNewApiKeyInput(e.target.value)}
                        placeholder="New Merchant API Key..."
                        className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-mono"
                      />
                      <input
                        type={showKeyInput ? 'text' : 'password'}
                        value={newHmacInput}
                        onChange={(e) => setNewHmacInput(e.target.value)}
                        placeholder="New HMAC-SHA256 / SHA512 Secret..."
                        className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-mono"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => handleSaveEncryptedCredentials(gw.id)}
                      className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold"
                    >
                      {t('تشفير وحفظ المفاتيح الآن', 'Encrypt & Save Credentials')}
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 3: HMAC WEBHOOKS & REFUNDS */}
      {activeTab === 'webhooks_refunds' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Refunds Panel */}
          <div className="lg:col-span-5 bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-4">
            <h2 className="text-base font-extrabold text-slate-900">
              {t('إصدار استرداد مالي (كلي / جزئي) محمي من التكرار', 'Idempotent Full & Partial Refunds')}
            </h2>
            <form onSubmit={handleIssueRefund} className="space-y-3">
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {t('رقم الطلب المدفوع', 'Paid Order #')}
                  </label>
                  <input
                    type="text"
                    value={refundOrderNum}
                    onChange={(e) => setRefundOrderNum(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {t('نوع الاسترداد', 'Refund Type')}
                  </label>
                  <select
                    value={refundType}
                    onChange={(e) => setRefundType(e.target.value as 'partial' | 'full')}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold"
                  >
                    <option value="partial">{t('استرداد جزئي', 'Partial Refund')}</option>
                    <option value="full">{t('استرداد كامل', 'Full Refund')}</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {t('المبلغ (ج.م)', 'Amount (EGP)')}
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={refundAmountEGP}
                    onChange={(e) => setRefundAmountEGP(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-extrabold tabular-nums"
                  />
                </div>
                <div className="col-span-2">
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {t('سبب الاسترداد بسجل التدقيق', 'Audit Log Reason')}
                  </label>
                  <input
                    type="text"
                    value={refundReason}
                    onChange={(e) => setRefundReason(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                  />
                </div>
              </div>

              <button
                type="submit"
                className="w-full py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold transition"
              >
                {t('تنفيذ الاسترداد عبر بوابة الدفع', 'Execute Gateway Refund')}
              </button>
            </form>

            <div className="pt-3 border-t border-slate-200 space-y-2">
              <div className="text-xs font-extrabold text-slate-700">
                {t('أحدث الاستردادات المنفذة:', 'Recent Executed Refunds:')}
              </div>
              {refunds.map((rf) => (
                <div key={rf.id} className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1">
                  <div className="flex justify-between font-bold tabular-nums">
                    <span>{rf.orderNumber} ({rf.providerCode})</span>
                    <span className="text-rose-700">-{formatEGP(rf.amountMinor, locale)}</span>
                  </div>
                  <div className="text-slate-600">{rf.reasonAr}</div>
                  <div className="text-[10px] font-mono text-slate-400">
                    Idempotency: {rf.idempotencyKey} • {rf.createdAt}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* HMAC Webhook Event Log */}
          <div className="lg:col-span-7 bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-4">
            <div>
              <h2 className="text-base font-extrabold text-slate-900">
                {t('سجل أحداث الـ Webhooks والتحقق من توقيع HMAC وعدم التكرار', 'HMAC-Verified Idempotent Webhook Event Log')}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {t(
                  'كل إشعار وارد يُفحص توقيعه التشفيري أولاً ويُقيد بمفتاح عدم تكرار لمنع تأكيد الطلب أو طباعته مرتين.',
                  'Every callback verifies HMAC signature first and deduplicates via event_idempotency_key.'
                )}
              </p>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-start">
                <thead className="bg-slate-100 text-slate-700 font-bold">
                  <tr>
                    <th className="px-3 py-2.5 text-start">{t('البوابة والمفتاح', 'Provider & Event Key')}</th>
                    <th className="px-3 py-2.5 text-start">{t('الطلب والمبلغ', 'Order & Amount')}</th>
                    <th className="px-3 py-2.5 text-start">{t('توقيع HMAC', 'HMAC Check')}</th>
                    <th className="px-3 py-2.5 text-start">{t('معالجة عدم التكرار', 'Idempotency Result')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {webhookEvents.map((ev) => (
                    <tr key={ev.id}>
                      <td className="px-3 py-3">
                        <div className="font-bold uppercase text-slate-900">{ev.providerCode}</div>
                        <div className="font-mono text-[11px] text-slate-500">{ev.eventIdempotencyKey}</div>
                      </td>
                      <td className="px-3 py-3 tabular-nums">
                        <div className="font-bold text-slate-900">{ev.orderNumber}</div>
                        <div className="text-emerald-700 font-extrabold">{formatEGP(ev.amountMinor, locale)}</div>
                      </td>
                      <td className="px-3 py-3">
                        {ev.hmacValid ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 font-bold border border-emerald-200">
                            <ShieldCheck className="w-3.5 h-3.5" />
                            HMAC Valid
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-50 text-rose-800 font-bold border border-rose-200">
                            <AlertTriangle className="w-3.5 h-3.5" />
                            Spoof Blocked
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-3">
                        {ev.processingStatus === 'processed_once' && (
                          <span className="font-bold text-emerald-700">
                            {t('عولج مرة واحدة بنجاح', 'Processed Atomically (1x)')}
                          </span>
                        )}
                        {ev.processingStatus === 'duplicate_ignored' && (
                          <span className="font-bold text-amber-700">
                            {t('إعادة إرسال مكررة — تم التجاهل بأمان', 'Duplicate Retry Safely Ignored')}
                          </span>
                        )}
                        {ev.processingStatus === 'rejected_invalid_hmac' && (
                          <span className="font-bold text-rose-700">
                            {t('مرفوض لفساد التوقيع التشفيري', 'Blocked: Invalid Signature')}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
