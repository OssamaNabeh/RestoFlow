'use client';

import React, { useState, useMemo, useEffect } from 'react';
import {
  Package,
  Layers,
  Scale,
  Trash2,
  ClipboardCheck,
  History,
  AlertTriangle,
  Plus,
  Check,
  X,
  Search,
  Building2,
  Lock,
  ArrowRightLeft,
  ChefHat,
  ShieldCheck,
  RefreshCw,
} from 'lucide-react';
import { formatEGP, toMinor } from '@/lib/money';
import { useI18n } from '@/lib/i18n';
import { apiRequest } from '@/lib/api';

type BranchId = 'all' | 'maadi' | 'nasr_city';
type ActiveTab = 'stock' | 'conversions' | 'stocktaking' | 'movements';

interface BranchStockRecord {
  branchId: 'maadi' | 'nasr_city';
  branchNameAr: string;
  branchNameEn: string;
  qtyOnHand: number;
  reservedQty: number;
  reorderLevel: number;
}

interface InventoryItem {
  id: string;
  sku: string;
  nameAr: string;
  nameEn: string;
  categoryAr: string;
  categoryEn: string;
  isPrepItem: boolean;
  purchaseUnitAr: string;
  purchaseUnitEn: string;
  stockUnitAr: string;
  stockUnitEn: string;
  recipeUnitAr: string;
  recipeUnitEn: string;
  purchaseToStockFactor: number;
  stockToRecipeFactor: number;
  avgCostPerStockUnitMinor: number; // Integer piasters per stock unit
  branches: BranchStockRecord[];
}

interface UnitConversionRule {
  id: string;
  itemNameAr: string;
  itemNameEn: string;
  purchaseUnitAr: string;
  purchaseUnitEn: string;
  stockUnitAr: string;
  stockUnitEn: string;
  recipeUnitAr: string;
  recipeUnitEn: string;
  purchaseToStockFactor: number;
  stockToRecipeFactor: number;
  samplePurchasePriceMinor: number;
}

type MovementType =
  | 'purchase_in'
  | 'sale_bom_out'
  | 'prep_consumption_out'
  | 'prep_production_in'
  | 'waste_out'
  | 'transfer_in'
  | 'count_variance_adj';

interface StockMovement {
  id: string;
  createdAt: string;
  branchNameAr: string;
  branchNameEn: string;
  itemNameAr: string;
  itemNameEn: string;
  movementType: MovementType;
  qtyDelta: number;
  stockUnitAr: string;
  stockUnitEn: string;
  unitCostMinor: number;
  balanceAfter: number;
  referenceCode: string;
  actorAr: string;
  actorEn: string;
  noteAr?: string;
}

const INITIAL_INVENTORY: InventoryItem[] = [
  {
    id: 'inv-beef',
    sku: 'RAW-BEEF-01',
    nameAr: 'لحم بقري بلدي مفروم (برجر وكفتة)',
    nameEn: 'Fresh Local Ground Beef',
    categoryAr: 'لحوم ودواجن',
    categoryEn: 'Meat & Poultry',
    isPrepItem: false,
    purchaseUnitAr: 'عبوة جزارة 10 كجم',
    purchaseUnitEn: '10kg Butcher Pack',
    stockUnitAr: 'كجم',
    stockUnitEn: 'kg',
    recipeUnitAr: 'جرام',
    recipeUnitEn: 'g',
    purchaseToStockFactor: 10,
    stockToRecipeFactor: 1000,
    avgCostPerStockUnitMinor: 39500, // 395.00 EGP/kg
    branches: [
      { branchId: 'maadi', branchNameAr: 'فرع المعادي', branchNameEn: 'Maadi Branch', qtyOnHand: 14.5, reservedQty: 2.0, reorderLevel: 20 },
      { branchId: 'nasr_city', branchNameAr: 'فرع مدينة نصر', branchNameEn: 'Nasr City Branch', qtyOnHand: 28.0, reservedQty: 3.5, reorderLevel: 20 },
    ],
  },
  {
    id: 'inv-chicken',
    sku: 'RAW-CHK-02',
    nameAr: 'صدور دجاج فيليه طازجة',
    nameEn: 'Fresh Chicken Breast Fillet',
    categoryAr: 'لحوم ودواجن',
    categoryEn: 'Meat & Poultry',
    isPrepItem: false,
    purchaseUnitAr: 'بوكس مبرد 15 كجم',
    purchaseUnitEn: '15kg Chilled Box',
    stockUnitAr: 'كجم',
    stockUnitEn: 'kg',
    recipeUnitAr: 'جرام',
    recipeUnitEn: 'g',
    purchaseToStockFactor: 15,
    stockToRecipeFactor: 1000,
    avgCostPerStockUnitMinor: 19500, // 195.00 EGP/kg
    branches: [
      { branchId: 'maadi', branchNameAr: 'فرع المعادي', branchNameEn: 'Maadi Branch', qtyOnHand: 32.0, reservedQty: 4.0, reorderLevel: 25 },
      { branchId: 'nasr_city', branchNameAr: 'فرع مدينة نصر', branchNameEn: 'Nasr City Branch', qtyOnHand: 16.2, reservedQty: 2.0, reorderLevel: 25 },
    ],
  },
  {
    id: 'inv-flour',
    sku: 'RAW-FLR-03',
    nameAr: 'دقيق فاخر استخراج 72%',
    nameEn: 'Premium Wheat Flour 72%',
    categoryAr: 'مخبوزات وجاف',
    categoryEn: 'Dry Goods & Bakery',
    isPrepItem: false,
    purchaseUnitAr: 'شوال 50 كجم',
    purchaseUnitEn: '50kg Sack',
    stockUnitAr: 'كجم',
    stockUnitEn: 'kg',
    recipeUnitAr: 'جرام',
    recipeUnitEn: 'g',
    purchaseToStockFactor: 50,
    stockToRecipeFactor: 1000,
    avgCostPerStockUnitMinor: 4500, // 45.00 EGP/kg
    branches: [
      { branchId: 'maadi', branchNameAr: 'فرع المعادي', branchNameEn: 'Maadi Branch', qtyOnHand: 85.0, reservedQty: 0, reorderLevel: 40 },
      { branchId: 'nasr_city', branchNameAr: 'فرع مدينة نصر', branchNameEn: 'Nasr City Branch', qtyOnHand: 62.5, reservedQty: 0, reorderLevel: 40 },
    ],
  },
  {
    id: 'inv-oil',
    sku: 'RAW-OIL-04',
    nameAr: 'زيت قلي عباد شمس نقي',
    nameEn: 'Pure Sunflower Frying Oil',
    categoryAr: 'زيوت وسمن',
    categoryEn: 'Oils & Fats',
    isPrepItem: false,
    purchaseUnitAr: 'صفيحة 18 لتر',
    purchaseUnitEn: '18L Tin',
    stockUnitAr: 'لتر',
    stockUnitEn: 'L',
    recipeUnitAr: 'ملليلتر',
    recipeUnitEn: 'ml',
    purchaseToStockFactor: 18,
    stockToRecipeFactor: 1000,
    avgCostPerStockUnitMinor: 9200, // 92.00 EGP/L
    branches: [
      { branchId: 'maadi', branchNameAr: 'فرع المعادي', branchNameEn: 'Maadi Branch', qtyOnHand: 12.0, reservedQty: 0, reorderLevel: 18 },
      { branchId: 'nasr_city', branchNameAr: 'فرع مدينة نصر', branchNameEn: 'Nasr City Branch', qtyOnHand: 27.0, reservedQty: 0, reorderLevel: 18 },
    ],
  },
  {
    id: 'inv-cheddar',
    sku: 'RAW-CHD-05',
    nameAr: 'جبنة شيدر أحمر مستورد شرائح',
    nameEn: 'Imported Red Cheddar Slices',
    categoryAr: 'ألبان وأجبان',
    categoryEn: 'Dairy & Cheese',
    isPrepItem: false,
    purchaseUnitAr: 'قالب 84 شريحة',
    purchaseUnitEn: '84-Slice Loaf',
    stockUnitAr: 'عبوة (84 شريحة)',
    stockUnitEn: 'Pack (84 slices)',
    recipeUnitAr: 'شريحة',
    recipeUnitEn: 'slice',
    purchaseToStockFactor: 1,
    stockToRecipeFactor: 84,
    avgCostPerStockUnitMinor: 67200, // 672.00 EGP/pack (8 EGP/slice)
    branches: [
      { branchId: 'maadi', branchNameAr: 'فرع المعادي', branchNameEn: 'Maadi Branch', qtyOnHand: 3.0, reservedQty: 0.5, reorderLevel: 5 },
      { branchId: 'nasr_city', branchNameAr: 'فرع مدينة نصر', branchNameEn: 'Nasr City Branch', qtyOnHand: 7.0, reservedQty: 1.0, reorderLevel: 5 },
    ],
  },
  {
    id: 'prep-toumeya',
    sku: 'PREP-SAU-01',
    nameAr: 'صوص الثومية السري الجاهز (تجهيز مطبخ)',
    nameEn: 'Signature Garlic Toumeya Sauce (Prep)',
    categoryAr: 'نصف مصنّع / تجهيزات',
    categoryEn: 'Prepared Sub-Recipes',
    isPrepItem: true,
    purchaseUnitAr: 'تشغيلة مطبخ 10 لتر',
    purchaseUnitEn: '10L Kitchen Batch',
    stockUnitAr: 'لتر',
    stockUnitEn: 'L',
    recipeUnitAr: 'ملليلتر',
    recipeUnitEn: 'ml',
    purchaseToStockFactor: 10,
    stockToRecipeFactor: 1000,
    avgCostPerStockUnitMinor: 7800, // 78.00 EGP/L
    branches: [
      { branchId: 'maadi', branchNameAr: 'فرع المعادي', branchNameEn: 'Maadi Branch', qtyOnHand: 11.4, reservedQty: 1.2, reorderLevel: 8 },
      { branchId: 'nasr_city', branchNameAr: 'فرع مدينة نصر', branchNameEn: 'Nasr City Branch', qtyOnHand: 6.5, reservedQty: 0.8, reorderLevel: 8 },
    ],
  },
  {
    id: 'prep-shawarma',
    sku: 'PREP-MRN-02',
    nameAr: 'شاورما دجاج متبلة جاهزة للسيخ (نصف مصنّع)',
    nameEn: 'Marinated Chicken Shawarma Cone (Prep)',
    categoryAr: 'نصف مصنّع / تجهيزات',
    categoryEn: 'Prepared Sub-Recipes',
    isPrepItem: true,
    purchaseUnitAr: 'سيخ مجهز 15 كجم',
    purchaseUnitEn: '15kg Prepared Cone',
    stockUnitAr: 'كجم',
    stockUnitEn: 'kg',
    recipeUnitAr: 'جرام',
    recipeUnitEn: 'g',
    purchaseToStockFactor: 15,
    stockToRecipeFactor: 1000,
    avgCostPerStockUnitMinor: 22400, // 224.00 EGP/kg (includes marinade & spices)
    branches: [
      { branchId: 'maadi', branchNameAr: 'فرع المعادي', branchNameEn: 'Maadi Branch', qtyOnHand: 18.5, reservedQty: 3.0, reorderLevel: 12 },
      { branchId: 'nasr_city', branchNameAr: 'فرع مدينة نصر', branchNameEn: 'Nasr City Branch', qtyOnHand: 19.0, reservedQty: 2.5, reorderLevel: 12 },
    ],
  },
];

