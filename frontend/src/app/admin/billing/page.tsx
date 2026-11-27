'use client';

import React, { useState } from 'react';
import {
  Crown,
  CheckCircle2,
  Sparkles,
  ShieldCheck,
  Sliders,
  Receipt,
} from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { formatEGP } from '@/lib/money';
import { apiRequest } from '@/lib/api';
import {
  DEMO_FEATURE_FLAGS,
  DEMO_PLANS,
  DEMO_RESTAURANT,
} from '@/lib/demo-data';
import { Badge, Card, ToastBanner, type ToastMessage } from '@/components/ui';

export default function AdminBillingAndFlagsPage() {
  const { locale, t } = useI18n();
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'annual'>('monthly');
  const [currentPlan, setCurrentPlan] = useState<'Basic' | 'Pro' | 'Enterprise'>(
    DEMO_RESTAURANT.planCode
  );
  const [flags, setFlags] = useState(DEMO_FEATURE_FLAGS);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const handleSelectPlan = async (planCode: 'Basic' | 'Pro' | 'Enterprise') => {
    setCurrentPlan(planCode);
    await apiRequest('/subscriptions/upgrade', {
      method: 'POST',
      body: JSON.stringify({
        plan_code: planCode,
        billing_cycle: billingCycle,
      }),
      fallbackData: { ok: true },
    });
    setToast({
      id: String(Date.now()),
      title: t(`تم تحديث اشتراك المنصة إلى باقة ${planCode}`, `Switched Subscription to ${planCode}`),
      description: t(
        'تم تحديث حدود الفروع وحصة الذكاء الاصطناعي وأعلام الميزات تلقائياً.',
        'Updated branch limits, AI token quota, and feature flags immediately.'
      ),
      tone: 'success',
    });
  };

  const toggleFlag = async (key: string) => {
    const target = flags.find((f) => f.key === key);
    if (!target) return;
    const nextVal = !target.enabled;
    setFlags((prev) =>
      prev.map((f) => (f.key === key ? { ...f, enabled: nextVal } : f))
    );

    await apiRequest('/subscriptions/feature-flags', {
      method: 'PATCH',
      body: JSON.stringify({ key, enabled: nextVal }),
      fallbackData: { ok: true },
    });

    setToast({
      id: String(Date.now()),
      title: nextVal
        ? t(`تم تفعيل الميزة: ${target.nameAr}`, `Enabled ${key}`)
        : t(`تم إيقاف الميزة: ${target.nameAr}`, `Disabled ${key}`),
      tone: 'info',
    });
  };

  return (
    <div className="space-y-6 text-start">
      <ToastBanner toast={toast} onDismiss={() => setToast(null)} />

      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-slate-900 sm:text-3xl">
            {t(
              'باقات اشتراك المنصة (SaaS Billing)، الحصص وأعلام الميزات',
              'Platform SaaS Plans, Usage Quotas & Feature Flags'
            )}
          </h1>
          <p className="mt-1 text-xs font-medium text-slate-500 sm:text-sm">
            {t(
              'إدارة باقات Basic / Pro / Enterprise بالجنيه المصري، مراقبة حصص الذكاء الاصطناعي، وضمان عدم توقف الكاشير وقت الذروة',
              'Manage Basic / Pro / Enterprise plans in EGP, monitor AI quotas, and configure JSONB feature flags'
            )}
          </p>
        </div>

        {/* Monthly vs Annual Billing Switch */}
        <div className="inline-flex rounded-2xl border border-slate-200 bg-white p-1">
          <button
            type="button"
            onClick={() => setBillingCycle('monthly')}
            className={`rounded-xl px-4 py-2 text-xs font-extrabold transition ${
              billingCycle === 'monthly'
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {t('فوترة شهرية مرنة', 'Monthly')}
          </button>
          <button
            type="button"
            onClick={() => setBillingCycle('annual')}
            className={`rounded-xl px-4 py-2 text-xs font-extrabold transition ${
              billingCycle === 'annual'
                ? 'bg-emerald-600 text-white'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {t('سنوي (وفّر 20% ✨)', 'Annual (Save 20%)')}
          </button>
        </div>
      </div>

      {/* Rush-Hour Continuity Guarantee Banner */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/80 px-5 py-4 text-xs text-emerald-950">
        <div className="flex items-center gap-3">
          <ShieldCheck className="h-5 w-5 shrink-0 text-emerald-600" />
          <div>
            <p className="font-extrabold">
              {t(
                'ضمان استمرارية الكاشير أثناء ساعات الذروة (Grace Period Protection)',
                'Rush-Hour POS Continuity Protection Active'
              )}
            </p>
            <p className="text-emerald-800">
              {t(
                'لا يقوم RestoFlow بإيقاف شاشة الكاشير أو طباعة المطبخ فجأة أثناء ساعات عمل المطعم حتى عند تأخر تجديد البطاقة البنكية.',
                'RestoFlow never halts POS checkout or kitchen printing mid-shift during billing dunning.'
              )}
            </p>
          </div>
        </div>
        <Badge tone="emerald">
          {t(`باقتك الحالية: ${currentPlan}`, `Active Plan: ${currentPlan}`)}
        </Badge>
      </div>

      {/* Usage Quotas Meters */}
      <div className="grid gap-4 md:grid-cols-3">
        {[
          {
            label: t('الفروع النشطة والمطبخ المركزي', 'Active Branches'),
            used: '3 / 3',
            pct: 100,
            color: 'bg-emerald-500',
          },
          {
            label: t('حسابات الموظفين وشاشات KDS', 'Staff & KDS Seats'),
            used: '6 / 25',
            pct: 24,
            color: 'bg-sky-500',
          },
          {
            label: t('حصة الذكاء الاصطناعي الشهرية (AI Tokens)', 'Monthly AI Token Quota'),
            used: '84,200 / 250,000',
            pct: 34,
            color: 'bg-amber-500',
          },
        ].map((q) => (
          <Card key={q.label} className="p-4">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-slate-600">{q.label}</span>
              <span className="font-mono font-extrabold text-slate-900 tabular-nums">
                {q.used}
              </span>
            </div>
            <div className="mt-2.5 h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
              <div className={`h-full rounded-full ${q.color}`} style={{ width: `${q.pct}%` }} />
            </div>
          </Card>
        ))}
      </div>

      {/* 3 SaaS Plans Comparison Grid */}
      <div className="grid gap-6 lg:grid-cols-3">
        {DEMO_PLANS.map((plan) => {
          const isCurrent = currentPlan === plan.code;
          const displayMonthlyMinor =
            billingCycle === 'annual'
              ? Math.round(plan.annualMinor / 12)
              : plan.monthlyMinor;

          return (
            <Card
              key={plan.code}
              className={`flex flex-col justify-between p-6 ${
                plan.code === 'Pro'
                  ? 'border-2 border-emerald-500 shadow-lg'
                  : ''
              }`}
            >
              <div>
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-sm font-black text-slate-900">
                    <Crown
                      className={`h-4 w-4 ${
                        plan.code === 'Enterprise'
                          ? 'text-amber-500'
                          : 'text-emerald-600'
                      }`}
                    />
                    {t(plan.nameAr, plan.nameEn)}
                  </span>
                  {plan.code === 'Pro' && (
                    <Badge tone="emerald">{t('الأكثر اختياراً بمصر', 'Most Popular')}</Badge>
                  )}
                </div>

                <div className="mt-4 flex items-baseline gap-1.5">
                  <span className="text-3xl font-black text-slate-900 tabular-nums">
                    {formatEGP(displayMonthlyMinor, locale)}
                  </span>
                  <span className="text-xs font-semibold text-slate-500">
                    / {t('شهرياً', 'month')}
                  </span>
                </div>

                <div className="mt-4 space-y-1.5 rounded-xl bg-slate-50 p-3 text-xs font-bold text-slate-700">
                  <p>🏢 {plan.branchesLimit}</p>
                  <p>👥 {plan.staffLimit}</p>
                  <p>🧾 {plan.ordersLimit}</p>
                  <p>✨ AI: {plan.aiTokensQuota}</p>
                </div>

                <ul className="mt-4 space-y-2 text-xs text-slate-600">
                  {plan.highlightsAr.map((hl) => (
                    <li key={hl} className="flex items-start gap-2">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                      <span>{hl}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <button
                type="button"
                disabled={isCurrent}
                onClick={() => handleSelectPlan(plan.code)}
                className={`mt-6 w-full rounded-xl py-3 text-xs font-extrabold transition ${
                  isCurrent
                    ? 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-500/30'
                    : 'bg-slate-900 text-white hover:bg-emerald-600'
                }`}
              >
                {isCurrent
                  ? t('الباقة المفعّلة حالياً ✓', 'Current Active Plan ✓')
                  : t(`الترقية أو التحويل إلى ${plan.code}`, `Switch to ${plan.code}`)}
              </button>
            </Card>
          );
        })}
      </div>

      {/* Granular Tenant Feature Flags */}
      <Card className="p-6">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Sliders className="h-5 w-5 text-emerald-600" />
            <h2 className="text-lg font-extrabold text-slate-900">
              {t('بوابات التحكم في المزايا (Tenant Feature Flags JSONB)', 'Tenant Feature Flags Control')}
            </h2>
          </div>
          <Badge tone="violet">
            <Sparkles className="h-3.5 w-3.5" />
            <span>Zero-Deploy Toggle</span>
          </Badge>
        </div>

        <div className="mt-4 divide-y divide-slate-100">
          {flags.map((flag) => (
            <div
              key={flag.key}
              className="flex flex-wrap items-center justify-between gap-4 py-3.5"
            >
              <div className="space-y-0.5">
                <div className="flex items-center gap-2">
                  <p className="text-sm font-extrabold text-slate-900">{flag.nameAr}</p>
                  <Badge tone="slate">{flag.minPlan}+</Badge>
                  <code className="font-mono text-[11px] text-slate-400">{flag.key}</code>
                </div>
                <p className="text-xs text-slate-500">{flag.descriptionAr}</p>
              </div>

              <button
                type="button"
                onClick={() => toggleFlag(flag.key)}
                className={`rounded-xl px-4 py-2 text-xs font-extrabold transition ${
                  flag.enabled
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-200 text-slate-700 hover:bg-slate-300'
                }`}
              >
                {flag.enabled ? t('مفعّل ✓', 'Enabled ✓') : t('معطّل', 'Disabled')}
              </button>
            </div>
          ))}
        </div>
      </Card>

      {/* SaaS Invoices History */}
      <Card className="p-5">
        <div className="flex items-center gap-2 text-sm font-extrabold text-slate-900">
          <Receipt className="h-4 w-4 text-emerald-600" />
          <span>{t('آخر فواتير اشتراك المنصة الضريبية', 'Recent SaaS Subscription Invoices')}</span>
        </div>
        <div className="mt-3 grid gap-2 text-xs sm:grid-cols-2">
          <div className="flex items-center justify-between rounded-xl bg-slate-50 px-4 py-2.5">
            <span className="font-mono font-bold text-slate-800">INV-2026-11 • باقة Pro</span>
            <span className="font-extrabold text-emerald-700 tabular-nums">
              {formatEGP(180000, locale)} — {t('مدفوعة', 'Paid')}
            </span>
          </div>
          <div className="flex items-center justify-between rounded-xl bg-slate-50 px-4 py-2.5">
            <span className="font-mono font-bold text-slate-800">INV-2026-10 • باقة Pro</span>
            <span className="font-extrabold text-emerald-700 tabular-nums">
              {formatEGP(180000, locale)} — {t('مدفوعة', 'Paid')}
            </span>
          </div>
        </div>
      </Card>
    </div>
  );
}
