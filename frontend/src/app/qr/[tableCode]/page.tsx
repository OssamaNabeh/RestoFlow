'use client';

import React, { useState, useMemo } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  ShieldCheck,
  QrCode,
  Users,
  Bell,
  Receipt,
  Split,
  Plus,
  Check,
  MapPin,
  Sparkles,
  CreditCard,
  Banknote,
  KeyRound,
  ChefHat,
  Home,
  AlertTriangle,
  CheckCircle2,
} from 'lucide-react';
import { formatEGP, calculateEgyptTaxWaterfall } from '@/lib/money';
import { useI18n } from '@/lib/i18n';
import { apiRequest } from '@/lib/api';

interface SharedTableItem {
  id: string;
  guestNameAr: string;
  guestNameEn: string;
  isCurrentGuest: boolean;
  nameAr: string;
  nameEn: string;
  qty: number;
  unitPriceMinor: number;
  status: 'in_kitchen' | 'pending_staff_approval' | 'served';
  timeAgoAr: string;
}

interface QrQuickDish {
  id: string;
  nameAr: string;
  nameEn: string;
  priceMinor: number;
  categoryAr: string;
}

const DEMO_VALID_PIN = '4829';

const QR_DINE_IN_MENU: QrQuickDish[] = [
  {
    id: 'qr-shawarma',
    nameAr: 'شاورما فراخ سوري ع الفحم',
    nameEn: 'Syrian Charcoal Chicken Shawarma',
    priceMinor: 11500,
    categoryAr: 'الشاورما',
  },
  {
    id: 'qr-mix-grill',
    nameAr: 'مشكل مشويات المحروسة ثلث كيلو',
    nameEn: 'Mahrousa Mixed Grill 330g',
    priceMinor: 38000,
    categoryAr: 'المشويات',
  },
  {
    id: 'qr-kofta',
    nameAr: 'كفتة حاتي ضاني بلدي ربع كيلو',
    nameEn: 'Egyptian Hati Lamb Kofta 250g',
    priceMinor: 26500,
    categoryAr: 'المشويات',
  },
  {
    id: 'qr-mezze',
    nameAr: 'تشكيلة مقبلات (طحينة وبابا غنوج وسلطة)',
    nameEn: 'Egyptian Mezze Platter',
    priceMinor: 7500,
    categoryAr: 'المقبلات',
  },
  {
    id: 'qr-sobia',
    nameAr: 'سوبيا المحروسة بالقشطة وجوز الهند',
    nameEn: 'Fresh Coconut Cream Sobia',
    priceMinor: 5500,
    categoryAr: 'المشروبات',
  },
  {
    id: 'qr-om-ali',
    nameAr: 'طاجن أم علي بالمكسرات والقشطة البلدي',
    nameEn: 'Oven-Baked Om Ali with Nuts',
    priceMinor: 8500,
    categoryAr: 'الحلويات',
  },
];

const INITIAL_SHARED_SESSION_ITEMS: SharedTableItem[] = [
  {
    id: 'sh-1',
    guestNameAr: 'أحمد',
    guestNameEn: 'Ahmed',
    isCurrentGuest: false,
    nameAr: 'شاورما فراخ سوري ع الفحم',
    nameEn: 'Syrian Chicken Shawarma',
    qty: 1,
    unitPriceMinor: 11500,
    status: 'served',
    timeAgoAr: 'أحمد أضاف 1 شاورما فراخ سوري (منذ 14 د)',
  },
  {
    id: 'sh-2',
    guestNameAr: 'سارة',
    guestNameEn: 'Sara',
    isCurrentGuest: false,
    nameAr: 'مشكل مشويات المحروسة ثلث كيلو',
    nameEn: 'Mahrousa Mixed Grill 330g',
    qty: 1,
    unitPriceMinor: 38000,
    status: 'in_kitchen',
    timeAgoAr: 'سارة أضافت 1 مشكل مشويات المحروسة (منذ 6 د)',
  },
  {
    id: 'sh-3',
    guestNameAr: 'أحمد',
    guestNameEn: 'Ahmed',
    isCurrentGuest: false,
    nameAr: 'تشكيلة مقبلات (طحينة وبابا غنوج وسلطة)',
    nameEn: 'Egyptian Mezze Platter',
    qty: 1,
    unitPriceMinor: 7500,
    status: 'served',
    timeAgoAr: 'أحمد أضاف 1 تشكيلة مقبلات (منذ 12 د)',
  },
];

