'use client';

import React, { useState, useMemo, useEffect } from 'react';
import {
  Truck,
  ShoppingCart,
  ArrowRightLeft,
  Sparkles,
  CheckCircle2,
  Building2,
  FileText,
  Plus,
  TrendingUp,
  PackageCheck,
  Clock,
  X,
} from 'lucide-react';
import { formatEGP, toMinor } from '@/lib/money';
import { useI18n } from '@/lib/i18n';
import { apiRequest } from '@/lib/api';

type SuppliersTab = 'purchase_orders' | 'suppliers_dir' | 'transfers';
type POStatus = 'draft_suggested' | 'ordered' | 'received';
type TransferStatus = 'draft' | 'in_transit' | 'received';

interface SupplierPricePoint {
  date: string;
  itemNameAr: string;
  itemNameEn: string;
  unitAr: string;
  priceMinor: number;
}

interface SupplierRecord {
  id: string;
  code: string;
  nameAr: string;
  nameEn: string;
  categoryAr: string;
  categoryEn: string;
  phone: string;
  taxRegNumber: string;
  paymentTermsAr: string;
  paymentTermsEn: string;
  onTimeRatePct: number;
  priceHistory: SupplierPricePoint[];
}

interface POLineItem {
  id: string;
  itemId: string;
  itemNameAr: string;
  itemNameEn: string;
  stockUnitAr: string;
  stockUnitEn: string;
  currentStockQty: number;
  reorderLevelQty: number;
  orderedQty: number;
  oldAvgCostMinor: number;
  invoiceUnitCostMinor: number;
}

interface PurchaseOrder {
  id: string;
  poNumber: string;
  createdAt: string;
  branchAr: string;
  branchEn: string;
  supplierId: string;
  supplierNameAr: string;
  supplierNameEn: string;
  status: POStatus;
  autoSuggested: boolean;
  lines: POLineItem[];
}

interface StockTransfer {
  id: string;
  transferNumber: string;
  createdAt: string;
  fromBranchAr: string;
  fromBranchEn: string;
  toBranchAr: string;
  toBranchEn: string;
  itemNameAr: string;
  itemNameEn: string;
  qty: number;
  unitAr: string;
  unitEn: string;
  unitCostMinor: number;
  status: TransferStatus;
}

