'use client';

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import Link from 'next/link';
import {
  ChefHat,
  Clock,
  Check,
  Volume2,
  VolumeX,
  Wifi,
  RefreshCw,
  Plus,
  RotateCcw,
  Home,
  Flame,
  AlertTriangle,
  Utensils,
  Truck,
  ShoppingBag,
} from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { apiRequest, API_BASE_URL } from '@/lib/api';

type StationKey = 'all' | 'grill' | 'shawarma' | 'cold' | 'drinks';

interface KdsLineItem {
  id: string;
  qty: number;
  nameAr: string;
  nameEn: string;
  station: Exclude<StationKey, 'all'>;
  modifiers: Array<{
    textAr: string;
    textEn: string;
    severity: 'exclusion' | 'spicy' | 'addon';
  }>;
  checked: boolean;
}

interface KdsTicket {
  id: string;
  orderNumber: string;
  channelLabelAr: string;
  channelLabelEn: string;
  orderType: 'dine_in' | 'takeaway' | 'delivery';
  tableOrZoneAr: string;
  tableOrZoneEn: string;
  createdAtMs: number;
  items: KdsLineItem[];
}

const STATIONS: Array<{ id: StationKey; labelAr: string; labelEn: string }> = [
  { id: 'all', labelAr: 'كل المحطات (Expo)', labelEn: 'All Stations (Expo)' },
  { id: 'grill', labelAr: 'المشويات Grill', labelEn: 'Charcoal Grill' },
  { id: 'shawarma', labelAr: 'الشاورما والمقليات', labelEn: 'Shawarma & Fry' },
  { id: 'cold', labelAr: 'المقبلات والسلطات', labelEn: 'Appetizers & Salads' },
  { id: 'drinks', labelAr: 'المشروبات والحلويات', labelEn: 'Drinks & Desserts' },
];