export default function AntiSpamQrTablePage() {
  const params = useParams();
  const { locale, dir, toggleLocale, t } = useI18n();

  const tableCode = typeof params?.tableCode === 'string' ? params.tableCode : 'T-05';

  // Layer 1 & Layer 2 Anti-Spam Session Gate State
  const [guestName, setGuestName] = useState<string>('كريم');
  const [pinInput, setPinInput] = useState<string>('');
  const [pinError, setPinError] = useState<string | null>(null);
  const [geofenceChecked, setGeofenceChecked] = useState<boolean>(true);
  const [sessionUnlocked, setSessionUnlocked] = useState<boolean>(false);

  // Shared Table Session State
  const [sharedItems, setSharedItems] = useState<SharedTableItem[]>(INITIAL_SHARED_SESSION_ITEMS);
  const [actionBanner, setActionBanner] = useState<string | null>(null);

  // Split My Share Calculator & Payment State
  const [splitDrawerOpen, setSplitDrawerOpen] = useState<boolean>(false);
  const [splitCalcMode, setSplitCalcMode] = useState<'my_items' | 'equal'>('my_items');
  const [equalTotalGuests, setEqualTotalGuests] = useState<number>(3);
  const [selectedShareItemIds, setSelectedShareItemIds] = useState<string[]>([]);
  const [paymentSuccessMsg, setPaymentSuccessMsg] = useState<string | null>(null);

  const handleUnlockSession = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = pinInput.trim();
    if (trimmed !== DEMO_VALID_PIN) {
      setPinError(
        t(
          `رمز الجلسة غير صحيح — للتجربة السريعة استخدم رمز الطاولة الحالي: ${DEMO_VALID_PIN}`,
          `Invalid Table PIN — use demo PIN ${DEMO_VALID_PIN}`
        )
      );
      return;
    }

    await apiRequest(`/public/qr/${tableCode}/join`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        session_pin: trimmed,
        guest_name: guestName,
        geofence_verified: geofenceChecked,
      }),
      fallbackData: { ok: true, dynamic_token: 'tok_live_session' },
    });

    setPinError(null);
    setSessionUnlocked(true);
  };

  const handleAddDishToSharedTable = async (dish: QrQuickDish) => {
    const newEntry: SharedTableItem = {
      id: `sh-${Date.now()}`,
      guestNameAr: guestName || 'ضيف',
      guestNameEn: guestName || 'Guest',
      isCurrentGuest: true,
      nameAr: dish.nameAr,
      nameEn: dish.nameEn,
      qty: 1,
      unitPriceMinor: dish.priceMinor,
      status: 'in_kitchen',
      timeAgoAr: `${guestName || 'أنت'} أضاف 1 ${dish.nameAr} (الآن)`,
    };

    await apiRequest(`/public/qr/${tableCode}/items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        dish_id: dish.id,
        guest_name: guestName,
        qty: 1,
      }),
      fallbackData: { ok: true },
    });

    setSharedItems((prev) => [newEntry, ...prev]);
    setSelectedShareItemIds((prev) => [...prev, newEntry.id]);
    setActionBanner(
      t(
        `تمت إضافة "${dish.nameAr}" إلى جلسة طاولة ${tableCode} التشاركية وإرسالها للمطبخ!`,
        `Added "${dish.nameEn}" to Table ${tableCode}'s shared tab!`
      )
    );
    setTimeout(() => setActionBanner(null), 3500);
  };

  // Quick Service Actions: Call Waiter & Ask for Bill
  const triggerServiceRequest = async (type: 'call_waiter' | 'ask_bill') => {
    await apiRequest(`/public/qr/${tableCode}/service-request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ request_type: type, guest_name: guestName }),
      fallbackData: { ok: true },
    });
    setActionBanner(
      type === 'call_waiter'
        ? t(
            `🔔 تم إرسال نداء فوري للويتر المسؤول عن طاولة ${tableCode} — سيصلك خلال لحظات!`,
            `🔔 Waiter notified for Table ${tableCode}!`
          )
        : t(
            `🧾 تم إشعار الكاشير والويتر بطلب شيك الحساب لطاولة ${tableCode} — يمكنك أيضاً تقسيم حصتك بالأسفل!`,
            `🧾 Bill requested for Table ${tableCode}!`
          )
    );
    if (type === 'ask_bill') {
      openSplitCalculator();
    }
  };

  // Full Table Waterfall (12% Dine-in Service Charge + 14% Egypt VAT)
  const fullTableWaterfall = useMemo(() => {
    const sub = sharedItems.reduce((s, it) => s + it.unitPriceMinor * it.qty, 0);
    return calculateEgyptTaxWaterfall({
      subtotalMinor: sub,
      orderType: 'dine_in',
      serviceChargePct: 12,
      vatPct: 14,
      taxInclusive: false,
    });
  }, [sharedItems]);

  const openSplitCalculator = () => {
    const myIds = sharedItems.filter((i) => i.isCurrentGuest).map((i) => i.id);
    setSelectedShareItemIds(myIds.length > 0 ? myIds : sharedItems[0] ? [sharedItems[0].id] : []);
    setSplitDrawerOpen(true);
  };

  // Guest's Calculated Share in exact piasters
  const myCalculatedShareMinor = useMemo(() => {
    if (splitCalcMode === 'equal') {
      const n = Math.max(1, equalTotalGuests);
      return Math.ceil(fullTableWaterfall.totalMinor / n);
    }
    const chosenSubtotal = sharedItems
      .filter((i) => selectedShareItemIds.includes(i.id))
      .reduce((s, i) => s + i.unitPriceMinor * i.qty, 0);
    return calculateEgyptTaxWaterfall({
      subtotalMinor: chosenSubtotal,
      orderType: 'dine_in',
      serviceChargePct: 12,
      vatPct: 14,
      taxInclusive: false,
    }).totalMinor;
  }, [splitCalcMode, equalTotalGuests, fullTableWaterfall.totalMinor, sharedItems, selectedShareItemIds]);

  const handleSettleMyShare = (method: 'online' | 'cashier') => {
    setPaymentSuccessMsg(
      method === 'online'
        ? t(
            `تم سداد حصتك (${formatEGP(myCalculatedShareMinor, locale)}) أونلاين بنجاح وتحديث شيك الطاولة ${tableCode}!`,
            `Paid your share (${formatEGP(myCalculatedShareMinor, locale)}) online!`
          )
        : t(
            `تم إرسال طلب تحصيل حصتك (${formatEGP(myCalculatedShareMinor, locale)}) نقداً/فيزا مع ويتر طاولة ${tableCode}!`,
            `Notified waiter/cashier to collect your share (${formatEGP(myCalculatedShareMinor, locale)})!`
          )
    );
    setSplitDrawerOpen(false);
  };

  // Gate Screen: Prompt for 4-Digit Anti-Spam Session PIN + Geofence Badge
  if (!sessionUnlocked) {
    return (
      <div
        dir={dir}
        className="min-h-screen bg-gradient-to-b from-slate-950 via-slate-900 to-emerald-950 text-white flex items-center justify-center p-4"
      >
        <div className="max-w-md w-full bg-slate-900/95 border border-slate-800 rounded-3xl p-6 shadow-2xl space-y-5">
          <div className="flex items-center justify-between">
            <Link
              href="/tables"
              className="text-xs text-slate-400 hover:text-white flex items-center gap-1"
            >
              <Home className="w-3.5 h-3.5" />
              <span>{t('خريطة الصالة', 'Floor Map')}</span>
            </Link>
            <button
              type="button"
              onClick={toggleLocale}
              className="px-2.5 py-1 rounded-lg bg-slate-800 text-xs font-bold"
            >
              {locale === 'ar' ? 'EN' : 'عربي'}
            </button>
          </div>

          <div className="text-center space-y-2">
            <div className="w-14 h-14 rounded-2xl bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center mx-auto text-emerald-400">
              <QrCode className="w-8 h-8" />
            </div>
            <span className="inline-block px-3 py-0.5 rounded-full bg-amber-400/20 text-amber-300 text-xs font-extrabold">
              {t(`طاولة رقم ${tableCode} • الصالة الداخلية`, `Table ${tableCode} • Dine-in`)}
            </span>
            <h1 className="text-xl font-extrabold">
              {t('مشويات ومطبخ المحروسة — منيو الطاولة التشاركي', 'Mahrousa Shared QR Table Menu')}
            </h1>
            <p className="text-xs text-slate-400 leading-relaxed">
              {t(
                'للحماية من الطلبات الوهمية من خارج المطعم، يرجى إدخال رمز الجلسة المكون من 4 أرقام الموجود على الطاولة أو لدى الويتر.',
                'Anti-Spam Protection: Enter the 4-digit Table Session PIN displayed on your table stand.'
              )}
            </p>
          </div>

          {/* Demo PIN Hint Box for Instant Testing */}
          <div className="p-3 rounded-2xl bg-amber-500/15 border border-amber-400/40 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs text-amber-200">
              <KeyRound className="w-4 h-4 text-amber-400 shrink-0" />
              <span>
                {t('رمز التجربة السريعة للطاولة:', 'Demo Table PIN:')}{' '}
                <strong className="font-mono text-sm text-white tracking-widest">
                  {DEMO_VALID_PIN}
                </strong>
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                setPinInput(DEMO_VALID_PIN);
                setPinError(null);
              }}
              className="px-2.5 py-1 rounded-lg bg-amber-400 text-slate-950 text-xs font-extrabold hover:bg-amber-300"
            >
              {t('تعبئة تلقائية', 'Auto-fill')}
            </button>
          </div>

          {/* Optional GPS Geofence Verification Badge */}
          <button
            type="button"
            onClick={() => setGeofenceChecked((v) => !v)}
            className={`w-full p-3 rounded-2xl border text-xs flex items-center justify-between transition ${
              geofenceChecked
                ? 'bg-emerald-950/60 border-emerald-600/50 text-emerald-300'
                : 'bg-slate-800 border-slate-700 text-slate-400'
            }`}
          >
            <span className="flex items-center gap-2 font-bold">
              <MapPin className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>
                {geofenceChecked
                  ? t(
                      'تم التحقق من السياج الجغرافي GPS (18 متر داخل فرع المعادي ✓)',
                      'GPS Geofence Verified (18m inside Maadi Branch ✓)'
                    )
                  : t('التحقق الجغرافي الاختياري غير مفعل', 'Optional GPS Geofence Off')}
              </span>
            </span>
            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
          </button>

          <form onSubmit={handleUnlockSession} className="space-y-3.5">
            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1">
                {t('اسمك على الطاولة (يظهر لأصدقائك في السلة المشتركة):', 'Your Name at the Table:')}
              </label>
              <input
                type="text"
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
                required
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-sm text-white"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1">
                {t('رمز جلسة الطاولة (4 أرقام):', '4-Digit Table Session PIN:')}
              </label>
              <input
                type="text"
                inputMode="numeric"
                maxLength={4}
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value.replace(/\D/g, '').slice(0, 4))}
                placeholder="4 8 2 9"
                className="w-full px-4 py-3 rounded-xl bg-slate-950 border-2 border-emerald-500/60 text-center font-mono font-extrabold text-2xl tracking-[0.5em] text-amber-300 tabular-nums focus:outline-none focus:border-emerald-400"
              />
            </div>

            {pinError && (
              <div className="p-2.5 rounded-xl bg-rose-950 border border-rose-700 text-xs text-rose-200 flex items-center gap-2 font-bold">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{pinError}</span>
              </div>
            )}

            <button
              type="submit"
              className="w-full py-3.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-sm shadow-lg transition"
            >
              {t('دخول جلسة الطاولة المشتركة والطلب الآن', 'Join Shared Table Session')}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div dir={dir} className="min-h-screen bg-slate-50 text-slate-900 pb-28">
      {/* Top Active Table Session Bar */}
      <header className="bg-slate-900 text-white px-4 py-3.5 sticky top-0 z-30 shadow-md">
        <div className="max-w-2xl mx-auto flex items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-lg bg-emerald-500 text-slate-950 font-extrabold text-xs">
                {tableCode}
              </span>
              <h1 className="font-extrabold text-sm">
                {t('جلسة الطاولة التشاركية الحية', 'Live Shared Table Session')}
              </h1>
            </div>
            <p className="text-[11px] text-emerald-300 flex items-center gap-1 mt-0.5">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>
                {t(
                  `موثق بـ PIN ${DEMO_VALID_PIN} • مرحباً ${guestName} (مع أحمد وسارة على نفس الطاولة)`,
                  `PIN ${DEMO_VALID_PIN} Verified • Dining as ${guestName} with Ahmed & Sara`
                )}
              </span>
            </p>
          </div>

          <button
            type="button"
            onClick={toggleLocale}
            className="px-2.5 py-1 rounded-lg bg-slate-800 text-xs font-bold"
          >
            {locale === 'ar' ? 'EN' : 'عربي'}
          </button>
        </div>
      </header>

      <main className="max-w-2xl mx-auto px-4 pt-4 space-y-5">
        {actionBanner && (
          <div className="p-3 rounded-2xl bg-emerald-700 text-white text-xs font-extrabold flex items-center gap-2 shadow-md">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{actionBanner}</span>
          </div>
        )}

        {paymentSuccessMsg && (
          <div className="p-3.5 rounded-2xl bg-emerald-50 border-2 border-emerald-500 text-emerald-950 text-xs font-extrabold flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{paymentSuccessMsg}</span>
          </div>
        )}

        {/* Quick Dine-In Service Actions: Call Waiter & Ask Bill */}
        <section className="grid grid-cols-3 gap-2.5">
          <button
            type="button"
            onClick={() => triggerServiceRequest('call_waiter')}
            className="p-3 rounded-2xl bg-white hover:bg-sky-50 border border-slate-200 shadow-sm flex flex-col items-center gap-1.5 text-xs font-extrabold text-slate-800 transition"
          >
            <Bell className="w-5 h-5 text-sky-600" />
            <span>{t('نادِ الويتر', 'Call Waiter')}</span>
          </button>
          <button
            type="button"
            onClick={() => triggerServiceRequest('ask_bill')}
            className="p-3 rounded-2xl bg-white hover:bg-amber-50 border border-slate-200 shadow-sm flex flex-col items-center gap-1.5 text-xs font-extrabold text-slate-800 transition"
          >
            <Receipt className="w-5 h-5 text-amber-600" />
            <span>{t('اطلب الحساب', 'Ask for Bill')}</span>
          </button>
          <button
            type="button"
            onClick={openSplitCalculator}
            className="p-3 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white shadow-sm flex flex-col items-center gap-1.5 text-xs font-extrabold transition"
          >
            <Split className="w-5 h-5" />
            <span>{t('احسب نصيبي وادفع', 'Split My Share')}</span>
          </button>
        </section>

        {/* Shared Table Feed: Items Added by Tablemates */}
        <section className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3 shadow-sm">
          <div className="flex items-center justify-between">
            <h2 className="font-extrabold text-sm text-slate-900 flex items-center gap-2">
              <Users className="w-4 h-4 text-emerald-600" />
              <span>
                {t('أصناف الطاولة المشتركة حتى الآن', 'Shared Table Activity & Tab')}
              </span>
            </h2>
            <span className="text-xs font-extrabold text-emerald-700 tabular-nums">
              {formatEGP(fullTableWaterfall.totalMinor, locale)}
            </span>
          </div>

          <div className="space-y-2">
            {sharedItems.map((it) => (
              <div
                key={it.id}
                className={`p-3 rounded-xl border flex items-center justify-between gap-2 ${
                  it.isCurrentGuest
                    ? 'bg-emerald-50/70 border-emerald-300'
                    : 'bg-slate-50 border-slate-200'
                }`}
              >
                <div>
                  <div className="text-xs font-extrabold text-slate-900">{it.timeAgoAr}</div>
                  <div className="flex items-center gap-2 mt-1">
                    <span
                      className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${
                        it.status === 'served'
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-amber-100 text-amber-900'
                      }`}
                    >
                      {it.status === 'served'
                        ? t('تم التقديم على الطاولة ✓', 'Served ✓')
                        : t('يحضر الآن في المطبخ 🔥', 'In Kitchen 🔥')}
                    </span>
                  </div>
                </div>
                <span className="font-extrabold text-xs text-slate-800 tabular-nums">
                  {formatEGP(it.unitPriceMinor * it.qty, locale)}
                </span>
              </div>
            ))}
          </div>
        </section>

        {/* Dine-in Menu to Add More Rounds */}
        <section className="space-y-3">
          <h2 className="font-extrabold text-sm text-slate-900 flex items-center gap-2">
            <ChefHat className="w-4 h-4 text-amber-600" />
            <span>{t('أضف أصناف جديدة لجلسة الطاولة', 'Add Dishes to Shared Table')}</span>
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {QR_DINE_IN_MENU.map((dish) => (
              <div
                key={dish.id}
                className="bg-white rounded-2xl border border-slate-200 p-3.5 flex items-center justify-between gap-3 shadow-sm"
              >
                <div>
                  <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded">
                    {dish.categoryAr}
                  </span>
                  <h3 className="font-extrabold text-xs text-slate-900 mt-1">
                    {locale === 'ar' ? dish.nameAr : dish.nameEn}
                  </h3>
                  <p className="text-xs font-extrabold text-slate-700 mt-0.5 tabular-nums">
                    {formatEGP(dish.priceMinor, locale)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleAddDishToSharedTable(dish)}
                  className="px-3 py-2 rounded-xl bg-slate-900 hover:bg-emerald-600 text-white text-xs font-extrabold flex items-center gap-1 transition shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{t('أضف', 'Add')}</span>
                </button>
              </div>
            ))}
          </div>
        </section>
      </main>

      {/* Bottom Floating Split & Pay Bar */}
      <div className="fixed bottom-0 inset-x-0 z-30 p-3 bg-gradient-to-t from-slate-950/25 to-transparent">
        <div className="max-w-2xl mx-auto">
          <button
            type="button"
            onClick={openSplitCalculator}
            className="w-full py-3.5 px-5 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white shadow-2xl flex items-center justify-between text-xs sm:text-sm font-extrabold"
          >
            <span className="flex items-center gap-2">
              <Split className="w-4 h-4 text-emerald-400" />
              <span>{t('تقسيم الفاتورة ودفع حصتك أونلاين أو للكاشير', 'Split Bill & Pay Share')}</span>
            </span>
            <span className="text-emerald-400 tabular-nums">
              {t('إجمالي الطاولة:', 'Tab:')} {formatEGP(fullTableWaterfall.totalMinor, locale)}
            </span>
          </button>
        </div>
      </div>

      {/* Split My Share & Payment Drawer */}
      {splitDrawerOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white rounded-t-3xl sm:rounded-2xl max-w-lg w-full p-5 space-y-4 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="font-extrabold text-base text-slate-900">
                {t(`حاسبة نصيبك من فاتورة طاولة ${tableCode}`, `Split My Share — Table ${tableCode}`)}
              </h3>
              <button
                type="button"
                onClick={() => setSplitDrawerOpen(false)}
                className="text-xs font-bold text-slate-500 hover:text-slate-900"
              >
                {t('إغلاق', 'Close')}
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setSplitCalcMode('my_items')}
                className={`py-2.5 rounded-xl text-xs font-extrabold border ${
                  splitCalcMode === 'my_items'
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : 'bg-slate-50 text-slate-700 border-slate-200'
                }`}
              >
                {t('أصنافي المختارة فقط', 'My Selected Items')}
              </button>
              <button
                type="button"
                onClick={() => setSplitCalcMode('equal')}
                className={`py-2.5 rounded-xl text-xs font-extrabold border ${
                  splitCalcMode === 'equal'
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : 'bg-slate-50 text-slate-700 border-slate-200'
                }`}
              >
                {t('بالتساوي على أفراد الطاولة', 'Split Equally (1 / N)')}
              </button>
            </div>

            {splitCalcMode === 'my_items' ? (
              <div className="space-y-2">
                {sharedItems.map((it) => {
                  const active = selectedShareItemIds.includes(it.id);
                  return (
                    <button
                      key={it.id}
                      type="button"
                      onClick={() =>
                        setSelectedShareItemIds((prev) =>
                          prev.includes(it.id)
                            ? prev.filter((x) => x !== it.id)
                            : [...prev, it.id]
                        )
                      }
                      className={`w-full text-start p-3 rounded-xl border text-xs flex items-center justify-between ${
                        active
                          ? 'bg-emerald-50 border-emerald-500 font-bold'
                          : 'bg-white border-slate-200'
                      }`}
                    >
                      <span className="flex items-center gap-2">
                        {active && <Check className="w-4 h-4 text-emerald-600" />}
                        <span>
                          {it.qty}× {locale === 'ar' ? it.nameAr : it.nameEn} ({it.guestNameAr})
                        </span>
                      </span>
                      <span className="tabular-nums font-extrabold">
                        {formatEGP(it.unitPriceMinor * it.qty, locale)}
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between">
                <span className="text-xs font-bold text-slate-700">
                  {t('عدد الأفراد على الطاولة:', 'Number of Guests:')}
                </span>
                <div className="flex items-center gap-1.5">
                  {[2, 3, 4, 5, 6].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setEqualTotalGuests(n)}
                      className={`w-8 h-8 rounded-lg font-extrabold text-xs tabular-nums ${
                        equalTotalGuests === n
                          ? 'bg-slate-900 text-white'
                          : 'bg-white border border-slate-300'
                      }`}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="p-4 rounded-2xl bg-slate-900 text-white space-y-1 text-xs tabular-nums">
              <div className="flex justify-between text-slate-400">
                <span>{t('شيك الطاولة الكلي (شامل 12% خدمة + 14% ضريبة):', 'Total Table Bill (incl. 12% + 14%):')}</span>
                <span>{formatEGP(fullTableWaterfall.totalMinor, locale)}</span>
              </div>
              <div className="pt-2 border-t border-slate-700 flex items-center justify-between text-base font-extrabold">
                <span>{t('نصيبك المستحق للدفع:', 'Your Exact Share:')}</span>
                <span className="text-emerald-400">
                  {formatEGP(myCalculatedShareMinor, locale)}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => handleSettleMyShare('online')}
                className="py-3 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold text-xs flex items-center justify-center gap-2"
              >
                <CreditCard className="w-4 h-4" />
                <span>{t('ادفع أونلاين الآن (بطاقة/InstaPay)', 'Pay Online Now')}</span>
              </button>
              <button
                type="button"
                onClick={() => handleSettleMyShare('cashier')}
                className="py-3 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-extrabold text-xs flex items-center justify-center gap-2"
              >
                <Banknote className="w-4 h-4 text-amber-400" />
                <span>{t('الدفع مع الويتر / الكاشير', 'Pay Cashier / Waiter')}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
