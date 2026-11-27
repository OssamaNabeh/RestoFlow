'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  MonitorSmartphone,
  Flame,
  LayoutGrid,
  Store,
  QrCode,
  Bike,
  LayoutDashboard,
  Sparkles,
  ShieldCheck,
  Printer,
  WifiOff,
  TrendingUp,
  ArrowUpLeft,
  Globe,
  CheckCircle2,
  Calculator,
  LogIn,
  Rocket,
} from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { calculateEgyptTaxWaterfall, formatEGP, toMinor } from '@/lib/money';
import { API_BASE_URL } from '@/lib/api';
import { checkPrintBridgeStatus } from '@/lib/print-client';
import { DEMO_DASHBOARD_METRICS, DEMO_RESTAURANT } from '@/lib/demo-data';

export default function ExecutiveLaunchpadPage() {
  const { locale, toggleLocale, t } = useI18n();
  const [apiOnline, setApiOnline] = useState<'checking' | 'online' | 'standalone'>('checking');
  const [bridgeOnline, setBridgeOnline] = useState<boolean>(false);

  // Interactive Tax Waterfall Simulator right on the Launchpad
  const [simOrderType, setSimOrderType] = useState<'dine_in' | 'takeaway' | 'delivery'>('dine_in');
  const [simTaxInclusive, setSimTaxInclusive] = useState<boolean>(false);
  const [simSubtotalEgp, setSimSubtotalEgp] = useState<number>(340);

  useEffect(() => {
    const healthUrl = API_BASE_URL.replace(/\/api\/v1\/?$/, '/health');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1800);

    fetch(healthUrl, { signal: controller.signal })
      .then((res) => setApiOnline(res.ok ? 'online' : 'standalone'))
      .catch(() => setApiOnline('standalone'))
      .finally(() => clearTimeout(timer));

    checkPrintBridgeStatus().then((res) => setBridgeOnline(res.online));
  }, []);

  const waterfall = calculateEgyptTaxWaterfall({
    subtotalMinor: toMinor(simSubtotalEgp),
    orderType: simOrderType,
    serviceChargePct: 12,
    vatPct: 14,
    taxInclusive: simTaxInclusive,
    deliveryFeeMinor: simOrderType === 'delivery' ? 3500 : 0,
  });

  const portals = [
    {
      href: '/pos',
      badge: t('Offline-First PWA + ESC/POS', 'Offline-First PWA + ESC/POS'),
      titleAr: 'شاشة الكاشير السريع والكول سنتر',
      titleEn: 'Quick POS & Call Center Screen',
      descAr:
        'إدخال فائق السرعة باللمس واختصارات الكيبورد (F2/F4/F9)، البحث برقم الموبايل لإعادة آخر طلب بضغطة واحدة، طباعة صامتة 80mm/58mm، وطابور IndexedDB يعمل بدون إنترنت.',
      descEn:
        'Touch & keyboard speed POS, instant caller lookup & 1-click repeat order, silent thermal printing, and IndexedDB offline outbox.',
      icon: MonitorSmartphone,
      gradient: 'from-emerald-500 to-teal-600',
      ctaAr: 'فتح شاشة الكاشير',
      ctaEn: 'Launch Quick POS',
    },
    {
      href: '/kds',
      badge: t('WebSocket + SLA Alerts', 'WebSocket + SLA Alerts'),
      titleAr: 'شاشة المطبخ اللحظية (KDS)',
      titleEn: 'Real-Time Kitchen Display (KDS)',
      descAr:
        'توجيه ذكي حسب المحطة (مشويات الفحم، الشاورما، السلطات، البار)، عدادات تحضير حية بألوان SLA وتنبيهات صوتية للطلبات الجديدة والتعديلات.',
      descEn:
        'Station-routed kitchen queue with live prep timers, color-coded SLA alerts, audio chimes, and 1-tap bump.',
      icon: Flame,
      gradient: 'from-amber-500 to-orange-600',
      ctaAr: 'فتح شاشة المطبخ',
      ctaEn: 'Open Kitchen KDS',
    },
    {
      href: '/tables',
      badge: t('Anti-Spam + Split Bill', 'Anti-Spam + Split Bill'),
      titleAr: 'خريطة الصالة والطاولات التفاعلية',
      titleEn: 'Interactive Floor Map & Tables',
      descAr:
        'إدارة الصالات، رمز الجلسة المتجدد (4-Digit PIN)، اعتماد أول طلب QR، تنبيهات نداء الويتر وطلب الحساب، وتقسيم الفاتورة بالقرش الصحيح.',
      descEn:
        'Live dining zones, rotating 4-digit anti-spam PIN, waiter call alerts, table merge/transfer, and exact-piaster split bills.',
      icon: LayoutGrid,
      gradient: 'from-sky-500 to-indigo-600',
      ctaAr: 'إدارة الصالة والطاولات',
      ctaEn: 'Open Floor Map',
    },
    {
      href: '/store/demo-grill?promo=DIRECT15&src=talabat',
      badge: t('0% عمولة + InstaPay OCR', '0% Commission + InstaPay OCR'),
      titleAr: 'متجر الطلب المباشر للعميل',
      titleEn: 'Branded Direct Online Storefront',
      descAr:
        'متجر إلكتروني سريع بهوية المطعم يدعم كوبونات التحويل من تطبيقات التوصيل، الدفع النقدي COD، بطاقات ميزة/Paymob، كود فوري، وفحص إيصالات InstaPay بالـ OCR.',
      descEn:
        'Commission-free storefront with automatic aggregator QR promo redemption, delivery zones, Paymob/Fawry, and InstaPay OCR.',
      icon: Store,
      gradient: 'from-teal-500 to-emerald-600',
      ctaAr: 'تجربة المتجر المباشر',
      ctaEn: 'Preview Direct Store',
    },
    {
      href: '/qr/T-05',
      badge: t('جلسة طاولة تشاركية آمنة', 'Shared Anti-Spam Session'),
      titleAr: 'تطبيق الطاولة التشاركي (QR Table T-05)',
      titleEn: 'Anti-Spam QR Dine-In Table App',
      descAr:
        'مسح QR الطاولة مع حماية الـ PIN والسياج الجغرافي، سلة مشتركة حية لأفراد الطاولة، استدعاء الويتر، وحساب حصة كل ضيف.',
      descEn:
        'Guest QR menu protected by rotating session PIN & geofencing, shared table cart, call waiter, and split-my-share.',
      icon: QrCode,
      gradient: 'from-violet-500 to-purple-600',
      ctaAr: 'فتح منيو طاولة T-05',
      ctaEn: 'Try QR Table T-05',
    },
    {
      href: '/driver',
      badge: t('تطبيق خفيف + تسوية COD', 'Mini-PWA + COD Settlement'),
      titleAr: 'تطبيق كابتن التوصيل (Driver Mini-PWA)',
      titleEn: 'Delivery Captain Mini-PWA',
      descAr:
        'واجهة موبايل فائقة السرعة للطيارين: اتصال بضغطة زر، ملاحة خرائط جوجل، تأكيد تحصيل النقدية، ومطابقة عهدة الـ COD في نهاية الوردية.',
      descEn:
        'Mobile-first driver app with 1-tap call, Google Maps navigation, delivery confirmation, and shift COD cash settlement.',
      icon: Bike,
      gradient: 'from-rose-500 to-pink-600',
      ctaAr: 'فتح تطبيق الطيار',
      ctaEn: 'Open Driver App',
    },
  ];

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      {/* Top Executive Navigation */}
      <header className="border-b border-slate-800/80 bg-slate-950/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-400 to-teal-600 text-lg font-black text-slate-950 shadow-lg shadow-emerald-500/25">
              RF
            </div>
            <div className="text-start">
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-extrabold tracking-tight text-white sm:text-xl">
                  RestoFlow OS
                </h1>
                <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-bold text-emerald-300 ring-1 ring-emerald-500/30">
                  v2.0 Egypt & MENA
                </span>
              </div>
              <p className="text-xs text-slate-400">
                {t(
                  `نسخة حية جاهزة: ${DEMO_RESTAURANT.nameAr}`,
                  `Live Seeded Tenant: ${DEMO_RESTAURANT.nameEn}`
                )}
              </p>
            </div>
          </div>

          {/* Live System Telemetry Pills + Auth Actions */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-300">
              <span
                className={`h-2 w-2 rounded-full ${
                  apiOnline === 'online'
                    ? 'bg-emerald-400'
                    : apiOnline === 'checking'
                      ? 'bg-sky-400 animate-pulse'
                      : 'bg-amber-400'
                }`}
              />
              {apiOnline === 'online'
                ? t('FastAPI متصل (PostgreSQL RLS)', 'FastAPI Live (RLS Active)')
                : t('جاهز للمعاينة المستقلة + API', 'Standalone + API Ready')}
            </span>

            <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-300">
              <Printer className="h-3.5 w-3.5 text-emerald-400" />
              {bridgeOnline
                ? t('طابعة الجسر 9123 متصلة', 'Print Bridge 9123 Online')
                : t('محاكي ESC/POS الصامت جاهز', 'Silent ESC/POS Spool Ready')}
            </span>

            <button
              type="button"
              onClick={toggleLocale}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-bold text-slate-200 transition hover:bg-slate-800"
            >
              <Globe className="h-3.5 w-3.5 text-emerald-400" />
              <span>{locale === 'ar' ? 'English' : 'العربية'}</span>
            </button>

            <Link
              href="/login"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-bold text-white transition hover:bg-slate-800"
            >
              <LogIn className="h-3.5 w-3.5 text-amber-400" />
              <span>{t('دخول الموظفين / PIN', 'Staff PIN Login')}</span>
            </Link>

            <Link
              href="/onboarding"
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-extrabold text-slate-950 transition hover:bg-emerald-400"
            >
              <Rocket className="h-3.5 w-3.5" />
              <span>{t('تأسيس مطعم في 3 خطوات', '3-Step Onboarding')}</span>
            </Link>
          </div>
        </div>
      </header>

      {/* Hero Section + Admin Command Center Banner */}
      <section className="relative overflow-hidden border-b border-slate-800/70">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top,_rgba(16,185,129,0.16),_transparent_65%)]" />
        <div className="relative mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
          <div className="grid gap-8 lg:grid-cols-12 lg:items-center">
            <div className="space-y-5 text-start lg:col-span-7">
              <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-1 text-xs font-bold text-emerald-300">
                <ShieldCheck className="h-4 w-4" />
                <span>
                  {t(
                    'معمارية Multi-Tenant معزولة بـ PostgreSQL RLS + حسابات بالقروش الصحيحة',
                    'Multi-Tenant PostgreSQL RLS + Exact Integer Piasters Engine'
                  )}
                </span>
              </div>

              <h2 className="text-3xl font-black leading-tight tracking-tight text-white sm:text-4xl lg:text-5xl">
                {t(
                  'نظام التشغيل المتكامل لإدارة المطاعم واستعادة عملاء التطبيقات في مصر',
                  'The Complete Restaurant OS Built for Egypt’s Unit Economics'
                )}
              </h2>

              <p className="max-w-2xl text-sm leading-relaxed text-slate-300 sm:text-base">
                {t(
                  'من شاشة الكاشير الداعمة للعمل بدون إنترنت والطباعة الحرارية الصامتة ESC/POS، إلى منيو الطاولات المحمي ضد الطلبات الوهمية، المخزون والوصفات الفرعية BOM، فحص إيصالات InstaPay بالـ OCR، ووكيل طلبات واتساب باللهجة المصرية.',
                  'From Offline-First POS and silent ESC/POS printing to anti-spam QR tables, multi-level BOM recipes, hardened InstaPay OCR deduplication, and Egyptian-Arabic WhatsApp AI ordering.'
                )}
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Link
                  href="/admin"
                  className="inline-flex items-center gap-2 rounded-2xl bg-gradient-to-l from-emerald-500 to-teal-500 px-6 py-3.5 text-sm font-extrabold text-slate-950 shadow-lg shadow-emerald-500/25 transition hover:brightness-110"
                >
                  <LayoutDashboard className="h-4 w-4" />
                  <span>{t('دخول لوحة تحكم الإدارة والمالك (12 وحدة)', 'Open Admin & ERP Portal (12 Modules)')}</span>
                </Link>

                <Link
                  href="/admin/ai"
                  className="inline-flex items-center gap-2 rounded-2xl border border-amber-400/40 bg-amber-400/10 px-5 py-3.5 text-sm font-bold text-amber-300 transition hover:bg-amber-400/20"
                >
                  <Sparkles className="h-4 w-4" />
                  <span>{t('مركز الذكاء الاصطناعي العملي (5 أدوات)', 'Practical AI Hub (5 Tools)')}</span>
                </Link>
              </div>
            </div>

            {/* Live ROI & Savings Card */}
            <div className="lg:col-span-5">
              <div className="rounded-3xl border border-emerald-500/30 bg-gradient-to-b from-slate-900 to-slate-950 p-6 shadow-2xl">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-bold text-emerald-300">
                    <TrendingUp className="h-3.5 w-3.5" />
                    {t('عداد توفير عمولات التوصيل الحي', 'Live Saved-Commission ROI')}
                  </span>
                  <span className="text-xs font-semibold text-slate-400">
                    {DEMO_RESTAURANT.nameAr}
                  </span>
                </div>

                <div className="mt-4 text-start">
                  <p className="text-xs font-medium text-slate-400">
                    {t('وفّر لك RestoFlow هذا الشهر من عمولات التطبيقات:', 'Commissions saved this month via QR conversion:')}
                  </p>
                  <p className="mt-1 text-4xl font-black text-emerald-400 tabular-nums">
                    {formatEGP(DEMO_DASHBOARD_METRICS.savedCommissionMonthMinor, locale)}
                  </p>
                  <p className="mt-1 text-xs font-semibold text-amber-300">
                    {t(
                      'أكثر من قيمة اشتراك باقة Pro الشهرية بـ 15.8 ضعفاً!',
                      '15.8x return on your monthly RestoFlow Pro subscription!'
                    )}
                  </p>
                </div>

                <div className="mt-5 grid grid-cols-3 gap-2.5 border-t border-slate-800 pt-4 text-start">
                  <div className="rounded-xl bg-slate-900/90 p-3">
                    <p className="text-[11px] text-slate-400">{t('مبيعات اليوم', 'Today Sales')}</p>
                    <p className="mt-0.5 text-sm font-extrabold text-white tabular-nums">
                      {formatEGP(DEMO_DASHBOARD_METRICS.todayGrossSalesMinor, locale)}
                    </p>
                  </div>
                  <div className="rounded-xl bg-slate-900/90 p-3">
                    <p className="text-[11px] text-slate-400">{t('طلبات محوّلة', 'Converted Orders')}</p>
                    <p className="mt-0.5 text-sm font-extrabold text-emerald-300 tabular-nums">
                      {DEMO_DASHBOARD_METRICS.convertedDirectOrdersMonth}
                    </p>
                  </div>
                  <div className="rounded-xl bg-slate-900/90 p-3">
                    <p className="text-[11px] text-slate-400">{t('الإيصال الضريبي', 'ETA eReceipt')}</p>
                    <p className="mt-0.5 text-sm font-extrabold text-sky-300 tabular-nums">
                      {DEMO_DASHBOARD_METRICS.ereceiptAcceptedCount} ✓
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 6 Operational & Customer Portals Launch Grid */}
      <section className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div className="text-start">
            <h3 className="text-xl font-extrabold text-white sm:text-2xl">
              {t('منصات التشغيل الميداني وتجربة العميل', 'Operational & Customer-Facing Portals')}
            </h3>
            <p className="mt-1 text-xs text-slate-400 sm:text-sm">
              {t(
                'اضغط على أي تطبيق لتجربته فوراً ببيانات مطعم مشويات المحروسة الحية',
                'Click any application below to test immediately with live El-Mahrousa Grill data'
              )}
            </p>
          </div>
          <div className="flex flex-wrap gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900 px-3 py-1.5 text-slate-300">
              <WifiOff className="h-3.5 w-3.5 text-amber-400" />
              {t('يدعم العمل بدون إنترنت IndexedDB', 'IndexedDB Offline Queue')}
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900 px-3 py-1.5 text-slate-300">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
              {t('دعم كامل للعربية RTL والإنجليزية', 'Native RTL/LTR i18n')}
            </span>
          </div>
        </div>

        <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
          {portals.map((portal) => {
            const Icon = portal.icon;
            return (
              <Link
                key={portal.href}
                href={portal.href}
                className="group flex flex-col justify-between rounded-3xl border border-slate-800 bg-slate-900/70 p-6 text-start transition duration-200 hover:-translate-y-0.5 hover:border-emerald-500/50 hover:bg-slate-900"
              >
                <div>
                  <div className="flex items-center justify-between gap-3">
                    <div
                      className={`flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br ${portal.gradient} text-white shadow-lg`}
                    >
                      <Icon className="h-6 w-6" />
                    </div>
                    <span className="rounded-full border border-slate-700 bg-slate-950 px-2.5 py-1 text-[11px] font-semibold text-slate-300">
                      {portal.badge}
                    </span>
                  </div>

                  <h4 className="mt-5 text-lg font-extrabold text-white group-hover:text-emerald-300">
                    {t(portal.titleAr, portal.titleEn)}
                  </h4>
                  <p className="mt-2 text-xs leading-relaxed text-slate-400 sm:text-sm">
                    {t(portal.descAr, portal.descEn)}
                  </p>
                </div>

                <div className="mt-6 flex items-center justify-between border-t border-slate-800/80 pt-4 text-xs font-extrabold text-emerald-400">
                  <span>{t(portal.ctaAr, portal.ctaEn)}</span>
                  <ArrowUpLeft className="h-4 w-4 transition-transform group-hover:-translate-x-1" />
                </div>
              </Link>
            );
          })}
        </div>
      </section>

      {/* Interactive Egyptian Tax Waterfall Verifier + Admin Quick Links */}
      <section className="mx-auto max-w-7xl px-4 pb-16 sm:px-6 lg:px-8">
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Live Egyptian Tax Waterfall Widget */}
          <div className="rounded-3xl border border-slate-800 bg-slate-900/70 p-6 text-start lg:col-span-6">
            <div className="flex items-center gap-2.5">
              <Calculator className="h-5 w-5 text-emerald-400" />
              <h3 className="text-base font-extrabold text-white">
                {t(
                  'محاكي شلال الضرائب والخدمة المصري بالقروش الصحيحة (12% + 14%)',
                  'Egyptian Tax & Service Waterfall Verifier (Integer Piasters)'
                )}
              </h3>
            </div>
            <p className="mt-1 text-xs text-slate-400">
              {t(
                'جرب تغيير نوع الطلب أو وضع الضريبة الشاملة لترى الحساب الدقيق بدون أخطاء الفاصلة العائمة',
                'Switch order type or tax-inclusive mode to verify exact Half-Up integer piaster math'
              )}
            </p>

            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              <div>
                <label className="block text-xs font-semibold text-slate-400">
                  {t('قيمة الأصناف (ج.م)', 'Items Subtotal (EGP)')}
                </label>
                <input
                  type="number"
                  min={10}
                  value={simSubtotalEgp}
                  onChange={(e) => setSimSubtotalEgp(Number(e.target.value) || 0)}
                  className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm font-bold text-white tabular-nums focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-400">
                  {t('نوع الطلب', 'Order Type')}
                </label>
                <select
                  value={simOrderType}
                  onChange={(e) =>
                    setSimOrderType(e.target.value as 'dine_in' | 'takeaway' | 'delivery')
                  }
                  className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm font-bold text-white focus:border-emerald-500 focus:outline-none"
                >
                  <option value="dine_in">{t('صالة (12% خدمة + 14%)', 'Dine-in (12% + 14%)')}</option>
                  <option value="takeaway">{t('تيك أواي (0% خدمة + 14%)', 'Takeaway (14% VAT)')}</option>
                  <option value="delivery">{t('دليفري (+35 ج.م توصيل)', 'Delivery (+35 EGP)')}</option>
                </select>
              </div>

              <div className="flex items-end">
                <button
                  type="button"
                  onClick={() => setSimTaxInclusive((v) => !v)}
                  className={`w-full rounded-xl border px-3 py-2 text-xs font-bold transition ${
                    simTaxInclusive
                      ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                      : 'border-slate-700 bg-slate-950 text-slate-300'
                  }`}
                >
                  {simTaxInclusive
                    ? t('السعر شامل الضريبة ✓', 'Tax-Inclusive ✓')
                    : t('السعر غير شامل الضريبة', 'Tax-Exclusive')}
                </button>
              </div>
            </div>

            <div className="mt-4 space-y-2 rounded-2xl border border-slate-800 bg-slate-950 p-4 text-xs">
              <div className="flex justify-between text-slate-300">
                <span>{t('الصافي الخاضع (قروش صحيحة)', 'Net Subtotal')}</span>
                <span className="font-bold tabular-nums">
                  {formatEGP(waterfall.netSubtotalMinor, locale)} ({waterfall.netSubtotalMinor} قرش)
                </span>
              </div>
              <div className="flex justify-between text-slate-300">
                <span>{t('رسوم خدمة الصالة (12%)', 'Dine-in Service (12%)')}</span>
                <span className="font-bold tabular-nums">
                  {formatEGP(waterfall.serviceChargeMinor, locale)}
                </span>
              </div>
              <div className="flex justify-between text-slate-300">
                <span>{t('ضريبة القيمة المضافة المصرية (14%)', 'Egyptian VAT (14%)')}</span>
                <span className="font-bold tabular-nums">
                  {formatEGP(waterfall.vatMinor, locale)}
                </span>
              </div>
              {waterfall.deliveryFeeMinor > 0 && (
                <div className="flex justify-between text-slate-300">
                  <span>{t('رسوم التوصيل', 'Delivery Fee')}</span>
                  <span className="font-bold tabular-nums">
                    {formatEGP(waterfall.deliveryFeeMinor, locale)}
                  </span>
                </div>
              )}
              <div className="flex justify-between border-t border-slate-800 pt-2 text-sm font-black text-emerald-400">
                <span>{t('الإجمالي النهائي للعميل', 'Final Customer Total')}</span>
                <span className="tabular-nums">{formatEGP(waterfall.totalMinor, locale)}</span>
              </div>
            </div>
          </div>

          {/* Direct Admin Modules Matrix */}
          <div className="rounded-3xl border border-slate-800 bg-slate-900/70 p-6 text-start lg:col-span-6">
            <h3 className="text-base font-extrabold text-white">
              {t('الوصول المباشر لوحدات الإدارة والـ ERP (12 شاشة)', 'Direct Jump to All 12 Admin & ERP Screens')}
            </h3>
            <p className="mt-1 text-xs text-slate-400">
              {t(
                'جميع وحدات المنيو، المخزون، الوصفات، المدفوعات، الولاء، الذكاء الاصطناعي، الـ Z-Report وسجل التدقيق',
                'Complete suite covering catalog, multi-level BOM, Egyptian gateways, loyalty, AI, Z-Reports & audit logs'
              )}
            </p>

            <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              {[
                { href: '/admin', ar: 'لوحة المالك و ROI', en: 'Owner Dashboard' },
                { href: '/admin/menu', ar: 'بناء المنيو والأسعار', en: 'Menu & Channels' },
                { href: '/admin/inventory', ar: 'المخزون والجرد الأعمى', en: 'Inventory & Count' },
                { href: '/admin/recipes', ar: 'الوصفات BOM والتكلفة', en: 'BOM & Dish Cost' },
                { href: '/admin/suppliers', ar: 'الموردون والتحويلات', en: 'Suppliers & POs' },
                { href: '/admin/payments', ar: 'الدفع و InstaPay OCR', en: 'Payments & OCR' },
                { href: '/admin/loyalty', ar: 'الولاء وكوبونات QR', en: 'Loyalty & QR' },
                { href: '/admin/ai', ar: 'الذكاء الاصطناعي (5 أدوات)', en: 'AI Suite (5 Tools)' },
                { href: '/admin/branches', ar: 'الفروع والإيصال الضريبي', en: 'Branches & ETA' },
                { href: '/admin/staff', ar: 'الموظفون و Z-Report', en: 'Staff & Z-Report' },
                { href: '/admin/billing', ar: 'الباقات و Feature Flags', en: 'Plans & Flags' },
                { href: '/admin/audit', ar: 'سجل التدقيق الأمني', en: 'Immutable Audit' },
              ].map((link) => (
                <Link
                  key={link.href}
                  href={link.href}
                  className="rounded-xl border border-slate-800 bg-slate-950 px-3 py-2.5 text-xs font-bold text-slate-200 transition hover:border-emerald-500/50 hover:text-emerald-300"
                >
                  {t(link.ar, link.en)}
                </Link>
              ))}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
