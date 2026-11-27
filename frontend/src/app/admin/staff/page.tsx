'use client';

import React, { useState } from 'react';
import {
  Users,
  Plus,
  Printer,
  ShieldAlert,
  Banknote,
  Lock,
  CheckCircle2,
  AlertTriangle,
  KeyRound,
} from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { formatEGP, toMinor } from '@/lib/money';
import { apiRequest } from '@/lib/api';
import {
  formatThermalReceiptText,
  sendSilentPrintJob,
  type PrintJobPayload,
} from '@/lib/print-client';
import {
  DEMO_BRANCHES,
  DEMO_SHIFTS,
  DEMO_STAFF,
  type DemoShift,
  type DemoStaffMember,
} from '@/lib/demo-data';
import { Badge, Card, Modal, ToastBanner, type ToastMessage } from '@/components/ui';

export default function AdminStaffAndZReportPage() {
  const { locale, t } = useI18n();

  const [tab, setTab] = useState<'shifts' | 'staff'>('shifts');
  const [shifts, setShifts] = useState<DemoShift[]>(DEMO_SHIFTS);
  const [staff, setStaff] = useState<DemoStaffMember[]>(DEMO_STAFF);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  // Cash In/Out Voucher state
  const [voucherAmountEgp, setVoucherAmountEgp] = useState<number>(150);
  const [voucherReason, setVoucherReason] = useState<string>('شراء ثلج ومستلزمات طارئة للبار');

  // Blind Cash Count & End-of-Day Z-Report Modal state
  const [blindCloseShift, setBlindCloseShift] = useState<DemoShift | null>(null);
  const [blindCountedEgp, setBlindCountedEgp] = useState<string>('31850');
  const [supervisorPin, setSupervisorPin] = useState<string>('2222');
  const [zReportResult, setZReportResult] = useState<{
    shift: DemoShift;
    actualMinor: number;
    varianceMinor: number;
    thermalPreview: string;
  } | null>(null);

  // Add Staff Modal state
  const [addStaffOpen, setAddStaffOpen] = useState<boolean>(false);
  const [newFullNameAr, setNewFullNameAr] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPhone, setNewPhone] = useState('01055667788');
  const [newRole, setNewRole] = useState<DemoStaffMember['role']>('Cashier');
  const [newPin, setNewPin] = useState('8888');

  const openShift = shifts.find((s) => s.status === 'open');

  const handleCashVoucher = (type: 'in' | 'out') => {
    if (!openShift || voucherAmountEgp <= 0) return;
    const deltaMinor = toMinor(voucherAmountEgp);

    setShifts((prev) =>
      prev.map((s) => {
        if (s.id !== openShift.id) return s;
        const nextIn = type === 'in' ? s.cashInMinor + deltaMinor : s.cashInMinor;
        const nextOut = type === 'out' ? s.cashOutMinor + deltaMinor : s.cashOutMinor;
        const nextExpected =
          s.openingCashMinor +
          s.cashSalesMinor +
          nextIn -
          nextOut -
          s.refundsMinor;
        return {
          ...s,
          cashInMinor: nextIn,
          cashOutMinor: nextOut,
          expectedCashMinor: nextExpected,
        };
      })
    );

    apiRequest(`/shifts/${openShift.id}/cash-movement`, {
      method: 'POST',
      body: JSON.stringify({
        movement_type: type === 'in' ? 'cash_in' : 'cash_out',
        amount_minor: deltaMinor,
        reason: voucherReason,
      }),
      fallbackData: { ok: true },
    });

    setToast({
      id: String(Date.now()),
      title:
        type === 'in'
          ? t('تم تسجيل توريد نقدية للدرج وتحديث الرصيد المتوقع', 'Cash-In Recorded')
          : t('تم تسجيل إذن صرف نثرية من درج الكاشير', 'Petty Cash-Out Recorded'),
      description: `${formatEGP(deltaMinor, locale)} — ${voucherReason}`,
      tone: 'success',
    });
  };

  const buildZReportPayload = (
    shift: DemoShift,
    actualMinor: number,
    varianceMinor: number
  ): PrintJobPayload => ({
    jobType: 'z_report',
    paperWidthMm: 80,
    orderNumber: shift.shiftCode,
    openCashDrawer: true,
    lines: [
      { label: `الفرع: ${shift.branchNameAr}`, bold: true },
      { label: `الكاشير: ${shift.cashierNameAr}`, value: `${shift.ordersCount} طلب` },
      { label: 'عهدة بداية الوردية', value: formatEGP(shift.openingCashMinor, 'ar') },
      { label: 'مبيعات نقدية (Cash / COD)', value: formatEGP(shift.cashSalesMinor, 'ar') },
      { label: 'مبيعات بطاقات بنكية وميزة', value: formatEGP(shift.cardSalesMinor, 'ar') },
      { label: 'تحويلات InstaPay موثقة', value: formatEGP(shift.instapaySalesMinor, 'ar') },
      { label: 'محافظ إلكترونية وفوري', value: formatEGP(shift.walletSalesMinor, 'ar') },
      { label: 'توريد نقدي (+)', value: formatEGP(shift.cashInMinor, 'ar') },
      { label: 'مصروفات نثرية واسترداد (-)', value: formatEGP(shift.cashOutMinor + shift.refundsMinor, 'ar') },
      { label: 'ضريبة القيمة المضافة المحصلة 14%', value: formatEGP(shift.vatCollectedMinor, 'ar') },
      { label: 'خدمة الصالة المحصلة 12%', value: formatEGP(shift.serviceCollectedMinor, 'ar') },
      { label: 'النقدية الدفترية المتوقعة بالدرج', value: formatEGP(shift.expectedCashMinor, 'ar'), bold: true },
      { label: 'الجرد الفعلي الأعمى للكاشير', value: formatEGP(actualMinor, 'ar'), bold: true },
      {
        label:
          varianceMinor === 0
            ? 'الفرق المحاسبي (مطابق 100%)'
            : varianceMinor < 0
              ? 'عجز درج النقدية (Shortage)'
              : 'زيادة درج النقدية (Overage)',
        value: formatEGP(varianceMinor, 'ar'),
        bold: true,
      },
    ],
    totalFormatted: formatEGP(
      shift.cashSalesMinor +
        shift.cardSalesMinor +
        shift.instapaySalesMinor +
        shift.walletSalesMinor,
      'ar'
    ),
  });

  const submitBlindCloseShift = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!blindCloseShift) return;

    const actualMinor = toMinor(Number(blindCountedEgp) || 0);
    const varianceMinor = actualMinor - blindCloseShift.expectedCashMinor;

    await apiRequest(`/shifts/${blindCloseShift.id}/close`, {
      method: 'POST',
      body: JSON.stringify({
        actual_cash_minor: actualMinor,
        supervisor_pin: supervisorPin,
      }),
      fallbackData: {
        expected_cash_minor: blindCloseShift.expectedCashMinor,
        actual_cash_minor: actualMinor,
        variance_minor: varianceMinor,
      },
    });

    const closedShift: DemoShift = {
      ...blindCloseShift,
      status: 'closed',
      closedAt: 'الآن',
      actualCashMinor: actualMinor,
      varianceMinor,
    };

    setShifts((prev) =>
      prev.map((s) => (s.id === blindCloseShift.id ? closedShift : s))
    );

    const payload = buildZReportPayload(closedShift, actualMinor, varianceMinor);
    const printRes = await sendSilentPrintJob(payload);

    setZReportResult({
      shift: closedShift,
      actualMinor,
      varianceMinor,
      thermalPreview: formatThermalReceiptText(payload),
    });

    setToast({
      id: String(Date.now()),
      title: t('تم إغلاق الوردية بالعد الأعمى وطباعة تقرير Z-Report الحراري', 'Shift Closed & Z-Report Printed'),
      description: printRes.message,
      tone: varianceMinor === 0 ? 'success' : 'warning',
    });
  };

  const handleOpenNewShift = () => {
    const freshShift: DemoShift = {
      id: `shf-${Date.now()}`,
      shiftCode: `SHF-2026-1127-C`,
      branchId: 'br-maadi-01',
      branchNameAr: 'فرع المعادي — شارع 9',
      cashierNameAr: 'مصطفى حسن',
      openedAt: 'الآن',
      status: 'open',
      openingCashMinor: 250000,
      cashSalesMinor: 0,
      cardSalesMinor: 0,
      instapaySalesMinor: 0,
      walletSalesMinor: 0,
      cashInMinor: 0,
      cashOutMinor: 0,
      refundsMinor: 0,
      expectedCashMinor: 250000,
      ordersCount: 0,
      vatCollectedMinor: 0,
      serviceCollectedMinor: 0,
    };
    setShifts((prev) => [freshShift, ...prev]);
    setToast({
      id: String(Date.now()),
      title: t('تم فتح وردية كاشير جديدة بعهدة بداية 2,500 ج.م', 'Opened New Cashier Shift'),
      tone: 'success',
    });
  };

  const handleCreateStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFullNameAr.trim()) return;
    const roleLabels: Record<DemoStaffMember['role'], string> = {
      Owner: 'مالك السلسلة (Owner)',
      'Chain Manager': 'مدير سلسلة',
      'Branch Manager': 'مدير فرع',
      Supervisor: 'مشرف صالة وكاشير',
      Cashier: 'كاشير (Cashier)',
      'Call Center Agent': 'موظف كول سنتر',
      Waiter: 'ويتر صالة',
      'Kitchen Chef': 'شيف مطبخ (KDS)',
      Accountant: 'محاسب مالي',
      Driver: 'كابتن توصيل',
    };

    const created: DemoStaffMember = {
      id: `usr-${Date.now()}`,
      fullNameAr: newFullNameAr.trim(),
      fullNameEn: newFullNameAr.trim(),
      email: newEmail || `staff${Date.now()}@mahrousa.eg`,
      phone: newPhone,
      role: newRole,
      roleLabelAr: roleLabels[newRole],
      branchId: DEMO_BRANCHES[0].id,
      branchNameAr: DEMO_BRANCHES[0].nameAr,
      pinHint: newPin,
      twoFactorEnabled: newRole === 'Owner' || newRole === 'Branch Manager',
      isActive: true,
      maxDiscountPct:
        newRole === 'Branch Manager' || newRole === 'Supervisor' ? 25 : 10,
      canVoidPostPrint:
        newRole === 'Owner' || newRole === 'Branch Manager' || newRole === 'Supervisor',
    };

    await apiRequest('/staff', {
      method: 'POST',
      body: JSON.stringify({
        full_name: created.fullNameAr,
        email: created.email,
        role: created.role,
        pin: created.pinHint,
      }),
      fallbackData: created,
    });

    setStaff((prev) => [created, ...prev]);
    setAddStaffOpen(false);
    setNewFullNameAr('');
    setNewEmail('');
    setToast({
      id: String(Date.now()),
      title: t('تمت إضافة الموظف وتعيين صلاحيات الفرع ورمز PIN', 'Staff Member Added'),
      tone: 'success',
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
              'الموظفون، الصلاحيات الدقيقة (RBAC)، الورديات وتقرير Z-Report',
              'Staff RBAC, Cashier Shifts & Blind End-of-Day Z-Report'
            )}
          </h1>
          <p className="mt-1 text-xs font-medium text-slate-500 sm:text-sm">
            {t(
              'إدارة درج النقدية، الجرد الأعمى لمنع التلاعب النقدي، وطباعة تقرير الإغلاق اليومي 80mm ESC/POS',
              'Manage cash drawers, blind cash counting to prevent manipulation, and thermal Z-Report printing'
            )}
          </p>
        </div>

        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setTab('shifts')}
            className={`rounded-xl px-4 py-2.5 text-xs font-extrabold transition ${
              tab === 'shifts'
                ? 'bg-slate-900 text-white'
                : 'bg-white text-slate-700 ring-1 ring-slate-200'
            }`}
          >
            {t('الورديات وتقرير الإغلاق Z-Report', 'Shifts & Blind Z-Report')}
          </button>
          <button
            type="button"
            onClick={() => setTab('staff')}
            className={`rounded-xl px-4 py-2.5 text-xs font-extrabold transition ${
              tab === 'staff'
                ? 'bg-slate-900 text-white'
                : 'bg-white text-slate-700 ring-1 ring-slate-200'
            }`}
          >
            {t(`الموظفون ومصفوفة الصلاحيات (${staff.length})`, `Staff & RBAC (${staff.length})`)}
          </button>
        </div>
      </div>

      {tab === 'shifts' ? (
        <div className="space-y-6">
          {/* Active Shift Hero Card */}
          {openShift ? (
            <Card className="border-emerald-300 bg-gradient-to-l from-white via-white to-emerald-50/40 p-6">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2">
                    <Badge tone="emerald">{t('وردية مفتوحة الآن', 'Active Open Shift')}</Badge>
                    <span className="font-mono text-xs font-extrabold text-slate-500">
                      {openShift.shiftCode}
                    </span>
                  </div>
                  <h2 className="mt-2 text-xl font-black text-slate-900">
                    {openShift.branchNameAr} — {t('الكاشير:', 'Cashier:')}{' '}
                    {openShift.cashierNameAr}
                  </h2>
                  <p className="text-xs text-slate-500">
                    {t(`وقت الفتح: ${openShift.openedAt}`, `Opened: ${openShift.openedAt}`)} •{' '}
                    {openShift.ordersCount} {t('طلب مسجل', 'orders')}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setZReportResult(null);
                    setBlindCloseShift(openShift);
                  }}
                  className="inline-flex items-center gap-2 rounded-2xl bg-slate-900 px-5 py-3 text-xs font-extrabold text-white shadow-md transition hover:bg-emerald-700"
                >
                  <Lock className="h-4 w-4 text-amber-400" />
                  <span>
                    {t(
                      'إغلاق الوردية بالعد الأعمى وإصدار Z-Report',
                      'Blind Close Shift & Print Z-Report'
                    )}
                  </span>
                </button>
              </div>

              {/* Financial Breakdown Grid */}
              <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                {[
                  {
                    label: t('عهدة البداية (Float)', 'Opening Float'),
                    val: openShift.openingCashMinor,
                  },
                  {
                    label: t('مبيعات الكاش و COD', 'Cash & COD Sales'),
                    val: openShift.cashSalesMinor,
                  },
                  {
                    label: t('بطاقات بنكية / ميزة', 'Cards & Meeza'),
                    val: openShift.cardSalesMinor,
                  },
                  {
                    label: t('إنستاباي موثق OCR', 'Verified InstaPay'),
                    val: openShift.instapaySalesMinor,
                  },
                  {
                    label: t('محافظ وفوري', 'Wallets & Fawry'),
                    val: openShift.walletSalesMinor,
                  },
                ].map((box) => (
                  <div
                    key={box.label}
                    className="rounded-2xl border border-slate-200 bg-white p-3.5"
                  >
                    <p className="text-[11px] font-bold text-slate-500">{box.label}</p>
                    <p className="mt-1 text-base font-black text-slate-900 tabular-nums">
                      {formatEGP(box.val, locale)}
                    </p>
                  </div>
                ))}
              </div>

              {/* Petty Cash In / Out Controls */}
              <div className="mt-5 flex flex-wrap items-end gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-4">
                <div className="w-36">
                  <label className="block text-[11px] font-bold text-slate-600">
                    {t('قيمة الحركة النقدية (ج.م)', 'Cash Amount (EGP)')}
                  </label>
                  <input
                    type="number"
                    min={5}
                    value={voucherAmountEgp}
                    onChange={(e) => setVoucherAmountEgp(Number(e.target.value) || 0)}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-extrabold tabular-nums"
                  />
                </div>
                <div className="min-w-[220px] flex-1">
                  <label className="block text-[11px] font-bold text-slate-600">
                    {t('البيان / سبب التوريد أو المصروف النثري', 'Voucher Reason')}
                  </label>
                  <input
                    type="text"
                    value={voucherReason}
                    onChange={(e) => setVoucherReason(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => handleCashVoucher('in')}
                  className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-emerald-500"
                >
                  + {t('توريد فكة للدرج (Cash In)', 'Cash In')}
                </button>
                <button
                  type="button"
                  onClick={() => handleCashVoucher('out')}
                  className="rounded-xl bg-amber-500 px-4 py-2 text-xs font-extrabold text-slate-950 hover:bg-amber-400"
                >
                  - {t('إذن صرف نثرية (Cash Out)', 'Petty Cash Out')}
                </button>
              </div>
            </Card>
          ) : (
            <Card className="flex flex-wrap items-center justify-between gap-4 p-6">
              <div>
                <h3 className="text-base font-extrabold text-slate-900">
                  {t('لا توجد وردية مفتوحة حالياً على هذا الفرع', 'No Active Open Shift')}
                </h3>
                <p className="text-xs text-slate-500">
                  {t('افتح وردية جديدة لتسجيل عهدة بداية الدرج وبدء استقبال المدفوعات النقدية.', 'Open a new shift with opening float.')}
                </p>
              </div>
              <button
                type="button"
                onClick={handleOpenNewShift}
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-extrabold text-white hover:bg-emerald-500"
              >
                <Banknote className="h-4 w-4" />
                <span>{t('فتح وردية كاشير جديدة', 'Open New Shift')}</span>
              </button>
            </Card>
          )}

          {/* Closed Z-Reports History Table */}
          <Card className="overflow-hidden">
            <div className="border-b border-slate-200 bg-slate-50 px-5 py-4">
              <h3 className="text-sm font-extrabold text-slate-900">
                {t('سجل تقارير الإغلاق اليومي (Z-Reports) ومطابقة العجز والزيادة', 'End-of-Day Z-Reports Ledger')}
              </h3>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-start text-xs">
                <thead className="border-b border-slate-200 bg-slate-100/70 text-slate-600">
                  <tr>
                    <th className="px-4 py-3 text-start font-extrabold">{t('كود الوردية', 'Shift')}</th>
                    <th className="px-4 py-3 text-start font-extrabold">{t('الفرع والكاشير', 'Cashier')}</th>
                    <th className="px-4 py-3 text-start font-extrabold">{t('الحالة', 'Status')}</th>
                    <th className="px-4 py-3 text-start font-extrabold">{t('النقدية المتوقعة', 'Expected Cash')}</th>
                    <th className="px-4 py-3 text-start font-extrabold">{t('العد الفعلي الأعمى', 'Counted Cash')}</th>
                    <th className="px-4 py-3 text-start font-extrabold">{t('الفرق (Variance)', 'Variance')}</th>
                    <th className="px-4 py-3 text-start font-extrabold">{t('طباعة Z-Report', 'Print')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {shifts.map((sh) => (
                    <tr key={sh.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-mono font-bold text-slate-900">
                        {sh.shiftCode}
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-bold text-slate-900">{sh.cashierNameAr}</p>
                        <p className="text-[11px] text-slate-500">{sh.branchNameAr}</p>
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone={sh.status === 'open' ? 'emerald' : 'slate'}>
                          {sh.status === 'open' ? t('مفتوحة', 'Open') : t('مغلقة', 'Closed')}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 font-bold text-slate-800 tabular-nums">
                        {sh.status === 'open'
                          ? t('مخفي للعد الأعمى 🔒', 'Hidden (Blind Count) 🔒')
                          : formatEGP(sh.expectedCashMinor, locale)}
                      </td>
                      <td className="px-4 py-3 font-bold text-slate-900 tabular-nums">
                        {sh.actualCashMinor !== undefined
                          ? formatEGP(sh.actualCashMinor, locale)
                          : '—'}
                      </td>
                      <td className="px-4 py-3 tabular-nums">
                        {sh.varianceMinor === undefined ? (
                          '—'
                        ) : sh.varianceMinor === 0 ? (
                          <Badge tone="emerald">{t('مطابق 0 ج.م ✓', 'Exact Match ✓')}</Badge>
                        ) : (
                          <Badge tone={sh.varianceMinor < 0 ? 'rose' : 'amber'}>
                            {formatEGP(sh.varianceMinor, locale)}
                          </Badge>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        {sh.status === 'closed' && sh.actualCashMinor !== undefined && (
                          <button
                            type="button"
                            onClick={async () => {
                              const payload = buildZReportPayload(
                                sh,
                                sh.actualCashMinor || 0,
                                sh.varianceMinor || 0
                              );
                              const res = await sendSilentPrintJob(payload);
                              setToast({
                                id: String(Date.now()),
                                title: t('تمت إعادة طباعة Z-Report الحراري', 'Reprinted Z-Report'),
                                description: res.message,
                              });
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 font-bold text-slate-700 hover:bg-slate-100"
                          >
                            <Printer className="h-3.5 w-3.5 text-emerald-600" />
                            <span>80mm</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      ) : (
        /* TAB 2: Staff & Granular RBAC */
        <div className="space-y-5">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setAddStaffOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-extrabold text-white hover:bg-emerald-500"
            >
              <Plus className="h-4 w-4" />
              <span>{t('إضافة موظف جديد وتعيين PIN', 'Add Staff Member')}</span>
            </button>
          </div>

          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {staff.map((member) => (
              <Card key={member.id} className="p-5">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100 text-slate-700">
                      <Users className="h-5 w-5" />
                    </div>
                    <div>
                      <h3 className="text-sm font-extrabold text-slate-900">
                        {member.fullNameAr}
                      </h3>
                      <p className="text-[11px] font-semibold text-emerald-700">
                        {member.roleLabelAr}
                      </p>
                    </div>
                  </div>
                  <Badge tone={member.twoFactorEnabled ? 'emerald' : 'slate'}>
                    {member.twoFactorEnabled ? '2FA TOTP ✓' : 'PIN Auth'}
                  </Badge>
                </div>

                <div className="mt-4 space-y-1.5 rounded-xl bg-slate-50 p-3 text-xs text-slate-600">
                  <p>{member.branchNameAr}</p>
                  <p className="font-mono text-[11px]" dir="ltr">
                    {member.email} • {member.phone}
                  </p>
                  <div className="flex items-center justify-between pt-1">
                    <span className="inline-flex items-center gap-1 font-bold text-slate-800">
                      <KeyRound className="h-3.5 w-3.5 text-amber-500" />
                      PIN: <code className="font-mono">{member.pinHint}</code>
                    </span>
                    <span className="font-bold text-slate-700 tabular-nums">
                      {t(`سقف خصم: ${member.maxDiscountPct}%`, `Max Disc: ${member.maxDiscountPct}%`)}
                    </span>
                  </div>
                </div>

                <div className="mt-3 flex items-center justify-between text-[11px]">
                  <span className="flex items-center gap-1 font-bold text-slate-600">
                    <ShieldAlert className="h-3.5 w-3.5 text-rose-500" />
                    {t('إلغاء بعد الطباعة (Post-Print Void):', 'Post-Print Void:')}
                  </span>
                  <span
                    className={`font-extrabold ${
                      member.canVoidPostPrint ? 'text-emerald-700' : 'text-amber-700'
                    }`}
                  >
                    {member.canVoidPostPrint
                      ? t('مصرّح مباشرة', 'Authorized')
                      : t('يتطلب PIN مشرف', 'Needs Supervisor PIN')}
                  </span>
                </div>
              </Card>
            ))}
          </div>
        </div>
      )}

      {/* Blind Cash Count & Z-Report Modal */}
      <Modal
        open={Boolean(blindCloseShift)}
        onClose={() => setBlindCloseShift(null)}
        title={t('إغلاق الوردية بالعد الأعمى (Blind Cash Count & Z-Report)', 'Blind Cash Count & Z-Report')}
        subtitle={t(
          'لحماية إيرادات المطعم، يُخفي النظام الرصيد المتوقع حتى يُدخل الكاشير النقدية الفعلية المعدودة بالدرج',
          'Expected cash is hidden until physical cash count is submitted'
        )}
      >
        {blindCloseShift && !zReportResult && (
          <form onSubmit={submitBlindCloseShift} className="space-y-4 text-start">
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-950">
              <p className="font-extrabold">
                🔒 {t('وضع العد الأعمى نشط للوردية', 'Blind Count Active for')} {blindCloseShift.shiftCode}
              </p>
              <p className="mt-1">
                {t(
                  'قُم بعدّ الفئات النقدية الموجودة فعلياً في درج النقدية شاملة عهدة البداية وأدخل الإجمالي بالجنيه المصري.',
                  'Count all physical bills and coins inside the drawer including opening float.'
                )}
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-bold text-slate-700">
                  {t('إجمالي النقدية الفعلية بالدرج (ج.م) *', 'Actual Counted Cash (EGP) *')}
                </label>
                <input
                  type="number"
                  step="0.5"
                  required
                  value={blindCountedEgp}
                  onChange={(e) => setBlindCountedEgp(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-lg font-black text-slate-900 tabular-nums focus:border-emerald-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700">
                  {t('رمز اعتماد المشرف / المدير (PIN)', 'Supervisor / Manager PIN')}
                </label>
                <input
                  type="password"
                  maxLength={6}
                  required
                  dir="ltr"
                  value={supervisorPin}
                  onChange={(e) => setSupervisorPin(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 font-mono text-lg font-black tracking-widest"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
              <button
                type="button"
                onClick={() => setBlindCloseShift(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-600"
              >
                {t('تراجع', 'Cancel')}
              </button>
              <button
                type="submit"
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-extrabold text-white hover:bg-emerald-500"
              >
                <Printer className="h-4 w-4" />
                <span>
                  {t('اعتماد الإغلاق، فتح الدرج وطباعة Z-Report', 'Confirm Blind Close & Print Z-Report')}
                </span>
              </button>
            </div>
          </form>
        )}

        {zReportResult && (
          <div className="space-y-4 text-start">
            <div
              className={`flex items-center gap-3 rounded-2xl border p-4 text-xs ${
                zReportResult.varianceMinor === 0
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
                  : 'border-amber-300 bg-amber-50 text-amber-950'
              }`}
            >
              {zReportResult.varianceMinor === 0 ? (
                <CheckCircle2 className="h-6 w-6 shrink-0 text-emerald-600" />
              ) : (
                <AlertTriangle className="h-6 w-6 shrink-0 text-amber-600" />
              )}
              <div>
                <p className="text-sm font-black">
                  {zReportResult.varianceMinor === 0
                    ? t('تطابق نقدي تام (0.00 ج.م فرق)!', '100% Exact Cash Drawer Match!')
                    : `${t('فرق درج النقدية المسجل:', 'Recorded Cash Variance:')} ${formatEGP(
                        zReportResult.varianceMinor,
                        locale
                      )}`}
                </p>
                <p className="mt-0.5 tabular-nums">
                  {t('المتوقع دفترياً:', 'Expected:')}{' '}
                  {formatEGP(zReportResult.shift.expectedCashMinor, locale)} |{' '}
                  {t('المعدود فعلياً:', 'Counted:')}{' '}
                  {formatEGP(zReportResult.actualMinor, locale)}
                </p>
              </div>
            </div>

            <div>
              <p className="mb-1.5 text-xs font-bold text-slate-600">
                {t('معاينة إيصال الـ Z-Report الحراري المرسل للطابعة (80mm ESC/POS):', '80mm Thermal Z-Report Preview:')}
              </p>
              <pre className="overflow-x-auto rounded-2xl bg-slate-950 p-4 font-mono text-[11px] leading-relaxed text-emerald-300">
                {zReportResult.thermalPreview}
              </pre>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => {
                  setZReportResult(null);
                  setBlindCloseShift(null);
                }}
                className="rounded-xl bg-slate-900 px-5 py-2.5 text-xs font-extrabold text-white"
              >
                {t('تم', 'Done')}
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Add Staff Modal */}
      <Modal
        open={addStaffOpen}
        onClose={() => setAddStaffOpen(false)}
        title={t('إضافة موظف جديد وتحديد الصلاحيات', 'Add New Staff Member')}
      >
        <form onSubmit={handleCreateStaff} className="space-y-4 text-start">
          <div>
            <label className="block text-xs font-bold text-slate-700">
              {t('الاسم الكامل *', 'Full Name *')}
            </label>
            <input
              type="text"
              required
              placeholder="مثال: حسام الدين محمود"
              value={newFullNameAr}
              onChange={(e) => setNewFullNameAr(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-bold text-slate-700">
                {t('الدور الوظيفي (RBAC Role)', 'RBAC Role')}
              </label>
              <select
                value={newRole}
                onChange={(e) => setNewRole(e.target.value as DemoStaffMember['role'])}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold"
              >
                <option value="Cashier">كاشير (Cashier)</option>
                <option value="Branch Manager">مدير فرع (Branch Manager)</option>
                <option value="Supervisor">مشرف صالة (Supervisor)</option>
                <option value="Call Center Agent">كول سنتر (Call Center)</option>
                <option value="Kitchen Chef">شيف مطبخ (Kitchen KDS)</option>
                <option value="Driver">كابتن توصيل (Driver)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700">
                {t('رمز دخول الكاشير السريع (PIN)', 'Fast Terminal PIN')}
              </label>
              <input
                type="text"
                maxLength={6}
                dir="ltr"
                value={newPin}
                onChange={(e) => setNewPin(e.target.value.replace(/\D/g, ''))}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-sm font-extrabold"
              />
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-bold text-slate-700">
                {t('البريد الإلكتروني', 'Email')}
              </label>
              <input
                type="email"
                dir="ltr"
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700">
                {t('رقم الهاتف', 'Mobile')}
              </label>
              <input
                type="tel"
                dir="ltr"
                value={newPhone}
                onChange={(e) => setNewPhone(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm tabular-nums"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={() => setAddStaffOpen(false)}
              className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-600"
            >
              {t('إلغاء', 'Cancel')}
            </button>
            <button
              type="submit"
              className="rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-extrabold text-white hover:bg-emerald-500"
            >
              {t('حفظ الموظف', 'Save Staff Member')}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
