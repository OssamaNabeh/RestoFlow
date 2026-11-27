'use client';

import React, { useState, useMemo } from 'react';
import Link from 'next/link';
import {
  Users,
  Bell,
  Receipt,
  ShieldCheck,
  QrCode,
  Split,
  ArrowLeftRight,
  Check,
  X,
  RefreshCw,
  Home,
  KeyRound,
  Layers,
  ExternalLink,
  CheckCircle2,
  AlertTriangle,
  Banknote,
  CreditCard,
  Smartphone,
} from 'lucide-react';
import { formatEGP, calculateEgyptTaxWaterfall } from '@/lib/money';
import { useI18n } from '@/lib/i18n';
import { apiRequest } from '@/lib/api';

type ZoneId = 'indoor' | 'terrace' | 'vip';

type TableStatus =
  | 'available'
  | 'occupied'
  | 'asking_bill'
  | 'pending_qr_approval'
  | 'reserved';

interface TableBillItem {
  id: string;
  nameAr: string;
  nameEn: string;
  qty: number;
  unitPriceMinor: number;
  orderedByAr: string;
  paid?: boolean;
}

interface FloorTable {
  id: string;
  code: string;
  zone: ZoneId;
  capacity: number;
  guests: number;
  status: TableStatus;
  sessionPin: string;
  geofenceMeters?: number;
  mergedWith?: string[];
  openedSinceAr?: string;
  reservedNoteAr?: string;
  items: TableBillItem[];
}

interface FloorNotification {
  id: string;
  type: 'call_waiter' | 'ask_bill' | 'first_qr_approval';
  tableId: string;
  tableCode: string;
  createdAtAr: string;
  messageAr: string;
  messageEn: string;
  pendingItems?: TableBillItem[];
}

const ZONES: Array<{ id: ZoneId; labelAr: string; labelEn: string }> = [
  { id: 'indoor', labelAr: 'الصالة الداخلية', labelEn: 'Indoor Dining Hall' },
  { id: 'terrace', labelAr: 'التراس الخارجي', labelEn: 'Outdoor Terrace' },
  { id: 'vip', labelAr: 'قسم العائلات VIP', labelEn: 'Family & VIP Lounge' },
];

const INITIAL_TABLES: FloorTable[] = [
  {
    id: 'tb-1',
    code: 'T-01',
    zone: 'indoor',
    capacity: 4,
    guests: 0,
    status: 'available',
    sessionPin: '7314',
    items: [],
  },
  {
    id: 'tb-2',
    code: 'T-02',
    zone: 'indoor',
    capacity: 4,
    guests: 3,
    status: 'occupied',
    sessionPin: '5190',
    geofenceMeters: 12,
    openedSinceAr: 'منذ 38 دقيقة',
    items: [
      {
        id: 'ti-201',
        nameAr: 'مشكل مشويات المحروسة نصف كيلو بلس',
        nameEn: 'Mixed Grill 500g',
        qty: 1,
        unitPriceMinor: 52000,
        orderedByAr: 'أحمد',
      },
      {
        id: 'ti-202',
        nameAr: 'شاورما فراخ سوري ع الفحم',
        nameEn: 'Chicken Shawarma Wrap',
        qty: 2,
        unitPriceMinor: 11500,
        orderedByAr: 'ندى',
      },
      {
        id: 'ti-203',
        nameAr: 'سوبيا المحروسة بالقشطة',
        nameEn: 'Fresh Cream Sobia',
        qty: 3,
        unitPriceMinor: 5500,
        orderedByAr: 'كريم',
      },
    ],
  },
  {
    id: 'tb-3',
    code: 'T-03',
    zone: 'indoor',
    capacity: 2,
    guests: 0,
    status: 'available',
    sessionPin: '8402',
    items: [],
  },
  {
    id: 'tb-4',
    code: 'T-04',
    zone: 'indoor',
    capacity: 6,
    guests: 5,
    status: 'asking_bill',
    sessionPin: '2961',
    geofenceMeters: 9,
    openedSinceAr: 'منذ 65 دقيقة',
    items: [
      {
        id: 'ti-401',
        nameAr: 'مشكل مشويات كيلو عائلي ملكي',
        nameEn: '1kg Family Mixed Grill',
        qty: 1,
        unitPriceMinor: 87000,
        orderedByAr: 'م/ حسام',
      },
      {
        id: 'ti-402',
        nameAr: 'طاجن عكاوي بالبصل في الفخار',
        nameEn: 'Claypot Oxtail Tagine',
        qty: 1,
        unitPriceMinor: 36000,
        orderedByAr: 'م/ سلمى',
      },
      {
        id: 'ti-403',
        nameAr: 'تشكيلة مقبلات بلدي',
        nameEn: 'Mezze Trio',
        qty: 2,
        unitPriceMinor: 7500,
        orderedByAr: 'م/ زياد',
      },
      {
        id: 'ti-404',
        nameAr: 'طاجن أم علي بالمكسرات والقشطة',
        nameEn: 'Oven-Baked Om Ali',
        qty: 3,
        unitPriceMinor: 8500,
        orderedByAr: 'م/ سلمى',
      },
    ],
  },
  {
    id: 'tb-5',
    code: 'T-05',
    zone: 'indoor',
    capacity: 4,
    guests: 3,
    status: 'pending_qr_approval',
    sessionPin: '4829',
    geofenceMeters: 18,
    openedSinceAr: 'جلسة QR جديدة الآن',
    items: [],
  },
  {
    id: 'tb-6',
    code: 'T-06',
    zone: 'indoor',
    capacity: 4,
    guests: 4,
    status: 'reserved',
    sessionPin: '6045',
    reservedNoteAr: 'حجز أ/ شريف — 8:30 مساءً',
    items: [],
  },
  {
    id: 'tb-7',
    code: 'TR-01',
    zone: 'terrace',
    capacity: 4,
    guests: 2,
    status: 'occupied',
    sessionPin: '3318',
    geofenceMeters: 27,
    openedSinceAr: 'منذ 22 دقيقة',
    items: [
      {
        id: 'ti-701',
        nameAr: 'كفتة حاتي ضاني نصف كيلو',
        nameEn: 'Hati Kofta 500g',
        qty: 1,
        unitPriceMinor: 47500,
        orderedByAr: 'ياسمين',
      },
      {
        id: 'ti-702',
        nameAr: 'بيبسي مثلج ٣٣٠ مل',
        nameEn: 'Chilled Pepsi',
        qty: 2,
        unitPriceMinor: 3000,
        orderedByAr: 'عمر',
      },
    ],
  },
  {
    id: 'tb-8',
    code: 'TR-02',
    zone: 'terrace',
    capacity: 6,
    guests: 0,
    status: 'available',
    sessionPin: '9104',
    items: [],
  },
  {
    id: 'tb-9',
    code: 'VIP-1',
    zone: 'vip',
    capacity: 10,
    guests: 8,
    status: 'occupied',
    sessionPin: '1580',
    geofenceMeters: 14,
    openedSinceAr: 'منذ 50 دقيقة',
    items: [
      {
        id: 'ti-901',
        nameAr: 'مشكل مشويات كيلو عائلي ملكي',
        nameEn: '1kg Family Mixed Grill',
        qty: 2,
        unitPriceMinor: 87000,
        orderedByAr: 'عائلة د/ محمود',
      },
      {
        id: 'ti-902',
        nameAr: 'طرب ضاني على الفحم',
        nameEn: 'Grilled Lamb Tarb',
        qty: 2,
        unitPriceMinor: 34000,
        orderedByAr: 'عائلة د/ محمود',
      },
    ],
  },
  {
    id: 'tb-10',
    code: 'VIP-2',
    zone: 'vip',
    capacity: 8,
    guests: 0,
    status: 'reserved',
    sessionPin: '6672',
    reservedNoteAr: 'حجز عزومة شركة — 9:00 م',
    items: [],
  },
];

