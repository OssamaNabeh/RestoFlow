'use client';

import React, { useState, useEffect } from 'react';
import {
  QrCode,
  Award,
  Gift,
  MessageSquare,
  Star,
  TrendingUp,
  CheckCircle2,
  Sparkles,
  Send,
  Plus,
} from 'lucide-react';
import { formatEGP, toMinor } from '@/lib/money';
import { useI18n } from '@/lib/i18n';
import { apiRequest } from '@/lib/api';

type LoyaltyTab = 'aggregator_qr' | 'tiers_points' | 'smart_coupons' | 'reviews_ai';

interface AggregatorCampaign {
  aggregator: 'talabat' | 'elmenus';
  labelAr: string;
  labelEn: string;
  commissionPct: number;
  promoCode: string;
  discountPct: number;
  convertedCustomersCount: number;
  directOrdersRevenueMinor: number;
  savedCommissionsMinor: number;
}

interface ConditionalCoupon {
  id: string;
  code: string;
  ruleType: 'winback_30d' | 'first_direct_order' | 'min_basket_happy_hour';
  titleAr: string;
  titleEn: string;
  discountLabelAr: string;
  minBasketMinor: number;
  redemptions: number;
  active: boolean;
}

interface CustomerReview {
  id: string;
  customerName: string;
  orderNumber: string;
  branchAr: string;
  rating: number;
  commentAr: string;
  sentiment: 'positive' | 'neutral' | 'negative';
  aiTopicsAr: string[];
  replyAr?: string;
}

const INITIAL_AGGREGATOR_CAMPAIGNS: AggregatorCampaign[] = [
  {
    aggregator: 'talabat',
    labelAr: 'طلبات (Talabat)',
    labelEn: 'Talabat',
    commissionPct: 26,
    promoCode: 'DIRECT15',
    discountPct: 15,
    convertedCustomersCount: 214,
    directOrdersRevenueMinor: 11840000, // 118,400 EGP
    savedCommissionsMinor: 1742000, // 17,420 EGP net saved!
  },
  {
    aggregator: 'elmenus',
    labelAr: 'المنيوز (Elmenus)',
    labelEn: 'Elmenus',
    commissionPct: 23,
    promoCode: 'MAHROUSA15',
    discountPct: 15,
    convertedCustomersCount: 104,
    directOrdersRevenueMinor: 5620000, // 56,200 EGP
    savedCommissionsMinor: 743000, // 7,430 EGP net saved!
  },
];

const INITIAL_COUPONS: ConditionalCoupon[] = [
  {
    id: 'cpn-1',
    code: 'WINBACK20',
    ruleType: 'winback_30d',
    titleAr: 'حملة استعادة العملاء المنقطعين منذ 30 يوماً (Win-Back)',
    titleEn: '30-Day Inactive Customer Win-Back',
    discountLabelAr: 'خصم 20% + توصيل مجاني',
    minBasketMinor: 25000,
    redemptions: 89,
    active: true,
  },
  {
    id: 'cpn-2',
    code: 'FIRST50',
    ruleType: 'first_direct_order',
    titleAr: 'هدية أول طلب عبر الموقع المباشر للمطعم',
    titleEn: 'First Direct Website Order Welcome',
    discountLabelAr: 'خصم فوري 50 ج.م',
    minBasketMinor: 22000,
    redemptions: 342,
    active: true,
  },
  {
    id: 'cpn-3',
    code: 'HAPPY15',
    ruleType: 'min_basket_happy_hour',
    titleAr: 'عرض ساعات الهدوء (3 عصراً – 6 مساءً)',
    titleEn: 'Afternoon Off-Peak Happy Hour (3–6 PM)',
    discountLabelAr: 'خصم 15% للسلات فوق 300 ج.م',
    minBasketMinor: 30000,
    redemptions: 64,
    active: true,
  },
];

