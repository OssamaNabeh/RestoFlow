'use client';

import React, { useState, useMemo } from 'react';
import Link from 'next/link';
import {
  Truck,
  Phone,
  Navigation,
  MapPin,
  Banknote,
  CheckCircle2,
  Clock,
  Home,
  ShieldCheck,
  Wallet,
  Sparkles,
} from 'lucide-react';
import { formatEGP } from '@/lib/money';
import { useI18n } from '@/lib/i18n';
import { apiRequest } from '@/lib/api';

interface DriverDeliveryOrder {
  id: string;
  orderNumber: string;
  customerNameAr: string;
  customerNameEn: string;
  customerPhone: string;
  areaAr: string;
  streetAr: string;
  buildingAr: string;
  floorAr: string;
  apartmentAr: string;
  landmarkAr: string;
  mapsQuery: string;
  etaMinutes: number;
  paymentType: 'cod' | 'paid_online';
  paymentLabelAr: string;
  codAmountMinor: number;
  itemsSummaryAr: string;
  status: 'assigned' | 'on_way' | 'delivered';
}

const INITIAL_DRIVER_ORDERS: DriverDeliveryOrder[] = [
  {
    id: 'del-101',
    orderNumber: 'ORD-1094',
    customerNameAr: 'أ/ طارق عبد العزيز المنياوي',
    customerNameEn: 'Tarek Abdelaziz',
    customerPhone: '+201012345678',
    areaAr: 'المعادي سرايات',
    streetAr: 'شارع 9 الرئيسي',
    buildingAr: 'عمارة 14 (برج الياسمين)',
    floorAr: 'الدور 3',
    apartmentAr: 'شقة 6',
    landmarkAr: 'بجوار محطة مترو المعادي وأمام صيدلية العزبي',
    mapsQuery: '29.9602,31.2569',
    etaMinutes: 12,
    paymentType: 'cod',
    paymentLabelAr: 'تحصيل نقدي عند الاستلام (COD)',
    codAmountMinor: 58500,
    itemsSummaryAr: '1× مشكل مشويات نصف كيلو بلس + 2× شاورما فراخ سوري + 2× سوبيا',
    status: 'on_way',
  },
  {
    id: 'del-102',
    orderNumber: 'ORD-1097',
    customerNameAr: 'م/ كريم فؤاد الجندي',
    customerNameEn: 'Eng. Karim Fouad',
    customerPhone: '+201288776655',
    areaAr: 'دجلة المعادي',
    streetAr: 'شارع 216',
    buildingAr: 'فيلا 18',
    floorAr: 'الأرضي',
    apartmentAr: 'مدخل رئيسي',
    landmarkAr: 'أمام بوابة نادي المعادي الرياضي مباشرة',
    mapsQuery: '29.9554,31.2752',
    etaMinutes: 22,
    paymentType: 'paid_online',
    paymentLabelAr: 'مدفوع مسبقاً عبر InstaPay (مؤكد بالـ OCR)',
    codAmountMinor: 0,
    itemsSummaryAr: '1× مشكل مشويات كيلو عائلي ملكي + 2× حواوشي المحروسة المخصوص',
    status: 'assigned',
  },
  {
    id: 'del-103',
    orderNumber: 'ORD-1099',
    customerNameAr: 'أ/ نهى محمود سامي',
    customerNameEn: 'Noha Mahmoud',
    customerPhone: '+201144556677',
    areaAr: 'زهراء المعادي',
    streetAr: 'شارع الخمسين',
    buildingAr: 'عمارة 31 (عمارات نيركو)',
    floorAr: 'الدور 5',
    apartmentAr: 'شقة 52',
    landmarkAr: 'بجوار كارفور زهراء المعادي',
    mapsQuery: '29.9698,31.3091',
    etaMinutes: 28,
    paymentType: 'cod',
    paymentLabelAr: 'تحصيل نقدي عند الاستلام (COD)',
    codAmountMinor: 39000,
    itemsSummaryAr: '2× كفتة حاتي ضاني + 1× تشكيلة مقبلات + 1× طاجن أم علي',
    status: 'assigned',
  },
  {
    id: 'del-098',
    orderNumber: 'ORD-1076',
    customerNameAr: 'د/ عمرو صلاح',
    customerNameEn: 'Dr. Amr Salah',
    customerPhone: '+201099887766',
    areaAr: 'كورنيش المعادي',
    streetAr: 'شارع النيل',
    buildingAr: 'برج النيل بلازا 8',
    floorAr: 'الدور 9',
    apartmentAr: 'شقة 94',
    landmarkAr: 'بجوار مستشفى السلام الدولي',
    mapsQuery: '29.9752,31.2398',
    etaMinutes: 0,
    paymentType: 'cod',
    paymentLabelAr: 'تم التحصيل نقداً',
    codAmountMinor: 44500,
    itemsSummaryAr: '1× طاجن عكاوي + 1× ممبار محمر + 2× بيبسي',
    status: 'delivered',
  },
];