const INITIAL_NOTIFICATIONS: FloorNotification[] = [
  {
    id: 'notif-qr-1',
    type: 'first_qr_approval',
    tableId: 'tb-5',
    tableCode: 'T-05',
    createdAtAr: 'منذ 20 ثانية',
    messageAr:
      'أول طلب QR يحتاج موافقة الكاشير (PIN 4829 صحيح • داخل النطاق الجغرافي 18 متر): 2× شاورما فراخ سوري + 1× كفتة حاتي + 2× سوبيا',
    messageEn:
      'First QR Order awaiting staff approval (PIN 4829 verified • 18m inside geofence): 2x Shawarma + 1x Kofta + 2x Sobia',
    pendingItems: [
      {
        id: 'ti-501',
        nameAr: 'شاورما فراخ سوري ع الفحم',
        nameEn: 'Syrian Chicken Shawarma',
        qty: 2,
        unitPriceMinor: 11500,
        orderedByAr: 'أحمد (ضيف QR)',
      },
      {
        id: 'ti-502',
        nameAr: 'كفتة حاتي ضاني ربع كيلو',
        nameEn: 'Hati Kofta 250g',
        qty: 1,
        unitPriceMinor: 26500,
        orderedByAr: 'سارة (ضيف QR)',
      },
      {
        id: 'ti-503',
        nameAr: 'سوبيا المحروسة بالقشطة',
        nameEn: 'Fresh Cream Sobia',
        qty: 2,
        unitPriceMinor: 5500,
        orderedByAr: 'أحمد (ضيف QR)',
      },
    ],
  },
  {
    id: 'notif-waiter-1',
    type: 'call_waiter',
    tableId: 'tb-2',
    tableCode: 'T-02',
    createdAtAr: 'منذ دقيقة',
    messageAr: 'نداء الويتر (Call Waiter) — طاولة T-02 تطلب مياه معدنية وعيش سوري إضافي',
    messageEn: 'Call Waiter — Table T-02 requesting water & extra bread',
  },
  {
    id: 'notif-bill-1',
    type: 'ask_bill',
    tableId: 'tb-4',
    tableCode: 'T-04',
    createdAtAr: 'منذ دقيقتين',
    messageAr: 'طلب الحساب (Ask Bill) — طاولة T-04 تطلب شيك الفاتورة مع خيار التقسيم على الضيوف',
    messageEn: 'Ask Bill — Table T-04 requested check & split bill',
  },
];

function computeTableWaterfall(items: TableBillItem[]) {
  const subtotalMinor = items.reduce((sum, item) => sum + item.unitPriceMinor * item.qty, 0);
  return calculateEgyptTaxWaterfall({
    subtotalMinor,
    orderType: 'dine_in',
    serviceChargePct: 12,
    vatPct: 14,
    taxInclusive: false,
  });
}