const INITIAL_REVIEWS: CustomerReview[] = [
  {
    id: 'rev-1',
    customerName: 'مروان عبد الرحمن',
    orderNumber: 'ORD-WEB-4908',
    branchAr: 'فرع المعادي',
    rating: 5,
    commentAr: 'الشاورما السوري وصلت سخنة جداً والتومية طعمها خطير، والطلب من موقعكم أوفر بكتير من الأبلكيشن!',
    sentiment: 'positive',
    aiTopicsAr: ['سخونة الطعام', 'جودة صوص الثومية', 'توفير الطلب المباشر'],
    replyAr: 'ألف هنا يا أستاذ مروان! تنورنا دايماً ونقاط ولائك اتضافت لحسابك.',
  },
  {
    id: 'rev-2',
    customerName: 'نهى الكيلاني',
    orderNumber: 'ORD-NASR-4895',
    branchAr: 'فرع مدينة نصر',
    rating: 2,
    commentAr: 'الأكل طعمه حلو بس الطيار اتأخر 20 دقيقة عن الموعد وعلبة التومية الإضافية مكنتش موجودة في الشنطة.',
    sentiment: 'negative',
    aiTopicsAr: ['تأخير التوصيل', 'نقص إضافات مدفوعة'],
  },
];

/** Deterministic visual QR matrix SVG for thermal receipt preview */
function ReceiptQrSvg({ seed }: { seed: string }) {
  const cells = 13;
  const hash = seed.split('').reduce((acc, ch, i) => acc + ch.charCodeAt(0) * (i + 7), 19);
  const isCorner = (r: number, c: number) =>
    (r < 4 && c < 4) || (r < 4 && c >= cells - 4) || (r >= cells - 4 && c < 4);

  return (
    <svg viewBox={`0 0 ${cells} ${cells}`} className="w-28 h-28 mx-auto bg-white p-1.5 rounded border border-slate-300">
      {Array.from({ length: cells }).map((_, r) =>
        Array.from({ length: cells }).map((__, c) => {
          let filled = false;
          if (isCorner(r, c)) {
            const localR = r >= cells - 4 ? r - (cells - 4) : r;
            const localC = c >= cells - 4 ? c - (cells - 4) : c;
            filled =
              localR === 0 ||
              localR === 3 ||
              localC === 0 ||
              localC === 3 ||
              (localR >= 1 && localR <= 2 && localC >= 1 && localC <= 2);
          } else {
            filled = ((r * 17 + c * 31 + hash) % 7) < 3;
          }
          return filled ? (
            <rect key={`${r}-${c}`} x={c} y={r} width={1} height={1} fill="#0f172a" />
          ) : null;
        })
      )}
    </svg>
  );
}