const INITIAL_SUPPLIERS: SupplierRecord[] = [
  {
    id: 'sup-wadi',
    code: 'SUP-EG-01',
    nameAr: 'مزارع الوادي للحوم البلدية الطازجة',
    nameEn: 'Al-Wadi Fresh Local Meats',
    categoryAr: 'لحوم ومصنعاتها',
    categoryEn: 'Fresh Meats',
    phone: '01004829100',
    taxRegNumber: '418-920-114',
    paymentTermsAr: 'آجل 14 يوماً',
    paymentTermsEn: 'Net 14 Days',
    onTimeRatePct: 97,
    priceHistory: [
      { date: '2026-09', itemNameAr: 'لحم بقري بلدي مفروم', itemNameEn: 'Ground Beef', unitAr: 'كجم', priceMinor: 36000 },
      { date: '2026-10', itemNameAr: 'لحم بقري بلدي مفروم', itemNameEn: 'Ground Beef', unitAr: 'كجم', priceMinor: 38000 },
      { date: '2026-11', itemNameAr: 'لحم بقري بلدي مفروم', itemNameEn: 'Ground Beef', unitAr: 'كجم', priceMinor: 39500 },
    ],
  },
  {
    id: 'sup-delta',
    code: 'SUP-EG-02',
    nameAr: 'شركة الدلتا للدواجن المبردة',
    nameEn: 'Delta Chilled Poultry Co.',
    categoryAr: 'دواجن طازجة',
    categoryEn: 'Chilled Poultry',
    phone: '01228910334',
    taxRegNumber: '529-110-873',
    paymentTermsAr: 'آجل 7 أيام',
    paymentTermsEn: 'Net 7 Days',
    onTimeRatePct: 94,
    priceHistory: [
      { date: '2026-09', itemNameAr: 'صدور دجاج فيليه', itemNameEn: 'Chicken Fillet', unitAr: 'كجم', priceMinor: 18200 },
      { date: '2026-10', itemNameAr: 'صدور دجاج فيليه', itemNameEn: 'Chicken Fillet', unitAr: 'كجم', priceMinor: 19000 },
      { date: '2026-11', itemNameAr: 'صدور دجاج فيليه', itemNameEn: 'Chicken Fillet', unitAr: 'كجم', priceMinor: 19500 },
    ],
  },
  {
    id: 'sup-ahram',
    code: 'SUP-EG-03',
    nameAr: 'مطاحن الأهرام والزيوت الغذائية',
    nameEn: 'Al-Ahram Mills & Edible Oils',
    categoryAr: 'دقيق وزيوت وجاف',
    categoryEn: 'Flour, Oils & Dry Goods',
    phone: '01115509821',
    taxRegNumber: '309-441-662',
    paymentTermsAr: 'آجل 30 يوماً',
    paymentTermsEn: 'Net 30 Days',
    onTimeRatePct: 99,
    priceHistory: [
      { date: '2026-09', itemNameAr: 'زيت عباد شمس نقي', itemNameEn: 'Sunflower Oil', unitAr: 'لتر', priceMinor: 8600 },
      { date: '2026-10', itemNameAr: 'زيت عباد شمس نقي', itemNameEn: 'Sunflower Oil', unitAr: 'لتر', priceMinor: 8900 },
      { date: '2026-11', itemNameAr: 'زيت عباد شمس نقي', itemNameEn: 'Sunflower Oil', unitAr: 'لتر', priceMinor: 9200 },
    ],
  },
  {
    id: 'sup-nile-dairy',
    code: 'SUP-EG-04',
    nameAr: 'شركة النيل للأجبان المستوردة',
    nameEn: 'Nile Imported Dairy & Cheese',
    categoryAr: 'ألبان وأجبان',
    categoryEn: 'Dairy & Cheese',
    phone: '01092231108',
    taxRegNumber: '612-805-990',
    paymentTermsAr: 'نقدي عند الاستلام',
    paymentTermsEn: 'COD on Delivery',
    onTimeRatePct: 92,
    priceHistory: [
      { date: '2026-09', itemNameAr: 'جبنة شيدر قالب 84 شريحة', itemNameEn: 'Cheddar 84-Slice', unitAr: 'قالب', priceMinor: 61000 },
      { date: '2026-10', itemNameAr: 'جبنة شيدر قالب 84 شريحة', itemNameEn: 'Cheddar 84-Slice', unitAr: 'قالب', priceMinor: 64500 },
      { date: '2026-11', itemNameAr: 'جبنة شيدر قالب 84 شريحة', itemNameEn: 'Cheddar 84-Slice', unitAr: 'قالب', priceMinor: 67200 },
    ],
  },
];

const INITIAL_POS: PurchaseOrder[] = [
  {
    id: 'po-101',
    poNumber: 'PO-2026-408',
    createdAt: '2026-11-27 09:15',
    branchAr: 'فرع المعادي',
    branchEn: 'Maadi Branch',
    supplierId: 'sup-wadi',
    supplierNameAr: 'مزارع الوادي للحوم البلدية الطازجة',
    supplierNameEn: 'Al-Wadi Fresh Local Meats',
    status: 'ordered',
    autoSuggested: false,
    lines: [
      {
        id: 'pol-1',
        itemId: 'inv-beef',
        itemNameAr: 'لحم بقري بلدي مفروم (برجر وكفتة)',
        itemNameEn: 'Fresh Local Ground Beef',
        stockUnitAr: 'كجم',
        stockUnitEn: 'kg',
        currentStockQty: 14.5,
        reorderLevelQty: 20,
        orderedQty: 25,
        oldAvgCostMinor: 39500,
        invoiceUnitCostMinor: 41000, // New invoice price 410 EGP/kg -> updates Weighted Avg Cost!
      },
    ],
  },
  {
    id: 'po-102',
    poNumber: 'PO-2026-405',
    createdAt: '2026-11-26 14:20',
    branchAr: 'فرع مدينة نصر',
    branchEn: 'Nasr City Branch',
    supplierId: 'sup-ahram',
    supplierNameAr: 'مطاحن الأهرام والزيوت الغذائية',
    supplierNameEn: 'Al-Ahram Mills & Edible Oils',
    status: 'received',
    autoSuggested: true,
    lines: [
      {
        id: 'pol-2',
        itemId: 'inv-flour',
        itemNameAr: 'دقيق فاخر استخراج 72%',
        itemNameEn: 'Premium Wheat Flour 72%',
        stockUnitAr: 'كجم',
        stockUnitEn: 'kg',
        currentStockQty: 12.5,
        reorderLevelQty: 40,
        orderedQty: 50,
        oldAvgCostMinor: 4400,
        invoiceUnitCostMinor: 4500,
      },
    ],
  },
];

