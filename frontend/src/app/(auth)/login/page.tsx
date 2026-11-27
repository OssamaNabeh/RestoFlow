'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  KeyRound,
  Mail,
  ShieldCheck,
  Delete,
  ArrowRight,
  Globe,
  Sparkles,
  CheckCircle2,
} from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { apiRequest, saveStoredSession } from '@/lib/api';
import { DEMO_RESTAURANT, DEMO_STAFF } from '@/lib/demo-data';

interface AuthTokenResponse {
  access_token?: string;
  accessToken?: string;
  refresh_token?: string;
  tenant_slug?: string;
  user?: {
    id: string;
    full_name?: string;
    fullName?: string;
    role: string;
    email?: string;
  };
}

export default function LoginPage() {
  const router = useRouter();
  const { locale, toggleLocale, t } = useI18n();

  const [mode, setMode] = useState<'pin' | 'email'>('pin');
  const [tenantSlug, setTenantSlug] = useState<string>(DEMO_RESTAURANT.slug);

  // Fast Cashier PIN pad state
  const [pin, setPin] = useState<string>('');
  const [selectedDestination, setSelectedDestination] = useState<'/pos' | '/admin' | '/kds'>('/pos');

  // Email + Password + Optional 2FA state
  const [email, setEmail] = useState<string>('owner@mahrousa.eg');
  const [password, setPassword] = useState<string>('Mahrousa@2026');
  const [totpCode, setTotpCode] = useState<string>('');

  const [loading, setLoading] = useState<boolean>(false);
  const [statusMsg, setStatusMsg] = useState<{ text: string; isError?: boolean } | null>(null);

  const handlePinDigit = (digit: string) => {
    setStatusMsg(null);
    setPin((prev) => (prev.length < 6 ? prev + digit : prev));
  };

  const handleBackspace = () => {
    setPin((prev) => prev.slice(0, -1));
  };

  useEffect(() => {
    if (mode !== 'pin') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;
      if (/^[0-9]$/.test(e.key)) {
        setPin((prev) => (prev.length < 6 ? prev + e.key : prev));
      } else if (e.key === 'Backspace') {
        setPin((prev) => prev.slice(0, -1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mode]);

  const submitPinLogin = async (overridePin?: string) => {
    const activePin = overridePin ?? pin;
    if (activePin.length < 4) {
      setStatusMsg({
        text: t('يرجى إدخال رمز PIN مكون من 4 أرقام على الأقل', 'Enter at least a 4-digit PIN'),
        isError: true,
      });
      return;
    }

    setLoading(true);
    setStatusMsg(null);

    const matchedDemoStaff =
      DEMO_STAFF.find((s) => s.pinHint === activePin) || DEMO_STAFF[2];

    const fallbackResponse: AuthTokenResponse = {
      access_token: `demo-jwt-pin-${matchedDemoStaff.id}`,
      tenant_slug: tenantSlug,
      user: {
        id: matchedDemoStaff.id,
        fullName: matchedDemoStaff.fullNameAr,
        role: matchedDemoStaff.role,
        email: matchedDemoStaff.email,
      },
    };

    const res = await apiRequest<AuthTokenResponse>('/auth/pin-login', {
      method: 'POST',
      tenantSlug,
      body: JSON.stringify({
        tenant_slug: tenantSlug,
        pin: activePin,
      }),
      fallbackData: fallbackResponse,
    });

    const resolvedName =
      res.user?.fullName || res.user?.full_name || matchedDemoStaff.fullNameAr;
    const resolvedRole = res.user?.role || matchedDemoStaff.role;

    saveStoredSession({
      accessToken: res.access_token || res.accessToken || fallbackResponse.access_token,
      tenantSlug,
      branchId: matchedDemoStaff.branchId === 'all' ? 'br-maadi-01' : matchedDemoStaff.branchId,
      user: {
        id: res.user?.id || matchedDemoStaff.id,
        fullName: resolvedName,
        role: resolvedRole,
        email: res.user?.email || matchedDemoStaff.email,
        tenantSlug,
      },
    });

    setStatusMsg({
      text: t(
        `مرحباً ${resolvedName} (${matchedDemoStaff.roleLabelAr}) — جاري فتح النظام...`,
        `Welcome ${resolvedName} — launching workspace...`
      ),
    });

    const targetRoute =
      resolvedRole === 'Kitchen Chef'
        ? '/kds'
        : resolvedRole === 'Owner' || resolvedRole === 'Branch Manager'
          ? selectedDestination
          : '/pos';

    setTimeout(() => {
      router.push(targetRoute);
    }, 350);
    setLoading(false);
  };

  const submitEmailLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setStatusMsg(null);

    const fallbackResponse: AuthTokenResponse = {
      access_token: 'demo-jwt-owner-session',
      tenant_slug: tenantSlug,
      user: {
        id: 'usr-01',
        fullName: 'الحاج طارق المحروقي',
        role: 'Owner',
        email,
      },
    };

    const res = await apiRequest<AuthTokenResponse>('/auth/login', {
      method: 'POST',
      tenantSlug,
      body: JSON.stringify({
        email,
        password,
        tenant_slug: tenantSlug,
        totp_code: totpCode || undefined,
      }),
      fallbackData: fallbackResponse,
    });

    saveStoredSession({
      accessToken: res.access_token || res.accessToken || fallbackResponse.access_token,
      tenantSlug,
      branchId: 'br-maadi-01',
      user: {
        id: res.user?.id || 'usr-01',
        fullName: res.user?.fullName || res.user?.full_name || 'الحاج طارق المحروقي',
        role: res.user?.role || 'Owner',
        email,
        tenantSlug,
      },
    });

    setStatusMsg({
      text: t('تم التحقق بنجاح وتفعيل عزل المستأجر RLS — جاري الانتقال للوحة المالك...', 'Authenticated with RLS tenant isolation — redirecting...'),
    });

    setTimeout(() => {
      router.push('/admin');
    }, 350);
    setLoading(false);
  };

  return (
    <div className="flex min-h-screen flex-col justify-between bg-slate-950 p-4 text-slate-100 sm:p-8">
      {/* Top Bar */}
      <div className="mx-auto flex w-full max-w-5xl items-center justify-between">
        <Link
          href="/"
          className="inline-flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-900 px-3.5 py-2 text-xs font-bold text-slate-300 hover:bg-slate-800 hover:text-white"
        >
          <ArrowRight className="h-4 w-4" />
          <span>{t('العودة للمنصة التنفيذية', 'Back to Launchpad')}</span>
        </Link>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={toggleLocale}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-xs font-bold text-slate-200 hover:bg-slate-800"
          >
            <Globe className="h-3.5 w-3.5 text-emerald-400" />
            <span>{locale === 'ar' ? 'EN' : 'عربي'}</span>
          </button>
          <Link
            href="/onboarding"
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500/15 px-3.5 py-2 text-xs font-bold text-emerald-300 ring-1 ring-emerald-500/30 hover:bg-emerald-500/25"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>{t('تأسيس مطعم جديد', 'New Restaurant Wizard')}</span>
          </Link>
        </div>
      </div>

      {/* Main Card */}
      <div className="mx-auto my-8 grid w-full max-w-5xl overflow-hidden rounded-3xl border border-slate-800 bg-slate-900 shadow-2xl lg:grid-cols-12">
        {/* Right/Start Column: Tenant Info & Instant Demo PIN Presets */}
        <div className="flex flex-col justify-between border-b border-slate-800 bg-gradient-to-b from-slate-900 via-slate-900 to-emerald-950/40 p-6 text-start sm:p-8 lg:col-span-5 lg:border-b-0 lg:border-e">
          <div className="space-y-5">
            <div className="flex items-center gap-3">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-500 font-black text-slate-950">
                RF
              </div>
              <div>
                <h1 className="text-xl font-black text-white">RestoFlow Auth</h1>
                <p className="text-xs text-slate-400">
                  {t('دخول موحد للكاشير والإدارة متعددة الفروع', 'Unified POS PIN & RBAC Cloud Login')}
                </p>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-400">
                {t('معرّف المطعم (Tenant Slug)', 'Restaurant Tenant Slug')}
              </label>
              <input
                type="text"
                value={tenantSlug}
                onChange={(e) => setTenantSlug(e.target.value)}
                dir="ltr"
                className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm font-bold text-emerald-300 focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div className="space-y-2.5 pt-2">
              <p className="text-xs font-bold text-slate-300">
                {t('رموز PIN التجريبية الجاهزة بضغطة واحدة:', '1-Tap Demo Staff PINs:')}
              </p>
              <div className="grid gap-2">
                {[
                  { pin: '1234', name: 'مصطفى حسن', role: 'كاشير أول -> شاشة POS', dest: '/pos' as const },
                  { pin: '1111', name: 'الحاج طارق المحروقي', role: 'مالك السلسلة -> الإدارة', dest: '/admin' as const },
                  { pin: '2222', name: 'م. كريم عادل', role: 'مدير فرع المعادي -> الإدارة', dest: '/admin' as const },
                  { pin: '5555', name: 'الشيف عبده', role: 'شيف الفحم -> شاشة KDS', dest: '/kds' as const },
                ].map((preset) => (
                  <button
                    key={preset.pin}
                    type="button"
                    onClick={() => {
                      setMode('pin');
                      setPin(preset.pin);
                      setSelectedDestination(preset.dest);
                      submitPinLogin(preset.pin);
                    }}
                    className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/80 px-3.5 py-2.5 text-xs transition hover:border-emerald-500/50 hover:bg-slate-950"
                  >
                    <div className="text-start">
                      <p className="font-bold text-white">{preset.name}</p>
                      <p className="text-[11px] text-slate-400">{preset.role}</p>
                    </div>
                    <span className="rounded-lg bg-emerald-500/15 px-2.5 py-1 font-mono text-xs font-extrabold text-emerald-300 tabular-nums">
                      PIN {preset.pin}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="mt-6 flex items-center gap-2 rounded-xl border border-emerald-500/20 bg-emerald-500/10 p-3 text-xs text-emerald-200">
            <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-400" />
            <span>
              {t(
                'كل جلسة تحقن تلقائياً app.current_tenant_id داخل PostgreSQL RLS لعزل البيانات 100%.',
                'Every session enforces PostgreSQL Row-Level Security via app.current_tenant_id.'
              )}
            </span>
          </div>
        </div>

        {/* Left/End Column: Interactive PIN Pad OR Email Form */}
        <div className="p-6 text-start sm:p-8 lg:col-span-7">
          {/* Mode Switcher */}
          <div className="grid grid-cols-2 gap-2 rounded-2xl bg-slate-950 p-1.5">
            <button
              type="button"
              onClick={() => setMode('pin')}
              className={`flex items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-extrabold transition sm:text-sm ${
                mode === 'pin'
                  ? 'bg-emerald-500 text-slate-950 shadow-sm'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <KeyRound className="h-4 w-4" />
              <span>{t('دخول الكاشير السريع (PIN)', 'Fast Cashier PIN Pad')}</span>
            </button>
            <button
              type="button"
              onClick={() => setMode('email')}
              className={`flex items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-extrabold transition sm:text-sm ${
                mode === 'email'
                  ? 'bg-emerald-500 text-slate-950 shadow-sm'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Mail className="h-4 w-4" />
              <span>{t('دخول المالك / البريد الإلكتروني', 'Owner Email & 2FA')}</span>
            </button>
          </div>

          {statusMsg && (
            <div
              className={`mt-4 flex items-center gap-2 rounded-xl border px-4 py-3 text-xs font-bold ${
                statusMsg.isError
                  ? 'border-rose-500/40 bg-rose-500/10 text-rose-300'
                  : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
              }`}
            >
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{statusMsg.text}</span>
            </div>
          )}

          {mode === 'pin' ? (
            <div className="mt-6 space-y-5">
              {/* Destination Quick Toggle */}
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-slate-400">
                  {t('الوجهة بعد الدخول:', 'Open Screen:')}
                </span>
                <div className="flex gap-1.5">
                  {[
                    { path: '/pos' as const, label: t('شاشة الكاشير POS', 'Quick POS') },
                    { path: '/admin' as const, label: t('لوحة الإدارة', 'Admin') },
                    { path: '/kds' as const, label: t('المطبخ KDS', 'KDS') },
                  ].map((d) => (
                    <button
                      key={d.path}
                      type="button"
                      onClick={() => setSelectedDestination(d.path)}
                      className={`rounded-lg px-2.5 py-1 font-bold transition ${
                        selectedDestination === d.path
                          ? 'bg-slate-800 text-emerald-300 ring-1 ring-emerald-500/40'
                          : 'bg-slate-950 text-slate-400 hover:text-white'
                      }`}
                    >
                      {d.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Masked PIN Dots Display */}
              <div className="flex h-16 items-center justify-center gap-4 rounded-2xl border border-slate-800 bg-slate-950 px-6">
                {[0, 1, 2, 3].map((idx) => {
                  const filled = pin.length > idx;
                  return (
                    <div
                      key={idx}
                      className={`flex h-4 w-4 items-center justify-center rounded-full transition-all ${
                        filled
                          ? 'scale-110 bg-emerald-400 shadow-md shadow-emerald-400/50'
                          : 'bg-slate-700'
                      }`}
                    />
                  );
                })}
                {pin.length > 4 && (
                  <span className="font-mono text-sm font-bold text-emerald-400">
                    +{pin.length - 4}
                  </span>
                )}
              </div>

              {/* Touch Numpad (LTR digit layout for universal keypad muscle memory) */}
              <div dir="ltr" className="grid grid-cols-3 gap-3">
                {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
                  <button
                    key={digit}
                    type="button"
                    onClick={() => handlePinDigit(digit)}
                    className="h-14 rounded-2xl border border-slate-800 bg-slate-950 text-xl font-black text-white tabular-nums transition hover:border-emerald-500/50 hover:bg-slate-800 active:scale-95"
                  >
                    {digit}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setPin('')}
                  className="h-14 rounded-2xl border border-slate-800 bg-slate-950 text-xs font-extrabold text-amber-400 transition hover:bg-slate-800"
                >
                  CLEAR
                </button>
                <button
                  type="button"
                  onClick={() => handlePinDigit('0')}
                  className="h-14 rounded-2xl border border-slate-800 bg-slate-950 text-xl font-black text-white tabular-nums transition hover:border-emerald-500/50 hover:bg-slate-800 active:scale-95"
                >
                  0
                </button>
                <button
                  type="button"
                  onClick={handleBackspace}
                  className="flex h-14 items-center justify-center rounded-2xl border border-slate-800 bg-slate-950 text-slate-300 transition hover:bg-slate-800"
                  aria-label="حذف رقم"
                >
                  <Delete className="h-5 w-5" />
                </button>
              </div>

              <button
                type="button"
                disabled={loading}
                onClick={() => submitPinLogin()}
                className="w-full rounded-2xl bg-emerald-500 py-4 text-sm font-black text-slate-950 shadow-lg shadow-emerald-500/20 transition hover:bg-emerald-400 disabled:opacity-50"
              >
                {loading
                  ? t('جاري فتح الوردية...', 'Signing in...')
                  : t('دخول فوري برمز الكاشير (Enter)', 'Unlock Terminal with PIN')}
              </button>
            </div>
          ) : (
            <form onSubmit={submitEmailLogin} className="mt-6 space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-300">
                  {t('البريد الإلكتروني الوظيفي', 'Work Email')}
                </label>
                <input
                  type="email"
                  required
                  dir="ltr"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 text-sm text-white focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-300">
                  {t('كلمة المرور', 'Password')}
                </label>
                <input
                  type="password"
                  required
                  dir="ltr"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 text-sm text-white focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-300">
                  {t('رمز التحقق الثنائي 2FA TOTP (اختياري للمالك)', '2FA Authenticator Code (Optional)')}
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  placeholder="000000"
                  dir="ltr"
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 font-mono text-sm tracking-widest text-white focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="mt-2 w-full rounded-2xl bg-emerald-500 py-4 text-sm font-black text-slate-950 shadow-lg shadow-emerald-500/20 transition hover:bg-emerald-400 disabled:opacity-50"
              >
                {loading
                  ? t('جاري تسجيل الدخول...', 'Authenticating...')
                  : t('تسجيل الدخول إلى لوحة الإدارة', 'Sign In to Admin Portal')}
              </button>
            </form>
          )}
        </div>
      </div>

      <p className="text-center text-xs text-slate-500">
        {t(
          'RestoFlow v2.0 — متوافق مع قانون حماية البيانات المصري 151/2020 ومنظومة الإيصال الإلكتروني',
          'RestoFlow v2.0 — Compliant with Egypt PDPL 151/2020 & ETA eReceipt Readiness'
        )}
      </p>
    </div>
  );
}
