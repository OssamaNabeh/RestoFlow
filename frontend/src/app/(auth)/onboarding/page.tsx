'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Building2,
  Receipt,
  UtensilsCrossed,
  CheckCircle2,
  ArrowRight,
  Printer,
  Sparkles,
  Globe,
} from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { apiRequest, saveStoredSession } from '@/lib/api';
import { calculateEgyptTaxWaterfall, formatEGP, toMinor } from '@/lib/money';

export default function OnboardingWizardPage() {
  const router = useRouter();
  const { locale, toggleLocale, t } = useI18n();

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [completed, setCompleted] = useState<boolean>(false);

  // Step 1: Brand, Owner & Default Branch
  const [brandNameAr, setBrandNameAr] = useState('مطعم وكبابجي النيل الأصيل');
  const [brandNameEn, setBrandNameEn] = useState('El-Nile Authentic Grill');
  const [slug, setSlug] = useState('el-nile-grill');
  const [branchNameAr, setBranchNameAr] = useState('الفرع الرئيسي — الدقي');
  const [branchCityAr, setBranchCityAr] = useState('الجيزة');
  const [ownerName, setOwnerName] = useState('أ. محمد عبد المنعم');
  const [ownerEmail, setOwnerEmail] = useState('owner@elnile-grill.eg');
  const [ownerPhone, setOwnerPhone] = useState('01066778899');
  const [ownerPin, setOwnerPin] = useState('1234');

  // Step 2: Egyptian Tax Waterfall, ETA eReceipt & Thermal Printer
  const [serviceChargePct, setServiceChargePct] = useState(12);
  const [vatPct, setVatPct] = useState(14);
  const [taxInclusive, setTaxInclusive] = useState(false);
  const [taxRegNo, setTaxRegNo] = useState('524-881-309');
  const [paperWidthMm, setPaperWidthMm] = useState<80 | 58>(80);

  // Step 3: First Category, Signature Item & Channel Markup
  const [firstCategoryAr, setFirstCategoryAr] = useState('مشويات على الفحم');
  const [firstCategoryEn, setFirstCategoryEn] = useState('Charcoal Grills');
  const [firstItemAr, setFirstItemAr] = useState('وجبة كباب وكفتة ضاني عالفحم');
  const [firstItemEn, setFirstItemEn] = useState('Lamb Kebab & Kofta Meal');
  const [dineInPriceEgp, setDineInPriceEgp] = useState(260);
  const [directWebDiscountPct, setDirectWebDiscountPct] = useState(5);
  const [talabatMarkupPct, setTalabatMarkupPct] = useState(25);

  const sampleWaterfall = calculateEgyptTaxWaterfall({
    subtotalMinor: toMinor(dineInPriceEgp),
    orderType: 'dine_in',
    serviceChargePct,
    vatPct,
    taxInclusive,
  });

  const directPriceMinor = Math.round(toMinor(dineInPriceEgp) * (1 - directWebDiscountPct / 100));
  const talabatPriceMinor = Math.round(toMinor(dineInPriceEgp) * (1 + talabatMarkupPct / 100));

  const handleFinishOnboarding = async () => {
    setSubmitting(true);
    const payload = {
      tenant_name_ar: brandNameAr,
      tenant_name_en: brandNameEn,
      slug,
      branch_name_ar: branchNameAr,
      city: branchCityAr,
      owner_full_name: ownerName,
      owner_email: ownerEmail,
      owner_phone: ownerPhone,
      owner_pin: ownerPin,
      service_charge_pct: serviceChargePct,
      vat_pct: vatPct,
      tax_inclusive: taxInclusive,
      tax_registration_number: taxRegNo,
      paper_width_mm: paperWidthMm,
      initial_category: {
        name_ar: firstCategoryAr,
        name_en: firstCategoryEn,
      },
      initial_product: {
        name_ar: firstItemAr,
        name_en: firstItemEn,
        price_minor: toMinor(dineInPriceEgp),
        direct_web_price_minor: directPriceMinor,
        talabat_price_minor: talabatPriceMinor,
      },
    };

    const res = await apiRequest<{
      access_token?: string;
      tenant_slug?: string;
      branch_id?: string;
    }>('/auth/onboard', {
      method: 'POST',
      body: JSON.stringify(payload),
      fallbackData: {
        access_token: `onboarded-jwt-${slug}`,
        tenant_slug: slug,
        branch_id: 'br-default-01',
      },
    });

    saveStoredSession({
      accessToken: res.access_token || `onboarded-jwt-${slug}`,
      tenantSlug: res.tenant_slug || slug,
      branchId: res.branch_id || 'br-maadi-01',
      user: {
        id: 'usr-owner-new',
        fullName: ownerName,
        email: ownerEmail,
        role: 'Owner',
        tenantSlug: res.tenant_slug || slug,
        tenantNameAr: brandNameAr,
      },
    });

    setSubmitting(false);
    setCompleted(true);
  };

  return (
    <div className="min-h-screen bg-slate-950 px-4 py-8 text-slate-100 sm:px-6">
      <div className="mx-auto max-w-4xl">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <Link
            href="/"
            className="inline-flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-900 px-3.5 py-2 text-xs font-bold text-slate-300 hover:bg-slate-800"
          >
            <ArrowRight className="h-4 w-4" />
            <span>{t('العودة للمنصة الرئيسية', 'Back to Launchpad')}</span>
          </Link>

          <button
            type="button"
            onClick={toggleLocale}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-xs font-bold text-slate-200 hover:bg-slate-800"
          >
            <Globe className="h-3.5 w-3.5 text-emerald-400" />
            <span>{locale === 'ar' ? 'EN' : 'عربي'}</span>
          </button>
        </div>

        {/* Title & Stepper */}
        <div className="mt-6 text-start">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-bold text-emerald-300">
            <Sparkles className="h-3.5 w-3.5" />
            {t('التأسيس الذري في أقل من دقيقتين (14 يوماً تجربة مجانية)', 'Atomic 3-Step Setup (14-Day Free Pro Trial)')}
          </span>
          <h1 className="mt-2 text-2xl font-black text-white sm:text-3xl">
            {t('معالج تأسيس المطعم والفرع الافتراضي', 'Restaurant & Default Branch Onboarding Wizard')}
          </h1>
        </div>

        {/* 3-Step Progress Bar */}
        <div className="mt-6 grid grid-cols-3 gap-3">
          {[
            { num: 1 as const, ar: '١. بيانات المطعم والفرع', en: '1. Brand & Branch', icon: Building2 },
            { num: 2 as const, ar: '٢. الضرائب والطباعة EGP', en: '2. Egypt Tax & Print', icon: Receipt },
            { num: 3 as const, ar: '٣. أول صنف وقوائم القنوات', en: '3. First Menu & Channels', icon: UtensilsCrossed },
          ].map((item) => {
            const Icon = item.icon;
            const active = step === item.num;
            const done = completed || step > item.num;
            return (
              <button
                key={item.num}
                type="button"
                onClick={() => !completed && setStep(item.num)}
                className={`flex items-center gap-2.5 rounded-2xl border p-3.5 text-start transition ${
                  active
                    ? 'border-emerald-500 bg-emerald-500/15 text-white'
                    : done
                      ? 'border-emerald-500/40 bg-slate-900 text-emerald-300'
                      : 'border-slate-800 bg-slate-900/60 text-slate-400'
                }`}
              >
                <Icon className="h-5 w-5 shrink-0 text-emerald-400" />
                <span className="text-xs font-extrabold sm:text-sm">{t(item.ar, item.en)}</span>
              </button>
            );
          })}
        </div>

        {/* Wizard Body */}
        <div className="mt-6 rounded-3xl border border-slate-800 bg-slate-900 p-6 text-start shadow-2xl sm:p-8">
          {completed ? (
            <div className="space-y-5 py-6 text-center">
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emerald-500/20 text-emerald-400">
                <CheckCircle2 className="h-9 w-9" />
              </div>
              <h2 className="text-2xl font-black text-white">
                {t('تم تأسيس مطعمك وعزل قاعدة البيانات (RLS) بنجاح!', 'Your Restaurant Workspace is Live!')}
              </h2>
              <p className="mx-auto max-w-lg text-sm text-slate-300">
                {t(
                  `تم إنشاء المستأجر (${brandNameAr}) والفرع الافتراضي ومحطات المطبخ وقوائم أسعار القنوات واشتراك Pro التجريبي في معاملة ذرية واحدة.`,
                  `Created tenant (${brandNameEn}), default branch, kitchen stations, channel price lists, and trial subscription atomically.`
                )}
              </p>
              <div className="flex flex-wrap justify-center gap-3 pt-3">
                <button
                  type="button"
                  onClick={() => router.push('/pos')}
                  className="rounded-2xl bg-emerald-500 px-6 py-3.5 text-sm font-black text-slate-950 hover:bg-emerald-400"
                >
                  {t('ابدأ البيع على شاشة الكاشير POS', 'Start Selling in Quick POS')}
                </button>
                <button
                  type="button"
                  onClick={() => router.push('/admin/menu')}
                  className="rounded-2xl border border-slate-700 bg-slate-800 px-6 py-3.5 text-sm font-bold text-white hover:bg-slate-700"
                >
                  {t('استكمال بناء المنيو بالـ AI أو يدوياً', 'Open Bilingual Menu Builder')}
                </button>
              </div>
            </div>
          ) : step === 1 ? (
            <div className="space-y-5">
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-bold text-slate-300">
                    {t('اسم المطعم بالعربية', 'Brand Name (Arabic)')}
                  </label>
                  <input
                    type="text"
                    value={brandNameAr}
                    onChange={(e) => setBrandNameAr(e.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm font-semibold text-white focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-300">
                    {t('اسم المطعم بالإنجليزية', 'Brand Name (English)')}
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={brandNameEn}
                    onChange={(e) => setBrandNameEn(e.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm font-semibold text-white focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                <div>
                  <label className="block text-xs font-bold text-slate-300">
                    {t('رابط المتجر المباشر (Slug)', 'Direct Storefront Slug')}
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={slug}
                    onChange={(e) =>
                      setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-'))
                    }
                    className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 font-mono text-sm text-emerald-300 focus:border-emerald-500 focus:outline-none"
                  />
                  <p className="mt-1 text-[11px] text-slate-400" dir="ltr">
                    /store/{slug}
                  </p>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-300">
                    {t('اسم الفرع الافتراضي', 'Default Branch Name')}
                  </label>
                  <input
                    type="text"
                    value={branchNameAr}
                    onChange={(e) => setBranchNameAr(e.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-300">
                    {t('المحافظة / المدينة', 'Governorate / City')}
                  </label>
                  <input
                    type="text"
                    value={branchCityAr}
                    onChange={(e) => setBranchCityAr(e.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid gap-4 border-t border-slate-800 pt-4 sm:grid-cols-4">
                <div className="sm:col-span-1">
                  <label className="block text-xs font-bold text-slate-300">
                    {t('اسم المالك', 'Owner Name')}
                  </label>
                  <input
                    type="text"
                    value={ownerName}
                    onChange={(e) => setOwnerName(e.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white"
                  />
                </div>
                <div className="sm:col-span-1">
                  <label className="block text-xs font-bold text-slate-300">
                    {t('البريد الإلكتروني', 'Email')}
                  </label>
                  <input
                    type="email"
                    dir="ltr"
                    value={ownerEmail}
                    onChange={(e) => setOwnerEmail(e.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white"
                  />
                </div>
                <div className="sm:col-span-1">
                  <label className="block text-xs font-bold text-slate-300">
                    {t('رقم الموبايل المصري', 'Egyptian Mobile')}
                  </label>
                  <input
                    type="tel"
                    dir="ltr"
                    value={ownerPhone}
                    onChange={(e) => setOwnerPhone(e.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white tabular-nums"
                  />
                </div>
                <div className="sm:col-span-1">
                  <label className="block text-xs font-bold text-slate-300">
                    {t('رمز PIN للكاشير (4 أرقام)', 'Fast Cashier PIN')}
                  </label>
                  <input
                    type="text"
                    maxLength={6}
                    dir="ltr"
                    value={ownerPin}
                    onChange={(e) => setOwnerPin(e.target.value.replace(/\D/g, ''))}
                    className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 font-mono text-sm font-bold text-amber-300 tabular-nums"
                  />
                </div>
              </div>

              <div className="flex justify-end pt-2">
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="rounded-2xl bg-emerald-500 px-6 py-3 text-sm font-black text-slate-950 hover:bg-emerald-400"
                >
                  {t('التالي: إعداد الضرائب والطباعة الحرارية ←', 'Next: Egypt Taxes & Thermal Printer ->')}
                </button>
              </div>
            </div>
          ) : step === 2 ? (
            <div className="space-y-5">
              <div className="grid gap-4 sm:grid-cols-3">
                <div>
                  <label className="block text-xs font-bold text-slate-300">
                    {t('العملة الحسابية الأساسية', 'Base Accounting Currency')}
                  </label>
                  <input
                    type="text"
                    disabled
                    value="EGP — الجنيه المصري (قروش BIGINT)"
                    className="mt-1.5 w-full rounded-xl border border-slate-800 bg-slate-950/60 px-3.5 py-2.5 text-xs font-bold text-emerald-300"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-300">
                    {t('رسوم خدمة الصالة Dine-in (%)', 'Dine-in Service Charge (%)')}
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={25}
                    value={serviceChargePct}
                    onChange={(e) => setServiceChargePct(Number(e.target.value) || 0)}
                    className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm font-bold text-white tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-300">
                    {t('ضريبة القيمة المضافة VAT (%)', 'Egypt VAT Rate (%)')}
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={25}
                    value={vatPct}
                    onChange={(e) => setVatPct(Number(e.target.value) || 0)}
                    className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm font-bold text-white tabular-nums"
                  />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                <div>
                  <label className="block text-xs font-bold text-slate-300">
                    {t('سياسة عرض الأسعار بالمنيو', 'Menu Tax Mode')}
                  </label>
                  <select
                    value={taxInclusive ? 'inclusive' : 'exclusive'}
                    onChange={(e) => setTaxInclusive(e.target.value === 'inclusive')}
                    className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm font-bold text-white"
                  >
                    <option value="exclusive">
                      {t('غير شامل الضريبة (تُضاف عند الدفع)', 'Tax-Exclusive (+12% +14%)')}
                    </option>
                    <option value="inclusive">
                      {t('شامل ضريبة القيمة المضافة 14%', 'Tax-Inclusive (QSR Style)')}
                    </option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-300">
                    {t('الرقم التسجيلي الضريبي (ETA eReceipt)', 'Tax Registration No. (ETA)')}
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={taxRegNo}
                    onChange={(e) => setTaxRegNo(e.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 font-mono text-sm text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-300">
                    {t('مقاس ورق الطابعة الحرارية ESC/POS', 'Thermal Receipt Paper Width')}
                  </label>
                  <div className="mt-1.5 grid grid-cols-2 gap-2">
                    {[80, 58].map((w) => (
                      <button
                        key={w}
                        type="button"
                        onClick={() => setPaperWidthMm(w as 80 | 58)}
                        className={`flex items-center justify-center gap-1.5 rounded-xl border py-2.5 text-xs font-extrabold ${
                          paperWidthMm === w
                            ? 'border-emerald-500 bg-emerald-500/15 text-emerald-300'
                            : 'border-slate-700 bg-slate-950 text-slate-400'
                        }`}
                      >
                        <Printer className="h-3.5 w-3.5" />
                        <span>{w}mm</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4 text-xs">
                <p className="font-bold text-emerald-300">
                  {t('معاينة فورية لشلال الضرائب على فاتورة صالة بقيمة', 'Live Dine-In Waterfall Preview on')}{' '}
                  {formatEGP(toMinor(dineInPriceEgp), locale)}:
                </p>
                <div className="mt-2 flex flex-wrap gap-4 text-slate-300 tabular-nums">
                  <span>
                    {t('الخدمة:', 'Service:')} {formatEGP(sampleWaterfall.serviceChargeMinor, locale)}
                  </span>
                  <span>
                    {t('الضريبة:', 'VAT:')} {formatEGP(sampleWaterfall.vatMinor, locale)}
                  </span>
                  <span className="font-extrabold text-white">
                    {t('الإجمالي النهائي:', 'Total:')} {formatEGP(sampleWaterfall.totalMinor, locale)}
                  </span>
                </div>
              </div>

              <div className="flex justify-between pt-2">
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="rounded-xl border border-slate-700 px-5 py-2.5 text-xs font-bold text-slate-300 hover:bg-slate-800"
                >
                  {t('السابق', 'Back')}
                </button>
                <button
                  type="button"
                  onClick={() => setStep(3)}
                  className="rounded-2xl bg-emerald-500 px-6 py-3 text-sm font-black text-slate-950 hover:bg-emerald-400"
                >
                  {t('التالي: أول صنف وتسعير القنوات ←', 'Next: First Product & Channel Prices ->')}
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-5">
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-bold text-slate-300">
                    {t('أول قسم في المنيو (عربي)', 'First Category (Arabic)')}
                  </label>
                  <input
                    type="text"
                    value={firstCategoryAr}
                    onChange={(e) => setFirstCategoryAr(e.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-300">
                    {t('أول قسم في المنيو (إنجليزي)', 'First Category (English)')}
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={firstCategoryEn}
                    onChange={(e) => setFirstCategoryEn(e.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white"
                  />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-bold text-slate-300">
                    {t('اسم الصنف الرئيسي (عربي)', 'Signature Item (Arabic)')}
                  </label>
                  <input
                    type="text"
                    value={firstItemAr}
                    onChange={(e) => setFirstItemAr(e.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-300">
                    {t('اسم الصنف الرئيسي (إنجليزي)', 'Signature Item (English)')}
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={firstItemEn}
                    onChange={(e) => setFirstItemEn(e.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white"
                  />
                </div>
              </div>

              {/* Channel Price Matrix Preview */}
              <div className="grid gap-4 rounded-2xl border border-slate-800 bg-slate-950 p-4 sm:grid-cols-3">
                <div>
                  <label className="block text-xs font-bold text-slate-400">
                    {t('سعر الصالة الأساسي (ج.م)', 'Dine-In Base Price (EGP)')}
                  </label>
                  <input
                    type="number"
                    value={dineInPriceEgp}
                    onChange={(e) => setDineInPriceEgp(Number(e.target.value) || 0)}
                    className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm font-extrabold text-white tabular-nums"
                  />
                  <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
                    = {toMinor(dineInPriceEgp)} {t('قرش', 'piasters')}
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-bold text-emerald-400">
                    {t('خصم تشجيعي للموقع المباشر (%)', 'Direct Web Incentive (%)')}
                  </label>
                  <input
                    type="number"
                    value={directWebDiscountPct}
                    onChange={(e) => setDirectWebDiscountPct(Number(e.target.value) || 0)}
                    className="mt-1 w-full rounded-xl border border-emerald-500/40 bg-slate-900 px-3 py-2 text-sm font-extrabold text-emerald-300 tabular-nums"
                  />
                  <p className="mt-1 text-[11px] font-bold text-emerald-400 tabular-nums">
                    {t('سعر موقعك:', 'Direct Price:')} {formatEGP(directPriceMinor, locale)}
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-bold text-amber-400">
                    {t('تعويض عمولة Talabat (%)', 'Talabat Markup Shield (%)')}
                  </label>
                  <input
                    type="number"
                    value={talabatMarkupPct}
                    onChange={(e) => setTalabatMarkupPct(Number(e.target.value) || 0)}
                    className="mt-1 w-full rounded-xl border border-amber-500/40 bg-slate-900 px-3 py-2 text-sm font-extrabold text-amber-300 tabular-nums"
                  />
                  <p className="mt-1 text-[11px] font-bold text-amber-400 tabular-nums">
                    {t('سعر التطبيقات:', 'Aggregator Price:')} {formatEGP(talabatPriceMinor, locale)}
                  </p>
                </div>
              </div>

              <div className="flex justify-between pt-2">
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="rounded-xl border border-slate-700 px-5 py-2.5 text-xs font-bold text-slate-300 hover:bg-slate-800"
                >
                  {t('السابق', 'Back')}
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleFinishOnboarding}
                  className="rounded-2xl bg-gradient-to-l from-emerald-500 to-teal-400 px-7 py-3.5 text-sm font-black text-slate-950 shadow-lg shadow-emerald-500/25 hover:brightness-110 disabled:opacity-50"
                >
                  {submitting
                    ? t('جاري التأسيس الذري...', 'Provisioning Tenant...')
                    : t('إطلاق مطعمي الآن وتفعيل التجربة المجانية 🚀', 'Launch Restaurant Workspace Now')}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