const INITIAL_TRANSFERS: StockTransfer[] = [
  {
    id: 'trf-1',
    transferNumber: 'TRF-2026-071',
    createdAt: 'اليوم 10:05 ص',
    fromBranchAr: 'المطبخ المركزي - التجمع',
    fromBranchEn: 'Central Kitchen (Tagamoa)',
    toBranchAr: 'فرع المعادي',
    toBranchEn: 'Maadi Branch',
    itemNameAr: 'شاورما دجاج متبلة جاهزة للسيخ (نصف مصنّع)',
    itemNameEn: 'Marinated Chicken Shawarma Cone',
    qty: 30,
    unitAr: 'كجم',
    unitEn: 'kg',
    unitCostMinor: 22400,
    status: 'in_transit',
  },
  {
    id: 'trf-2',
    transferNumber: 'TRF-2026-070',
    createdAt: 'اليوم 08:45 ص',
    fromBranchAr: 'المطبخ المركزي - التجمع',
    fromBranchEn: 'Central Kitchen (Tagamoa)',
    toBranchAr: 'فرع مدينة نصر',
    toBranchEn: 'Nasr City Branch',
    itemNameAr: 'صوص الثومية السري الجاهز',
    itemNameEn: 'Signature Garlic Toumeya',
    qty: 15,
    unitAr: 'لتر',
    unitEn: 'L',
    unitCostMinor: 7800,
    status: 'received',
  },
];