function createInitialTickets(now: number): KdsTicket[] {
  return [
    {
      id: 'kds-1',
      orderNumber: 'ORD-1081',
      channelLabelAr: 'صالة QR',
      channelLabelEn: 'QR Dine-in',
      orderType: 'dine_in',
      tableOrZoneAr: 'طاولة T-05 (الصالة الداخلية)',
      tableOrZoneEn: 'Table T-05 (Indoor)',
      createdAtMs: now - 16 * 60 * 1000 - 22 * 1000, // > 15m -> RED PULSING SLA!
      items: [
        {
          id: 'li-101',
          qty: 1,
          nameAr: 'مشكل مشويات المحروسة كيلو عائلي',
          nameEn: 'Mahrousa Mixed Grill 1kg',
          station: 'grill',
          modifiers: [
            { textAr: 'بدون بصل', textEn: 'No Onion', severity: 'exclusion' },
            { textAr: 'سبايسي', textEn: 'Spicy', severity: 'spicy' },
          ],
          checked: false,
        },
        {
          id: 'li-102',
          qty: 2,
          nameAr: 'تشكيلة مقبلات (طحينة وبابا غنوج)',
          nameEn: 'Mezze Trio Platter',
          station: 'cold',
          modifiers: [],
          checked: true,
        },
      ],
    },
    {
      id: 'kds-2',
      orderNumber: 'ORD-1084',
      channelLabelAr: 'كول سنتر',
      channelLabelEn: 'Call Center',
      orderType: 'delivery',
      tableOrZoneAr: 'توصيل - المعادي شارع 9',
      tableOrZoneEn: 'Delivery - Maadi St 9',
      createdAtMs: now - 10 * 60 * 1000 - 14 * 1000, // 8-15m -> AMBER SLA!
      items: [
        {
          id: 'li-201',
          qty: 3,
          nameAr: 'شاورما فراخ سوري ع الفحم (لارج)',
          nameEn: 'Syrian Chicken Shawarma (L)',
          station: 'shawarma',
          modifiers: [
            { textAr: 'بدون مخلل', textEn: 'No Pickles', severity: 'exclusion' },
            { textAr: 'جبنة شيدر زيادة', textEn: 'Extra Cheddar', severity: 'addon' },
          ],
          checked: false,
        },
        {
          id: 'li-202',
          qty: 2,
          nameAr: 'سوبيا المحروسة بالقشطة',
          nameEn: 'Fresh Cream Sobia',
          station: 'drinks',
          modifiers: [],
          checked: false,
        },
      ],
    },
    {
      id: 'kds-3',
      orderNumber: 'ORD-1089',
      channelLabelAr: 'المتجر المباشر',
      channelLabelEn: 'Direct Web',
      orderType: 'delivery',
      tableOrZoneAr: 'توصيل - دجلة المعادي',
      tableOrZoneEn: 'Delivery - Degla Maadi',
      createdAtMs: now - 4 * 60 * 1000 - 8 * 1000, // < 8m -> EMERALD SLA!
      items: [
        {
          id: 'li-301',
          qty: 2,
          nameAr: 'كفتة حاتي ضاني بلدي (نصف كيلو)',
          nameEn: 'Hati Lamb Kofta (500g)',
          station: 'grill',
          modifiers: [{ textAr: 'طحينة زيادة', textEn: 'Extra Tahini', severity: 'addon' }],
          checked: false,
        },
        {
          id: 'li-302',
          qty: 2,
          nameAr: 'حواوشي المحروسة المخصوص ع الفحم',
          nameEn: 'Charcoal Stuffed Hawawshi',
          station: 'shawarma',
          modifiers: [
            { textAr: 'سبايسي', textEn: 'Spicy', severity: 'spicy' },
            { textAr: 'بدون بصل', textEn: 'No Onion', severity: 'exclusion' },
          ],
          checked: false,
        },
        {
          id: 'li-303',
          qty: 1,
          nameAr: 'طاجن أم علي بالمكسرات والقشطة',
          nameEn: 'Oven-Baked Om Ali',
          station: 'drinks',
          modifiers: [],
          checked: false,
        },
      ],
    },
    {
      id: 'kds-4',
      orderNumber: 'ORD-1092',
      channelLabelAr: 'كاشير تيك أواي',
      channelLabelEn: 'POS Takeaway',
      orderType: 'takeaway',
      tableOrZoneAr: 'استلام شباك الكاشير',
      tableOrZoneEn: 'Counter Pickup',
      createdAtMs: now - 1 * 60 * 1000 - 45 * 1000, // < 8m -> EMERALD SLA!
      items: [
        {
          id: 'li-401',
          qty: 2,
          nameAr: 'شيش طاووق متبل بالزبادي والفحم',
          nameEn: 'Charcoal Shish Tawook',
          station: 'grill',
          modifiers: [{ textAr: 'بدون تومية', textEn: 'No Garlic Sauce', severity: 'exclusion' }],
          checked: false,
        },
      ],
    },
  ];
}