const INITIAL_CONVERSIONS: UnitConversionRule[] = [
  {
    id: 'conv-1',
    itemNameAr: 'دقيق فاخر استخراج 72%',
    itemNameEn: 'Premium Wheat Flour 72%',
    purchaseUnitAr: 'شوال 50 كجم',
    purchaseUnitEn: '50kg Sack',
    stockUnitAr: 'كجم',
    stockUnitEn: 'kg',
    recipeUnitAr: 'جرام',
    recipeUnitEn: 'g',
    purchaseToStockFactor: 50,
    stockToRecipeFactor: 1000,
    samplePurchasePriceMinor: 225000, // 2,250 EGP
  },
  {
    id: 'conv-2',
    itemNameAr: 'زيت قلي عباد شمس',
    itemNameEn: 'Sunflower Frying Oil',
    purchaseUnitAr: 'صفيحة 18 لتر',
    purchaseUnitEn: '18L Tin',
    stockUnitAr: 'لتر',
    stockUnitEn: 'L',
    recipeUnitAr: 'ملليلتر',
    recipeUnitEn: 'ml',
    purchaseToStockFactor: 18,
    stockToRecipeFactor: 1000,
    samplePurchasePriceMinor: 165600, // 1,656 EGP
  },
  {
    id: 'conv-3',
    itemNameAr: 'جبنة شيدر أحمر مستورد',
    itemNameEn: 'Imported Cheddar Slices',
    purchaseUnitAr: 'كرتونة (4 قوالب × 84 شريحة)',
    purchaseUnitEn: 'Carton (4 × 84-Slice Loaves)',
    stockUnitAr: 'قالب (84 شريحة)',
    stockUnitEn: 'Loaf (84 slices)',
    recipeUnitAr: 'شريحة',
    recipeUnitEn: 'slice',
    purchaseToStockFactor: 4,
    stockToRecipeFactor: 84,
    samplePurchasePriceMinor: 268800, // 2,688 EGP
  },
];

const INITIAL_MOVEMENTS: StockMovement[] = [
  {
    id: 'mov-101',
    createdAt: '2026-11-27 11:40',
    branchNameAr: 'فرع المعادي',
    branchNameEn: 'Maadi Branch',
    itemNameAr: 'صوص الثومية السري الجاهز (تجهيز مطبخ)',
    itemNameEn: 'Signature Garlic Toumeya Sauce (Prep)',
    movementType: 'prep_production_in',
    qtyDelta: 10.0,
    stockUnitAr: 'لتر',
    stockUnitEn: 'L',
    unitCostMinor: 7800,
    balanceAfter: 11.4,
    referenceCode: 'PREP-2026-089',
    actorAr: 'الشيف محمود عبد السلام',
    actorEn: 'Chef Mahmoud',
    noteAr: 'إنتاج دفعة تحضير صباحي 10 لتر',
  },
  {
    id: 'mov-102',
    createdAt: '2026-11-27 11:40',
    branchNameAr: 'فرع المعادي',
    branchNameEn: 'Maadi Branch',
    itemNameAr: 'زيت قلي عباد شمس نقي',
    itemNameEn: 'Pure Sunflower Frying Oil',
    movementType: 'prep_consumption_out',
    qtyDelta: -4.5,
    stockUnitAr: 'لتر',
    stockUnitEn: 'L',
    unitCostMinor: 9200,
    balanceAfter: 12.0,
    referenceCode: 'PREP-2026-089',
    actorAr: 'الشيف محمود عبد السلام',
    actorEn: 'Chef Mahmoud',
    noteAr: 'خصم آلي لخامات تشغيلة الثومية',
  },
  {
    id: 'mov-103',
    createdAt: '2026-11-27 12:15',
    branchNameAr: 'فرع المعادي',
    branchNameEn: 'Maadi Branch',
    itemNameAr: 'شاورما دجاج متبلة جاهزة للسيخ (نصف مصنّع)',
    itemNameEn: 'Marinated Chicken Shawarma Cone',
    movementType: 'sale_bom_out',
    qtyDelta: -0.36,
    stockUnitAr: 'كجم',
    stockUnitEn: 'kg',
    unitCostMinor: 22400,
    balanceAfter: 18.5,
    referenceCode: 'ORD-MAADI-4912',
    actorAr: 'محرك خصم الوصفات الآلي (POS)',
    actorEn: 'BOM Auto-Engine',
    noteAr: 'بيع 2 ساندوتش شاورما سوري لارج (180 جم × 2)',
  },
  {
    id: 'mov-104',
    createdAt: '2026-11-27 09:30',
    branchNameAr: 'فرع مدينة نصر',
    branchNameEn: 'Nasr City Branch',
    itemNameAr: 'لحم بقري بلدي مفروم (برجر وكفتة)',
    itemNameEn: 'Fresh Local Ground Beef',
    movementType: 'purchase_in',
    qtyDelta: 20.0,
    stockUnitAr: 'كجم',
    stockUnitEn: 'kg',
    unitCostMinor: 39500,
    balanceAfter: 28.0,
    referenceCode: 'GRN-PO-1042',
    actorAr: 'أحمد طارق (أمين مخزن)',
    actorEn: 'Ahmed Tarek',
    noteAr: 'إذن استلام بضاعة — مزارع الوادي للحوم',
  },
];

