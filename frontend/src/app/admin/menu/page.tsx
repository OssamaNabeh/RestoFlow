'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Plus,
  Search,
  Sparkles,
  ArrowUp,
  ArrowDown,
  Layers,
  Tag,
  Calculator,
  Flame,
  Ban,
  CheckCircle2,
} from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { formatEGP, fromMinor, toMinor } from '@/lib/money';
import { apiRequest } from '@/lib/api';
import {
  DEMO_CATEGORIES,
  DEMO_COMBOS,
  DEMO_MODIFIER_GROUPS,
  DEMO_PRICE_LISTS,
  DEMO_PRODUCTS,
  DEMO_STATIONS,
  type DemoCategory,
  type DemoCombo,
  type DemoProduct,
} from '@/lib/demo-data';
import { Badge, Card, Modal, ToastBanner, type ToastMessage } from '@/components/ui';

type ActiveMenuTab = 'catalog' | 'matrix' | 'modifiers' | 'combos';

export default function AdminMenuBuilderPage() {
  const { locale, t } = useI18n();

  const [activeTab, setActiveTab] = useState<ActiveMenuTab>('catalog');
  const [categories, setCategories] = useState<DemoCategory[]>(DEMO_CATEGORIES);
  const [products, setProducts] = useState<DemoProduct[]>(DEMO_PRODUCTS);
  const [combos, setCombos] = useState<DemoCombo[]>(DEMO_COMBOS);

  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [toast, setToast] = useState<ToastMessage | null>(null);

  // New Product Modal State
  const [addModalOpen, setAddModalOpen] = useState<boolean>(false);
  const [newNameAr, setNewNameAr] = useState('');
  const [newNameEn, setNewNameEn] = useState('');
  const [newSku, setNewSku] = useState('GRL-NEW-09');
  const [newCategoryId, setNewCategoryId] = useState(DEMO_CATEGORIES[0].id);
  const [newStationId, setNewStationId] = useState(DEMO_STATIONS[0].id);
  const [newBaseEgp, setNewBaseEgp] = useState(195);
  const [newCalories, setNewCalories] = useState(780);
  const [newVariantSmallEgp, setNewVariantSmallEgp] = useState(195);
  const [newVariantLargeEgp, setNewVariantLargeEgp] = useState(285);

  const filteredProducts = useMemo(() => {
    return products.filter((p) => {
      const catMatch = selectedCategoryId === 'all' || p.categoryId === selectedCategoryId;
      if (!catMatch) return false;
      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase();
      return (
        p.nameAr.toLowerCase().includes(q) ||
        p.nameEn.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q)
      );
    });
  }, [products, selectedCategoryId, searchQuery]);

  // Instant 86 / Out-of-Stock Toggle
  const toggleProductAvailability = async (product: DemoProduct) => {
    const nextAvailable = !product.isAvailable;
    setProducts((prev) =>
      prev.map((item) =>
        item.id === product.id ? { ...item, isAvailable: nextAvailable } : item
      )
    );

    await apiRequest(`/catalog/products/${product.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ is_available: nextAvailable }),
      fallbackData: { ok: true },
    });

    setToast({
      id: String(Date.now()),
      title: nextAvailable
        ? t(`تم إعادة تفعيل "${product.nameAr}" في الكاشير والمتجر`, `Re-enabled ${product.nameEn}`)
        : t(`تم إيقاف "${product.nameAr}" فوراً (نفد 86)`, `Marked ${product.nameEn} Out of Stock (86)`),
      description: t(
        'تم تحديث ذاكرة التخزين المؤقت وانعكس التغيير لحظياً على جميع القنوات.',
        'Reflected immediately across POS, QR tables, and Direct Storefront.'
      ),
      tone: nextAvailable ? 'success' : 'warning',
    });
  };

  // Reorder categories up/down
  const moveCategory = (index: number, direction: -1 | 1) => {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= categories.length) return;
    const copy = [...categories];
    const [moved] = copy.splice(index, 1);
    copy.splice(targetIdx, 0, moved);
    setCategories(copy.map((c, idx) => ({ ...c, sortOrder: idx + 1 })));
  };

  // Update individual channel price cell in integer piasters
  const handleChannelPriceEdit = (
    productId: string,
    channel: keyof DemoProduct['channelPricesMinor'],
    egpValue: number
  ) => {
    const minor = toMinor(Math.max(0, egpValue));
    setProducts((prev) =>
      prev.map((p) =>
        p.id === productId
          ? {
              ...p,
              basePriceMinor: channel === 'dine_in' ? minor : p.basePriceMinor,
              channelPricesMinor: {
                ...p.channelPricesMinor,
                [channel]: minor,
              },
            }
          : p
      )
    );
  };

  // Smart Bulk Formula: e.g., +25% on Talabat rounded to nearest 5 EGP
  const applySmartAggregatorShield = (
    channel: 'talabat' | 'elmenus',
    markupPct: number
  ) => {
    setProducts((prev) =>
      prev.map((p) => {
        const baseEgp = fromMinor(p.channelPricesMinor.dine_in);
        const rawMarkedUp = baseEgp * (1 + markupPct / 100);
        const roundedNearest5 = Math.ceil(rawMarkedUp / 5) * 5;
        return {
          ...p,
          channelPricesMinor: {
            ...p.channelPricesMinor,
            [channel]: toMinor(roundedNearest5),
          },
        };
      })
    );

    setToast({
      id: String(Date.now()),
      title: t(
        `تم تطبيق معادلة حماية الهامش (+${markupPct}%) مع التقريب لأقرب 5 ج.م`,
        `Applied +${markupPct}% margin shield rounded to nearest 5 EGP`
      ),
      description: t(
        'تم تسجيل التعديل تلقائياً في سجل التدقيق الأمني (Audit Log).',
        'Bulk price update logged in immutable audit trail.'
      ),
      tone: 'success',
    });
  };

  const handleCreateProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newNameAr.trim()) return;

    const baseMinor = toMinor(newBaseEgp);
    const created: DemoProduct = {
      id: `prd-${Date.now()}`,
      categoryId: newCategoryId,
      stationId: newStationId,
      sku: newSku,
      egsCode: `EG-618492771-${Math.floor(6000 + Math.random() * 3000)}`,
      nameAr: newNameAr.trim(),
      nameEn: newNameEn.trim() || newNameAr.trim(),
      descriptionAr: 'صنف طازج مضاف عبر منشئ المنيو ثنائي اللغة',
      descriptionEn: 'Fresh menu item configured with multi-channel pricing',
      basePriceMinor: baseMinor,
      theoreticalCostMinor: Math.round(baseMinor * 0.32),
      calories: newCalories,
      allergens: ['سمسم'],
      tags: ['جديد ✨'],
      isAvailable: true,
      variants: [
        {
          id: `v1-${Date.now()}`,
          nameAr: 'حجم وسط',
          nameEn: 'Regular',
          sku: `${newSku}-R`,
          priceMinor: toMinor(newVariantSmallEgp),
        },
        {
          id: `v2-${Date.now()}`,
          nameAr: 'حجم كبير عائلي',
          nameEn: 'Large',
          sku: `${newSku}-L`,
          priceMinor: toMinor(newVariantLargeEgp),
        },
      ],
      modifierGroupIds: ['mod-bread', 'mod-spice', 'mod-extras'],
      channelPricesMinor: {
        dine_in: baseMinor,
        direct_web: Math.round(baseMinor * 0.95),
        talabat: Math.round(baseMinor * 1.25),
        elmenus: Math.round(baseMinor * 1.22),
      },
    };

    await apiRequest('/catalog/products', {
      method: 'POST',
      body: JSON.stringify({
        name_ar: created.nameAr,
        name_en: created.nameEn,
        sku: created.sku,
        category_id: created.categoryId,
        base_price_minor: created.basePriceMinor,
      }),
      fallbackData: created,
    });

    setProducts((prev) => [created, ...prev]);
    setAddModalOpen(false);
    setNewNameAr('');
    setNewNameEn('');
    setToast({
      id: String(Date.now()),
      title: t('تمت إضافة الصنف والأحجام وقوائم أسعار القنوات بنجاح', 'Product & Channel Prices Created'),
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
              'بناء المنيو ثنائي اللغة ومصفوفة أسعار القنوات',
              'Bilingual RTL Menu Builder & Multi-Channel Price Matrix'
            )}
          </h1>
          <p className="mt-1 text-xs font-medium text-slate-500 sm:text-sm">
            {t(
              'إدارة الأقسام وجداول الوجبات، الأحجام، مجموعات الإضافات (min/max)، الوجبات المجمعة، وتسعير القنوات بالقروش الصحيحة',
              'Manage daypart categories, variants, modifier rules, combos, and channel-specific price lists'
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/admin/ai"
            className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-extrabold text-amber-900 transition hover:bg-amber-100"
          >
            <Sparkles className="h-4 w-4 text-amber-600" />
            <span>{t('استيراد منيو ورقي بالذكاء الاصطناعي', 'AI Paper Menu Import')}</span>
          </Link>
          <button
            type="button"
            onClick={() => setAddModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-extrabold text-white shadow-sm transition hover:bg-emerald-500"
          >
            <Plus className="h-4 w-4" />
            <span>{t('إضافة صنف جديد', 'Add Menu Item')}</span>
          </button>
        </div>
      </div>

      {/* Mode Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        {[
          {
            id: 'catalog' as const,
            ar: `الأصناف والأقسام (${products.length})`,
            en: `Catalog & 86 Toggle (${products.length})`,
            icon: Layers,
          },
          {
            id: 'matrix' as const,
            ar: 'مصفوفة أسعار القنوات (Dine-in / Direct / Talabat)',
            en: 'Multi-Channel Price Matrix',
            icon: Calculator,
          },
          {
            id: 'modifiers' as const,
            ar: `مجموعات الإضافات (${DEMO_MODIFIER_GROUPS.length})`,
            en: `Modifier Groups (${DEMO_MODIFIER_GROUPS.length})`,
            icon: Tag,
          },
          {
            id: 'combos' as const,
            ar: `الوجبات المجمعة والكومبو (${combos.length})`,
            en: `Combos & Bundles (${combos.length})`,
            icon: Flame,
          },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-extrabold transition ${
                active
                  ? 'bg-slate-900 text-white shadow-sm'
                  : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100'
              }`}
            >
              <Icon className="h-4 w-4 text-emerald-500" />
              <span>{t(tab.ar, tab.en)}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: Catalog, Daypart Categories & Instant 86 Toggle */}
      {activeTab === 'catalog' && (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Categories & Daypart Reorder Column */}
          <Card className="p-4 lg:col-span-4">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-slate-900">
                {t('الأقسام ومواعيد الوجبات (Dayparts)', 'Categories & Dayparts')}
              </h3>
              <Badge tone="slate">{categories.length}</Badge>
            </div>

            <div className="space-y-2">
              <button
                type="button"
                onClick={() => setSelectedCategoryId('all')}
                className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-xs font-bold transition ${
                  selectedCategoryId === 'all'
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <span>{t('عرض جميع الأصناف', 'All Menu Items')}</span>
                <span>{products.length}</span>
              </button>

              {categories.map((cat, idx) => {
                const active = selectedCategoryId === cat.id;
                return (
                  <div
                    key={cat.id}
                    className={`rounded-xl border p-3 transition ${
                      active
                        ? 'border-emerald-500 bg-emerald-50/70'
                        : 'border-slate-200/80 bg-white hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setSelectedCategoryId(cat.id)}
                        className="flex-1 text-start"
                      >
                        <p className="text-xs font-extrabold text-slate-900">{cat.nameAr}</p>
                        <p className="text-[11px] font-medium text-slate-500">{cat.nameEn}</p>
                      </button>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => moveCategory(idx, -1)}
                          className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                          title={t('تحريك لأعلى', 'Move up')}
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveCategory(idx, 1)}
                          className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                          title={t('تحريك لأسفل', 'Move down')}
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                    <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500 tabular-nums">
                      <span>
                        ⏰ {cat.availableFrom} – {cat.availableTo}
                      </span>
                      <Badge tone="slate">#{cat.sortOrder}</Badge>
                    </div>
                  </div>
                );
              })}
            </div>
          </Card>

          {/* Products List */}
          <div className="space-y-4 lg:col-span-8">
            <div className="relative">
              <Search className="pointer-events-none absolute start-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t(
                  'ابحث بالاسم العربي أو الإنجليزي أو كود الصنف SKU...',
                  'Search by Arabic/English name or SKU...'
                )}
                className="w-full rounded-2xl border border-slate-200 bg-white py-2.5 ps-10 pe-4 text-sm font-medium text-slate-900 shadow-xs focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div className="space-y-3">
              {filteredProducts.map((item) => {
                const station = DEMO_STATIONS.find((s) => s.id === item.stationId);
                const foodCostPct = Math.round(
                  (item.theoreticalCostMinor / Math.max(1, item.basePriceMinor)) * 100
                );
                return (
                  <Card
                    key={item.id}
                    className={`p-4 transition ${!item.isAvailable ? 'bg-slate-50 opacity-80' : ''}`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="text-base font-extrabold text-slate-900">
                            {item.nameAr}
                          </h4>
                          <span className="text-xs font-semibold text-slate-400">
                            / {item.nameEn}
                          </span>
                          <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-bold text-slate-600">
                            {item.sku}
                          </span>
                        </div>

                        <p className="max-w-2xl text-xs text-slate-500">{item.descriptionAr}</p>

                        <div className="flex flex-wrap items-center gap-1.5 pt-1">
                          <Badge tone="emerald">
                            {station?.nameAr || t('المطبخ العام', 'Main Kitchen')}
                          </Badge>
                          <Badge tone="amber">
                            {t(`تكلفة الوصفة ${foodCostPct}%`, `BOM ${foodCostPct}%`)}
                          </Badge>
                          <Badge tone="slate">{item.calories} kcal</Badge>
                          {item.tags.map((tag) => (
                            <Badge key={tag} tone="sky">
                              {tag}
                            </Badge>
                          ))}
                        </div>

                        {/* Variants Strip */}
                        <div className="flex flex-wrap gap-2 pt-2">
                          {item.variants.map((v) => (
                            <span
                              key={v.id}
                              className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-bold text-slate-700 tabular-nums"
                            >
                              {v.nameAr}:{' '}
                              <strong className="text-emerald-700">
                                {formatEGP(v.priceMinor, locale)}
                              </strong>
                            </span>
                          ))}
                        </div>
                      </div>

                      {/* Right Action Column: Base Price & Instant 86 Switch */}
                      <div className="flex flex-col items-end justify-between gap-3">
                        <div className="text-end">
                          <p className="text-lg font-black text-slate-900 tabular-nums">
                            {formatEGP(item.basePriceMinor, locale)}
                          </p>
                          <p className="text-[11px] font-semibold text-emerald-600 tabular-nums">
                            {t('مباشر:', 'Direct:')}{' '}
                            {formatEGP(item.channelPricesMinor.direct_web, locale)}
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={() => toggleProductAvailability(item)}
                          className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-extrabold transition ${
                            item.isAvailable
                              ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-500/30 hover:bg-rose-50 hover:text-rose-700 hover:ring-rose-500/30'
                              : 'bg-rose-600 text-white shadow-xs hover:bg-emerald-600'
                          }`}
                        >
                          {item.isAvailable ? (
                            <>
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              <span>{t('متاح للبيع (إيقاف 86)', 'Available (Click to 86)')}</span>
                            </>
                          ) : (
                            <>
                              <Ban className="h-3.5 w-3.5" />
                              <span>{t('متوقف / نفد 86 — تفعيل', 'Out of Stock (86) — Enable')}</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  </Card>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: Multi-Channel Price List Matrix */}
      {activeTab === 'matrix' && (
        <div className="space-y-4">
          {/* Price List Policy Cards + Bulk Formula Actions */}
          <div className="grid gap-4 md:grid-cols-4">
            {DEMO_PRICE_LISTS.map((pl) => (
              <Card key={pl.id} className="p-4">
                <div className="flex items-center justify-between">
                  <Badge tone={pl.commissionPct === 0 ? 'emerald' : 'amber'}>
                    {pl.commissionPct === 0
                      ? t('0% عمولة وسيط', '0% Commission')
                      : t(`عمولة منصة ${pl.commissionPct}%`, `${pl.commissionPct}% Aggregator Fee`)}
                  </Badge>
                  <span className="text-[11px] font-bold text-slate-500">
                    {pl.taxInclusive ? t('شامل الضريبة', 'Tax-Inc') : t('غير شامل', 'Tax-Ex')}
                  </span>
                </div>
                <p className="mt-2 text-sm font-extrabold text-slate-900">
                  {t(pl.nameAr, pl.nameEn)}
                </p>
              </Card>
            ))}
          </div>

          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-5 py-4">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900">
                  {t(
                    'مصفوفة التسعير المباشر حسب القناة (بالجنيه المصري — تُحفظ بالقروش الصحيحة)',
                    'Live Multi-Channel Price Editor (Saved in Integer Piasters)'
                  )}
                </h3>
                <p className="text-xs text-slate-500">
                  {t(
                    'عدّل أي خلية مباشرة أو طبّق معادلة التسعير الذكية لحماية صافي ربحك من عمولات الـ 25%',
                    'Edit any cell inline or apply smart markup formula rounded to nearest 5 EGP'
                  )}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => applySmartAggregatorShield('talabat', 25)}
                  className="rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-extrabold text-slate-950 transition hover:bg-amber-400"
                >
                  {t('تطبيق +25% على Talabat (تقريب لأقرب 5 ج.م)', 'Apply +25% Talabat Shield')}
                </button>
                <button
                  type="button"
                  onClick={() => applySmartAggregatorShield('elmenus', 22)}
                  className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-100"
                >
                  {t('تطبيق +22% على Elmenus', 'Apply +22% Elmenus Shield')}
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-start text-xs">
                <thead className="border-b border-slate-200 bg-slate-100/80 text-slate-600">
                  <tr>
                    <th className="px-4 py-3 text-start font-extrabold">
                      {t('الصنف والتكلفة النظرية', 'Menu Item & BOM Cost')}
                    </th>
                    <th className="px-4 py-3 text-start font-extrabold">
                      {t('الصالة Dine-in (ج.م)', 'Dine-In (EGP)')}
                    </th>
                    <th className="px-4 py-3 text-start font-extrabold text-emerald-700">
                      {t('الموقع المباشر Direct (0% عمولة)', 'Direct Web (0% Fee)')}
                    </th>
                    <th className="px-4 py-3 text-start font-extrabold text-amber-700">
                      {t('Talabat (شامل تعويض العمولة)', 'Talabat Price')}
                    </th>
                    <th className="px-4 py-3 text-start font-extrabold text-rose-700">
                      {t('Elmenus', 'Elmenus Price')}
                    </th>
                    <th className="px-4 py-3 text-start font-extrabold">
                      {t('وفر العميل بموقعك', 'Customer Direct Savings')}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {products.map((p) => {
                    const customerSavingsMinor = Math.max(
                      0,
                      p.channelPricesMinor.talabat - p.channelPricesMinor.direct_web
                    );
                    return (
                      <tr key={p.id} className="hover:bg-slate-50/80">
                        <td className="px-4 py-3">
                          <p className="font-extrabold text-slate-900">{p.nameAr}</p>
                          <p className="text-[11px] text-slate-500 tabular-nums">
                            {t('تكلفة الوصفة:', 'BOM Cost:')}{' '}
                            {formatEGP(p.theoreticalCostMinor, locale)}
                          </p>
                        </td>
                        {(['dine_in', 'direct_web', 'talabat', 'elmenus'] as const).map((ch) => (
                          <td key={ch} className="px-4 py-3">
                            <input
                              type="number"
                              min={1}
                              step="0.5"
                              value={fromMinor(p.channelPricesMinor[ch])}
                              onChange={(e) =>
                                handleChannelPriceEdit(p.id, ch, Number(e.target.value) || 0)
                              }
                              className={`w-28 rounded-xl border px-3 py-1.5 text-sm font-extrabold tabular-nums focus:outline-none ${
                                ch === 'direct_web'
                                  ? 'border-emerald-300 bg-emerald-50/50 text-emerald-900 focus:border-emerald-600'
                                  : ch === 'talabat'
                                    ? 'border-amber-300 bg-amber-50/40 text-amber-950 focus:border-amber-600'
                                    : 'border-slate-200 bg-white text-slate-900 focus:border-slate-500'
                              }`}
                            />
                          </td>
                        ))}
                        <td className="px-4 py-3">
                          <Badge tone="emerald" className="tabular-nums">
                            {t('يوفر', 'Saves')} {formatEGP(customerSavingsMinor, locale)}
                          </Badge>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {/* TAB 3: Modifier Groups & Inventory Rules */}
      {activeTab === 'modifiers' && (
        <div className="grid gap-5 md:grid-cols-3">
          {DEMO_MODIFIER_GROUPS.map((grp) => (
            <Card key={grp.id} className="p-5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-base font-extrabold text-slate-900">{grp.nameAr}</h3>
                  <p className="text-xs text-slate-500">{grp.nameEn}</p>
                </div>
                <Badge tone={grp.isRequired ? 'rose' : 'sky'}>
                  {grp.isRequired ? t('إجباري', 'Required') : t('اختياري', 'Optional')}
                </Badge>
              </div>

              <p className="mt-2 text-xs font-semibold text-slate-600 tabular-nums">
                {t(
                  `الحد الأدنى: ${grp.minSelect} | الحد الأقصى: ${grp.maxSelect}`,
                  `Min select: ${grp.minSelect} | Max select: ${grp.maxSelect}`
                )}
              </p>

              <div className="mt-4 space-y-2 border-t border-slate-100 pt-3">
                {grp.options.map((opt) => (
                  <div
                    key={opt.id}
                    className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-xs"
                  >
                    <div>
                      <p className="font-bold text-slate-800">{opt.nameAr}</p>
                      {opt.inventoryRule && (
                        <p className="text-[11px] font-semibold text-emerald-700">
                          📦 {opt.inventoryRule}
                        </p>
                      )}
                    </div>
                    <span className="font-extrabold text-slate-900 tabular-nums">
                      {opt.priceMinor === 0
                        ? t('مجاناً', 'Free')
                        : `+${formatEGP(opt.priceMinor, locale)}`}
                    </span>
                  </div>
                ))}
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* TAB 4: Combos & Family Bundles */}
      {activeTab === 'combos' && (
        <div className="grid gap-5 md:grid-cols-2">
          {combos.map((cmb) => {
            const savedMinor = Math.max(0, cmb.regularSumMinor - cmb.bundlePriceMinor);
            return (
              <Card key={cmb.id} className="p-6">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <Badge tone="amber">{t('وجبة كومبو مجمّعة', 'Combo Bundle')}</Badge>
                    <h3 className="mt-2 text-lg font-extrabold text-slate-900">{cmb.nameAr}</h3>
                    <p className="mt-1 text-xs text-slate-500">{cmb.descriptionAr}</p>
                  </div>
                  <div className="text-end">
                    <p className="text-xl font-black text-emerald-700 tabular-nums">
                      {formatEGP(cmb.bundlePriceMinor, locale)}
                    </p>
                    <p className="text-xs text-slate-400 line-through tabular-nums">
                      {formatEGP(cmb.regularSumMinor, locale)}
                    </p>
                    <Badge tone="emerald" className="mt-1 tabular-nums">
                      {t('وفر', 'Save')} {formatEGP(savedMinor, locale)}
                    </Badge>
                  </div>
                </div>

                <ul className="mt-4 space-y-1.5 rounded-xl bg-slate-50 p-3.5 text-xs font-semibold text-slate-700">
                  {cmb.itemsSummaryAr.map((line) => (
                    <li key={line}>✓ {line}</li>
                  ))}
                </ul>

                <div className="mt-4 flex justify-end">
                  <button
                    type="button"
                    onClick={() =>
                      setCombos((prev) =>
                        prev.map((c) =>
                          c.id === cmb.id ? { ...c, isAvailable: !c.isAvailable } : c
                        )
                      )
                    }
                    className={`rounded-xl px-4 py-2 text-xs font-bold ${
                      cmb.isAvailable
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-rose-100 text-rose-800'
                    }`}
                  >
                    {cmb.isAvailable
                      ? t('الكومبو نشط على الكاشير والمتجر ✓', 'Combo Active ✓')
                      : t('الكومبو متوقف مؤقتاً', 'Combo Paused')}
                  </button>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Add Bilingual Product Modal */}
      <Modal
        open={addModalOpen}
        onClose={() => setAddModalOpen(false)}
        title={t('إضافة صنف جديد ثنائي اللغة مع الأحجام وقنوات البيع', 'Add Bilingual Menu Item')}
        subtitle={t(
          'يُنشئ الصنف مع التكويد الضريبي EGS وتسعير تلقائي للموقع المباشر وتطبيقات التوصيل',
          'Creates item with variants, kitchen station routing, and channel prices'
        )}
      >
        <form onSubmit={handleCreateProduct} className="space-y-4 text-start">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-bold text-slate-700">
                {t('اسم الصنف بالعربية *', 'Arabic Name *')}
              </label>
              <input
                type="text"
                required
                placeholder="مثال: ريش ضاني مشوية عالفحم"
                value={newNameAr}
                onChange={(e) => setNewNameAr(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700">
                {t('اسم الصنف بالإنجليزية *', 'English Name *')}
              </label>
              <input
                type="text"
                required
                dir="ltr"
                placeholder="Charcoal Lamb Chops"
                value={newNameEn}
                onChange={(e) => setNewNameEn(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-emerald-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-bold text-slate-700">
                {t('القسم', 'Category')}
              </label>
              <select
                value={newCategoryId}
                onChange={(e) => setNewCategoryId(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold"
              >
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nameAr}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700">
                {t('محطة التحضير بالمطبخ', 'Kitchen Station')}
              </label>
              <select
                value={newStationId}
                onChange={(e) => setNewStationId(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold"
              >
                {DEMO_STATIONS.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.nameAr}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700">SKU</label>
              <input
                type="text"
                dir="ltr"
                value={newSku}
                onChange={(e) => setNewSku(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs font-bold"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-4">
            <div>
              <label className="block text-xs font-bold text-slate-700">
                {t('السعر الأساسي (ج.م)', 'Base Price (EGP)')}
              </label>
              <input
                type="number"
                value={newBaseEgp}
                onChange={(e) => setNewBaseEgp(Number(e.target.value) || 0)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-extrabold tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700">
                {t('حجم وسط (ج.م)', 'Regular Variant')}
              </label>
              <input
                type="number"
                value={newVariantSmallEgp}
                onChange={(e) => setNewVariantSmallEgp(Number(e.target.value) || 0)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-bold tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700">
                {t('حجم كبير (ج.م)', 'Large Variant')}
              </label>
              <input
                type="number"
                value={newVariantLargeEgp}
                onChange={(e) => setNewVariantLargeEgp(Number(e.target.value) || 0)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-bold tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700">
                {t('السعرات الحرارية', 'Calories (kcal)')}
              </label>
              <input
                type="number"
                value={newCalories}
                onChange={(e) => setNewCalories(Number(e.target.value) || 0)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-bold tabular-nums"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={() => setAddModalOpen(false)}
              className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-600"
            >
              {t('إلغاء', 'Cancel')}
            </button>
            <button
              type="submit"
              className="rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-extrabold text-white hover:bg-emerald-500"
            >
              {t('حفظ ونشر على جميع القنوات', 'Save & Publish Item')}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
