'use client';

import React, { useState } from 'react';
import {
  Building2,
  Plus,
  Printer,
  ShieldCheck,
  MapPin,
  Receipt,
  CheckCircle2,
} from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { formatEGP } from '@/lib/money';
import { apiRequest } from '@/lib/api';
import { sendSilentPrintJob } from '@/lib/print-client';
import {
  DEMO_BRANCHES,
  DEMO_STATIONS,
  type DemoBranch,
} from '@/lib/demo-data';
import { Badge, Card, Modal, ToastBanner, type ToastMessage } from '@/components/ui';

export default function AdminBranchesPage() {
  const { locale, t } = useI18n();
  const [branches, setBranches] = useState<DemoBranch[]>(DEMO_BRANCHES);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const [addOpen, setAddOpen] = useState<boolean>(false);
  const [nameAr, setNameAr] = useState('');
  const [nameEn, setNameEn] = useState('');
  const [cityAr, setCityAr] = useState('الإسكندرية');
  const [addressAr, setAddressAr] = useState('طريق الجيش، سان ستيفانو، الإسكندرية');
  const [phone, setPhone] = useState('01022334455');
  const [servicePct, setServicePct] = useState(12);
  const [vatPct, setVatPct] = useState(14);

  const updateBranchSetting = (
    branchId: string,
    patch: Partial<DemoBranch>,
    feedbackAr: string
  ) => {
    setBranches((prev) =>
      prev.map((b) => (b.id === branchId ? { ...b, ...patch } : b))
    );
    apiRequest(`/branches/${branchId}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
      fallbackData: { ok: true },
    });
    setToast({
      id: String(Date.now()),
      title: feedbackAr,
      tone: 'success',
    });
  };

  const handleTestStationPrinter = async (stationNameAr: string, paperWidthMm: 80 | 58) => {
    const res = await sendSilentPrintJob({
      jobType: 'kitchen_ticket',
      paperWidthMm,
      stationName: stationNameAr,
      orderNumber: 'TEST-9100',
      lines: [
        { label: 'اختبار توجيه محطة المطبخ الصامت', bold: true },
        { label: 'مشكل مشويات المحروسة ملكي', qty: 1, value: 'سبايسي' },
        { label: 'بدون بصل — عيش بلدي ساخن', bold: true },
      ],
    });
    setToast({
      id: String(Date.now()),
      title: t(`تم إرسال تيكت اختبار صامت إلى ${stationNameAr}`, `Test Ticket Sent to ${stationNameAr}`),
      description: res.message,
      tone: 'success',
    });
  };

  const handleCreateBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nameAr.trim()) return;
    const created: DemoBranch = {
      id: `br-${Date.now()}`,
      code: `EG-BR-0${branches.length + 1}`,
      nameAr: nameAr.trim(),
      nameEn: nameEn.trim() || nameAr.trim(),
      cityAr,
      addressAr,
      phone,
      isDefault: false,
      isOpen: true,
      openingHours: '11:00 ص – 02:00 ص',
      serviceChargePct: servicePct,
      vatPct,
      taxInclusive: false,
      taxRegistrationNumber: '618-492-771',
      etaActivityCode: '5610',
      ereceiptEnabled: true,
      geofenceRadiusMeters: 120,
      requireFirstQrApproval: true,
      stationsCount: 4,
      activeTablesCount: 16,
      todaySalesMinor: 0,
      todayOrdersCount: 0,
    };

    await apiRequest('/branches', {
      method: 'POST',
      body: JSON.stringify({
        name_ar: created.nameAr,
        name_en: created.nameEn,
        city: created.cityAr,
        service_charge_pct: created.serviceChargePct,
        vat_pct: created.vatPct,
      }),
      fallbackData: created,
    });

    setBranches((prev) => [...prev, created]);
    setAddOpen(false);
    setNameAr('');
    setNameEn('');
    setToast({
      id: String(Date.now()),
      title: t('تم إنشاء الفرع الجديد وتفعيل سياسات العزل والضرائب', 'New Branch Provisioned'),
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
              'إدارة الفروع، الضرائب المصرية، الإيصال الإلكتروني ومحطات الطباعة',
              'Multi-Branch Management, Egypt Tax Waterfall & Kitchen Stations'
            )}
          </h1>
          <p className="mt-1 text-xs font-medium text-slate-500 sm:text-sm">
            {t(
              'ضبط شلال الخدمة والضريبة (12% + 14%)، خطافات مصلحة الضرائب ETA eReceipt، السياج الجغرافي لمنيو الطاولات، وطابعات الشبكة 9100',
              'Configure per-branch tax waterfall, ETA eReceipt hooks, QR anti-spam geofencing, and LAN TCP 9100 printers'
            )}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setAddOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-extrabold text-white shadow-sm hover:bg-emerald-500"
        >
          <Plus className="h-4 w-4" />
          <span>{t('إضافة فرع جديد للسلسلة', 'Add New Branch')}</span>
        </button>
      </div>

      {/* Branches Cards */}
      <div className="grid gap-6 xl:grid-cols-3">
        {branches.map((br) => (
          <Card key={br.id} className="flex flex-col justify-between p-6">
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
                    <Building2 className="h-5 w-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-extrabold text-slate-900">
                      {t(br.nameAr, br.nameEn)}
                    </h3>
                    <p className="font-mono text-[11px] font-bold text-slate-400">
                      {br.code} • {br.cityAr}
                    </p>
                  </div>
                </div>
                <Badge tone={br.isCentralKitchen ? 'violet' : br.isOpen ? 'emerald' : 'rose'}>
                  {br.isCentralKitchen
                    ? t('مطبخ مركزي', 'Commissary')
                    : br.isOpen
                      ? t('يستقبل طلبات', 'Open')
                      : t('مغلق مؤقتاً', 'Closed')}
                </Badge>
              </div>

              <div className="rounded-xl bg-slate-50 p-3 text-xs text-slate-600">
                <p className="flex items-center gap-1.5 font-medium">
                  <MapPin className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                  <span>{br.addressAr}</span>
                </p>
                <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
                  📞 {br.phone} • ⏰ {br.openingHours}
                </p>
              </div>

              {/* Tax Waterfall Controls */}
              <div className="space-y-2 border-t border-slate-100 pt-3 text-xs">
                <p className="flex items-center gap-1.5 font-extrabold text-slate-800">
                  <Receipt className="h-3.5 w-3.5 text-emerald-600" />
                  <span>{t('الضرائب المصرية ومنظومة الإيصال الضريبي', 'Tax Waterfall & ETA eReceipt')}</span>
                </p>

                <div className="grid grid-cols-2 gap-2">
                  <div className="rounded-xl border border-slate-200 px-3 py-2">
                    <span className="block text-[11px] text-slate-500">
                      {t('خدمة الصالة', 'Dine-in Service')}
                    </span>
                    <span className="font-extrabold text-slate-900 tabular-nums">
                      {br.serviceChargePct}%
                    </span>
                  </div>
                  <div className="rounded-xl border border-slate-200 px-3 py-2">
                    <span className="block text-[11px] text-slate-500">
                      {t('القيمة المضافة VAT', 'Egypt VAT')}
                    </span>
                    <span className="font-extrabold text-slate-900 tabular-nums">
                      {br.vatPct}% ({br.taxInclusive ? t('شامل', 'Inc') : t('غير شامل', 'Excl')})
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-between rounded-xl border border-slate-200 px-3 py-2">
                  <div>
                    <p className="font-bold text-slate-800">
                      {t('الربط الضريبي ETA eReceipt', 'ETA eReceipt Hook')}
                    </p>
                    <p className="font-mono text-[11px] text-slate-500">
                      TRN: {br.taxRegistrationNumber} | Act: {br.etaActivityCode}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      updateBranchSetting(
                        br.id,
                        { ereceiptEnabled: !br.ereceiptEnabled },
                        t('تم تحديث حالة الإيصال الإلكتروني للفرع', 'Updated ETA eReceipt status')
                      )
                    }
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-extrabold ${
                      br.ereceiptEnabled
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-slate-200 text-slate-600'
                    }`}
                  >
                    {br.ereceiptEnabled ? t('مفعّل ✓', 'Enabled') : t('معطّل', 'Off')}
                  </button>
                </div>
              </div>

              {/* Anti-Spam QR Protection Layer */}
              {!br.isCentralKitchen && (
                <div className="space-y-2 border-t border-slate-100 pt-3 text-xs">
                  <p className="flex items-center gap-1.5 font-extrabold text-slate-800">
                    <ShieldCheck className="h-3.5 w-3.5 text-sky-600" />
                    <span>{t('حماية منيو QR من الطلبات الوهمية', 'Anti-Spam QR Protection')}</span>
                  </p>
                  <div className="flex items-center justify-between rounded-xl bg-sky-50/70 px-3 py-2 text-sky-950">
                    <span>
                      {t(
                        `نطاق GPS: ${br.geofenceRadiusMeters} متر + موافقة أول طلب`,
                        `GPS Geofence: ${br.geofenceRadiusMeters}m + 1st Order Approval`
                      )}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        updateBranchSetting(
                          br.id,
                          { requireFirstQrApproval: !br.requireFirstQrApproval },
                          t('تم تحديث سياسة اعتماد أول طلب QR للطاولات', 'Updated QR approval policy')
                        )
                      }
                      className="font-extrabold text-sky-700 underline"
                    >
                      {br.requireFirstQrApproval ? t('إلزامي ✓', 'Strict') : t('تلقائي', 'Auto')}
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Footer Metrics & Toggle */}
            <div className="mt-5 flex items-center justify-between border-t border-slate-100 pt-4 text-xs">
              <span className="font-extrabold text-slate-900 tabular-nums">
                {br.isCentralKitchen
                  ? t('مركز التجهيز والإمداد', 'Supply Hub')
                  : `${t('مبيعات اليوم:', 'Today:')} ${formatEGP(br.todaySalesMinor, locale)}`}
              </span>
              <button
                type="button"
                onClick={() =>
                  updateBranchSetting(
                    br.id,
                    { isOpen: !br.isOpen },
                    t('تم تحديث حالة استقبال الطلبات للفرع', 'Updated branch open status')
                  )
                }
                className="rounded-xl border border-slate-200 px-3 py-1.5 font-bold text-slate-700 hover:bg-slate-100"
              >
                {br.isOpen ? t('إيقاف مؤقت للطلبات', 'Pause Orders') : t('فتح الفرع', 'Reopen')}
              </button>
            </div>
          </Card>
        ))}
      </div>

      {/* Kitchen Stations & Silent Thermal Printer Routing Matrix */}
      <Card className="p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-extrabold text-slate-900">
              {t(
                'محطات المطبخ وتوجيه الطابعات الحرارية الصامتة (LAN Port 9100 & WebUSB)',
                'Kitchen Stations & Silent Thermal Printer Routing'
              )}
            </h2>
            <p className="text-xs text-slate-500">
              {t(
                'كل محطة تطبع الأصناف الخاصة بها فقط بصمت تام عبر Local Print Bridge أو WebUSB المباشر بدون نوافذ متصفح',
                'Each station silently prints only its routed items via Local Print Bridge TCP 9100 or WebUSB'
              )}
            </p>
          </div>
          <Badge tone="emerald">
            <CheckCircle2 className="h-3.5 w-3.5" />
            <span>ESC/POS CP864 + Raster Bitmap</span>
          </Badge>
        </div>

        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {DEMO_STATIONS.map((st) => (
            <div
              key={st.id}
              className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-slate-50/70 p-4 text-xs"
            >
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Badge tone={st.printerMode === 'bridge' ? 'emerald' : 'violet'}>
                    {st.printerMode === 'bridge' ? 'LAN TCP 9100' : 'WebUSB Direct'}
                  </Badge>
                  <span className="font-mono font-bold text-slate-600">{st.paperWidthMm}mm</span>
                </div>
                <h4 className="pt-1 text-sm font-extrabold text-slate-900">
                  {t(st.nameAr, st.nameEn)}
                </h4>
                <p className="font-mono text-[11px] text-slate-500" dir="ltr">
                  {st.printerIp}
                </p>
                <p className="text-[11px] text-slate-500 tabular-nums">
                  SLA: 🟡 {st.slaWarningMinutes}m / 🔴 {st.slaOverdueMinutes}m
                </p>
              </div>

              <button
                type="button"
                onClick={() => handleTestStationPrinter(st.nameAr, st.paperWidthMm)}
                className="mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white py-2 font-extrabold text-slate-800 transition hover:border-emerald-500 hover:text-emerald-700"
              >
                <Printer className="h-3.5 w-3.5 text-emerald-600" />
                <span>{t('طباعة تيكت اختبار صامت', 'Silent Test Print')}</span>
              </button>
            </div>
          ))}
        </div>
      </Card>

      {/* Add New Branch Modal */}
      <Modal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title={t('إضافة فرع جديد للسلسلة', 'Create New Restaurant Branch')}
      >
        <form onSubmit={handleCreateBranch} className="space-y-4 text-start">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-bold text-slate-700">
                {t('اسم الفرع بالعربية *', 'Branch Name (Arabic) *')}
              </label>
              <input
                type="text"
                required
                placeholder="فرع الإسكندرية — سان ستيفانو"
                value={nameAr}
                onChange={(e) => setNameAr(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700">
                {t('اسم الفرع بالإنجليزية', 'Branch Name (English)')}
              </label>
              <input
                type="text"
                dir="ltr"
                placeholder="San Stefano Alexandria"
                value={nameEn}
                onChange={(e) => setNameEn(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-bold text-slate-700">
                {t('المحافظة', 'Governorate')}
              </label>
              <input
                type="text"
                value={cityAr}
                onChange={(e) => setCityAr(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700">
                {t('هاتف الفرع', 'Branch Phone')}
              </label>
              <input
                type="tel"
                dir="ltr"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm tabular-nums"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700">
              {t('العنوان التفصيلي', 'Detailed Address')}
            </label>
            <input
              type="text"
              value={addressAr}
              onChange={(e) => setAddressAr(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700">
                {t('خدمة الصالة (%)', 'Service Charge (%)')}
              </label>
              <input
                type="number"
                value={servicePct}
                onChange={(e) => setServicePct(Number(e.target.value) || 0)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm font-bold tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700">
                {t('ضريبة القيمة المضافة (%)', 'VAT (%)')}
              </label>
              <input
                type="number"
                value={vatPct}
                onChange={(e) => setVatPct(Number(e.target.value) || 0)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm font-bold tabular-nums"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={() => setAddOpen(false)}
              className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-600"
            >
              {t('إلغاء', 'Cancel')}
            </button>
            <button
              type="submit"
              className="rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-extrabold text-white hover:bg-emerald-500"
            >
              {t('إنشاء الفرع', 'Create Branch')}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