export default function DriverMiniPwaPage() {
  const { locale, dir, toggleLocale, t } = useI18n();

  const [orders, setOrders] = useState<DriverDeliveryOrder[]>(INITIAL_DRIVER_ORDERS);
  const [openingFloatMinor] = useState<number>(20000); // 200.00 EGP change float
  const [handedToCashierMinor, setHandedToCashierMinor] = useState<number>(30000); // 300.00 EGP partial handover
  const [settlementToast, setSettlementToast] = useState<string | null>(null);

  const activeOrders = useMemo(
    () => orders.filter((o) => o.status !== 'delivered'),
    [orders]
  );

  const deliveredOrders = useMemo(
    () => orders.filter((o) => o.status === 'delivered'),
    [orders]
  );

  // COD Custody & End-of-Shift Settlement Math in exact piasters
  const totalCodCollectedMinor = useMemo(
    () =>
      deliveredOrders.reduce(
        (sum, o) => sum + (o.paymentType === 'cod' ? o.codAmountMinor : 0),
        0
      ),
    [deliveredOrders]
  );

  const totalExpectedWithFloatMinor = openingFloatMinor + totalCodCollectedMinor;
  const remainingCustodyMinor = Math.max(0, totalExpectedWithFloatMinor - handedToCashierMinor);

  const handleStartTrip = async (order: DriverDeliveryOrder) => {
    await apiRequest(`/delivery/${order.id}/status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'on_way' }),
      fallbackData: { ok: true },
    });
    setOrders((prev) =>
      prev.map((o) => (o.id === order.id ? { ...o, status: 'on_way' } : o))
    );
  };

  const handleConfirmDeliveryAndCollect = async (order: DriverDeliveryOrder) => {
    await apiRequest(`/delivery/${order.id}/deliver`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cod_collected_minor: order.codAmountMinor }),
      fallbackData: { ok: true },
    });
    setOrders((prev) =>
      prev.map((o) => (o.id === order.id ? { ...o, status: 'delivered' } : o))
    );
    setSettlementToast(
      order.paymentType === 'cod'
        ? t(
            `تم تأكيد تسليم الطلب #${order.orderNumber} وإضافة ${formatEGP(order.codAmountMinor, locale)} إلى عهدتك النقدية!`,
            `Delivered #${order.orderNumber} & recorded ${formatEGP(order.codAmountMinor, locale)} COD!`
          )
        : t(
            `تم تأكيد تسليم الطلب المدفوع مسبقاً #${order.orderNumber} بنجاح!`,
            `Delivered prepaid order #${order.orderNumber}!`
          )
    );
    setTimeout(() => setSettlementToast(null), 4000);
  };

  const handleSettleShiftCash = async () => {
    if (remainingCustodyMinor === 0) return;
    await apiRequest('/delivery/cash-settlements', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        expected_minor: totalExpectedWithFloatMinor,
        received_minor: totalExpectedWithFloatMinor,
      }),
      fallbackData: { ok: true },
    });
    setHandedToCashierMinor(totalExpectedWithFloatMinor);
    setSettlementToast(
      t(
        'تمت تسوية عهدة الوردية بالكامل مع الكاشير بفارق 0.00 ج.م وتسجيل الإيصال في سجل التسويات!',
        'End-of-shift COD custody settled with cashier (0.00 EGP variance)!'
      )
    );
    setTimeout(() => setSettlementToast(null), 4500);
  };

  return (
    <div dir={dir} className="min-h-screen bg-slate-950 text-slate-100 pb-10">
      {/* Mobile-First Captain Header */}
      <header className="bg-slate-900 border-b border-slate-800 px-4 py-3.5 sticky top-0 z-30">
        <div className="max-w-xl mx-auto flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <Link
              href="/"
              className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200"
            >
              <Home className="w-4 h-4" />
            </Link>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="font-extrabold text-sm">
                  {t('كابتن محمود عبد الرحمن', 'Capt. Mahmoud Abdelrahman')}
                </h1>
                <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 text-[10px] font-extrabold">
                  {t('متاح للتوصيل', 'ON DUTY')}
                </span>
              </div>
              <p className="text-[11px] text-slate-400">
                {t('تطبيق الطيارين السريع — فرع المعادي', 'Driver Mini-PWA • Maadi Branch')}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={toggleLocale}
            className="px-3 py-1.5 rounded-xl bg-slate-800 text-xs font-bold"
          >
            {locale === 'ar' ? 'EN' : 'عربي'}
          </button>
        </div>
      </header>

      <main className="max-w-xl mx-auto px-4 pt-4 space-y-5">
        {settlementToast && (
          <div className="p-3 rounded-2xl bg-emerald-600 text-white text-xs font-extrabold flex items-center gap-2 shadow-lg">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{settlementToast}</span>
          </div>
        )}

        {/* Active Assigned Orders Section */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-extrabold text-sm text-white flex items-center gap-2">
              <Truck className="w-4 h-4 text-amber-400" />
              <span>
                {t(
                  `الطلبات المسندة للتوصيل الآن (${activeOrders.length})`,
                  `Active Assigned Deliveries (${activeOrders.length})`
                )}
              </span>
            </h2>
            <span className="text-[11px] text-slate-400">
              {t('مرتبة حسب أولوية الوصول', 'Sorted by ETA priority')}
            </span>
          </div>

          {activeOrders.length === 0 ? (
            <div className="p-8 rounded-2xl bg-slate-900 border border-slate-800 text-center space-y-2">
              <CheckCircle2 className="w-10 h-10 text-emerald-400 mx-auto" />
              <p className="font-bold text-sm">
                {t('تم تسليم جميع الطلبات المسندة إليك بنجاح!', 'All assigned orders delivered!')}
              </p>
              <p className="text-xs text-slate-400">
                {t('يمكنك مراجعة وتوريد عهدة النقدية بالأسفل.', 'Review your End-of-Shift Cash Settlement below.')}
              </p>
            </div>
          ) : (
            activeOrders.map((order) => (
              <article
                key={order.id}
                className="rounded-2xl bg-slate-900 border border-slate-800 p-4 space-y-3.5 shadow-lg"
              >
                {/* Top Order Number + Payment Status Badge */}
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-extrabold text-base text-white tabular-nums">
                        #{order.orderNumber}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-md text-[11px] font-extrabold ${
                          order.status === 'on_way'
                            ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                            : 'bg-slate-800 text-slate-300'
                        }`}
                      >
                        {order.status === 'on_way'
                          ? t('في الطريق للعميل', 'On The Way')
                          : t('جاهز بالفرع للاستلام', 'Assigned')}
                      </span>
                    </div>
                    <p className="text-sm font-bold text-slate-200 mt-1">
                      {locale === 'ar' ? order.customerNameAr : order.customerNameEn}
                    </p>
                  </div>

                  <div className="text-end">
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-amber-300 tabular-nums">
                      <Clock className="w-3.5 h-3.5" />
                      {order.etaMinutes} {t('دقيقة', 'min')}
                    </span>
                  </div>
                </div>

                {/* COD vs Prepaid Alert Banner */}
                <div
                  className={`p-3 rounded-xl border flex items-center justify-between ${
                    order.paymentType === 'cod'
                      ? 'bg-amber-500/15 border-amber-500/40 text-amber-200'
                      : 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200'
                  }`}
                >
                  <div className="flex items-center gap-2 text-xs font-bold">
                    {order.paymentType === 'cod' ? (
                      <Banknote className="w-4 h-4 text-amber-400 shrink-0" />
                    ) : (
                      <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                    )}
                    <span>{order.paymentLabelAr}</span>
                  </div>
                  <span className="font-extrabold text-base tabular-nums">
                    {order.paymentType === 'cod'
                      ? formatEGP(order.codAmountMinor, locale)
                      : t('0.00 ج.م', '0.00 EGP')}
                  </span>
                </div>

                {/* Structured Egyptian Address Card (Area / Street / Building / Floor / Landmark) */}
                <div className="p-3 rounded-xl bg-slate-950/80 border border-slate-800 space-y-1.5 text-xs">
                  <div className="flex items-center gap-1.5 font-extrabold text-emerald-400">
                    <MapPin className="w-4 h-4 shrink-0" />
                    <span>{order.areaAr}</span>
                    <span>•</span>
                    <span>{order.streetAr}</span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 pt-1 text-slate-300">
                    <div className="bg-slate-900 p-2 rounded-lg">
                      <span className="block text-[10px] text-slate-500">{t('العقار', 'Building')}</span>
                      <span className="font-bold">{order.buildingAr}</span>
                    </div>
                    <div className="bg-slate-900 p-2 rounded-lg">
                      <span className="block text-[10px] text-slate-500">{t('الدور', 'Floor')}</span>
                      <span className="font-bold">{order.floorAr}</span>
                    </div>
                    <div className="bg-slate-900 p-2 rounded-lg">
                      <span className="block text-[10px] text-slate-500">{t('الشقة', 'Apt')}</span>
                      <span className="font-bold">{order.apartmentAr}</span>
                    </div>
                  </div>
                  <p className="text-amber-300/90 font-semibold pt-1">
                    📍 {t('علامة مميزة:', 'Landmark:')} {order.landmarkAr}
                  </p>
                  <p className="text-slate-400 text-[11px] pt-0.5 border-t border-slate-800">
                    🛍️ {order.itemsSummaryAr}
                  </p>
                </div>

                {/* 1-Tap Call Customer & 1-Tap Open Google Maps */}
                <div className="grid grid-cols-2 gap-2.5">
                  <a
                    href={`tel:${order.customerPhone}`}
                    className="py-3 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-extrabold text-xs flex items-center justify-center gap-2 border border-slate-700 transition"
                  >
                    <Phone className="w-4 h-4 text-emerald-400" />
                    <span>{t('اتصال بالعميل', 'Call Customer')}</span>
                  </a>
                  <a
                    href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
                      order.mapsQuery
                    )}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="py-3 px-3 rounded-xl bg-sky-600 hover:bg-sky-500 text-white font-extrabold text-xs flex items-center justify-center gap-2 transition"
                  >
                    <Navigation className="w-4 h-4" />
                    <span>{t('فتح Google Maps', 'Google Maps')}</span>
                  </a>
                </div>

                {/* Confirm Delivery & Collect Cash Action */}
                {order.status === 'assigned' && (
                  <button
                    type="button"
                    onClick={() => handleStartTrip(order)}
                    className="w-full py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-amber-300 font-bold text-xs border border-amber-500/30"
                  >
                    {t('استلام الطلب من المطبخ وبدء التحرك', 'Pick Up & Start Trip')}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => handleConfirmDeliveryAndCollect(order)}
                  className="w-full py-3.5 px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-sm flex items-center justify-center gap-2 shadow-md transition"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>
                    {order.paymentType === 'cod'
                      ? `${t('تأكيد التسليم وتحصيل الكاش', 'Confirm Delivery & Collect Cash')} (${formatEGP(
                          order.codAmountMinor,
                          locale
                        )})`
                      : t('تأكيد التسليم للعميل (مدفوع مسبقاً)', 'Confirm Prepaid Delivery')}
                  </span>
                </button>
              </article>
            ))
          )}
        </section>

        {/* End-of-Shift Cash Settlement Card */}
        <section className="rounded-2xl bg-gradient-to-br from-slate-900 to-slate-900 border-2 border-emerald-500/40 p-4 space-y-3.5 shadow-xl">
          <div className="flex items-center justify-between">
            <h2 className="font-extrabold text-sm text-white flex items-center gap-2">
              <Wallet className="w-4 h-4 text-emerald-400" />
              <span>
                {t(
                  'تسوية عهدة الكابتن النقدية لنهاية الوردية',
                  'End-of-Shift Cash Settlement (COD Custody)'
                )}
              </span>
            </h2>
            <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-slate-800 text-slate-300 tabular-nums">
              {t(`طلبات مسلمة: ${deliveredOrders.length}`, `Delivered: ${deliveredOrders.length}`)}
            </span>
          </div>

          <div className="bg-slate-950 rounded-xl p-3.5 border border-slate-800 space-y-2 text-xs tabular-nums">
            <div className="flex justify-between text-slate-400">
              <span>{t('عهدة الفكة المستلمة بداية الوردية:', 'Opening Change Float:')}</span>
              <span>{formatEGP(openingFloatMinor, locale)}</span>
            </div>
            <div className="flex justify-between text-amber-300 font-bold">
              <span>{t('إجمالي النقدية المحصلة من طلبات COD:', 'Total COD Collected:')}</span>
              <span>{formatEGP(totalCodCollectedMinor, locale)}</span>
            </div>
            <div className="flex justify-between text-slate-300">
              <span>{t('إجمالي العهدة المطلوبة (الفكة + COD):', 'Total Expected Cash:')}</span>
              <span className="font-bold">{formatEGP(totalExpectedWithFloatMinor, locale)}</span>
            </div>
            <div className="flex justify-between text-emerald-400">
              <span>{t('المسلّم للكاشير حتى الآن:', 'Handed Over to Cashier:')}</span>
              <span className="font-bold">- {formatEGP(handedToCashierMinor, locale)}</span>
            </div>
            <div className="pt-2.5 mt-1 border-t border-slate-800 flex items-center justify-between text-sm font-extrabold">
              <span className="text-white">
                {t('المتبقي في عهدة الكابتن للتوريد:', 'Remaining Cash Due to Cashier:')}
              </span>
              <span
                className={
                  remainingCustodyMinor === 0 ? 'text-emerald-400' : 'text-amber-400 text-base'
                }
              >
                {formatEGP(remainingCustodyMinor, locale)}
              </span>
            </div>
          </div>

          <button
            type="button"
            disabled={remainingCustodyMinor === 0}
            onClick={handleSettleShiftCash}
            className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-800 disabled:text-emerald-400 text-white font-extrabold text-xs flex items-center justify-center gap-2 transition"
          >
            <Sparkles className="w-4 h-4" />
            <span>
              {remainingCustodyMinor === 0
                ? t('تمت تسوية عهدة الوردية بالكامل مع الكاشير ✓', 'Shift Custody Fully Settled ✓')
                : `${t('توريد المتبقي وتسوية العهدة مع الكاشير', 'Hand Over & Settle Shift')} (${formatEGP(
                    remainingCustodyMinor,
                    locale
                  )})`}
            </span>
          </button>
        </section>
      </main>
    </div>
  );
}