export default function AdminSuppliersPage() {
  const { locale, t } = useI18n();
  const [activeTab, setActiveTab] = useState<SuppliersTab>('purchase_orders');
  const [suppliers] = useState<SupplierRecord[]>(INITIAL_SUPPLIERS);
  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrder[]>(INITIAL_POS);
  const [transfers, setTransfers] = useState<StockTransfer[]>(INITIAL_TRANSFERS);
  const [banner, setBanner] = useState<string | null>(null);

  // Goods Receipt Modal (GRN + Weighted Moving Average Cost)
  const [receivingPO, setReceivingPO] = useState<PurchaseOrder | null>(null);
  const [grnInvoicePriceEGP, setGrnInvoicePriceEGP] = useState<string>('410');
  const [grnReceivedQty, setGrnReceivedQty] = useState<string>('25');

  // New Inter-Branch Transfer Form
  const [fromBranch, setFromBranch] = useState('المطبخ المركزي - التجمع');
  const [toBranch, setToBranch] = useState('فرع المعادي');
  const [transferItem, setTransferItem] = useState('صوص الثومية السري الجاهز');
  const [transferQty, setTransferQty] = useState<string>('20');

  useEffect(() => {
    apiRequest('/inventory/suppliers', { fallbackData: null }).catch(() => {});
  }, []);

  const handleAutoSuggestPOs = async () => {
    await apiRequest('/inventory/purchase-orders/auto-suggest', {
      method: 'POST',
      fallbackData: { ok: true },
    });

    const alreadySuggested = purchaseOrders.some((p) => p.poNumber === 'PO-AUTO-411');
    if (alreadySuggested) {
      setBanner(
        t(
          'تم بالفعل توليد مسودات أوامر الشراء المقترحة لجميع الأصناف تحت حد الطلب!',
          'Auto-suggested POs are already generated for all items below reorder point!'
        )
      );
      return;
    }

    const suggestedPOs: PurchaseOrder[] = [
      {
        id: `po-auto-${Date.now()}-1`,
        poNumber: 'PO-AUTO-411',
        createdAt: 'الآن (مقترح ذكي)',
        branchAr: 'فرع المعادي',
        branchEn: 'Maadi Branch',
        supplierId: 'sup-ahram',
        supplierNameAr: 'مطاحن الأهرام والزيوت الغذائية',
        supplierNameEn: 'Al-Ahram Mills & Edible Oils',
        status: 'draft_suggested',
        autoSuggested: true,
        lines: [
          {
            id: 'pol-auto-oil',
            itemId: 'inv-oil',
            itemNameAr: 'زيت قلي عباد شمس نقي (صفيحة 18 لتر)',
            itemNameEn: 'Pure Sunflower Frying Oil',
            stockUnitAr: 'لتر',
            stockUnitEn: 'L',
            currentStockQty: 12,
            reorderLevelQty: 18,
            orderedQty: 36,
            oldAvgCostMinor: 9200,
            invoiceUnitCostMinor: 9200,
          },
        ],
      },
      {
        id: `po-auto-${Date.now()}-2`,
        poNumber: 'PO-AUTO-412',
        createdAt: 'الآن (مقترح ذكي)',
        branchAr: 'فرع مدينة نصر',
        branchEn: 'Nasr City Branch',
        supplierId: 'sup-delta',
        supplierNameAr: 'شركة الدلتا للدواجن المبردة',
        supplierNameEn: 'Delta Chilled Poultry Co.',
        status: 'draft_suggested',
        autoSuggested: true,
        lines: [
          {
            id: 'pol-auto-chk',
            itemId: 'inv-chicken',
            itemNameAr: 'صدور دجاج فيليه طازجة',
            itemNameEn: 'Fresh Chicken Breast Fillet',
            stockUnitAr: 'كجم',
            stockUnitEn: 'kg',
            currentStockQty: 16.2,
            reorderLevelQty: 25,
            orderedQty: 30,
            oldAvgCostMinor: 19500,
            invoiceUnitCostMinor: 19500,
          },
        ],
      },
    ];

    setPurchaseOrders((prev) => [...suggestedPOs, ...prev]);
    setActiveTab('purchase_orders');
    setBanner(
      t(
        'تم فحص أرصدة الفروع وتوليد أمري شراء مقترحين (PO-AUTO-411 و PO-AUTO-412) للأصناف الواقعة تحت حد إعادة الطلب!',
        'Scanned branch stocks and generated 2 Auto-Suggested POs for items below reorder level!'
      )
    );
  };

  const openGoodsReceiptModal = (po: PurchaseOrder) => {
    const firstLine = po.lines[0];
    setReceivingPO(po);
    setGrnReceivedQty(String(firstLine.orderedQty));
    setGrnInvoicePriceEGP(String(firstLine.invoiceUnitCostMinor / 100));
  };

  // Live Weighted Moving Average Cost Preview inside GRN Modal
  const grnWeightedMath = useMemo(() => {
    if (!receivingPO) return null;
    const line = receivingPO.lines[0];
    const recQty = Math.max(0.01, parseFloat(grnReceivedQty) || 0);
    const invCostMinor = toMinor(parseFloat(grnInvoicePriceEGP) || 0);
    const oldValueMinor = line.currentStockQty * line.oldAvgCostMinor;
    const newReceiptValueMinor = recQty * invCostMinor;
    const newTotalQty = line.currentStockQty + recQty;
    const newWeightedAvgCostMinor = Math.round((oldValueMinor + newReceiptValueMinor) / newTotalQty);

    return {
      recQty,
      invCostMinor,
      newTotalQty,
      newWeightedAvgCostMinor,
      totalInvoiceMinor: Math.round(newReceiptValueMinor),
    };
  }, [receivingPO, grnReceivedQty, grnInvoicePriceEGP]);

  const handleConfirmGoodsReceipt = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!receivingPO || !grnWeightedMath) return;

    await apiRequest(`/inventory/purchase-orders/${receivingPO.id}/receive`, {
      method: 'POST',
      body: JSON.stringify({
        received_qty: grnWeightedMath.recQty,
        invoice_unit_cost_minor: grnWeightedMath.invCostMinor,
      }),
      fallbackData: { ok: true },
    });

    setPurchaseOrders((prev) =>
      prev.map((po) =>
        po.id !== receivingPO.id
          ? po
          : {
              ...po,
              status: 'received',
              lines: po.lines.map((l, idx) =>
                idx === 0
                  ? {
                      ...l,
                      orderedQty: grnWeightedMath.recQty,
                      invoiceUnitCostMinor: grnWeightedMath.invCostMinor,
                      oldAvgCostMinor: grnWeightedMath.newWeightedAvgCostMinor,
                    }
                  : l
              ),
            }
      )
    );

    setBanner(
      t(
        `تم اعتماد إذن استلام البضاعة (${receivingPO.poNumber}) وتحديث المتوسط المرجح للتكلفة إلى ${formatEGP(grnWeightedMath.newWeightedAvgCostMinor, locale)} وإدراج القيد بدفتر المخزون!`,
        `Confirmed Goods Receipt (${receivingPO.poNumber}) & updated Weighted Moving Average Cost to ${formatEGP(grnWeightedMath.newWeightedAvgCostMinor, locale)}!`
      )
    );
    setReceivingPO(null);
  };

  const handleCreateTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    const qty = parseFloat(transferQty);
    if (Number.isNaN(qty) || qty <= 0 || fromBranch === toBranch) return;

    await apiRequest('/inventory/transfers', {
      method: 'POST',
      body: JSON.stringify({ fromBranch, toBranch, transferItem, qty }),
      fallbackData: { ok: true },
    });

    const isSauce = transferItem.includes('ثومية');
    const newTransfer: StockTransfer = {
      id: `trf-${Date.now()}`,
      transferNumber: `TRF-2026-0${Math.floor(72 + Math.random() * 25)}`,
      createdAt: 'الآن',
      fromBranchAr: fromBranch,
      fromBranchEn: fromBranch,
      toBranchAr: toBranch,
      toBranchEn: toBranch,
      itemNameAr: transferItem,
      itemNameEn: transferItem,
      qty,
      unitAr: isSauce ? 'لتر' : 'كجم',
      unitEn: isSauce ? 'L' : 'kg',
      unitCostMinor: isSauce ? 7800 : 22400,
      status: 'in_transit',
    };

    setTransfers((prev) => [newTransfer, ...prev]);
    setBanner(
      t(
        `تم إصدار إذن التحويل المخزني (${newTransfer.transferNumber}) من "${fromBranch}" إلى "${toBranch}" وهو الآن قيد الشحن!`,
        `Created inter-branch transfer (${newTransfer.transferNumber}) and marked In-Transit!`
      )
    );
  };

  const advanceTransferStatus = (id: string) => {
    setTransfers((prev) =>
      prev.map((tr) => {
        if (tr.id !== id) return tr;
        const nextStatus: TransferStatus = tr.status === 'draft' ? 'in_transit' : 'received';
        return { ...tr, status: nextStatus };
      })
    );
    setBanner(
      t(
        'تمت مطابقة واستلام التحويل المخزني بالفرع المستلم وتحديث أرصدة الفرعين!',
        'Inter-branch stock transfer received and reconciled across both branches!'
      )
    );
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-emerald-700 text-xs font-bold uppercase tracking-wider mb-1">
            <Truck className="w-4 h-4" />
            <span>{t('سلسلة الإمداد، المشتريات والمطبخ المركزي', 'Supply Chain, Purchasing & Central Kitchen')}</span>
          </div>
          <h1 className="text-2xl font-extrabold text-slate-900">
            {t(
              'الموردون، أوامر الشراء المقترحة آلياً والتحويلات بين الفروع',
              'Suppliers, Auto-Suggested POs, Goods Receipts & Branch Transfers'
            )}
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            {t(
              'توليد أوامر شراء ذكية للأصناف الناقصة بضغطة زر، استلام فواتير يحسب المتوسط المرجح للتكلفة، وتحويلات محكمة بين المطبخ المركزي والفروع.',
              '1-click auto-suggested POs for low stock, Weighted Moving Average Cost receipts, and Central Kitchen branch transfers.'
            )}
          </p>
        </div>

        <button
          type="button"
          onClick={handleAutoSuggestPOs}
          className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-extrabold shadow-sm transition shrink-0"
        >
          <Sparkles className="w-4 h-4" />
          <span>{t('توليد أوامر شراء مقترحة تلقائياً', '1-Click Auto-Suggest POs')}</span>
        </button>
      </div>

      {banner && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 px-4 py-3 rounded-xl text-sm font-bold flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
            <span>{banner}</span>
          </div>
          <button type="button" onClick={() => setBanner(null)}>
            <X className="w-4 h-4 text-emerald-700" />
          </button>
        </div>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-2">
        {(
          [
            {
              id: 'purchase_orders',
              icon: ShoppingCart,
              ar: 'أوامر الشراء وأذون استلام البضاعة (POs & GRN)',
              en: 'Purchase Orders & Goods Receipts',
            },
            {
              id: 'suppliers_dir',
              icon: Building2,
              ar: 'دليل الموردين وسجل تغير الأسعار',
              en: 'Suppliers Directory & Price History',
            },
            {
              id: 'transfers',
              icon: ArrowRightLeft,
              ar: 'التحويلات بين المطبخ المركزي والفروع',
              en: 'Inter-Branch Stock Transfers',
            },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-bold transition ${
                active
                  ? 'bg-emerald-700 text-white shadow-sm'
                  : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{t(tab.ar, tab.en)}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: PURCHASE ORDERS & GOODS RECEIPT */}
      {activeTab === 'purchase_orders' && (
        <div className="space-y-4">
          {purchaseOrders.map((po) => {
            const totalMinor = po.lines.reduce(
              (sum, l) => sum + Math.round(l.orderedQty * l.invoiceUnitCostMinor),
              0
            );
            return (
              <div
                key={po.id}
                className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-sm font-extrabold text-slate-900">
                        {po.poNumber}
                      </span>
                      {po.autoSuggested && (
                        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-900 border border-amber-200">
                          {t('مقترح آلياً لتغطية العجز', 'Auto-Suggested Below Reorder')}
                        </span>
                      )}
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${
                          po.status === 'received'
                            ? 'bg-emerald-100 text-emerald-800'
                            : po.status === 'ordered'
                            ? 'bg-sky-100 text-sky-800'
                            : 'bg-slate-100 text-slate-800'
                        }`}
                      >
                        {po.status === 'received'
                          ? t('تم الاستلام بالمخزن (GRN)', 'Goods Received')
                          : po.status === 'ordered'
                          ? t('مُرسل للمورد وبانتظار التوريد', 'Ordered — Awaiting Delivery')
                          : t('مسودة أمر شراء مقترح', 'Suggested Draft PO')}
                      </span>
                    </div>
                    <div className="text-xs text-slate-600">
                      {locale === 'ar' ? po.supplierNameAr : po.supplierNameEn} •{' '}
                      <strong>{locale === 'ar' ? po.branchAr : po.branchEn}</strong> • {po.createdAt}
                    </div>
                  </div>

                  <div className="flex items-center gap-3">
                    <div className="text-end tabular-nums">
                      <div className="text-xs text-slate-500">{t('إجمالي الأمر:', 'Order Total:')}</div>
                      <div className="text-lg font-extrabold text-slate-900">
                        {formatEGP(totalMinor, locale)}
                      </div>
                    </div>

                    {po.status !== 'received' && (
                      <button
                        type="button"
                        onClick={() => openGoodsReceiptModal(po)}
                        className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold shadow-sm transition"
                      >
                        <PackageCheck className="w-4 h-4" />
                        <span>{t('إذن استلام بضاعة (GRN)', 'Receive Goods (GRN)')}</span>
                      </button>
                    )}
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-start">
                    <thead className="bg-slate-50 text-slate-600 font-bold">
                      <tr>
                        <th className="px-3 py-2 text-start">{t('الخامة', 'Item')}</th>
                        <th className="px-3 py-2 text-start">{t('الرصيد الحالي / حد الطلب', 'Stock / Reorder')}</th>
                        <th className="px-3 py-2 text-start">{t('الكمية المطلوبة', 'Order Qty')}</th>
                        <th className="px-3 py-2 text-start">{t('سعر التوريد للوحدة', 'Unit Cost')}</th>
                        <th className="px-3 py-2 text-start">{t('الإجمالي', 'Line Total')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {po.lines.map((ln) => (
                        <tr key={ln.id}>
                          <td className="px-3 py-2.5 font-bold text-slate-900">
                            {locale === 'ar' ? ln.itemNameAr : ln.itemNameEn}
                          </td>
                          <td className="px-3 py-2.5 tabular-nums text-rose-700 font-semibold">
                            {ln.currentStockQty} / {ln.reorderLevelQty}{' '}
                            {locale === 'ar' ? ln.stockUnitAr : ln.stockUnitEn}
                          </td>
                          <td className="px-3 py-2.5 tabular-nums font-extrabold text-slate-900">
                            {ln.orderedQty} {locale === 'ar' ? ln.stockUnitAr : ln.stockUnitEn}
                          </td>
                          <td className="px-3 py-2.5 tabular-nums font-semibold">
                            {formatEGP(ln.invoiceUnitCostMinor, locale)}
                          </td>
                          <td className="px-3 py-2.5 tabular-nums font-extrabold text-emerald-800">
                            {formatEGP(Math.round(ln.orderedQty * ln.invoiceUnitCostMinor), locale)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* TAB 2: SUPPLIERS DIRECTORY & PRICE HISTORY */}
      {activeTab === 'suppliers_dir' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {suppliers.map((sup) => (
            <div
              key={sup.id}
              className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="text-[11px] font-mono font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                    {sup.code}
                  </span>
                  <h3 className="text-base font-extrabold text-slate-900 mt-1">
                    {locale === 'ar' ? sup.nameAr : sup.nameEn}
                  </h3>
                  <div className="text-xs text-slate-500 mt-0.5">
                    {locale === 'ar' ? sup.categoryAr : sup.categoryEn} • {t('ب.ض:', 'Tax ID:')} {sup.taxRegNumber}
                  </div>
                </div>
                <div className="text-end tabular-nums">
                  <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-800 text-xs font-bold">
                    {t('التزام التوريد:', 'On-Time:')} {sup.onTimeRatePct}%
                  </span>
                  <div className="text-xs text-slate-500 mt-1">{sup.phone}</div>
                </div>
              </div>

              <div className="bg-slate-50 rounded-xl p-3 border border-slate-200 space-y-2">
                <div className="flex items-center justify-between text-xs font-bold text-slate-700">
                  <span className="flex items-center gap-1">
                    <TrendingUp className="w-3.5 h-3.5 text-amber-600" />
                    {t('سجل تطور أسعار التوريد (آخر 3 أشهر)', '3-Month Unit Price History')}
                  </span>
                  <span>{locale === 'ar' ? sup.paymentTermsAr : sup.paymentTermsEn}</span>
                </div>
                <div className="grid grid-cols-3 gap-2 pt-1">
                  {sup.priceHistory.map((pt, idx) => (
                    <div
                      key={pt.date}
                      className={`p-2 rounded-lg border text-xs tabular-nums ${
                        idx === sup.priceHistory.length - 1
                          ? 'bg-amber-50 border-amber-200 font-extrabold text-amber-900'
                          : 'bg-white border-slate-200 text-slate-700'
                      }`}
                    >
                      <div className="text-[10px] text-slate-500">{pt.date}</div>
                      <div className="mt-0.5">{formatEGP(pt.priceMinor, locale)}</div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* TAB 3: INTER-BRANCH STOCK TRANSFERS */}
      {activeTab === 'transfers' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-4">
            <h2 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
              <Plus className="w-4 h-4 text-emerald-600" />
              <span>{t('إنشاء إذن تحويل مخزني بين الفروع', 'Create Inter-Branch Stock Transfer')}</span>
            </h2>
            <form onSubmit={handleCreateTransfer} className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {t('من الفرع المُرسِل / المطبخ المركزي', 'Source Branch / Central Kitchen')}
                </label>
                <select
                  value={fromBranch}
                  onChange={(e) => setFromBranch(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-bold"
                >
                  <option value="المطبخ المركزي - التجمع">المطبخ المركزي - التجمع</option>
                  <option value="فرع مدينة نصر">فرع مدينة نصر</option>
                  <option value="فرع المعادي">فرع المعادي</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {t('إلى الفرع المُستلِم', 'Destination Branch')}
                </label>
                <select
                  value={toBranch}
                  onChange={(e) => setToBranch(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-bold"
                >
                  <option value="فرع المعادي">فرع المعادي</option>
                  <option value="فرع مدينة نصر">فرع مدينة نصر</option>
                </select>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div className="col-span-2">
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {t('الصنف المحوّل', 'Item / Sub-Recipe')}
                  </label>
                  <select
                    value={transferItem}
                    onChange={(e) => setTransferItem(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold"
                  >
                    <option value="صوص الثومية السري الجاهز">صوص الثومية السري الجاهز (لتر)</option>
                    <option value="شاورما دجاج متبلة جاهزة للسيخ">شاورما دجاج متبلة جاهزة (كجم)</option>
                    <option value="لحم بقري بلدي مفروم">لحم بقري بلدي مفروم (كجم)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {t('الكمية', 'Qty')}
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={transferQty}
                    onChange={(e) => setTransferQty(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-bold tabular-nums"
                  />
                </div>
              </div>

              <button
                type="submit"
                className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-extrabold transition"
              >
                {t('إصدار وشحن التحويل المخزني', 'Dispatch Stock Transfer')}
              </button>
            </form>
          </div>

          <div className="lg:col-span-7 bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-4">
            <h3 className="text-base font-extrabold text-slate-900">
              {t('حركة التحويلات النشطة والمستلمة (stock_transfers)', 'Active & Completed Transfers')}
            </h3>
            <div className="space-y-3">
              {transfers.map((tr) => (
                <div key={tr.id} className="p-4 rounded-xl border border-slate-200 bg-slate-50/60 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-extrabold text-slate-900 bg-white px-2 py-0.5 rounded border border-slate-200">
                        {tr.transferNumber}
                      </span>
                      <span className="text-xs font-bold text-slate-700">
                        {locale === 'ar' ? tr.fromBranchAr : tr.fromBranchEn} →{' '}
                        <strong className="text-emerald-700">
                          {locale === 'ar' ? tr.toBranchAr : tr.toBranchEn}
                        </strong>
                      </span>
                    </div>
                    <span
                      className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold ${
                        tr.status === 'received'
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-amber-100 text-amber-900'
                      }`}
                    >
                      {tr.status === 'received' ? (
                        <>
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          {t('تم الاستلام والمطابقة', 'Received & Reconciled')}
                        </>
                      ) : (
                        <>
                          <Clock className="w-3.5 h-3.5" />
                          {t('في الطريق (In-Transit)', 'In Transit')}
                        </>
                      )}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
                    <div>
                      <span className="font-extrabold text-slate-900">
                        {locale === 'ar' ? tr.itemNameAr : tr.itemNameEn}
                      </span>{' '}
                      — {tr.qty} {locale === 'ar' ? tr.unitAr : tr.unitEn} (
                      {formatEGP(Math.round(tr.qty * tr.unitCostMinor), locale)})
                    </div>

                    {tr.status !== 'received' && (
                      <button
                        type="button"
                        onClick={() => advanceTransferStatus(tr.id)}
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold transition"
                      >
                        {t('تأكيد استلام الفرع', 'Confirm Branch Receipt')}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* GOODS RECEIPT (GRN) MODAL WITH LIVE WEIGHTED AVERAGE COST */}
      {receivingPO && grnWeightedMath && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl max-w-lg w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div className="flex items-center gap-2 text-emerald-800 font-extrabold text-lg">
                <FileText className="w-5 h-5" />
                <span>
                  {t('إذن استلام بضاعة وتحديث متوسط التكلفة المرجح', 'Goods Receipt & Weighted Avg Cost')}
                </span>
              </div>
              <button type="button" onClick={() => setReceivingPO(null)}>
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>

            <form onSubmit={handleConfirmGoodsReceipt} className="space-y-4">
              <div className="text-xs text-slate-600">
                <strong>{receivingPO.poNumber}</strong> — {receivingPO.lines[0].itemNameAr}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {t('الكمية المستلمة فعلياً', 'Actual Received Qty')}
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min={0.1}
                    value={grnReceivedQty}
                    onChange={(e) => setGrnReceivedQty(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-extrabold tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {t('سعر الوحدة بفاتورة المورد (ج.م)', 'Supplier Invoice Unit Price (EGP)')}
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    min={1}
                    value={grnInvoicePriceEGP}
                    onChange={(e) => setGrnInvoicePriceEGP(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-extrabold tabular-nums"
                  />
                </div>
              </div>

              {/* Live Weighted Average Preview */}
              <div className="bg-slate-900 text-white rounded-xl p-4 space-y-2 text-xs tabular-nums">
                <div className="text-emerald-400 font-bold">
                  {t('حساب المتوسط المرجح المتحرك للتكلفة (Weighted Moving Average):', 'Weighted Moving Average Calculation:')}
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-300">{t('التكلفة المرجحة السابقة:', 'Previous Avg Cost:')}</span>
                  <span>{formatEGP(receivingPO.lines[0].oldAvgCostMinor, locale)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-300">{t('إجمالي الرصيد بعد الإضافة:', 'New Stock Balance:')}</span>
                  <span>
                    {grnWeightedMath.newTotalQty} {receivingPO.lines[0].stockUnitAr}
                  </span>
                </div>
                <div className="flex justify-between pt-2 border-t border-slate-700 text-sm font-extrabold text-amber-300">
                  <span>{t('متوسط التكلفة المرجح الجديد:', 'New Weighted Avg Cost:')}</span>
                  <span>{formatEGP(grnWeightedMath.newWeightedAvgCostMinor, locale)}</span>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setReceivingPO(null)}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-sm font-bold"
                >
                  {t('إلغاء', 'Cancel')}
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-extrabold"
                >
                  {t('اعتماد الاستلام وتحديث المخزن', 'Confirm GRN & Update Cost')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