function generate4DigitPin(): string {
  return String(Math.floor(1000 + Math.random() * 9000));
}

export default function FloorTablesPage() {
  const { locale, dir, toggleLocale, t } = useI18n();

  const [activeZone, setActiveZone] = useState<ZoneId>('indoor');
  const [tables, setTables] = useState<FloorTable[]>(INITIAL_TABLES);
  const [notifications, setNotifications] = useState<FloorNotification[]>(INITIAL_NOTIFICATIONS);
  const [toast, setToast] = useState<string | null>(null);

  // Selected Table for Split Bill Modal
  const [splitModalTableId, setSplitModalTableId] = useState<string | null>(null);
  const [splitMode, setSplitMode] = useState<'equal' | 'by_items'>('equal');
  const [equalGuestCount, setEqualGuestCount] = useState<number>(3);
  const [paidGuestIndices, setPaidGuestIndices] = useState<number[]>([]);
  const [selectedItemIdsForSplit, setSelectedItemIdsForSplit] = useState<string[]>([]);

  // Merge / Transfer Modal state
  const [transferSourceId, setTransferSourceId] = useState<string | null>(null);
  const [mergeTargetId, setMergeTargetId] = useState<string>('');
  const [tableOpMode, setTableOpMode] = useState<'transfer' | 'merge'>('transfer');

  const notifyToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((prev) => (prev === msg ? null : prev)), 4000);
  };

  // Rotate Anti-Spam 4-Digit Session PIN
  const handleRotatePin = async (table: FloorTable) => {
    const newPin = generate4DigitPin();
    await apiRequest(`/tables/${table.id}/rotate-pin`, {
      method: 'POST',
      fallbackData: { session_pin: newPin },
    });
    setTables((prev) =>
      prev.map((tb) => (tb.id === table.id ? { ...tb, sessionPin: newPin } : tb))
    );
    notifyToast(
      t(
        `تم تدوير رمز الحماية Anti-Spam للطاولة ${table.code} إلى الرمز الجديد: ${newPin}`,
        `Rotated Anti-Spam PIN for ${table.code} to ${newPin}`
      )
    );
  };

  // Approve / Reject First QR Order on Inactive Table
  const handleApproveQrOrder = async (notif: FloorNotification) => {
    await apiRequest(`/tables/${notif.tableId}/approve-first-order`, {
      method: 'POST',
      fallbackData: { ok: true },
    });
    setTables((prev) =>
      prev.map((tb) =>
        tb.id === notif.tableId
          ? {
              ...tb,
              status: 'occupied',
              openedSinceAr: 'تم التفعيل الآن',
              items: [...tb.items, ...(notif.pendingItems || [])],
            }
          : tb
      )
    );
    setNotifications((prev) => prev.filter((n) => n.id !== notif.id));
    notifyToast(
      t(
        `تم اعتماد أول طلب QR للطاولة ${notif.tableCode} وإرساله فوراً لشاشة المطبخ KDS!`,
        `Approved first QR order for ${notif.tableCode} & dispatched to KDS!`
      )
    );
  };

  const handleRejectQrOrder = async (notif: FloorNotification) => {
    const freshPin = generate4DigitPin();
    await apiRequest(`/tables/${notif.tableId}/reject-first-order`, {
      method: 'POST',
      fallbackData: { ok: true },
    });
    setTables((prev) =>
      prev.map((tb) =>
        tb.id === notif.tableId
          ? { ...tb, status: 'available', guests: 0, sessionPin: freshPin, items: [] }
          : tb
      )
    );
    setNotifications((prev) => prev.filter((n) => n.id !== notif.id));
    notifyToast(
      t(
        `تم رفض الطلب الوهمي للطاولة ${notif.tableCode} وتغيير رمز الـ PIN تلقائياً إلى ${freshPin}!`,
        `Rejected spam QR order on ${notif.tableCode} & rotated PIN to ${freshPin}!`
      )
    );
  };

  const dismissServiceAlert = (notif: FloorNotification) => {
    setNotifications((prev) => prev.filter((n) => n.id !== notif.id));
    if (notif.type === 'ask_bill') {
      openSplitModal(notif.tableId);
    } else {
      notifyToast(
        t(`تم تأكيد الاستجابة لنداء طاولة ${notif.tableCode}`, `Responded to ${notif.tableCode}`)
      );
    }
  };

  // Open Split Bill Modal
  const openSplitModal = (tableId: string) => {
    const tb = tables.find((x) => x.id === tableId);
    if (!tb) return;
    setSplitModalTableId(tableId);
    setEqualGuestCount(Math.max(2, tb.guests || 2));
    setPaidGuestIndices([]);
    setSelectedItemIdsForSplit(tb.items[0] ? [tb.items[0].id] : []);
    setSplitMode('equal');
  };

  const splitModalTable = useMemo(
    () => tables.find((x) => x.id === splitModalTableId) || null,
    [tables, splitModalTableId]
  );

  // Exact Piaster Equal Split Calculation (zero rounding loss!)
  const equalSharesMinor = useMemo(() => {
    if (!splitModalTable) return [];
    const totalMinor = computeTableWaterfall(splitModalTable.items).totalMinor;
    const n = Math.max(1, equalGuestCount);
    const baseShare = Math.floor(totalMinor / n);
    const remainder = totalMinor - baseShare * n;
    return Array.from({ length: n }, (_, idx) => (idx === 0 ? baseShare + remainder : baseShare));
  }, [splitModalTable, equalGuestCount]);

  // Specific Item Selection Split Calculation (exact 12% service + 14% VAT on selected items)
  const selectedItemsWaterfall = useMemo(() => {
    if (!splitModalTable) return null;
    const chosen = splitModalTable.items.filter((it) =>
      selectedItemIdsForSplit.includes(it.id) && !it.paid
    );
    return computeTableWaterfall(chosen);
  }, [splitModalTable, selectedItemIdsForSplit]);

  const handlePaySelectedItemsShare = () => {
    if (!splitModalTable || selectedItemIdsForSplit.length === 0) return;
    setTables((prev) =>
      prev.map((tb) => {
        if (tb.id !== splitModalTable.id) return tb;
        const nextItems = tb.items.map((it) =>
          selectedItemIdsForSplit.includes(it.id) ? { ...it, paid: true } : it
        );
        const allPaid = nextItems.every((it) => it.paid);
        if (allPaid) {
          return {
            ...tb,
            status: 'available',
            guests: 0,
            sessionPin: generate4DigitPin(),
            mergedWith: undefined,
            items: [],
          };
        }
        return { ...tb, items: nextItems };
      })
    );
    setSelectedItemIdsForSplit([]);
    notifyToast(t('تم تحصيل حصة الأصناف المختارة بنجاح!', 'Collected selected items share!'));
  };

  const handleCloseTableAndResetSession = (tableId: string) => {
    const newPin = generate4DigitPin();
    setTables((prev) =>
      prev.map((tb) =>
        tb.id === tableId
          ? {
              ...tb,
              status: 'available',
              guests: 0,
              sessionPin: newPin,
              mergedWith: undefined,
              openedSinceAr: undefined,
              items: [],
            }
          : tb
      )
    );
    setSplitModalTableId(null);
    notifyToast(
      t(
        `تم سداد الفاتورة بالكامل، إغلاق الجلسة، وتوليد رمز PIN جديد (${newPin}) لحماية الطاولة!`,
        `Bill closed & Anti-Spam session reset with new PIN (${newPin})!`
      )
    );
  };

  // Merge or Transfer Tables
  const executeMergeOrTransfer = async () => {
    if (!transferSourceId || !mergeTargetId || transferSourceId === mergeTargetId) return;
    const source = tables.find((t0) => t0.id === transferSourceId);
    const target = tables.find((t0) => t0.id === mergeTargetId);
    if (!source || !target) return;

    await apiRequest(`/tables/${source.id}/${tableOpMode}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ target_table_id: target.id }),
      fallbackData: { ok: true },
    });

    if (tableOpMode === 'transfer') {
      setTables((prev) =>
        prev.map((tb) => {
          if (tb.id === target.id) {
            return {
              ...tb,
              status: source.status === 'available' ? 'occupied' : source.status,
              guests: source.guests,
              openedSinceAr: source.openedSinceAr || 'منقول الآن',
              items: [...tb.items, ...source.items],
            };
          }
          if (tb.id === source.id) {
            return {
              ...tb,
              status: 'available',
              guests: 0,
              sessionPin: generate4DigitPin(),
              openedSinceAr: undefined,
              items: [],
            };
          }
          return tb;
        })
      );
      notifyToast(
        t(
          `تم نقل جلسة وفاتورة طاولة ${source.code} بالكامل إلى طاولة ${target.code}!`,
          `Transferred ${source.code} session & bill to ${target.code}!`
        )
      );
    } else {
      setTables((prev) =>
        prev.map((tb) => {
          if (tb.id === source.id) {
            return {
              ...tb,
              status: 'occupied',
              guests: source.guests + Math.max(2, target.guests),
              capacity: source.capacity + target.capacity,
              mergedWith: [...(source.mergedWith || []), target.code],
              items: [...source.items, ...target.items],
            };
          }
          if (tb.id === target.id) {
            return {
              ...tb,
              status: 'occupied',
              guests: 0,
              openedSinceAr: `مدمجة مع ${source.code}`,
              items: [],
            };
          }
          return tb;
        })
      );
      notifyToast(
        t(
          `تم دمج الطاولتين (${source.code} + ${target.code}) في فاتورة وجلسة عائلية واحدة!`,
          `Merged ${source.code} + ${target.code} into one shared session!`
        )
      );
    }
    setTransferSourceId(null);
    setMergeTargetId('');
  };

  const zoneTables = useMemo(
    () => tables.filter((tb) => tb.zone === activeZone),
    [tables, activeZone]
  );

  const floorTotals = useMemo(() => {
    const activeRevenueMinor = tables.reduce(
      (sum, tb) => sum + (tb.items.length > 0 ? computeTableWaterfall(tb.items).totalMinor : 0),
      0
    );
    return {
      available: tables.filter((t0) => t0.status === 'available').length,
      occupied: tables.filter((t0) => t0.status === 'occupied' || t0.status === 'asking_bill').length,
      pendingQr: tables.filter((t0) => t0.status === 'pending_qr_approval').length,
      activeRevenueMinor,
    };
  }, [tables]);

  const statusMeta = (status: TableStatus) => {
    switch (status) {
      case 'available':
        return {
          labelAr: 'فاضية',
          labelEn: 'Available',
          cardCls: 'border-emerald-300 bg-white hover:border-emerald-500',
          badgeCls: 'bg-emerald-100 text-emerald-800',
        };
      case 'occupied':
        return {
          labelAr: 'مشغولة',
          labelEn: 'Occupied',
          cardCls: 'border-sky-400 bg-sky-50/40 hover:border-sky-600',
          badgeCls: 'bg-sky-600 text-white',
        };
      case 'asking_bill':
        return {
          labelAr: 'تطلب الحساب',
          labelEn: 'Asking Bill',
          cardCls: 'border-amber-500 bg-amber-50/60 ring-2 ring-amber-400/30',
          badgeCls: 'bg-amber-500 text-slate-950',
        };
      case 'pending_qr_approval':
        return {
          labelAr: 'طلب QR بانتظار الموافقة',
          labelEn: 'QR Awaiting Approval',
          cardCls: 'border-rose-500 bg-rose-50/70 ring-2 ring-rose-500/30',
          badgeCls: 'bg-rose-600 text-white animate-pulse',
        };
      case 'reserved':
        return {
          labelAr: 'محجوزة',
          labelEn: 'Reserved',
          cardCls: 'border-violet-300 bg-violet-50/40',
          badgeCls: 'bg-violet-600 text-white',
        };
    }
  };

  return (
    <div dir={dir} className="min-h-screen bg-slate-100 text-slate-900 flex flex-col">
      {/* Header */}
      <header className="bg-slate-900 text-white px-4 py-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link
            href="/"
            className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200"
          >
            <Home className="w-4 h-4" />
          </Link>
          <div>
            <h1 className="font-extrabold text-base flex items-center gap-2">
              <Layers className="w-5 h-5 text-emerald-400" />
              <span>
                {t(
                  'خريطة الصالة التفاعلية وحماية جلسات الـ QR — Floor & Anti-Spam Control',
                  'Interactive Floor Map & Anti-Spam QR Session Control'
                )}
              </span>
            </h1>
            <p className="text-xs text-slate-400">
              {t(
                'إدارة الطاولات، الرمز المتغير (4-Digit PIN)، اعتماد أول طلب QR، دمج ونقل الطاولات، وتقسيم الفاتورة بالقروش',
                'Zones, rotating 4-digit Anti-Spam PIN, 1st QR order approval, merge/transfer & piaster-exact split bill'
              )}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/qr/T-05"
            className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold flex items-center gap-1.5 shadow-sm"
          >
            <QrCode className="w-3.5 h-3.5" />
            <span>{t('معاينة تطبيق ضيف الطاولة (/qr/T-05)', 'Open Guest QR App (/qr/T-05)')}</span>
            <ExternalLink className="w-3 h-3" />
          </Link>
          <Link
            href="/pos"
            className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-200"
          >
            {t('شاشة الكاشير POS', 'POS Screen')}
          </Link>
          <button
            type="button"
            onClick={toggleLocale}
            className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold"
          >
            {locale === 'ar' ? 'EN' : 'عربي'}
          </button>
        </div>
      </header>

      {toast && (
        <div className="bg-emerald-700 text-white px-4 py-2 text-xs font-bold flex items-center justify-between">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4" />
            {toast}
          </span>
          <button type="button" onClick={() => setToast(null)}>
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Live Floor Notification Banner (Call Waiter, Ask Bill, First QR Order Approval) */}
      {notifications.length > 0 && (
        <section className="bg-white border-b border-slate-200 px-4 py-3 space-y-2">
          <div className="text-xs font-extrabold text-slate-700 flex items-center gap-1.5">
            <Bell className="w-4 h-4 text-rose-600 animate-bounce" />
            <span>
              {t(
                `تنبيهات الصالة وطلبات الـ QR الحية (${notifications.length})`,
                `Live Floor & Anti-Spam QR Requests (${notifications.length})`
              )}
            </span>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-2.5">
            {notifications.map((notif) => (
              <div
                key={notif.id}
                className={`p-3 rounded-xl border flex flex-col justify-between gap-2.5 ${
                  notif.type === 'first_qr_approval'
                    ? 'bg-rose-50 border-rose-300'
                    : notif.type === 'ask_bill'
                    ? 'bg-amber-50 border-amber-300'
                    : 'bg-sky-50 border-sky-200'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="px-2 py-0.5 rounded bg-slate-900 text-white text-xs font-extrabold">
                      {notif.tableCode}
                    </span>
                    <span className="text-[11px] text-slate-500">{notif.createdAtAr}</span>
                  </div>
                  <p className="text-xs font-bold text-slate-900 leading-relaxed">
                    {locale === 'ar' ? notif.messageAr : notif.messageEn}
                  </p>
                </div>

                {notif.type === 'first_qr_approval' ? (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleApproveQrOrder(notif)}
                      className="flex-1 py-1.5 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold flex items-center justify-center gap-1"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>{t('موافقة وإرسال للمطبخ', 'Approve -> KDS')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRejectQrOrder(notif)}
                      className="py-1.5 px-3 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold flex items-center gap-1"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>{t('رفض وتدوير PIN', 'Reject')}</span>
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => dismissServiceAlert(notif)}
                    className="w-full py-1.5 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center justify-center gap-1.5"
                  >
                    {notif.type === 'ask_bill' ? (
                      <>
                        <Receipt className="w-3.5 h-3.5" />
                        <span>{t('فتح الفاتورة وتقسيم الشيك', 'Open & Split Bill')}</span>
                      </>
                    ) : (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        <span>{t('تم إرسال الويتر للطاولة', 'Mark Handled')}</span>
                      </>
                    )}
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Zone Tabs + Floor KPIs */}
      <div className="px-4 pt-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 overflow-x-auto">
          {ZONES.map((z) => {
            const active = activeZone === z.id;
            return (
              <button
                key={z.id}
                type="button"
                onClick={() => setActiveZone(z.id)}
                className={`px-4 py-2.5 rounded-xl text-xs font-extrabold transition border ${
                  active
                    ? 'bg-slate-900 text-white border-slate-900 shadow-sm'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {locale === 'ar' ? z.labelAr : z.labelEn}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
          <span className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 font-bold text-emerald-700">
            {t(`فاضية: ${floorTotals.available}`, `Available: ${floorTotals.available}`)}
          </span>
          <span className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 font-bold text-sky-700">
            {t(`مشغولة: ${floorTotals.occupied}`, `Occupied: ${floorTotals.occupied}`)}
          </span>
          <span className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 font-bold text-rose-700">
            {t(`بانتظار اعتماد QR: ${floorTotals.pendingQr}`, `Pending QR: ${floorTotals.pendingQr}`)}
          </span>
          <span className="px-3 py-1.5 rounded-xl bg-slate-900 text-white font-extrabold">
            {t('شيكات الصالة المفتوحة:', 'Open Floor Tabs:')}{' '}
            {formatEGP(floorTotals.activeRevenueMinor, locale)}
          </span>
        </div>
      </div>

      {/* Interactive Floor Map Grid */}
      <main className="flex-1 p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 items-start">
        {zoneTables.map((tb) => {
          const meta = statusMeta(tb.status);
          const wf = computeTableWaterfall(tb.items.filter((i) => !i.paid));

          return (
            <div
              key={tb.id}
              className={`rounded-2xl border-2 p-4 shadow-sm transition flex flex-col justify-between gap-3 ${meta.cardCls}`}
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-extrabold text-xl text-slate-900">{tb.code}</span>
                      {tb.mergedWith && tb.mergedWith.length > 0 && (
                        <span className="text-[11px] px-2 py-0.5 rounded bg-indigo-100 text-indigo-900 font-bold">
                          + {tb.mergedWith.join(', ')}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 text-xs text-slate-500 mt-0.5 tabular-nums">
                      <Users className="w-3.5 h-3.5" />
                      <span>
                        {tb.guests} / {tb.capacity} {t('ضيوف', 'guests')}
                      </span>
                      {tb.openedSinceAr && <span>• {tb.openedSinceAr}</span>}
                    </div>
                  </div>
                  <span className={`px-2.5 py-1 rounded-full text-[11px] font-extrabold ${meta.badgeCls}`}>
                    {locale === 'ar' ? meta.labelAr : meta.labelEn}
                  </span>
                </div>

                {/* Anti-Spam Rotating 4-Digit Session PIN */}
                <div className="mt-3 p-2.5 rounded-xl bg-slate-900 text-white flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-xs">
                    <ShieldCheck className="w-4 h-4 text-emerald-400" />
                    <span className="text-slate-300">{t('رمز الطاولة PIN:', 'Session PIN:')}</span>
                    <span className="font-mono font-extrabold text-sm tracking-widest text-amber-300 tabular-nums">
                      {tb.sessionPin}
                    </span>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleRotatePin(tb)}
                      className="p-1 rounded hover:bg-slate-800 text-slate-300"
                      title={t('تدوير رمز الـ PIN', 'Rotate PIN')}
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                    </button>
                    <Link
                      href={`/qr/${tb.code}`}
                      className="px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-500 text-[10px] font-bold"
                    >
                      QR
                    </Link>
                  </div>
                </div>

                {tb.reservedNoteAr && (
                  <p className="mt-2 text-xs font-semibold text-violet-800 bg-violet-100/80 px-2.5 py-1.5 rounded-lg">
                    📅 {tb.reservedNoteAr}
                  </p>
                )}

                {/* Current Bill Summary */}
                <div className="mt-3 pt-2.5 border-t border-slate-200/80 flex items-center justify-between">
                  <span className="text-xs text-slate-600 font-semibold">
                    {t('الحساب الحالي (شامل 12%+14%):', 'Current Tab (incl. 12%+14%):')}
                  </span>
                  <span className="font-extrabold text-base text-slate-900 tabular-nums">
                    {formatEGP(wf.totalMinor, locale)}
                  </span>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  disabled={tb.items.length === 0}
                  onClick={() => openSplitModal(tb.id)}
                  className="py-2 px-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-200 disabled:text-slate-400 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 transition"
                >
                  <Split className="w-3.5 h-3.5" />
                  <span>{t('تقسيم / تحصيل', 'Split / Pay')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTransferSourceId(tb.id);
                    const other = tables.find((o) => o.id !== tb.id);
                    setMergeTargetId(other?.id || '');
                  }}
                  className="py-2 px-2.5 rounded-xl bg-white hover:bg-slate-100 text-slate-800 border border-slate-300 text-xs font-bold flex items-center justify-center gap-1.5 transition"
                >
                  <ArrowLeftRight className="w-3.5 h-3.5" />
                  <span>{t('دمج / نقل', 'Merge / Move')}</span>
                </button>
              </div>
            </div>
          );
        })}
      </main>

      {/* Merge / Transfer Tables Modal */}
      {transferSourceId && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="font-extrabold text-base">
                {t('دمج طاولتين أو نقل طاولة', 'Merge or Transfer Table')}
              </h3>
              <button
                type="button"
                onClick={() => setTransferSourceId(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setTableOpMode('transfer')}
                className={`py-2.5 rounded-xl text-xs font-extrabold border ${
                  tableOpMode === 'transfer'
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-slate-50 text-slate-700 border-slate-200'
                }`}
              >
                {t('نقل الطاولة بالكامل (Transfer)', 'Transfer Table')}
              </button>
              <button
                type="button"
                onClick={() => setTableOpMode('merge')}
                className={`py-2.5 rounded-xl text-xs font-extrabold border ${
                  tableOpMode === 'merge'
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-slate-50 text-slate-700 border-slate-200'
                }`}
              >
                {t('دمج طاولتين معاً (Merge)', 'Merge Tables')}
              </button>
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-bold text-slate-700">
                {t('اختر الطاولة المستهدفة:', 'Select Target Table:')}
              </label>
              <select
                value={mergeTargetId}
                onChange={(e) => setMergeTargetId(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm font-bold"
              >
                {tables
                  .filter((o) => o.id !== transferSourceId)
                  .map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.code} — {locale === 'ar' ? statusMeta(o.status).labelAr : statusMeta(o.status).labelEn} (
                      {o.capacity} {t('مقاعد', 'seats')})
                    </option>
                  ))}
              </select>
            </div>

            <div className="flex items-center gap-2 pt-2">
              <button
                type="button"
                onClick={executeMergeOrTransfer}
                className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold text-sm"
              >
                {tableOpMode === 'transfer'
                  ? t('تأكيد نقل الطاولة', 'Confirm Transfer')
                  : t('تأكيد دمج الطاولتين', 'Confirm Merge')}
              </button>
              <button
                type="button"
                onClick={() => setTransferSourceId(null)}
                className="px-4 py-2.5 rounded-xl bg-slate-100 text-slate-700 font-bold text-sm"
              >
                {t('إلغاء', 'Cancel')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Split Bill Modal (Equal N Guests in Exact Piasters OR Specific Items) */}
      {splitModalTable && (
        <div className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full p-5 shadow-2xl space-y-4 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="font-extrabold text-lg text-slate-900 flex items-center gap-2">
                  <Split className="w-5 h-5 text-emerald-600" />
                  <span>
                    {t(
                      `تقسيم وتحصيل فاتورة طاولة ${splitModalTable.code}`,
                      `Split & Settle Bill — Table ${splitModalTable.code}`
                    )}
                  </span>
                </h3>
                <p className="text-xs text-slate-500">
                  {t(
                    'حساب دقيق بالقروش الصحيحة (12% خدمة صالة + 14% ضريبة قيمة مضافة) بدون فروق تقريب',
                    'Exact integer-piaster calculation (12% service + 14% VAT) with zero rounding drift'
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSplitModalTableId(null)}
                className="p-2 rounded-lg hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Split Mode Switch */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setSplitMode('equal')}
                className={`py-2.5 px-3 rounded-xl text-xs font-extrabold border transition ${
                  splitMode === 'equal'
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : 'bg-slate-50 text-slate-700 border-slate-200'
                }`}
              >
                {t('تقسيم بالتساوي على عدد الضيوف (1 / N)', 'Split Equally by N Guests')}
              </button>
              <button
                type="button"
                onClick={() => setSplitMode('by_items')}
                className={`py-2.5 px-3 rounded-xl text-xs font-extrabold border transition ${
                  splitMode === 'by_items'
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : 'bg-slate-50 text-slate-700 border-slate-200'
                }`}
              >
                {t('تقسيم باختيار الأصناف (Split by Items)', 'Split by Specific Items')}
              </button>
            </div>

            {splitMode === 'equal' ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between bg-slate-50 p-3 rounded-xl border border-slate-200">
                  <span className="text-xs font-bold text-slate-700">
                    {t('عدد الأفراد المشتركين في التقسيم:', 'Number of Guests Splitting:')}
                  </span>
                  <div className="flex items-center gap-2">
                    {[2, 3, 4, 5, 6].map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => {
                          setEqualGuestCount(n);
                          setPaidGuestIndices([]);
                        }}
                        className={`w-8 h-8 rounded-lg font-extrabold text-xs tabular-nums ${
                          equalGuestCount === n
                            ? 'bg-slate-900 text-white'
                            : 'bg-white border border-slate-300 text-slate-700'
                        }`}
                      >
                        {n}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  {equalSharesMinor.map((shareMinor, idx) => {
                    const isPaid = paidGuestIndices.includes(idx);
                    return (
                      <div
                        key={idx}
                        className={`p-3 rounded-xl border flex items-center justify-between ${
                          isPaid ? 'bg-emerald-50 border-emerald-300' : 'bg-white border-slate-200'
                        }`}
                      >
                        <div>
                          <div className="text-xs font-extrabold text-slate-900">
                            {t(`حصة الضيف #${idx + 1}`, `Guest #${idx + 1} Share`)}
                            {idx === 0 && (
                              <span className="ms-1.5 text-[10px] text-slate-500">
                                {t('(شامل تسوية فرق القروش)', '(incl. piaster remainder)')}
                              </span>
                            )}
                          </div>
                          <div className="text-sm font-extrabold text-emerald-700 tabular-nums">
                            {formatEGP(shareMinor, locale)}{' '}
                            <span className="text-[11px] font-mono text-slate-400">
                              ({shareMinor} {t('قرش', 'piasters')})
                            </span>
                          </div>
                        </div>

                        {isPaid ? (
                          <span className="px-3 py-1 rounded-lg bg-emerald-600 text-white text-xs font-bold flex items-center gap-1">
                            <Check className="w-3.5 h-3.5" />
                            <span>{t('تم التحصيل', 'Paid')}</span>
                          </span>
                        ) : (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setPaidGuestIndices((p) => [...p, idx])}
                              className="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center gap-1"
                            >
                              <Banknote className="w-3.5 h-3.5" />
                              <span>{t('كاش', 'Cash')}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setPaidGuestIndices((p) => [...p, idx])}
                              className="px-2.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold flex items-center gap-1"
                            >
                              <CreditCard className="w-3.5 h-3.5" />
                              <span>{t('بطاقة/InstaPay', 'Card')}</span>
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <p className="text-xs text-slate-600">
                  {t(
                    'حدد الأصناف التي تناولها الضيف لحساب حصته شاملة نسبة الـ 12% خدمة صالة + 14% ضريبة:',
                    'Select specific items ordered by the guest to compute their exact tax-inclusive share:'
                  )}
                </p>
                <div className="space-y-2">
                  {splitModalTable.items.map((item) => {
                    const checked = selectedItemIdsForSplit.includes(item.id);
                    return (
                      <button
                        key={item.id}
                        type="button"
                        disabled={item.paid}
                        onClick={() =>
                          setSelectedItemIdsForSplit((prev) =>
                            prev.includes(item.id)
                              ? prev.filter((x) => x !== item.id)
                              : [...prev, item.id]
                          )
                        }
                        className={`w-full text-start p-3 rounded-xl border flex items-center justify-between transition ${
                          item.paid
                            ? 'bg-slate-100 border-slate-200 opacity-50'
                            : checked
                            ? 'bg-emerald-50 border-emerald-500'
                            : 'bg-white border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        <div>
                          <div className="text-xs font-extrabold text-slate-900">
                            {item.qty}× {locale === 'ar' ? item.nameAr : item.nameEn}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {t('طلب بواسطة:', 'Added by:')} {item.orderedByAr}
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-extrabold tabular-nums">
                            {formatEGP(item.unitPriceMinor * item.qty, locale)}
                          </span>
                          {item.paid && (
                            <span className="text-[10px] px-2 py-0.5 rounded bg-emerald-200 text-emerald-900 font-bold">
                              {t('مدفوع', 'Paid')}
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>

                {selectedItemsWaterfall && selectedItemsWaterfall.totalMinor > 0 && (
                  <div className="p-3.5 rounded-xl bg-slate-900 text-white space-y-1 text-xs tabular-nums">
                    <div className="flex justify-between text-slate-300">
                      <span>{t('مجموع الأصناف المحددة:', 'Selected Subtotal:')}</span>
                      <span>{formatEGP(selectedItemsWaterfall.subtotalMinor, locale)}</span>
                    </div>
                    <div className="flex justify-between text-slate-300">
                      <span>{t('خدمة صالة (12%):', 'Service Charge (12%):')}</span>
                      <span>{formatEGP(selectedItemsWaterfall.serviceChargeMinor, locale)}</span>
                    </div>
                    <div className="flex justify-between text-slate-300">
                      <span>{t('ضريبة القيمة المضافة (14%):', 'VAT (14%):')}</span>
                      <span>{formatEGP(selectedItemsWaterfall.vatMinor, locale)}</span>
                    </div>
                    <div className="pt-2 mt-1 border-t border-slate-700 flex items-center justify-between font-extrabold text-sm">
                      <span>{t('إجمالي حصة الضيف:', 'Guest Total Share:')}</span>
                      <span className="text-emerald-400">
                        {formatEGP(selectedItemsWaterfall.totalMinor, locale)}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={handlePaySelectedItemsShare}
                      className="mt-2 w-full py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-xs"
                    >
                      {t('تحصيل حصة الأصناف المختارة الآن', 'Collect Selected Items Share')}
                    </button>
                  </div>
                )}
              </div>
            )}

            <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold text-slate-700 tabular-nums">
                {t('إجمالي شيك الطاولة بالكامل:', 'Full Table Check:')}{' '}
                <span className="text-base font-extrabold text-slate-900">
                  {formatEGP(
                    computeTableWaterfall(splitModalTable.items.filter((i) => !i.paid)).totalMinor,
                    locale
                  )}
                </span>
              </div>
              <button
                type="button"
                onClick={() => handleCloseTableAndResetSession(splitModalTable.id)}
                className="px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-extrabold text-xs flex items-center gap-2"
              >
                <KeyRound className="w-4 h-4 text-amber-400" />
                <span>
                  {t(
                    'سداد الشيك بالكامل + إغلاق الجلسة وتدوير الـ PIN',
                    'Settle Full Bill & Reset Session PIN'
                  )}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
