'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  TrendingUp,
  ShoppingBag,
  Banknote,
  Utensils,
  QrCode,
  FileCheck2,
  Printer,
  ArrowUpLeft,
  Sparkles,
  RefreshCw,
} from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { formatEGP, toMinor } from '@/lib/money';
import { apiRequest } from '@/lib/api';
import { sendSilentPrintJob } from '@/lib/print-client';
import {
  DEMO_BRANCHES,
  DEMO_DASHBOARD_METRICS,
  DEMO_RESTAURANT,
} from '@/lib/demo-data';
import { Badge, Card, StatCard, ToastBanner, type ToastMessage } from '@/components/ui';

export default function AdminOwnerDashboardPage() {
  const { locale, t } = useI18n();
  const [metrics, setMetrics] = useState(DEMO_DASHBOARD_METRICS);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  // Interactive ROI Simulator state
  const [monthlyConvertedOrders, setMonthlyConvertedOrders] = useState<number>(412);
  const [avgTicketEgp, setAvgTicketEgp] = useState<number>(345);
  const [aggregatorCommissionPct, setAggregatorCommissionPct] = useState<number>(25);

  useEffect(() => {
    apiRequest<Record<string, unknown>>('/analytics/overview', {
      fallbackData: {},
    }).then((live) => {
      if (live && typeof live.today_gross_sales_minor === 'number') {
        setMetrics((prev) => ({
          ...prev,
          todayGrossSalesMinor: live.today_gross_sales_minor as number,
          todayOrdersCount:
            typeof live.today_orders_count === 'number'
              ? live.today_orders_count
              : prev.todayOrdersCount,
          savedCommissionMonthMinor:
            typeof live.saved_commission_month_minor === 'number'
              ? live.saved_commission_month_minor
              : prev.savedCommissionMonthMinor,
        }));
      }
    });
  }, []);

  const simulatedConvertedSalesMinor = monthlyConvertedOrders * toMinor(avgTicketEgp);
  const simulatedGrossCommissionSavedMinor = Math.round(
    (simulatedConvertedSalesMinor * aggregatorCommissionPct) / 100
  );
  const simulatedWelcomePromoCostMinor = Math.round((simulatedConvertedSalesMinor * 5) / 100);
  const simulatedNetSavedMinor = Math.max(
    0,
    simulatedGrossCommissionSavedMinor - simulatedWelcomePromoCostMinor
  );
  const subscriptionMultiple = (
    simulatedNetSavedMinor / Math.max(1, metrics.subscriptionMonthlyMinor)
  ).toFixed(1);

  const handleTestDailySummaryPrint = async () => {
    const res = await sendSilentPrintJob({
      jobType: 'customer_receipt',
      paperWidthMm: 80,
      orderNumber: 'ROI-SUMMARY',
      lines: [
        { label: 'ملخص مبيعات اليوم المجمع', value: formatEGP(metrics.todayGrossSalesMinor, 'ar'), bold: true },
        { label: 'إجمالي الطلبات اليوم', value: `${metrics.todayOrdersCount} طلب` },
        { label: 'توفير عمولات التوصيل الشهري', value: formatEGP(simulatedNetSavedMinor, 'ar'), bold: true },
      ],
      totalFormatted: formatEGP(metrics.todayGrossSalesMinor, 'ar'),
      qrUrl: 'https://mahrousa.restoflow.eg/store/demo-grill?promo=DIRECT15&src=talabat',
      qrCaption: 'امسح الكود واطلب مباشر بخصم 15%',
    });
    setToast({
      id: String(Date.now()),
      title: t('تم إرسال ملخص المالك للطابعة الصامتة', 'Owner Summary Sent to Silent Printer'),
      description: res.message,
      tone: 'success',
    });
  };

  const maxHourlySales = Math.max(...metrics.hourlySalesSeries.map((h) => h.salesEgp), 1);

  return (
    <div className="space-y-6 text-start">
      <ToastBanner toast={toast} onDismiss={() => setToast(null)} />

      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-black text-slate-900 sm:text-3xl">
              {t('لوحة قيادة المالك والأداء اللحظي', 'Executive Owner Command Center')}
            </h1>
            <Badge tone="emerald">{t('بث لحظي نشط', 'Live Telemetry')}</Badge>
          </div>
          <p className="mt-1 text-xs font-medium text-slate-500 sm:text-sm">
            {t(
              `${DEMO_RESTAURANT.nameAr} — جميع المبالغ محسوبة بالقروش الصحيحة ومحمية بعزل المستأجرين RLS`,
              `${DEMO_RESTAURANT.nameEn} — Integer-piaster precision with strict PostgreSQL RLS`
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleTestDailySummaryPrint}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 shadow-xs transition hover:bg-slate-50"
          >
            <Printer className="h-4 w-4 text-emerald-600" />
            <span>{t('طباعة ملخص حراري 80mm', 'Silent Print Summary')}</span>
          </button>

          <Link
            href="/pos"
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-extrabold text-white shadow-sm transition hover:bg-emerald-500"
          >
            <span>{t('فتح شاشة الكاشير السريع', 'Open Quick POS')}</span>
            <ArrowUpLeft className="h-4 w-4" />
          </Link>
        </div>
      </div>

      {/* HERO WIDGET: Saved-Commission ROI Engine */}
      <div className="overflow-hidden rounded-3xl border border-emerald-500/30 bg-gradient-to-l from-slate-950 via-slate-900 to-emerald-950 p-6 text-white shadow-xl sm:p-7">
        <div className="grid gap-6 lg:grid-cols-12 lg:items-center">
          <div className="space-y-3 lg:col-span-7">
            <div className="inline-flex items-center gap-2 rounded-full bg-emerald-500/20 px-3 py-1 text-xs font-extrabold text-emerald-300 ring-1 ring-emerald-400/30">
              <QrCode className="h-4 w-4" />
              <span>
                {t(
                  'محرّك تحويل عملاء تطبيقات التوصيل إلى الطلب المباشر (Aggregator-to-Direct ROI)',
                  'Aggregator-to-Direct QR Conversion ROI Engine'
                )}
              </span>
            </div>

            <h2 className="text-xl font-black leading-snug sm:text-2xl">
              {t('وفّر لك RestoFlow هذا الشهر مبلغ ', 'RestoFlow saved you ')}{' '}
              <span className="text-emerald-400 underline decoration-emerald-500/50 underline-offset-8 tabular-nums">
                {formatEGP(simulatedNetSavedMinor, locale)}
              </span>{' '}
              {t('صافي من عمولات تطبيقات التوصيل!', 'in net aggregator commissions this month!')}
            </h2>

            <p className="text-xs leading-relaxed text-slate-300 sm:text-sm">
              {t(
                `يعادل ${subscriptionMultiple} ضعف قيمة اشتراكك الشهري! تم تحويل ${monthlyConvertedOrders} طلباً من Talabat و Elmenus إلى متجرك المباشر عبر أكواد QR المطبوعة تلقائياً أسفل الفواتير الحرارية.`,
                `Equals ${subscriptionMultiple}x your monthly subscription! Converted ${monthlyConvertedOrders} external orders into 0%-commission direct storefront orders via printed thermal QR coupons.`
              )}
            </p>

            <div className="flex flex-wrap gap-2 pt-1">
              <Link
                href="/admin/loyalty"
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-black text-slate-950 transition hover:bg-emerald-400"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>{t('تخصيص كوبون QR المطبوع على الفواتير', 'Customize Receipt QR Coupon')}</span>
              </Link>
              <Link
                href="/store/demo-grill?promo=DIRECT15&src=talabat"
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900/80 px-4 py-2 text-xs font-bold text-slate-200 transition hover:bg-slate-800"
              >
                <span>{t('معاينة تجربة العميل بعد مسح الكود', 'Preview Scanned QR Storefront')}</span>
              </Link>
            </div>
          </div>

          {/* Interactive ROI Calculator Controls */}
          <div className="rounded-2xl border border-white/10 bg-white/5 p-4 backdrop-blur-sm lg:col-span-5">
            <div className="flex items-center justify-between text-xs font-bold text-emerald-300">
              <span>{t('محاكي التوفير التفاعلي للمالك', 'Interactive Savings Calculator')}</span>
              <RefreshCw className="h-3.5 w-3.5" />
            </div>

            <div className="mt-3 space-y-3 text-xs">
              <div>
                <div className="flex justify-between text-slate-300">
                  <span>{t('عدد الطلبات المحوّلة شهرياً', 'Monthly Converted Orders')}</span>
                  <span className="font-extrabold text-white tabular-nums">
                    {monthlyConvertedOrders} {t('طلب', 'orders')}
                  </span>
                </div>
                <input
                  type="range"
                  min={50}
                  max={1500}
                  step={10}
                  value={monthlyConvertedOrders}
                  onChange={(e) => setMonthlyConvertedOrders(Number(e.target.value))}
                  className="mt-1 w-full accent-emerald-400"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-slate-400">
                    {t('متوسط الفاتورة (ج.م)', 'Avg Order (EGP)')}
                  </label>
                  <input
                    type="number"
                    min={50}
                    value={avgTicketEgp}
                    onChange={(e) => setAvgTicketEgp(Number(e.target.value) || 0)}
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-bold text-white tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400">
                    {t('عمولة التطبيقات (%)', 'Aggregator Fee (%)')}
                  </label>
                  <input
                    type="number"
                    min={10}
                    max={35}
                    value={aggregatorCommissionPct}
                    onChange={(e) => setAggregatorCommissionPct(Number(e.target.value) || 0)}
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-bold text-amber-300 tabular-nums"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between border-t border-white/10 pt-2.5">
                <span className="text-slate-300">
                  {t('مبيعات مباشرة مستردة بدون عمولة:', 'Commission-Free Direct Volume:')}
                </span>
                <span className="font-extrabold text-emerald-300 tabular-nums">
                  {formatEGP(simulatedConvertedSalesMinor, locale)}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Primary KPI Grid */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label={t('إجمالي مبيعات اليوم (الفروع)', 'Today Gross Sales (All Branches)')}
          value={formatEGP(metrics.todayGrossSalesMinor, locale)}
          hint={t('+14.2% مقارنة بنفس اليوم الأسبوع الماضي', '+14.2% vs last week')}
          tone="emerald"
          icon={<Banknote className="h-5 w-5" />}
        />
        <StatCard
          label={t('عدد الطلبات المنفذة اليوم', 'Completed Orders Today')}
          value={`${metrics.todayOrdersCount}`}
          hint={t(
            `متوسط السلة AOV: ${formatEGP(metrics.avgOrderValueMinor, locale)}`,
            `Avg Ticket: ${formatEGP(metrics.avgOrderValueMinor, locale)}`
          )}
          tone="sky"
          icon={<ShoppingBag className="h-5 w-5" />}
        />
        <StatCard
          label={t('تكلفة الخامات النظرية (BOM Food Cost)', 'Theoretical BOM Food Cost')}
          value={`${metrics.theoreticalFoodCostPct}%`}
          hint={t('ضمن النطاق الصحي المستهدف (30% - 34%)', 'Within target band (30%-34%)')}
          tone="amber"
          icon={<Utensils className="h-5 w-5" />}
        />
        <StatCard
          label={t('منظومة الإيصال الإلكتروني الضريبي (ETA)', 'Egypt Tax Authority eReceipt')}
          value={`${metrics.ereceiptAcceptedCount} / ${metrics.todayOrdersCount}`}
          hint={t(
            `${metrics.ereceiptQueuedCount} إيصالات قيد التوقيع الخلفي غير المتزامن`,
            `${metrics.ereceiptQueuedCount} queued in async signer`
          )}
          tone="violet"
          icon={<FileCheck2 className="h-5 w-5" />}
        />
      </div>

      {/* Hourly Sales Bar Chart + Channel Mix */}
      <div className="grid gap-6 lg:grid-cols-12">
        <Card className="p-6 lg:col-span-7">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-base font-extrabold text-slate-900">
                {t('منحنى المبيعات بالساعة وأوقات الذروة', 'Hourly Sales Curve & Rush Peaks')}
              </h3>
              <p className="text-xs text-slate-500">
                {t('توزيع الإيرادات الفعلية بالجنيه المصري مدار اليوم', 'Realized revenue across operating hours')}
              </p>
            </div>
            <Badge tone="emerald">
              <TrendingUp className="h-3.5 w-3.5" />
              {t('ذروة العشاء 8م - 10م', 'Peak 8PM - 10PM')}
            </Badge>
          </div>

          <div className="mt-6 grid h-52 grid-cols-7 items-end gap-3 pt-4">
            {metrics.hourlySalesSeries.map((point) => {
              const heightPct = Math.max(12, Math.round((point.salesEgp / maxHourlySales) * 100));
              return (
                <div key={point.hour} className="flex h-full flex-col items-center justify-end gap-2">
                  <span className="text-[11px] font-bold text-slate-600 tabular-nums">
                    {(point.salesEgp / 1000).toFixed(1)}k
                  </span>
                  <div className="flex w-full flex-1 items-end justify-center rounded-xl bg-slate-100 p-1">
                    <div
                      style={{ height: `${heightPct}%` }}
                      className="w-full rounded-lg bg-gradient-to-t from-emerald-600 to-teal-400 transition-all"
                    />
                  </div>
                  <span className="text-[11px] font-bold text-slate-500">{point.hour}</span>
                </div>
              );
            })}
          </div>
        </Card>

        <Card className="p-6 lg:col-span-5">
          <h3 className="text-base font-extrabold text-slate-900">
            {t('مزيج قنوات البيع والربحية', 'Sales Channel Mix')}
          </h3>
          <p className="text-xs text-slate-500">
            {t(
              '89% من الطلبات اليوم تمر عبر القنوات المباشرة بدون عمولة وسطاء!',
              '89% of orders today flowed through 0%-commission direct channels!'
            )}
          </p>

          <div className="mt-5 space-y-4">
            {metrics.channelBreakdown.map((ch) => (
              <div key={ch.channel} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-800">{ch.channel}</span>
                  <span className="font-extrabold text-slate-900 tabular-nums">
                    {formatEGP(ch.salesMinor, locale)} ({ch.sharePct}%)
                  </span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className={`h-full rounded-full ${ch.color}`}
                    style={{ width: `${ch.sharePct}%` }}
                  />
                </div>
                <p className="text-[11px] text-slate-500 tabular-nums">
                  {ch.orders} {t('طلب مكتمل', 'orders')}
                </p>
              </div>
            ))}
          </div>
        </Card>
      </div>

      {/* Live Orders Feed + Multi-Branch Performance */}
      <div className="grid gap-6 lg:grid-cols-12">
        <Card className="p-6 lg:col-span-7">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-extrabold text-slate-900">
              {t('أحدث الطلبات الحية عبر الفروع', 'Live Order Stream')}
            </h3>
            <Link href="/kds" className="text-xs font-bold text-emerald-600 hover:underline">
              {t('فتح شاشة المطبخ KDS ←', 'Open Kitchen KDS ->')}
            </Link>
          </div>

          <div className="mt-4 divide-y divide-slate-100">
            {metrics.recentLiveOrders.map((ord) => (
              <div
                key={ord.id}
                className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs"
              >
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-extrabold text-slate-900">{ord.id}</span>
                    <Badge tone={ord.badgeTone}>{ord.statusAr}</Badge>
                    <span className="text-slate-400">{ord.timeAgo}</span>
                  </div>
                  <p className="font-medium text-slate-600">
                    {ord.customerAr} • {ord.channelAr} ({ord.branchAr})
                  </p>
                </div>
                <span className="text-sm font-black text-slate-900 tabular-nums">
                  {formatEGP(ord.totalMinor, locale)}
                </span>
              </div>
            ))}
          </div>
        </Card>

        <Card className="p-6 lg:col-span-5">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-extrabold text-slate-900">
              {t('أداء الفروع والمطبخ المركزي', 'Branches & Commissary')}
            </h3>
            <Link href="/admin/branches" className="text-xs font-bold text-emerald-600 hover:underline">
              {t('إدارة الفروع', 'Manage Branches')}
            </Link>
          </div>

          <div className="mt-4 space-y-3">
            {DEMO_BRANCHES.map((br) => (
              <div
                key={br.id}
                className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-3.5 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-extrabold text-slate-900">
                    {t(br.nameAr, br.nameEn)}
                  </span>
                  <Badge tone={br.isCentralKitchen ? 'violet' : 'emerald'}>
                    {br.isCentralKitchen
                      ? t('مطبخ مركزي', 'Commissary')
                      : t('مفتوح الآن', 'Open')}
                  </Badge>
                </div>
                {!br.isCentralKitchen ? (
                  <div className="mt-2 flex items-center justify-between text-slate-600 tabular-nums">
                    <span>
                      {br.todayOrdersCount} {t('طلب اليوم', 'orders')} • {br.activeTablesCount}{' '}
                      {t('طاولة', 'tables')}
                    </span>
                    <span className="font-black text-emerald-700">
                      {formatEGP(br.todaySalesMinor, locale)}
                    </span>
                  </div>
                ) : (
                  <p className="mt-1.5 text-slate-500">
                    {t(
                      'يغذي فرعي المعادي ومدينة نصر بالتتبيلات والصوصات المجهزة يومياً',
                      'Supplies Maadi & Nasr City branches with daily prep batches'
                    )}
                  </p>
                )}
              </div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}