function formatElapsedMmSs(elapsedSec: number): string {
  const safe = Math.max(0, elapsedSec);
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export default function KitchenDisplayPage() {
  const { locale, dir, toggleLocale, t } = useI18n();

  const [activeStation, setActiveStation] = useState<StationKey>('all');
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [tickets, setTickets] = useState<KdsTicket[]>(() => createInitialTickets(Date.now()));
  const [bumpedHistory, setBumpedHistory] = useState<KdsTicket[]>([]);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);
  const [connMode, setConnMode] = useState<'ws_connected' | 'polling_fallback'>('polling_fallback');
  const [lastSyncAt, setLastSyncAt] = useState<string>('');
  const audioCtxRef = useRef<AudioContext | null>(null);

  // Web Audio API Kitchen Bell Chime Synthesizer (zero external audio files needed)
  const playKitchenChime = useCallback(() => {
    if (!soundEnabled || typeof window === 'undefined') return;
    try {
      const AudioContextClass =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioContextClass) return;
      if (!audioCtxRef.current) {
        audioCtxRef.current = new AudioContextClass();
      }
      const ctx = audioCtxRef.current;
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      const start = ctx.currentTime;

      const playTone = (freq: number, offset: number, duration: number) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, start + offset);
        gain.gain.setValueAtTime(0.22, start + offset);
        gain.gain.exponentialRampToValueAtTime(0.001, start + offset + duration);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start + offset);
        osc.stop(start + offset + duration);
      };

      // Classic two-note kitchen ding-dong (E5 -> G5)
      playTone(659.25, 0, 0.28);
      playTone(783.99, 0.16, 0.42);
    } catch {
      // Ignore browser autoplay restrictions until first tap
    }
  }, [soundEnabled]);

  // 1-second live elapsed timer
  useEffect(() => {
    const timer = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // Live WebSocket connection with automatic HTTP Short-Polling fallback (every 5s)
  useEffect(() => {
    let ws: WebSocket | null = null;
    let pollTimer: ReturnType<typeof setInterval> | null = null;

    const startPolling = () => {
      setConnMode('polling_fallback');
      if (pollTimer) return;
      pollTimer = setInterval(() => {
        apiRequest<{ items?: unknown[] }>('/kds/queue', {
          fallbackData: { items: [] },
        })
          .then(() => {
            setLastSyncAt(new Date().toLocaleTimeString('en-GB', { hour12: false }));
          })
          .catch(() => {});
      }, 5000);
    };

    try {
      const wsBase = API_BASE_URL.replace(/^http/, 'ws');
      ws = new WebSocket(`${wsBase}/kds/ws/default`);
      ws.onopen = () => {
        setConnMode('ws_connected');
        setLastSyncAt(new Date().toLocaleTimeString('en-GB', { hour12: false }));
      };
      ws.onmessage = () => {
        setLastSyncAt(new Date().toLocaleTimeString('en-GB', { hour12: false }));
        playKitchenChime();
      };
      ws.onerror = () => {
        startPolling();
      };
      ws.onclose = () => {
        startPolling();
      };
    } catch {
      startPolling();
    }

    setLastSyncAt(new Date().toLocaleTimeString('en-GB', { hour12: false }));

    return () => {
      if (ws) ws.close();
      if (pollTimer) clearInterval(pollTimer);
    };
  }, [playKitchenChime]);

  // Toggle individual line item strike-through check
  const toggleItemChecked = (ticketId: string, itemId: string) => {
    setTickets((prev) =>
      prev.map((tk) =>
        tk.id === ticketId
          ? {
              ...tk,
              items: tk.items.map((it) =>
                it.id === itemId ? { ...it, checked: !it.checked } : it
              ),
            }
          : tk
      )
    );
  };

  // Bump Ticket ("جاهز للتسليم")
  const handleBumpTicket = async (ticket: KdsTicket) => {
    await apiRequest(`/kds/orders/${ticket.id}/bump`, {
      method: 'POST',
      fallbackData: { ok: true },
    });
    setTickets((prev) => prev.filter((tk) => tk.id !== ticket.id));
    setBumpedHistory((prev) => [ticket, ...prev.slice(0, 9)]);
  };

  // Recall last bumped ticket
  const handleRecallLast = () => {
    if (bumpedHistory.length === 0) return;
    const [last, ...rest] = bumpedHistory;
    setBumpedHistory(rest);
    setTickets((prev) => [last, ...prev]);
  };

  // Simulate new incoming order + trigger Web Audio chime
  const handleSimulateIncomingTicket = () => {
    const randomNum = Math.floor(1095 + Math.random() * 900);
    const newTicket: KdsTicket = {
      id: `kds-${Date.now()}`,
      orderNumber: `ORD-${randomNum}`,
      channelLabelAr: 'واتساب AI',
      channelLabelEn: 'WhatsApp AI',
      orderType: 'delivery',
      tableOrZoneAr: 'توصيل - زهراء المعادي',
      tableOrZoneEn: 'Delivery - Zahraa Maadi',
      createdAtMs: Date.now(),
      items: [
        {
          id: `li-${Date.now()}-1`,
          qty: 2,
          nameAr: 'شاورما فراخ سوري ع الفحم (بوكس عربي)',
          nameEn: 'Syrian Chicken Shawarma Arabi Box',
          station: 'shawarma',
          modifiers: [
            { textAr: 'سبايسي', textEn: 'Spicy', severity: 'spicy' },
            { textAr: 'بدون بصل', textEn: 'No Onion', severity: 'exclusion' },
          ],
          checked: false,
        },
        {
          id: `li-${Date.now()}-2`,
          qty: 1,
          nameAr: 'طرب ضاني على الفحم',
          nameEn: 'Charcoal Lamb Tarb',
          station: 'grill',
          modifiers: [{ textAr: 'طحينة بلدي زيادة', textEn: 'Extra Tahini', severity: 'addon' }],
          checked: false,
        },
      ],
    };
    setTickets((prev) => [...prev, newTicket]);
    playKitchenChime();
  };

  // Filter tickets by selected station
  const visibleTickets = useMemo(() => {
    return tickets
      .map((tk) => ({
        ...tk,
        visibleItems:
          activeStation === 'all'
            ? tk.items
            : tk.items.filter((it) => it.station === activeStation),
      }))
      .filter((tk) => tk.visibleItems.length > 0);
  }, [tickets, activeStation]);

  // SLA Summary counts
  const slaStats = useMemo(() => {
    let normal = 0;
    let warning = 0;
    let overdue = 0;
    for (const tk of visibleTickets) {
      const mins = (nowMs - tk.createdAtMs) / 60000;
      if (mins > 15) overdue++;
      else if (mins >= 8) warning++;
      else normal++;
    }
    return { normal, warning, overdue };
  }, [visibleTickets, nowMs]);

  return (
    <div dir={dir} className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      {/* KDS Top Command Bar */}
      <header className="bg-slate-900 border-b border-slate-800 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link
            href="/"
            className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300"
            title={t('الرئيسية', 'Home')}
          >
            <Home className="w-4 h-4" />
          </Link>
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-400">
              <ChefHat className="w-5 h-5" />
            </div>
            <div>
              <h1 className="font-extrabold text-base tracking-tight">
                {t('شاشة المطبخ اللحظية — RestoFlow KDS', 'Real-Time Kitchen Display System (KDS)')}
              </h1>
              <div className="flex items-center gap-2 text-xs text-slate-400 tabular-nums">
                <span className="text-emerald-400">
                  ● {t(`طبيعي (<8د): ${slaStats.normal}`, `Normal (<8m): ${slaStats.normal}`)}
                </span>
                <span>•</span>
                <span className="text-amber-400">
                  ● {t(`تحذير (8-15د): ${slaStats.warning}`, `Warning (8-15m): ${slaStats.warning}`)}
                </span>
                <span>•</span>
                <span className="text-rose-400 font-bold">
                  ● {t(`متأخر (>15د): ${slaStats.overdue}`, `Overdue (>15m): ${slaStats.overdue}`)}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Connection Status Badge, Audio Chime & Actions */}
        <div className="flex flex-wrap items-center gap-2">
          {/* WebSocket + HTTP Polling Connection Status Badge */}
          <div
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border flex items-center gap-1.5 tabular-nums ${
              connMode === 'ws_connected'
                ? 'bg-emerald-950/80 text-emerald-300 border-emerald-700'
                : 'bg-sky-950/80 text-sky-300 border-sky-700'
            }`}
          >
            {connMode === 'ws_connected' ? (
              <Wifi className="w-3.5 h-3.5 text-emerald-400" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5 text-sky-400" />
            )}
            <span>
              {connMode === 'ws_connected'
                ? t('WebSocket حي (Redis Pub/Sub)', 'WebSocket Live (Redis)')
                : t('HTTP Polling نشط (تحديث تلقائي)', 'HTTP Polling Fallback Active')}
            </span>
            {lastSyncAt && <span className="text-slate-400 ms-1">{lastSyncAt}</span>}
          </div>

          <button
            type="button"
            onClick={() => setSoundEnabled((s) => !s)}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold border flex items-center gap-1.5 transition ${
              soundEnabled
                ? 'bg-slate-800 text-amber-300 border-slate-700 hover:bg-slate-700'
                : 'bg-slate-900 text-slate-500 border-slate-800'
            }`}
          >
            {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            <span>{soundEnabled ? t('جرس التنبيه مفعل', 'Chime ON') : t('صامت', 'Muted')}</span>
          </button>

          <button
            type="button"
            onClick={handleSimulateIncomingTicket}
            className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold flex items-center gap-1.5 shadow-sm transition"
          >
            <Plus className="w-4 h-4" />
            <span>{t('محاكاة تذكرة جديدة + جرس', 'Simulate Incoming Ticket + Chime')}</span>
          </button>

          {bumpedHistory.length > 0 && (
            <button
              type="button"
              onClick={handleRecallLast}
              className="px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 text-xs font-bold flex items-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>
                {t(`استرجاع آخر تذكرة (${bumpedHistory.length})`, `Recall (${bumpedHistory.length})`)}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={toggleLocale}
            className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold"
          >
            {locale === 'ar' ? 'EN' : 'عربي'}
          </button>
        </div>
      </header>

      {/* Station Filter Tabs */}
      <nav className="bg-slate-900/60 border-b border-slate-800 px-4 py-2.5 flex items-center gap-2 overflow-x-auto">
        {STATIONS.map((st) => {
          const active = activeStation === st.id;
          const count =
            st.id === 'all'
              ? tickets.length
              : tickets.filter((tk) => tk.items.some((it) => it.station === st.id)).length;
          return (
            <button
              key={st.id}
              type="button"
              onClick={() => setActiveStation(st.id)}
              className={`px-4 py-2 rounded-xl text-xs font-extrabold whitespace-nowrap flex items-center gap-2 transition border ${
                active
                  ? 'bg-amber-500 text-slate-950 border-amber-400 shadow-md'
                  : 'bg-slate-900 text-slate-300 border-slate-800 hover:border-slate-600'
              }`}
            >
              <Flame className="w-3.5 h-3.5" />
              <span>{locale === 'ar' ? st.labelAr : st.labelEn}</span>
              <span
                className={`px-2 py-0.5 rounded-full text-[11px] tabular-nums ${
                  active ? 'bg-slate-950 text-amber-300' : 'bg-slate-800 text-slate-300'
                }`}
              >
                {count}
              </span>
            </button>
          );
        })}
      </nav>

      {/* Active Tickets Grid */}
      <main className="flex-1 p-4">
        {visibleTickets.length === 0 ? (
          <div className="h-80 flex flex-col items-center justify-center text-slate-500">
            <ChefHat className="w-14 h-14 mb-3 opacity-30" />
            <p className="text-lg font-bold">
              {t('لا توجد تذاكر قيد التحضير في هذه المحطة حالياً!', 'All caught up in this station!')}
            </p>
            <p className="text-xs mt-1">
              {t(
                'اضغط "محاكاة تذكرة جديدة + جرس" أعلاه لاختبار وصول طلب فوري للمطبخ.',
                'Click "Simulate Incoming Ticket + Chime" above to test live arrival.'
              )}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 items-start">
            {visibleTickets.map((ticket) => {
              const elapsedSec = Math.floor((nowMs - ticket.createdAtMs) / 1000);
              const elapsedMin = elapsedSec / 60;

              // SLA Color Logic: Emerald < 8m, Amber 8-15m, Red pulsing > 15m
              const slaLevel: 'emerald' | 'amber' | 'red' =
                elapsedMin > 15 ? 'red' : elapsedMin >= 8 ? 'amber' : 'emerald';

              const cardBorderClass =
                slaLevel === 'red'
                  ? 'border-rose-500 ring-2 ring-rose-500/40'
                  : slaLevel === 'amber'
                  ? 'border-amber-500'
                  : 'border-emerald-600';

              const headerClass =
                slaLevel === 'red'
                  ? 'bg-rose-600 text-white animate-pulse'
                  : slaLevel === 'amber'
                  ? 'bg-amber-500 text-slate-950'
                  : 'bg-emerald-600 text-white';

              const OrderIcon =
                ticket.orderType === 'dine_in'
                  ? Utensils
                  : ticket.orderType === 'delivery'
                  ? Truck
                  : ShoppingBag;

              const allChecked = ticket.visibleItems.every((it) => it.checked);

              return (
                <article
                  key={ticket.id}
                  className={`bg-slate-900 rounded-2xl border-2 ${cardBorderClass} overflow-hidden shadow-xl flex flex-col`}
                >
                  {/* Ticket SLA Header */}
                  <div className={`px-4 py-3 ${headerClass} flex items-center justify-between`}>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-extrabold text-lg tracking-tight tabular-nums">
                          #{ticket.orderNumber}
                        </span>
                        <span className="text-[11px] px-2 py-0.5 rounded bg-black/20 font-bold">
                          {locale === 'ar' ? ticket.channelLabelAr : ticket.channelLabelEn}
                        </span>
                      </div>
                      <div className="flex items-center gap-1 text-xs opacity-95 mt-0.5 font-semibold">
                        <OrderIcon className="w-3.5 h-3.5" />
                        <span>{locale === 'ar' ? ticket.tableOrZoneAr : ticket.tableOrZoneEn}</span>
                      </div>
                    </div>

                    <div className="text-end">
                      <div className="flex items-center gap-1 font-mono font-extrabold text-lg tabular-nums">
                        <Clock className="w-4 h-4" />
                        <span>{formatElapsedMmSs(elapsedSec)}</span>
                      </div>
                      <span className="text-[10px] font-extrabold uppercase">
                        {slaLevel === 'red'
                          ? t('تجاوز الـ SLA!', 'SLA OVERDUE!')
                          : slaLevel === 'amber'
                          ? t('قارب على التجاوز', 'SLA WARNING')
                          : t('ضمن الوقت', 'ON TIME')}
                      </span>
                    </div>
                  </div>

                  {/* Ticket Line Items (click to strike-through) */}
                  <div className="p-3.5 space-y-2.5 flex-1">
                    {ticket.visibleItems.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => toggleItemChecked(ticket.id, item.id)}
                        className={`w-full text-start p-3 rounded-xl border transition ${
                          item.checked
                            ? 'bg-slate-950/60 border-slate-800 opacity-55'
                            : 'bg-slate-800/80 border-slate-700 hover:border-slate-500'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-start gap-2.5">
                            <span
                              className={`px-2 py-0.5 rounded-lg font-extrabold text-sm tabular-nums ${
                                item.checked
                                  ? 'bg-emerald-800 text-emerald-200'
                                  : 'bg-amber-400 text-slate-950'
                              }`}
                            >
                              {item.qty}×
                            </span>
                            <span
                              className={`font-bold text-sm leading-snug ${
                                item.checked ? 'line-through text-slate-400' : 'text-white'
                              }`}
                            >
                              {locale === 'ar' ? item.nameAr : item.nameEn}
                            </span>
                          </div>
                          <span
                            className={`w-6 h-6 rounded-full border flex items-center justify-center shrink-0 ${
                              item.checked
                                ? 'bg-emerald-500 border-emerald-400 text-slate-950'
                                : 'border-slate-600 text-transparent'
                            }`}
                          >
                            <Check className="w-4 h-4" />
                          </span>
                        </div>

                        {/* Bold Red/Amber Modifier Highlights */}
                        {item.modifiers.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 mt-2 ps-9">
                            {item.modifiers.map((mod, idx) => (
                              <span
                                key={idx}
                                className={`text-xs px-2 py-0.5 rounded-md font-extrabold flex items-center gap-1 ${
                                  mod.severity === 'exclusion'
                                    ? 'bg-rose-600 text-white'
                                    : mod.severity === 'spicy'
                                    ? 'bg-amber-500 text-slate-950'
                                    : 'bg-amber-950 text-amber-300 border border-amber-700'
                                }`}
                              >
                                {mod.severity === 'exclusion' && (
                                  <AlertTriangle className="w-3 h-3 shrink-0" />
                                )}
                                <span>{locale === 'ar' ? mod.textAr : mod.textEn}</span>
                              </span>
                            ))}
                          </div>
                        )}
                      </button>
                    ))}
                  </div>

                  {/* Bump Ticket Action Footer */}
                  <div className="p-3 pt-0">
                    <button
                      type="button"
                      onClick={() => handleBumpTicket(ticket)}
                      className={`w-full py-3 rounded-xl font-extrabold text-sm flex items-center justify-center gap-2 transition shadow-md ${
                        allChecked
                          ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                          : 'bg-slate-800 hover:bg-emerald-600 text-white border border-slate-700'
                      }`}
                    >
                      <Check className="w-4 h-4" />
                      <span>{t('جاهز للتسليم (Bump Ticket)', 'Bump Ticket — Ready')}</span>
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}