export default function AdminInventoryPage() {
  const { locale, t } = useI18n();
  const [activeTab, setActiveTab] = useState<ActiveTab>('stock');
  const [selectedBranch, setSelectedBranch] = useState<BranchId>('all');
  const [itemTypeFilter, setItemTypeFilter] = useState<'all' | 'raw' | 'prep'>('all');
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const [items, setItems] = useState<InventoryItem[]>(INITIAL_INVENTORY);
  const [conversions, setConversions] = useState<UnitConversionRule[]>(INITIAL_CONVERSIONS);
  const [movements, setMovements] = useState<StockMovement[]>(INITIAL_MOVEMENTS);
  const [movementFilter, setMovementFilter] = useState<'all' | MovementType>('all');
  const [bannerMessage, setBannerMessage] = useState<string | null>(null);

  // 3-Tier Unit Conversion Live Calculator State
  const [calcItemName, setCalcItemName] = useState('دقيق فاخر استخراج 72%');
  const [calcPurchaseUnit, setCalcPurchaseUnit] = useState('شوال 50 كجم');
  const [calcStockUnit, setCalcStockUnit] = useState('كجم');
  const [calcRecipeUnit, setCalcRecipeUnit] = useState('جرام');
  const [calcP2SFactor, setCalcP2SFactor] = useState<number>(50);
  const [calcS2RFactor, setCalcS2RFactor] = useState<number>(1000);
  const [calcPurchasePriceEGP, setCalcPurchasePriceEGP] = useState<number>(2250);
  const [calcSampleRecipeQty, setCalcSampleRecipeQty] = useState<number>(220);

  // Waste Modal State
  const [isWasteModalOpen, setIsWasteModalOpen] = useState(false);
  const [wasteBranch, setWasteBranch] = useState<'maadi' | 'nasr_city'>('maadi');
  const [wasteItemId, setWasteItemId] = useState<string>(INITIAL_INVENTORY[0].id);
  const [wasteQty, setWasteQty] = useState<string>('1.5');
  const [wasteReason, setWasteReason] = useState<'damaged' | 'expired' | 'prep_error' | 'staff_meal'>('prep_error');
  const [wasteNote, setWasteNote] = useState<string>('');
  const [supervisorPin, setSupervisorPin] = useState<string>('1234');

  // Blind Stocktaking State
  const [blindBranch, setBlindBranch] = useState<'maadi' | 'nasr_city'>('maadi');
  const [blindCountSubmitted, setBlindCountSubmitted] = useState(false);
  const [physicalCounts, setPhysicalCounts] = useState<Record<string, string>>({
    'inv-beef': '13.8',
    'inv-chicken': '32.0',
    'inv-flour': '84.5',
    'inv-oil': '11.2',
    'inv-cheddar': '3.0',
    'prep-toumeya': '11.0',
    'prep-shawarma': '18.5',
  });

  useEffect(() => {
    let mounted = true;
    apiRequest<InventoryItem[]>('/inventory/items', { fallbackData: INITIAL_INVENTORY })
      .then((data) => {
        if (mounted && Array.isArray(data) && data.length > 0 && data[0].branches) {
          setItems(data);
        }
      })
      .catch(() => {
        // Fallback already initialized
      });
    return () => {
      mounted = false;
    };
  }, []);

  const kpis = useMemo(() => {
    let totalValueMinor = 0;
    let lowStockAlerts = 0;
    let prepItemsCount = 0;

    for (const item of items) {
      if (item.isPrepItem) prepItemsCount += 1;
      for (const b of item.branches) {
        if (selectedBranch === 'all' || selectedBranch === b.branchId) {
          totalValueMinor += Math.round(b.qtyOnHand * item.avgCostPerStockUnitMinor);
          if (b.qtyOnHand <= b.reorderLevel) {
            lowStockAlerts += 1;
          }
        }
      }
    }

    const wasteMinor = movements
      .filter((m) => m.movementType === 'waste_out' || m.movementType === 'count_variance_adj')
      .reduce((sum, m) => sum + Math.round(Math.abs(m.qtyDelta) * m.unitCostMinor), 0);

    return { totalValueMinor, lowStockAlerts, prepItemsCount, wasteMinor };
  }, [items, selectedBranch, movements]);

  const filteredItems = useMemo(() => {
    return items.filter((item) => {
      if (itemTypeFilter === 'raw' && item.isPrepItem) return false;
      if (itemTypeFilter === 'prep' && !item.isPrepItem) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const match =
          item.nameAr.toLowerCase().includes(q) ||
          item.nameEn.toLowerCase().includes(q) ||
          item.sku.toLowerCase().includes(q);
        if (!match) return false;
      }
      if (lowStockOnly) {
        const relevantBranches =
          selectedBranch === 'all'
            ? item.branches
            : item.branches.filter((b) => b.branchId === selectedBranch);
        const hasLow = relevantBranches.some((b) => b.qtyOnHand <= b.reorderLevel);
        if (!hasLow) return false;
      }
      return true;
    });
  }, [items, itemTypeFilter, searchQuery, lowStockOnly, selectedBranch]);

  // Live 3-Tier Conversion Calculations
  const conversionMath = useMemo(() => {
    const safeP2S = calcP2SFactor > 0 ? calcP2SFactor : 1;
    const safeS2R = calcS2RFactor > 0 ? calcS2RFactor : 1;
    const totalRecipeUnitsPerPurchase = safeP2S * safeS2R;
    const purchaseMinor = toMinor(calcPurchasePriceEGP || 0);
    const stockUnitCostMinor = Math.round(purchaseMinor / safeP2S);
    const recipeUnitCostPiastersExact = purchaseMinor / totalRecipeUnitsPerPurchase;
    const portionCostMinor = Math.round(recipeUnitCostPiastersExact * (calcSampleRecipeQty || 0));
    const stockDeductedForPortion = (calcSampleRecipeQty || 0) / safeS2R;

    return {
      totalRecipeUnitsPerPurchase,
      purchaseMinor,
      stockUnitCostMinor,
      recipeUnitCostPiastersExact,
      portionCostMinor,
      stockDeductedForPortion,
    };
  }, [calcP2SFactor, calcS2RFactor, calcPurchasePriceEGP, calcSampleRecipeQty]);

  const handleSaveConversionRule = () => {
    const newRule: UnitConversionRule = {
      id: `conv-${Date.now()}`,
      itemNameAr: calcItemName,
      itemNameEn: calcItemName,
      purchaseUnitAr: calcPurchaseUnit,
      purchaseUnitEn: calcPurchaseUnit,
      stockUnitAr: calcStockUnit,
      stockUnitEn: calcStockUnit,
      recipeUnitAr: calcRecipeUnit,
      recipeUnitEn: calcRecipeUnit,
      purchaseToStockFactor: calcP2SFactor,
      stockToRecipeFactor: calcS2RFactor,
      samplePurchasePriceMinor: toMinor(calcPurchasePriceEGP),
    };
    setConversions((prev) => [newRule, ...prev]);
    setBannerMessage(
      t(
        `تم حفظ سلسلة التحويل الثلاثية لصنف "${calcItemName}" بدقة Numeric(14,6) بنجاح!`,
        `Saved 3-tier unit conversion chain for "${calcItemName}" successfully!`
      )
    );
  };

  const handleRecordWaste = async (e: React.FormEvent) => {
    e.preventDefault();
    const qtyNum = parseFloat(wasteQty);
    if (Number.isNaN(qtyNum) || qtyNum <= 0) return;

    const targetItem = items.find((i) => i.id === wasteItemId);
    if (!targetItem) return;

    const reasonLabels: Record<typeof wasteReason, { ar: string; en: string }> = {
      damaged: { ar: 'تالف / سوء تخزين', en: 'Damaged / Storage Issue' },
      expired: { ar: 'منتهي الصلاحية', en: 'Expired Stock' },
      prep_error: { ar: 'خطأ تحضير / احتراق بالمطبخ', en: 'Kitchen Prep Error' },
      staff_meal: { ar: 'وجبات العاملين', en: 'Staff Meal' },
    };

    await apiRequest('/inventory/waste-logs', {
      method: 'POST',
      body: JSON.stringify({
        branch_code: wasteBranch,
        inventory_item_id: wasteItemId,
        quantity: qtyNum,
        reason: wasteReason,
        supervisor_pin: supervisorPin,
        note: wasteNote,
      }),
      fallbackData: { ok: true },
    });

    let updatedBalance = 0;
    setItems((prev) =>
      prev.map((item) => {
        if (item.id !== wasteItemId) return item;
        return {
          ...item,
          branches: item.branches.map((b) => {
            if (b.branchId !== wasteBranch) return b;
            updatedBalance = Math.max(0, Number((b.qtyOnHand - qtyNum).toFixed(4)));
            return { ...b, qtyOnHand: updatedBalance };
          }),
        };
      })
    );

    const branchObj = targetItem.branches.find((b) => b.branchId === wasteBranch);
    const newMovement: StockMovement = {
      id: `mov-${Date.now()}`,
      createdAt: 'الآن (2026-11-27)',
      branchNameAr: branchObj?.branchNameAr || 'فرع المعادي',
      branchNameEn: branchObj?.branchNameEn || 'Maadi Branch',
      itemNameAr: targetItem.nameAr,
      itemNameEn: targetItem.nameEn,
      movementType: 'waste_out',
      qtyDelta: -qtyNum,
      stockUnitAr: targetItem.stockUnitAr,
      stockUnitEn: targetItem.stockUnitEn,
      unitCostMinor: targetItem.avgCostPerStockUnitMinor,
      balanceAfter: updatedBalance,
      referenceCode: `WST-${Math.floor(1000 + Math.random() * 9000)}`,
      actorAr: 'اعتماد مشرف الفرع (PIN موثق)',
      actorEn: 'Branch Supervisor (PIN Verified)',
      noteAr: `${reasonLabels[wasteReason].ar}${wasteNote ? ` — ${wasteNote}` : ''}`,
    };

    setMovements((prev) => [newMovement, ...prev]);
    setIsWasteModalOpen(false);
    setWasteNote('');
    const wasteCostFormatted = formatEGP(
      Math.round(qtyNum * targetItem.avgCostPerStockUnitMinor),
      locale
    );
    setBannerMessage(
      t(
        `تم تسجيل محضر الهالك وخصم ${qtyNum} ${targetItem.stockUnitAr} (${wasteCostFormatted}) وإدراجه في دفتر الحركات غير القابل للتعديل.`,
        `Recorded waste of ${qtyNum} ${targetItem.stockUnitEn} (${wasteCostFormatted}) and appended to immutable ledger.`
      )
    );
  };

  // Blind Stocktaking Variance Summary
  const stocktakingRows = useMemo(() => {
    return items.map((item) => {
      const branchRec =
        item.branches.find((b) => b.branchId === blindBranch) || item.branches[0];
      const bookQty = branchRec.qtyOnHand;
      const enteredStr = physicalCounts[item.id] ?? String(bookQty);
      const countedQty = Number.isNaN(parseFloat(enteredStr)) ? 0 : parseFloat(enteredStr);
      const varianceQty = Number((countedQty - bookQty).toFixed(4));
      const varianceMinor = Math.round(varianceQty * item.avgCostPerStockUnitMinor);

      return {
        item,
        branchRec,
        bookQty,
        enteredStr,
        countedQty,
        varianceQty,
        varianceMinor,
      };
    });
  }, [items, blindBranch, physicalCounts]);

  const totalNetVarianceMinor = useMemo(
    () => stocktakingRows.reduce((acc, r) => acc + r.varianceMinor, 0),
    [stocktakingRows]
  );

  const handleCommitBlindCount = async () => {
    await apiRequest('/inventory/stock-counts', {
      method: 'POST',
      body: JSON.stringify({
        branch_code: blindBranch,
        blind_mode: true,
        lines: stocktakingRows.map((r) => ({
          inventory_item_id: r.item.id,
          counted_qty: r.countedQty,
        })),
      }),
      fallbackData: { ok: true },
    });

    setBlindCountSubmitted(true);

    // Update branch stocks to match verified physical count & log variance movements
    const newVarianceMovements: StockMovement[] = [];
    setItems((prev) =>
      prev.map((item) => {
        const row = stocktakingRows.find((r) => r.item.id === item.id);
        if (!row || row.varianceQty === 0) return item;

        newVarianceMovements.push({
          id: `mov-cnt-${item.id}-${Date.now()}`,
          createdAt: 'الآن (جرد معتمد)',
          branchNameAr: row.branchRec.branchNameAr,
          branchNameEn: row.branchRec.branchNameEn,
          itemNameAr: item.nameAr,
          itemNameEn: item.nameEn,
          movementType: 'count_variance_adj',
          qtyDelta: row.varianceQty,
          stockUnitAr: item.stockUnitAr,
          stockUnitEn: item.stockUnitEn,
          unitCostMinor: item.avgCostPerStockUnitMinor,
          balanceAfter: row.countedQty,
          referenceCode: `CNT-${blindBranch.toUpperCase()}-09`,
          actorAr: 'لجنة الجرد الدوري الأعمى',
          actorEn: 'Blind Stocktaking Audit',
          noteAr: 'تسوية فروق الجرد الفعلي الأعمى مقابل الرصيد النظري',
        });

        return {
          ...item,
          branches: item.branches.map((b) =>
            b.branchId === blindBranch ? { ...b, qtyOnHand: row.countedQty } : b
          ),
        };
      })
    );

    if (newVarianceMovements.length > 0) {
      setMovements((prev) => [...newVarianceMovements, ...prev]);
    }

    setBannerMessage(
      t(
        `تم اعتماد الجرد الفعلي الأعمى وكشف فروق الانحراف بصافي (${formatEGP(totalNetVarianceMinor, locale)}) وترحيل قيود التسوية.`,
        `Blind stocktake committed! Revealed net variance (${formatEGP(totalNetVarianceMinor, locale)}) and posted ledger adjustments.`
      )
    );
  };

  const movementBadge = (type: MovementType) => {
    switch (type) {
      case 'purchase_in':
        return {
          cls: 'bg-emerald-50 text-emerald-700 border-emerald-200',
          label: t('استلام مشتريات (+)', 'Goods Receipt (+)'),
        };
      case 'prep_production_in':
        return {
          cls: 'bg-teal-50 text-teal-700 border-teal-200',
          label: t('إنتاج تجهيز صباحي (+)', 'Prep Batch In (+)'),
        };
      case 'prep_consumption_out':
        return {
          cls: 'bg-indigo-50 text-indigo-700 border-indigo-200',
          label: t('سحب خامات للتجهيز (-)', 'Prep Raw Out (-)'),
        };
      case 'sale_bom_out':
        return {
          cls: 'bg-slate-100 text-slate-700 border-slate-300',
          label: t('خصم بيع وصفة BOM (-)', 'POS Sale BOM (-)'),
        };
      case 'waste_out':
        return {
          cls: 'bg-rose-50 text-rose-700 border-rose-200',
          label: t('هالك وتوالف معتمد (-)', 'Approved Waste (-)'),
        };
      case 'transfer_in':
        return {
          cls: 'bg-sky-50 text-sky-700 border-sky-200',
          label: t('تحويل بين الفروع', 'Branch Transfer'),
        };
      case 'count_variance_adj':
        return {
          cls: 'bg-amber-50 text-amber-800 border-amber-200',
          label: t('تسوية انحراف جرد أعمى', 'Blind Count Variance'),
        };
    }
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
        <div>
          <div className="flex items-center gap-2 text-emerald-700 text-xs font-bold uppercase tracking-wider mb-1">
            <Package className="w-4 h-4" />
            <span>{t('إدارة المخزون الذكي والرقابة الصارمة', 'Smart Multi-Branch Inventory & Control')}</span>
          </div>
          <h1 className="text-2xl font-extrabold text-slate-900">
            {t(
              'المخزون، محوّل الوحدات الثلاثي، الهالك والجرد الفعلي الأعمى',
              'Inventory, 3-Tier Unit Conversions, Waste & Blind Stocktaking'
            )}
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            {t(
              'تتبع لحظي للخامات الأولية والتجهيزات نصف المصنّعة عبر الفروع بدقة القروش الصحيحة وسجل حركات غير قابل للتعديل.',
              'Real-time tracking of raw materials & prepared sub-recipes across branches with integer piaster valuation.'
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Branch Selector */}
          <div className="flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200">
            {(
              [
                { id: 'all', ar: 'كل الفروع', en: 'All Branches' },
                { id: 'maadi', ar: 'المعادي', en: 'Maadi' },
                { id: 'nasr_city', ar: 'مدينة نصر', en: 'Nasr City' },
              ] as const
            ).map((b) => (
              <button
                key={b.id}
                type="button"
                onClick={() => setSelectedBranch(b.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                  selectedBranch === b.id
                    ? 'bg-white text-emerald-700 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {t(b.ar, b.en)}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setIsWasteModalOpen(true)}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-bold shadow-sm transition"
          >
            <Trash2 className="w-4 h-4" />
            <span>{t('تسجيل هالك / تالف', 'Log Waste')}</span>
          </button>
        </div>
      </div>

      {/* Feedback Banner */}
      {bannerMessage && (
        <div className="flex items-center justify-between gap-3 bg-emerald-50 border border-emerald-200 text-emerald-900 px-4 py-3 rounded-xl text-sm font-semibold">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-emerald-600 shrink-0" />
            <span>{bannerMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setBannerMessage(null)}
            className="text-emerald-700 hover:text-emerald-950 p-1"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
          <div className="flex items-center justify-between text-slate-500 text-xs font-bold mb-2">
            <span>{t('إجمالي تقييم المخزون الحالي', 'Current Stock Valuation')}</span>
            <Building2 className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-extrabold text-slate-900 tabular-nums">
            {formatEGP(kpis.totalValueMinor, locale)}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            {t('بالمتوسط المرجح المتحرك للتكلفة', 'Weighted Moving Average Cost')}
          </div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-amber-200 shadow-sm">
          <div className="flex items-center justify-between text-amber-800 text-xs font-bold mb-2">
            <span>{t('أصناف تحت حد إعادة الطلب', 'Below Reorder Level')}</span>
            <AlertTriangle className="w-4 h-4 text-amber-600" />
          </div>
          <div className="text-2xl font-extrabold text-amber-700 tabular-nums">
            {kpis.lowStockAlerts} {t('تنبيه فرع', 'branch alerts')}
          </div>
          <div className="text-xs text-amber-700/80 mt-1">
            {t('جاهزة للتوريد الآلي في أوامر الشراء', 'Ready for 1-click Auto-PO suggestion')}
          </div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-teal-200 shadow-sm">
          <div className="flex items-center justify-between text-teal-800 text-xs font-bold mb-2">
            <span>{t('التجهيزات نصف المصنّعة (Sub-Recipes)', 'Prepared Sub-Recipes')}</span>
            <ChefHat className="w-4 h-4 text-teal-600" />
          </div>
          <div className="text-2xl font-extrabold text-teal-700 tabular-nums">
            {kpis.prepItemsCount} {t('تجهيزات نشطة', 'active preps')}
          </div>
          <div className="text-xs text-teal-700/80 mt-1">
            {t('تُخصم لحظياً بالجرام والملليلتر وقت البيع', 'Deducted in g/ml at POS sale')}
          </div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-rose-200 shadow-sm">
          <div className="flex items-center justify-between text-rose-800 text-xs font-bold mb-2">
            <span>{t('قيمة الهالك وفروق الجرد المسجلة', 'Recorded Waste & Variance')}</span>
            <Trash2 className="w-4 h-4 text-rose-600" />
          </div>
          <div className="text-2xl font-extrabold text-rose-700 tabular-nums">
            {formatEGP(kpis.wasteMinor, locale)}
          </div>
          <div className="text-xs text-rose-700/80 mt-1">
            {t('موثقة بأثر تدقيقي كامل ورمز المشرف', 'Audited with supervisor PIN')}
          </div>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-2">
        {(
          [
            {
              id: 'stock',
              icon: Layers,
              ar: 'أرصدة الخامات والتجهيزات بالفروع',
              en: 'Branch Stock (Raw & Sub-Recipes)',
            },
            {
              id: 'conversions',
              icon: Scale,
              ar: 'محوّل الوحدات الثلاثي (شراء ← تخزين ← وصفة)',
              en: '3-Tier Unit Conversions',
            },
            {
              id: 'stocktaking',
              icon: ClipboardCheck,
              ar: 'الجرد الفعلي الأعمى وتحليل الانحراف',
              en: 'Blind Periodic Stocktaking',
            },
            {
              id: 'movements',
              icon: History,
              ar: 'دفتر حركات المخزون المحمي (stock_movements)',
              en: 'Immutable Stock Ledger',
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

      {/* TAB 1: STOCK OVERVIEW */}
      {activeTab === 'stock' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-3 bg-slate-50/60">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t('ابحث باسم الخامة، الصوص المجهز، أو كود SKU...', 'Search raw item, sub-recipe, or SKU...')}
                className="w-full ps-9 pe-3 py-2 rounded-xl border border-slate-300 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  { id: 'all', ar: 'الكل', en: 'All Items' },
                  { id: 'raw', ar: 'خامات أولية فقط', en: 'Raw Materials' },
                  { id: 'prep', ar: 'نصف مصنّع / تجهيزات', en: 'Prepared Sub-Recipes' },
                ] as const
              ).map((flt) => (
                <button
                  key={flt.id}
                  type="button"
                  onClick={() => setItemTypeFilter(flt.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition ${
                    itemTypeFilter === flt.id
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                  }`}
                >
                  {t(flt.ar, flt.en)}
                </button>
              ))}

              <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs font-bold cursor-pointer">
                <input
                  type="checkbox"
                  checked={lowStockOnly}
                  onChange={(e) => setLowStockOnly(e.target.checked)}
                  className="rounded text-amber-600 focus:ring-amber-500"
                />
                <span>{t('تحت حد الطلب فقط', 'Below Reorder Only')}</span>
              </label>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm text-start">
              <thead className="bg-slate-100 text-slate-700 text-xs font-bold uppercase">
                <tr>
                  <th className="px-4 py-3 text-start">{t('الصنف المخزني / الكود', 'Item / SKU')}</th>
                  <th className="px-4 py-3 text-start">{t('النوع', 'Classification')}</th>
                  <th className="px-4 py-3 text-start">{t('سلسلة الوحدات (3-Tier)', '3-Tier Units')}</th>
                  <th className="px-4 py-3 text-start">{t('رصيد المعادي', 'Maadi Stock')}</th>
                  <th className="px-4 py-3 text-start">{t('رصيد مدينة نصر', 'Nasr City Stock')}</th>
                  <th className="px-4 py-3 text-start">{t('متوسط تكلفة الوحدة', 'Weighted Avg Cost')}</th>
                  <th className="px-4 py-3 text-end">{t('إجراء سريع', 'Action')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredItems.map((item) => {
                  const maadi = item.branches.find((b) => b.branchId === 'maadi')!;
                  const nasr = item.branches.find((b) => b.branchId === 'nasr_city')!;
                  const maadiLow = maadi.qtyOnHand <= maadi.reorderLevel;
                  const nasrLow = nasr.qtyOnHand <= nasr.reorderLevel;

                  return (
                    <tr key={item.id} className="hover:bg-slate-50/80 transition">
                      <td className="px-4 py-3.5">
                        <div className="font-bold text-slate-900">
                          {locale === 'ar' ? item.nameAr : item.nameEn}
                        </div>
                        <div className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                          {item.sku} • {locale === 'ar' ? item.categoryAr : item.categoryEn}
                        </div>
                      </td>

                      <td className="px-4 py-3.5">
                        {item.isPrepItem ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-teal-50 text-teal-800 border border-teal-200">
                            <ChefHat className="w-3.5 h-3.5" />
                            {t('نصف مصنّع / تجهيزات', 'Prepared Sub-Recipe')}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-slate-100 text-slate-700 border border-slate-200">
                            {t('خامة أولية', 'Raw Material')}
                          </span>
                        )}
                      </td>

                      <td className="px-4 py-3.5 text-xs text-slate-600 tabular-nums">
                        <div className="font-semibold text-slate-800">
                          {locale === 'ar' ? item.purchaseUnitAr : item.purchaseUnitEn} →{' '}
                          {locale === 'ar' ? item.stockUnitAr : item.stockUnitEn} →{' '}
                          {locale === 'ar' ? item.recipeUnitAr : item.recipeUnitEn}
                        </div>
                        <div className="text-slate-500 mt-0.5">
                          1 = {item.purchaseToStockFactor} × {item.stockToRecipeFactor.toLocaleString()}
                        </div>
                      </td>

                      {/* Maadi Column */}
                      <td className="px-4 py-3.5 tabular-nums">
                        <div className="flex items-center gap-2">
                          <span className={`font-extrabold ${maadiLow ? 'text-rose-700' : 'text-slate-900'}`}>
                            {maadi.qtyOnHand} {locale === 'ar' ? item.stockUnitAr : item.stockUnitEn}
                          </span>
                          {maadiLow && (
                            <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-rose-100 text-rose-800 border border-rose-200">
                              {t('تحت حد الطلب', 'Below Reorder')}
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          {t('حد الطلب:', 'Reorder:')} {maadi.reorderLevel} | {t('محجوز:', 'Reserved:')} {maadi.reservedQty}
                        </div>
                      </td>

                      {/* Nasr City Column */}
                      <td className="px-4 py-3.5 tabular-nums">
                        <div className="flex items-center gap-2">
                          <span className={`font-extrabold ${nasrLow ? 'text-rose-700' : 'text-slate-900'}`}>
                            {nasr.qtyOnHand} {locale === 'ar' ? item.stockUnitAr : item.stockUnitEn}
                          </span>
                          {nasrLow && (
                            <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-rose-100 text-rose-800 border border-rose-200">
                              {t('تحت حد الطلب', 'Below Reorder')}
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          {t('حد الطلب:', 'Reorder:')} {nasr.reorderLevel} | {t('محجوز:', 'Reserved:')} {nasr.reservedQty}
                        </div>
                      </td>

                      <td className="px-4 py-3.5 tabular-nums">
                        <div className="font-bold text-emerald-800">
                          {formatEGP(item.avgCostPerStockUnitMinor, locale)} /{' '}
                          {locale === 'ar' ? item.stockUnitAr : item.stockUnitEn}
                        </div>
                        <div className="text-xs text-slate-500">
                          {(item.avgCostPerStockUnitMinor / 100 / item.stockToRecipeFactor).toFixed(3)}{' '}
                          {t('ج.م لكل', 'EGP per')} {locale === 'ar' ? item.recipeUnitAr : item.recipeUnitEn}
                        </div>
                      </td>

                      <td className="px-4 py-3.5 text-end">
                        <button
                          type="button"
                          onClick={() => {
                            setWasteItemId(item.id);
                            setIsWasteModalOpen(true);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold transition"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>{t('تسجيل هالك', 'Waste')}</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: 3-TIER UNIT CONVERSIONS */}
      {activeTab === 'conversions' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Configurator & Live Factor Calculator */}
          <div className="lg:col-span-7 bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-5">
            <div>
              <h2 className="text-lg font-extrabold text-slate-900 flex items-center gap-2">
                <Scale className="w-5 h-5 text-emerald-600" />
                <span>
                  {t(
                    'مُعدّ ومُحاكي سلسلة الوحدات الثلاثية (3-Tier Unit Conversion Engine)',
                    '3-Tier Unit Conversion Configurator & Calculator'
                  )}
                </span>
              </h2>
              <p className="text-xs text-slate-600 mt-1">
                {t(
                  'تشتري المطاعم بالشوال أو الصفيحة، وتخزن وتجرد بالكيلو أو اللتر، وتستهلك في الوصفات بالجرام أو الملليلتر بدقة Numeric(14,6).',
                  'Purchase in bulk sacks/tins, store/count in kg/L, and deduct in BOM recipes in exact g/ml.'
                )}
              </p>
            </div>

            {/* Visual 3-Tier Chain */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-slate-50 p-4 rounded-2xl border border-slate-200">
              <div className="bg-white p-3 rounded-xl border border-slate-200">
                <span className="text-[11px] font-bold text-slate-500 block mb-1">
                  {t('1. وحدة الشراء (Purchase Unit)', '1. Purchase Unit')}
                </span>
                <input
                  type="text"
                  value={calcPurchaseUnit}
                  onChange={(e) => setCalcPurchaseUnit(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-sm font-bold text-slate-900"
                />
                <div className="text-[11px] text-emerald-700 font-semibold mt-1.5 tabular-nums">
                  1 × {calcPurchaseUnit}
                </div>
              </div>

              <div className="bg-white p-3 rounded-xl border border-emerald-200">
                <span className="text-[11px] font-bold text-emerald-700 block mb-1">
                  {t('2. وحدة التخزين والجرد (Stock Unit)', '2. Stock & Count Unit')}
                </span>
                <input
                  type="text"
                  value={calcStockUnit}
                  onChange={(e) => setCalcStockUnit(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-sm font-bold text-slate-900"
                />
                <div className="flex items-center gap-1.5 mt-1.5 text-xs">
                  <span className="text-slate-500">{t('معامل:', 'Factor:')}</span>
                  <input
                    type="number"
                    min={0.0001}
                    step="any"
                    value={calcP2SFactor}
                    onChange={(e) => setCalcP2SFactor(parseFloat(e.target.value) || 1)}
                    className="w-20 px-2 py-0.5 rounded border border-emerald-300 font-bold tabular-nums text-emerald-800"
                  />
                </div>
              </div>

              <div className="bg-white p-3 rounded-xl border border-indigo-200">
                <span className="text-[11px] font-bold text-indigo-700 block mb-1">
                  {t('3. وحدة الوصفة الدقيقة (Recipe Unit)', '3. Recipe BOM Unit')}
                </span>
                <input
                  type="text"
                  value={calcRecipeUnit}
                  onChange={(e) => setCalcRecipeUnit(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-sm font-bold text-slate-900"
                />
                <div className="flex items-center gap-1.5 mt-1.5 text-xs">
                  <span className="text-slate-500">{t('معامل:', 'Factor:')}</span>
                  <input
                    type="number"
                    min={0.0001}
                    step="any"
                    value={calcS2RFactor}
                    onChange={(e) => setCalcS2RFactor(parseFloat(e.target.value) || 1)}
                    className="w-24 px-2 py-0.5 rounded border border-indigo-300 font-bold tabular-nums text-indigo-800"
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {t('اسم الخامة', 'Material Name')}
                </label>
                <input
                  type="text"
                  value={calcItemName}
                  onChange={(e) => setCalcItemName(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {t('سعر فاتورة وحدة الشراء (ج.م)', 'Purchase Unit Price (EGP)')}
                </label>
                <input
                  type="number"
                  min={1}
                  value={calcPurchasePriceEGP}
                  onChange={(e) => setCalcPurchasePriceEGP(parseFloat(e.target.value) || 0)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-bold tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {t(`استهلاك الطبق التجريبي (${calcRecipeUnit})`, `Sample Dish Qty (${calcRecipeUnit})`)}
                </label>
                <input
                  type="number"
                  min={1}
                  value={calcSampleRecipeQty}
                  onChange={(e) => setCalcSampleRecipeQty(parseFloat(e.target.value) || 0)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-bold tabular-nums"
                />
              </div>
            </div>

            {/* Live Resulting Math Box */}
            <div className="bg-emerald-950 text-white p-4 rounded-2xl space-y-2.5">
              <div className="text-xs font-bold text-emerald-300 uppercase">
                {t('نتيجة الحساب اللحظي بالقروش الصحيحة', 'Live Exact Conversion & Piaster Breakdown')}
              </div>
              <div className="text-sm font-bold tabular-nums">
                1 {calcPurchaseUnit} = {calcP2SFactor.toLocaleString()} {calcStockUnit} ={' '}
                <span className="text-amber-300">
                  {conversionMath.totalRecipeUnitsPerPurchase.toLocaleString()} {calcRecipeUnit}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-emerald-800/80 text-xs tabular-nums">
                <div>
                  <span className="text-emerald-300 block">{t('تكلفة وحدة التخزين:', 'Stock Unit Cost:')}</span>
                  <span className="text-base font-extrabold">
                    {formatEGP(conversionMath.stockUnitCostMinor, locale)} / {calcStockUnit}
                  </span>
                </div>
                <div>
                  <span className="text-emerald-300 block">{t('الخصم المخزني للطبق:', 'Stock Deducted:')}</span>
                  <span className="text-base font-extrabold">
                    {conversionMath.stockDeductedForPortion.toFixed(4)} {calcStockUnit}
                  </span>
                </div>
                <div>
                  <span className="text-emerald-300 block">{t('تكلفة حصة الطبق:', 'Exact Portion Cost:')}</span>
                  <span className="text-base font-extrabold text-amber-300">
                    {formatEGP(conversionMath.portionCostMinor, locale)} ({conversionMath.portionCostMinor} {t('قرش', 'pt')})
                  </span>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={handleSaveConversionRule}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold shadow-sm transition"
            >
              <Plus className="w-4 h-4" />
              <span>{t('حفظ سلسلة تحويل الوحدات', 'Save 3-Tier Conversion Chain')}</span>
            </button>
          </div>

          {/* Saved Rules Directory */}
          <div className="lg:col-span-5 bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
            <h3 className="text-base font-extrabold text-slate-900">
              {t('سلاسل التحويل القياسية المفعّلة بالمطعم', 'Active Conversion Chains')}
            </h3>
            <div className="space-y-3">
              {conversions.map((rule) => {
                const totalUnits = rule.purchaseToStockFactor * rule.stockToRecipeFactor;
                const stockCostMinor = Math.round(
                  rule.samplePurchasePriceMinor / rule.purchaseToStockFactor
                );
                return (
                  <div
                    key={rule.id}
                    onClick={() => {
                      setCalcItemName(rule.itemNameAr);
                      setCalcPurchaseUnit(rule.purchaseUnitAr);
                      setCalcStockUnit(rule.stockUnitAr);
                      setCalcRecipeUnit(rule.recipeUnitAr);
                      setCalcP2SFactor(rule.purchaseToStockFactor);
                      setCalcS2RFactor(rule.stockToRecipeFactor);
                      setCalcPurchasePriceEGP(rule.samplePurchasePriceMinor / 100);
                    }}
                    className="p-4 rounded-xl border border-slate-200 hover:border-emerald-400 cursor-pointer transition bg-slate-50/50"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-slate-900 text-sm">
                        {locale === 'ar' ? rule.itemNameAr : rule.itemNameEn}
                      </span>
                      <ArrowRightLeft className="w-4 h-4 text-emerald-600" />
                    </div>
                    <div className="text-xs text-slate-700 font-semibold mt-2 tabular-nums">
                      {locale === 'ar' ? rule.purchaseUnitAr : rule.purchaseUnitEn} →{' '}
                      <span className="text-emerald-700">
                        {rule.purchaseToStockFactor} {locale === 'ar' ? rule.stockUnitAr : rule.stockUnitEn}
                      </span>{' '}
                      →{' '}
                      <span className="text-indigo-700">
                        {totalUnits.toLocaleString()} {locale === 'ar' ? rule.recipeUnitAr : rule.recipeUnitEn}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 mt-1 tabular-nums">
                      {t('متوسط تكلفة التخزين:', 'Avg Stock Cost:')} {formatEGP(stockCostMinor, locale)} /{' '}
                      {locale === 'ar' ? rule.stockUnitAr : rule.stockUnitEn}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: BLIND PERIODIC STOCKTAKING */}
      {activeTab === 'stocktaking' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="p-5 border-b border-slate-200 bg-slate-50 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-100 text-amber-900 text-xs font-bold mb-1.5">
                <Lock className="w-3.5 h-3.5" />
                <span>
                  {blindCountSubmitted
                    ? t('تم الاعتماد وكشف الفروق المحاسبية', 'Committed — Variance Unlocked')
                    : t('وضع الجرد الأعمى نشط: الرصيد الدفتري مخفي عن القائم بالجرد', 'Blind Mode Active: Book Stock Hidden')}
                </span>
              </div>
              <h2 className="text-lg font-extrabold text-slate-900">
                {t('جلسة الجرد الفعلي الأعمى (Blind Periodic Stocktaking)', 'Blind Periodic Stocktaking')}
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                {t(
                  'يُدخل أمين المخزن العدد الفعلي دون رؤية الرصيد النظري لمنع التلاعب، وفور الاعتماد يكشف النظام الانحراف بالكمية والجنيه.',
                  'Staff enter physical counts blindly without seeing theoretical book stock; committing reveals exact qty & EGP variance.'
                )}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <select
                value={blindBranch}
                disabled={blindCountSubmitted}
                onChange={(e) => setBlindBranch(e.target.value as 'maadi' | 'nasr_city')}
                className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm font-bold"
              >
                <option value="maadi">{t('فرع المعادي', 'Maadi Branch')}</option>
                <option value="nasr_city">{t('فرع مدينة نصر', 'Nasr City Branch')}</option>
              </select>

              {!blindCountSubmitted ? (
                <button
                  type="button"
                  onClick={handleCommitBlindCount}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold shadow-sm transition"
                >
                  <Check className="w-4 h-4" />
                  <span>{t('اعتماد الجرد وكشف فروق الانحراف', 'Submit Count & Reveal Variance')}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setBlindCountSubmitted(false)}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-900 text-white text-sm font-bold transition"
                >
                  <RefreshCw className="w-4 h-4" />
                  <span>{t('بدء جلسة جرد أعمى جديدة', 'Start New Blind Count')}</span>
                </button>
              )}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm text-start">
              <thead className="bg-slate-100 text-slate-700 text-xs font-bold uppercase">
                <tr>
                  <th className="px-4 py-3 text-start">{t('الصنف (خامة / نصف مصنّع)', 'Item')}</th>
                  <th className="px-4 py-3 text-start">{t('وحدة الجرد', 'Stock Unit')}</th>
                  <th className="px-4 py-3 text-start">{t('الرصيد الفعلي المعدود', 'Physical Count')}</th>
                  <th className="px-4 py-3 text-start">{t('الرصيد الدفتري النظري', 'Theoretical Book Qty')}</th>
                  <th className="px-4 py-3 text-start">{t('الانحراف بالكمية', 'Qty Variance')}</th>
                  <th className="px-4 py-3 text-start">{t('قيمة الانحراف (ج.م)', 'Financial Variance')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {stocktakingRows.map((row) => {
                  const hasDeficit = row.varianceQty < 0;
                  const hasSurplus = row.varianceQty > 0;
                  return (
                    <tr key={row.item.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 font-bold text-slate-900">
                        {locale === 'ar' ? row.item.nameAr : row.item.nameEn}
                      </td>
                      <td className="px-4 py-3 text-slate-600">
                        {locale === 'ar' ? row.item.stockUnitAr : row.item.stockUnitEn}
                      </td>
                      <td className="px-4 py-3">
                        <input
                          type="number"
                          step="0.1"
                          disabled={blindCountSubmitted}
                          value={row.enteredStr}
                          onChange={(e) =>
                            setPhysicalCounts((prev) => ({
                              ...prev,
                              [row.item.id]: e.target.value,
                            }))
                          }
                          className="w-28 px-3 py-1.5 rounded-lg border border-slate-300 font-extrabold tabular-nums text-slate-900 disabled:bg-slate-100"
                        />
                      </td>
                      <td className="px-4 py-3 tabular-nums">
                        {blindCountSubmitted ? (
                          <span className="font-bold text-slate-800">{row.bookQty}</span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-400 bg-slate-100 px-2.5 py-1 rounded-md">
                            <Lock className="w-3 h-3" />
                            {t('مخفي أثناء العد الأعمى', 'Hidden during blind count')}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 tabular-nums">
                        {blindCountSubmitted ? (
                          <span
                            className={`font-extrabold ${
                              hasDeficit
                                ? 'text-rose-700'
                                : hasSurplus
                                ? 'text-emerald-700'
                                : 'text-slate-500'
                            }`}
                          >
                            {row.varianceQty > 0 ? `+${row.varianceQty}` : row.varianceQty}{' '}
                            {locale === 'ar' ? row.item.stockUnitAr : row.item.stockUnitEn}
                          </span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3 tabular-nums">
                        {blindCountSubmitted ? (
                          <span
                            className={`inline-flex items-center px-2.5 py-1 rounded-lg text-xs font-extrabold ${
                              hasDeficit
                                ? 'bg-rose-50 text-rose-800 border border-rose-200'
                                : hasSurplus
                                ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {row.varianceMinor === 0
                              ? t('مطابق 100%', 'Exact Match')
                              : formatEGP(row.varianceMinor, locale)}
                          </span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              {blindCountSubmitted && (
                <tfoot className="bg-slate-900 text-white font-bold">
                  <tr>
                    <td colSpan={5} className="px-4 py-3 text-start">
                      {t('صافي فروق الجرد المالي للجلسة:', 'Total Net Session Financial Variance:')}
                    </td>
                    <td className="px-4 py-3 tabular-nums text-amber-300">
                      {formatEGP(totalNetVarianceMinor, locale)}
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </div>
      )}

      {/* TAB 4: IMMUTABLE STOCK MOVEMENTS LEDGER */}
      {activeTab === 'movements' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="p-4 border-b border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Lock className="w-4 h-4 text-emerald-700" />
              <span className="text-sm font-extrabold text-slate-900">
                {t(
                  'دفتر حركات المخزون غير القابل للتعديل (Immutable PostgreSQL Ledger)',
                  'Immutable Stock Movements Ledger'
                )}
              </span>
            </div>

            <select
              value={movementFilter}
              onChange={(e) => setMovementFilter(e.target.value as 'all' | MovementType)}
              className="px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-bold"
            >
              <option value="all">{t('جميع أنواع الحركات', 'All Movement Types')}</option>
              <option value="purchase_in">{t('استلام مشتريات', 'Goods Receipt')}</option>
              <option value="prep_production_in">{t('إنتاج تجهيز صباحي', 'Prep Production In')}</option>
              <option value="prep_consumption_out">{t('سحب خامات للتجهيز', 'Prep Raw Consumption')}</option>
              <option value="sale_bom_out">{t('خصم مبيعات الوصفات', 'POS BOM Sale')}</option>
              <option value="waste_out">{t('هالك وتوالف', 'Waste Logs')}</option>
              <option value="count_variance_adj">{t('تسويات الجرد الأعمى', 'Blind Count Variance')}</option>
            </select>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm text-start">
              <thead className="bg-slate-100 text-slate-700 text-xs font-bold uppercase">
                <tr>
                  <th className="px-4 py-3 text-start">{t('التوقيت والمرجع', 'Timestamp & Ref')}</th>
                  <th className="px-4 py-3 text-start">{t('الفرع والصنف', 'Branch & Item')}</th>
                  <th className="px-4 py-3 text-start">{t('نوع الحركة', 'Movement Type')}</th>
                  <th className="px-4 py-3 text-start">{t('التغير بالكمية', 'Qty Delta')}</th>
                  <th className="px-4 py-3 text-start">{t('الرصيد بعد الحركة', 'Balance After')}</th>
                  <th className="px-4 py-3 text-start">{t('الأثر المالي', 'Financial Impact')}</th>
                  <th className="px-4 py-3 text-start">{t('المسؤول والملاحظات', 'Actor & Notes')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {movements
                  .filter((m) => movementFilter === 'all' || m.movementType === movementFilter)
                  .map((mov) => {
                    const badge = movementBadge(mov.movementType);
                    const impactMinor = Math.round(Math.abs(mov.qtyDelta) * mov.unitCostMinor);
                    return (
                      <tr key={mov.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3 tabular-nums">
                          <div className="font-bold text-slate-900 font-mono text-xs">{mov.referenceCode}</div>
                          <div className="text-xs text-slate-500">{mov.createdAt}</div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-bold text-slate-900">
                            {locale === 'ar' ? mov.itemNameAr : mov.itemNameEn}
                          </div>
                          <div className="text-xs text-slate-500">
                            {locale === 'ar' ? mov.branchNameAr : mov.branchNameEn}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <span className={`inline-block px-2.5 py-1 rounded-full text-xs font-bold border ${badge.cls}`}>
                            {badge.label}
                          </span>
                        </td>
                        <td className="px-4 py-3 tabular-nums">
                          <span className={`font-extrabold ${mov.qtyDelta >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                            {mov.qtyDelta > 0 ? `+${mov.qtyDelta}` : mov.qtyDelta}{' '}
                            {locale === 'ar' ? mov.stockUnitAr : mov.stockUnitEn}
                          </span>
                        </td>
                        <td className="px-4 py-3 tabular-nums font-semibold text-slate-800">
                          {mov.balanceAfter} {locale === 'ar' ? mov.stockUnitAr : mov.stockUnitEn}
                        </td>
                        <td className="px-4 py-3 tabular-nums font-bold text-slate-900">
                          {formatEGP(impactMinor, locale)}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600">
                          <div className="font-bold text-slate-800">
                            {locale === 'ar' ? mov.actorAr : mov.actorEn}
                          </div>
                          {mov.noteAr && <div className="text-slate-500 mt-0.5">{mov.noteAr}</div>}
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* WASTE LOG MODAL */}
      {isWasteModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl max-w-lg w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div className="flex items-center gap-2 text-rose-700 font-extrabold text-lg">
                <Trash2 className="w-5 h-5" />
                <span>{t('تسجيل محضر هالك وتوالف مخزني', 'Record Inventory Waste Log')}</span>
              </div>
              <button
                type="button"
                onClick={() => setIsWasteModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleRecordWaste} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {t('الفرع', 'Branch')}
                  </label>
                  <select
                    value={wasteBranch}
                    onChange={(e) => setWasteBranch(e.target.value as 'maadi' | 'nasr_city')}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-semibold"
                  >
                    <option value="maadi">{t('فرع المعادي', 'Maadi Branch')}</option>
                    <option value="nasr_city">{t('فرع مدينة نصر', 'Nasr City Branch')}</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {t('سبب الهالك الإلزامي', 'Mandatory Waste Reason')}
                  </label>
                  <select
                    value={wasteReason}
                    onChange={(e) =>
                      setWasteReason(
                        e.target.value as 'damaged' | 'expired' | 'prep_error' | 'staff_meal'
                      )
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-semibold"
                  >
                    <option value="prep_error">{t('خطأ تحضير / احتراق بالمطبخ', 'Kitchen Prep Error')}</option>
                    <option value="damaged">{t('تالف / سوء تخزين', 'Damaged Stock')}</option>
                    <option value="expired">{t('منتهي الصلاحية', 'Expired Stock')}</option>
                    <option value="staff_meal">{t('وجبات عاملين', 'Staff Meal')}</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {t('الصنف (خامة أولية أو تجهيز نصف مصنّع)', 'Item (Raw or Prepared Sub-Recipe)')}
                </label>
                <select
                  value={wasteItemId}
                  onChange={(e) => setWasteItemId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-semibold"
                >
                  {items.map((it) => (
                    <option key={it.id} value={it.id}>
                      {locale === 'ar' ? it.nameAr : it.nameEn} ({locale === 'ar' ? it.stockUnitAr : it.stockUnitEn})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {t('الكمية التالفة بوحدة التخزين', 'Wasted Quantity')}
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min={0.01}
                    required
                    value={wasteQty}
                    onChange={(e) => setWasteQty(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-bold tabular-nums"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {t('رمز اعتماد المشرف (Supervisor PIN)', 'Supervisor PIN')}
                  </label>
                  <input
                    type="password"
                    required
                    value={supervisorPin}
                    onChange={(e) => setSupervisorPin(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-mono tabular-nums"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {t('ملاحظات توضيحية للتدقيق', 'Audit Notes')}
                </label>
                <input
                  type="text"
                  value={wasteNote}
                  onChange={(e) => setWasteNote(e.target.value)}
                  placeholder={t('مثال: سقوط عبوة صوص أثناء ضغط الغداء...', 'e.g. Dropped sauce container during rush...')}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsWasteModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 text-sm font-bold"
                >
                  {t('إلغاء', 'Cancel')}
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-bold shadow-sm"
                >
                  {t('اعتماد وخصم الهالك فوراً', 'Approve & Deduct Waste')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