export default function AdminLoyaltyPage() {
  const { locale, t } = useI18n();
  const [activeTab, setActiveTab] = useState<LoyaltyTab>('aggregator_qr');
  const [campaigns, setCampaigns] = useState<AggregatorCampaign[]>(INITIAL_AGGREGATOR_CAMPAIGNS);
  const [selectedAgg, setSelectedAgg] = useState<'talabat' | 'elmenus'>('talabat');
  const [coupons, setCoupons] = useState<ConditionalCoupon[]>(INITIAL_COUPONS);
  const [reviews, setReviews] = useState<CustomerReview[]>(INITIAL_REVIEWS);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [banner, setBanner] = useState<string | null>(null);

  // Loyalty Rule Config
  const [pointsPer10EGP, setPointsPer10EGP] = useState<number>(1);
  const [redemption100PtsEGP, setRedemption100PtsEGP] = useState<number>(25);

  // New Smart Coupon Form
  const [newCode, setNewCode] = useState('');
  const [newRuleType, setNewRuleType] = useState<ConditionalCoupon['ruleType']>('winback_30d');
  const [newDiscountText, setNewDiscountText] = useState('خصم 20% فوري');
  const [newMinBasketEGP, setNewMinBasketEGP] = useState('250');

  useEffect(() => {
    apiRequest('/analytics/aggregator-roi', { fallbackData: null }).catch(() => {});
  }, []);

  const activeCampaign =
    campaigns.find((c) => c.aggregator === selectedAgg) || campaigns[0];

  const totalSavedCommissionsMinor = campaigns.reduce(
    (sum, c) => sum + c.savedCommissionsMinor,
    0
  );
  const totalConvertedCustomers = campaigns.reduce(
    (sum, c) => sum + c.convertedCustomersCount,
    0
  );

  const handleUpdateCampaign = (field: 'discountPct' | 'promoCode', val: string | number) => {
    setCampaigns((prev) =>
      prev.map((c) => (c.aggregator === selectedAgg ? { ...c, [field]: val } : c))
    );
  };

  const handleSaveQrEngine = async () => {
    await apiRequest('/coupons', {
      method: 'POST',
      body: JSON.stringify({
        code: activeCampaign.promoCode,
        discount_pct: activeCampaign.discountPct,
        is_aggregator_converter: true,
        source_aggregator: activeCampaign.aggregator,
      }),
      fallbackData: { ok: true },
    });
    setBanner(
      t(
        `تم تفعيل طباعة رمز QR التحويلي (${activeCampaign.promoCode} بخصم ${activeCampaign.discountPct}%) تلقائياً في ذيل جميع إيصالات ${activeCampaign.labelAr}!`,
        `Activated automatic thermal QR footer (${activeCampaign.promoCode} - ${activeCampaign.discountPct}% OFF) on all ${activeCampaign.labelEn} receipts!`
      )
    );
  };

  const handleCreateSmartCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCode.trim()) return;

    const titles: Record<ConditionalCoupon['ruleType'], { ar: string; en: string }> = {
      winback_30d: {
        ar: 'حملة استعادة عملاء منقطعين منذ 30 يوماً',
        en: 'Win-Back Inactive 30d Customers',
      },
      first_direct_order: {
        ar: 'خصم ترحيبي لأول طلب مباشر',
        en: 'First Direct Order Promo',
      },
      min_basket_happy_hour: {
        ar: 'عرض شرطي حسب الحد الأدنى للسلة',
        en: 'Minimum Basket Conditional Offer',
      },
    };

    const created: ConditionalCoupon = {
      id: `cpn-${Date.now()}`,
      code: newCode.trim().toUpperCase(),
      ruleType: newRuleType,
      titleAr: titles[newRuleType].ar,
      titleEn: titles[newRuleType].en,
      discountLabelAr: newDiscountText,
      minBasketMinor: toMinor(parseFloat(newMinBasketEGP) || 0),
      redemptions: 0,
      active: true,
    };

    setCoupons((prev) => [created, ...prev]);
    setNewCode('');
    setBanner(t(`تم إنشاء وتفعيل الكوبون الذكي (${created.code}) بنجاح!`, `Created smart coupon (${created.code})!`));
  };

  const handleSendReviewReply = (revId: string, attachCompensation: boolean) => {
    const draft = replyDrafts[revId]?.trim();
    if (!draft) return;

    const finalReply = attachCompensation
      ? `${draft} (تم إرسال كوبون تعويض خاص CARE25 بخصم 25% على واتساب العميل)`
      : draft;

    setReviews((prev) =>
      prev.map((r) => (r.id === revId ? { ...r, replyAr: finalReply } : r))
    );
    setReplyDrafts((prev) => ({ ...prev, [revId]: '' }));
    setBanner(
      t(
        'تم نشر رد إدارة المطعم وإرسال إشعار فوري للعميل عبر واتساب!',
        'Published restaurant reply & sent WhatsApp notification to customer!'
      )
    );
  };

  return (
    <div className="space-y-6">
      {/* ROI Hero Banner */}
      <div className="bg-gradient-to-l from-emerald-950 via-emerald-900 to-slate-900 text-white p-6 rounded-2xl shadow-md">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-800/80 text-emerald-200 text-xs font-bold">
              <Sparkles className="w-3.5 h-3.5" />
              <span>{t('محرّك استعادة العملاء وتوفير عمولات التطبيقات (20%–30%)', 'Aggregator-to-Direct Commission Saver Engine')}</span>
            </div>
            <h1 className="text-2xl font-extrabold">
              {t(
                'الولاء، محرّك QR لتحويل عملاء التطبيقات، والتقييمات الذكية',
                'Loyalty Tiers, Aggregator-to-Direct QR Engine & AI Reviews'
              )}
            </h1>
            <p className="text-xs text-emerald-100/90 max-w-2xl">
              {t(
                'حوّل كل طلب قادم من طلبات أو المنيوز إلى عميل مباشر دائم بعمولة 0% عبر طباعة كود QR مخصص أسفل الإيصال الحراري.',
                'Convert aggregator orders into zero-commission direct web customers automatically via printed thermal QR receipts.'
              )}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3 shrink-0">
            <div className="bg-white/10 backdrop-blur px-4 py-3 rounded-xl border border-white/15 tabular-nums">
              <div className="text-[11px] text-emerald-200 font-bold">
                {t('إجمالي العمولات الموفّرة هذا الشهر', 'Total Saved Commissions')}
              </div>
              <div className="text-2xl font-extrabold text-amber-300 mt-0.5">
                {formatEGP(totalSavedCommissionsMinor, locale)}
              </div>
              <div className="text-[11px] text-emerald-200 mt-0.5">
                {t('أكثر من اشتراكك الشهري بـ 18 ضعفاً!', '18× your monthly SaaS plan!')}
              </div>
            </div>

            <div className="bg-white/10 backdrop-blur px-4 py-3 rounded-xl border border-white/15 tabular-nums">
              <div className="text-[11px] text-emerald-200 font-bold">
                {t('العملاء المحوّلون للمتجر المباشر', 'Converted Direct Customers')}
              </div>
              <div className="text-2xl font-extrabold text-white mt-0.5">
                {totalConvertedCustomers} {t('عميل', 'guests')}
              </div>
              <div className="text-[11px] text-emerald-200 mt-0.5">
                {t('بعمولة 0% وملكية كاملة للبيانات', '0% commission & full CRM ownership')}
              </div>
            </div>
          </div>
        </div>
      </div>

      {banner && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 px-4 py-3 rounded-xl text-sm font-bold flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            <span>{banner}</span>
          </div>
          <button type="button" onClick={() => setBanner(null)} className="text-xs underline">
            {t('إغلاق', 'Dismiss')}
          </button>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-2">
        {(
          [
            {
              id: 'aggregator_qr',
              icon: QrCode,
              ar: 'مولّد QR إيصالات التطبيقات وعائد التوفير (ROI)',
              en: 'Aggregator-to-Direct QR & ROI',
            },
            {
              id: 'tiers_points',
              icon: Award,
              ar: 'مستويات ونقاط الولاء (Bronze / Silver / Gold)',
              en: 'Loyalty Points & Tiers',
            },
            {
              id: 'smart_coupons',
              icon: Gift,
              ar: 'الكوبونات الشرطية الذكية (Win-Back 30d)',
              en: 'Smart Conditional Coupons',
            },
            {
              id: 'reviews_ai',
              icon: MessageSquare,
              ar: 'تقييمات العملاء وتحليل المشاعر بالـ AI',
              en: 'Customer Reviews & AI Sentiment',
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

      {/* TAB 1: AGGREGATOR-TO-DIRECT QR GENERATOR & LIVE THERMAL PREVIEW */}
      {activeTab === 'aggregator_qr' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-5">
            <h2 className="text-lg font-extrabold text-slate-900">
              {t('تخصيص عرض التحويل لكل منصة توصيل خارجية', 'Customize Conversion Promo per Aggregator')}
            </h2>

            <div className="grid grid-cols-2 gap-3">
              {campaigns.map((camp) => (
                <button
                  key={camp.aggregator}
                  type="button"
                  onClick={() => setSelectedAgg(camp.aggregator)}
                  className={`p-4 rounded-xl border text-start transition ${
                    selectedAgg === camp.aggregator
                      ? 'border-emerald-600 bg-emerald-50/70'
                      : 'border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-extrabold text-slate-900">
                      {locale === 'ar' ? camp.labelAr : camp.labelEn}
                    </span>
                    <span className="text-xs font-bold text-rose-700 bg-rose-50 px-2 py-0.5 rounded border border-rose-200 tabular-nums">
                      {t('عمولة', 'Comm.')} {camp.commissionPct}%
                    </span>
                  </div>
                  <div className="text-xs text-slate-600 mt-2 tabular-nums">
                    {t('تم توفير:', 'Saved:')}{' '}
                    <strong className="text-emerald-700">
                      {formatEGP(camp.savedCommissionsMinor, locale)}
                    </strong>{' '}
                    ({camp.convertedCustomersCount} {t('عميل محوّل', 'converted')})
                  </div>
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {t('كود الخصم المطبوع على الإيصال', 'Printed Promo Code')}
                </label>
                <input
                  type="text"
                  value={activeCampaign.promoCode}
                  onChange={(e) => handleUpdateCampaign('promoCode', e.target.value.toUpperCase())}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 font-mono font-extrabold text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {t('نسبة الخصم الترحيبي على الموقع المباشر (%)', 'Direct Storefront Discount (%)')}
                </label>
                <input
                  type="number"
                  min={5}
                  max={40}
                  value={activeCampaign.discountPct}
                  onChange={(e) =>
                    handleUpdateCampaign('discountPct', parseInt(e.target.value, 10) || 15)
                  }
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 font-extrabold text-sm tabular-nums"
                />
              </div>
            </div>

            <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 text-xs space-y-1.5 tabular-nums">
              <div className="font-extrabold text-slate-800 flex items-center gap-1.5">
                <TrendingUp className="w-4 h-4 text-emerald-600" />
                <span>{t('اقتصاديات التحويل على كل طلب بقيمة 400 ج.م:', 'Unit Economics on a 400 EGP Order:')}</span>
              </div>
              <p className="text-slate-600">
                • {t('عمولة المنصة الوسيطة التي كنت تخسرها:', 'Aggregator commission lost:')}{' '}
                <strong className="text-rose-700">
                  {formatEGP(40000 * (activeCampaign.commissionPct / 100), locale)}
                </strong>
              </p>
              <p className="text-slate-600">
                • {t('توفيرك الصافي الفوري من أول طلب مباشر (ويصبح 100% في الطلبات التالية):', 'Immediate net savings on 1st order (and 100% thereafter):')}{' '}
                <strong className="text-emerald-700">
                  {formatEGP(
                    40000 * ((activeCampaign.commissionPct - activeCampaign.discountPct) / 100),
                    locale
                  )}
                </strong>
              </p>
            </div>

            <button
              type="button"
              onClick={handleSaveQrEngine}
              className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-extrabold shadow-sm transition"
            >
              {t('حفظ وتفعيل الطباعة التلقائية على طابعات ESC/POS', 'Save & Enable Auto ESC/POS QR Footer')}
            </button>
          </div>

          {/* Live 80mm Thermal Receipt Footer Preview */}
          <div className="lg:col-span-5 bg-slate-100 p-6 rounded-2xl border border-slate-200 flex flex-col items-center justify-center">
            <div className="text-xs font-bold text-slate-500 mb-3 uppercase">
              {t('معاينة حية لذيل الإيصال الحراري (80mm ESC/POS)', 'Live 80mm Thermal Receipt Footer Preview')}
            </div>

            <div className="w-full max-w-xs bg-white p-5 rounded-lg shadow-md border-t-4 border-dashed border-slate-300 text-center font-mono text-xs space-y-3 text-slate-900">
              <div className="font-sans font-extrabold text-sm border-b border-dashed border-slate-300 pb-2">
                مشويات ومطبخ المحروسة
              </div>
              <div className="flex justify-between text-[11px] text-slate-600">
                <span>قناة الطلب: {activeCampaign.labelAr}</span>
                <span>#4921</span>
              </div>
              <div className="border-y border-dashed border-slate-300 py-3 font-sans space-y-2 bg-amber-50/50 rounded">
                <div className="font-extrabold text-sm text-slate-900">
                  وفّر {activeCampaign.discountPct}% في طلبك الجاي! 🎁
                </div>
                <p className="text-[11px] text-slate-700 px-2 leading-relaxed">
                  امسح الكود واطلب مباشرة من موقعنا الرسمي بدون رسوم خدمة إضافية وتوصيل أسرع!
                </p>
                <ReceiptQrSvg seed={`${activeCampaign.aggregator}-${activeCampaign.promoCode}-${activeCampaign.discountPct}`} />
                <div className="font-mono font-extrabold text-xs bg-slate-900 text-amber-300 inline-block px-3 py-1 rounded">
                  CODE: {activeCampaign.promoCode}
                </div>
                <div className="text-[10px] text-slate-500 font-mono">
                  /store/demo-grill?promo={activeCampaign.promoCode}&src={activeCampaign.aggregator}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: LOYALTY POINTS & TIERS */}
      {activeTab === 'tiers_points' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {[
              {
                tierAr: 'المستوى البرونزي (Bronze)',
                tierEn: 'Bronze Tier',
                spendAr: 'من أول طلب مباشر',
                members: 1420,
                perksAr: 'نقطة لكل 10 ج.م • عروض أعياد الميلاد',
                cls: 'border-amber-300 bg-amber-50/40',
              },
              {
                tierAr: 'المستوى الفضي (Silver)',
                tierEn: 'Silver Tier',
                spendAr: 'إجمالي إنفاق +2,500 ج.م',
                members: 385,
                perksAr: 'مضاعفة نقاط 1.5× • توصيل مجاني فوق 250 ج.م',
                cls: 'border-slate-300 bg-slate-50',
              },
              {
                tierAr: 'المستوى الذهبي (Gold VIP)',
                tierEn: 'Gold VIP Tier',
                spendAr: 'إجمالي إنفاق +6,000 ج.م',
                members: 94,
                perksAr: 'نقاط مضاعفة 2× • توصيل مجاني دائماً • أولوية شاشة المطبخ KDS',
                cls: 'border-yellow-400 bg-yellow-50/60',
              },
            ].map((tier) => (
              <div key={tier.tierEn} className={`p-5 rounded-2xl border-2 shadow-sm space-y-2 ${tier.cls}`}>
                <div className="flex items-center justify-between">
                  <h3 className="font-extrabold text-slate-900">
                    {locale === 'ar' ? tier.tierAr : tier.tierEn}
                  </h3>
                  <Award className="w-5 h-5 text-amber-600" />
                </div>
                <div className="text-xs font-bold text-slate-600">{tier.spendAr}</div>
                <div className="text-2xl font-extrabold text-slate-900 tabular-nums">
                  {tier.members.toLocaleString()} {t('عميل نشط', 'members')}
                </div>
                <div className="text-xs text-slate-700 pt-1">{tier.perksAr}</div>
              </div>
            ))}
          </div>

          <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                {t('نقاط مكتسبة لكل 10 ج.م (للقنوات المباشرة فقط)', 'Points Earned per 10 EGP (Direct Only)')}
              </label>
              <input
                type="number"
                min={1}
                value={pointsPer10EGP}
                onChange={(e) => setPointsPer10EGP(parseInt(e.target.value, 10) || 1)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-extrabold tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                {t('قيمة استبدال كل 100 نقطة (ج.م رصيد كاش باك)', 'Cashback Value per 100 Points (EGP)')}
              </label>
              <input
                type="number"
                min={5}
                value={redemption100PtsEGP}
                onChange={(e) => setRedemption100PtsEGP(parseInt(e.target.value, 10) || 25)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-extrabold tabular-nums"
              />
            </div>
            <button
              type="button"
              onClick={() =>
                setBanner(
                  t(
                    'تم تحديث قواعد اكتساب واستبدال نقاط الولاء بنجاح (مقصورة على القنوات المباشرة لتشجيع ترك التطبيقات).',
                    'Updated loyalty earning & redemption rules!'
                  )
                )
              }
              className="py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-extrabold"
            >
              {t('حفظ قواعد الولاء', 'Save Loyalty Rules')}
            </button>
          </div>
        </div>
      )}

      {/* TAB 3: SMART CONDITIONAL COUPONS */}
      {activeTab === 'smart_coupons' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-4">
            <h2 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
              <Plus className="w-4 h-4 text-emerald-600" />
              <span>{t('إنشاء كوبون شرطي ذكي جديد', 'Create Smart Conditional Coupon')}</span>
            </h2>
            <form onSubmit={handleCreateSmartCoupon} className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {t('كود الكوبون', 'Coupon Code')}
                </label>
                <input
                  type="text"
                  required
                  value={newCode}
                  onChange={(e) => setNewCode(e.target.value)}
                  placeholder="COMEBACK25"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono text-sm font-bold uppercase"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {t('الشرط الذكي للاستحقاق', 'Smart Trigger Condition')}
                </label>
                <select
                  value={newRuleType}
                  onChange={(e) => setNewRuleType(e.target.value as ConditionalCoupon['ruleType'])}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold"
                >
                  <option value="winback_30d">
                    {t('استعادة العملاء المنقطعين منذ 30 يوماً (Win-Back)', 'Win-Back Inactive 30d')}
                  </option>
                  <option value="first_direct_order">
                    {t('أول طلب عبر الموقع المباشر فقط', 'First Direct Website Order')}
                  </option>
                  <option value="min_basket_happy_hour">
                    {t('ساعات الهدوء / حد أدنى للسلة', 'Min Basket / Off-Peak')}
                  </option>
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {t('وصف الخصم', 'Discount Value')}
                  </label>
                  <input
                    type="text"
                    value={newDiscountText}
                    onChange={(e) => setNewDiscountText(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {t('الحد الأدنى للسلة (ج.م)', 'Min Basket (EGP)')}
                  </label>
                  <input
                    type="number"
                    value={newMinBasketEGP}
                    onChange={(e) => setNewMinBasketEGP(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-extrabold tabular-nums"
                  />
                </div>
              </div>

              <button
                type="submit"
                className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-extrabold"
              >
                {t('تفعيل الكوبون الشرطي', 'Activate Smart Coupon')}
              </button>
            </form>
          </div>

          <div className="lg:col-span-7 space-y-3">
            {coupons.map((cpn) => (
              <div
                key={cpn.id}
                className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm flex flex-wrap items-center justify-between gap-3"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-sm font-extrabold bg-emerald-50 text-emerald-800 px-2.5 py-0.5 rounded border border-emerald-200">
                      {cpn.code}
                    </span>
                    <span className="font-bold text-slate-900 text-sm">
                      {locale === 'ar' ? cpn.titleAr : cpn.titleEn}
                    </span>
                  </div>
                  <div className="text-xs text-slate-600 tabular-nums">
                    {cpn.discountLabelAr} • {t('حد أدنى:', 'Min Basket:')}{' '}
                    {formatEGP(cpn.minBasketMinor, locale)} • {t('الاستخدامات:', 'Used:')} {cpn.redemptions}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    setCoupons((prev) =>
                      prev.map((item) =>
                        item.id === cpn.id ? { ...item, active: !item.active } : item
                      )
                    )
                  }
                  className={`px-3 py-1.5 rounded-xl text-xs font-extrabold ${
                    cpn.active ? 'bg-emerald-600 text-white' : 'bg-slate-200 text-slate-700'
                  }`}
                >
                  {cpn.active ? t('نشط', 'Active') : t('متوقف', 'Paused')}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 4: REVIEWS WITH AI SENTIMENT TAGS */}
      {activeTab === 'reviews_ai' && (
        <div className="space-y-4">
          {reviews.map((rev) => (
            <div key={rev.id} className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span className="font-extrabold text-slate-900">{rev.customerName}</span>
                  <span className="text-xs text-slate-500 font-mono">{rev.orderNumber} • {rev.branchAr}</span>
                  <div className="flex items-center text-amber-500">
                    {Array.from({ length: rev.rating }).map((_, idx) => (
                      <Star key={idx} className="w-4 h-4 fill-amber-400" />
                    ))}
                  </div>
                </div>

                <span
                  className={`px-3 py-1 rounded-full text-xs font-extrabold ${
                    rev.sentiment === 'positive'
                      ? 'bg-emerald-100 text-emerald-800'
                      : rev.sentiment === 'negative'
                      ? 'bg-rose-100 text-rose-800'
                      : 'bg-slate-100 text-slate-800'
                  }`}
                >
                  {rev.sentiment === 'positive'
                    ? t('تحليل المشاعر AI: إيجابي ومشيد بالجودة', 'AI Sentiment: Positive')
                    : t('تحليل المشاعر AI: سلبي يحتاج تعويض فوري ⚠️', 'AI Sentiment: Negative — Needs Action ⚠️')}
                </span>
              </div>

              <p className="text-sm text-slate-800 leading-relaxed">{rev.commentAr}</p>

              {/* AI Topic Tags */}
              <div className="flex flex-wrap gap-1.5">
                {rev.aiTopicsAr.map((tag) => (
                  <span
                    key={tag}
                    className="px-2.5 py-0.5 rounded-md bg-indigo-50 text-indigo-800 border border-indigo-200 text-xs font-bold"
                  >
                    #{tag}
                  </span>
                ))}
              </div>

              {rev.replyAr ? (
                <div className="bg-emerald-50/70 border-s-4 border-emerald-600 p-3 rounded-e-xl text-xs text-emerald-950 font-semibold">
                  <strong>{t('رد إدارة المطعم:', 'Restaurant Reply:')}</strong> {rev.replyAr}
                </div>
              ) : (
                <div className="pt-2 flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={replyDrafts[rev.id] || ''}
                    onChange={(e) =>
                      setReplyDrafts((prev) => ({ ...prev, [rev.id]: e.target.value }))
                    }
                    placeholder={t('اكتب اعتذاراً لطيفاً أو رداً باسم الإدارة...', 'Write a thoughtful management reply...')}
                    className="flex-1 px-3 py-2 rounded-xl border border-slate-300 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => handleSendReviewReply(rev.id, true)}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold shrink-0"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{t('رد + إرسال كوبون تعويض واتساب', 'Reply + Send WhatsApp Promo')}</span>
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
