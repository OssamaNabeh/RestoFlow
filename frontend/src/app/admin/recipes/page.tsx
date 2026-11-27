'use client';

import React, { useState, useMemo, useEffect } from 'react';
import {
  ChefHat,
  Flame,
  AlertTriangle,
  Plus,
  Trash2,
  CheckCircle2,
  Sliders,
  Layers,
  TrendingUp,
  Play,
  Sparkles,
} from 'lucide-react';
import { formatEGP } from '@/lib/money';
import { useI18n } from '@/lib/i18n';
import { apiRequest } from '@/lib/api';

type RecipeTab = 'builder' | 'prep_batches' | 'costing_alerts';
type ModifierActionType = 'add' | 'remove' | 'multiply';

interface IngredientCatalogOption {
  id: string;
  nameAr: string;
  nameEn: string;
  isPrepSubRecipe: boolean;
  recipeUnitAr: string;
  recipeUnitEn: string;
  costPerRecipeUnitPiasters: number; // e.g. 39.5 piasters per gram
}

interface RecipeIngredientLine {
  id: string;
  ingredientId: string;
  qtyInRecipeUnit: number;
  wastePct: number; // e.g., 12% cooking/trimming loss
}

interface ModifierInventoryRule {
  id: string;
  modifierNameAr: string;
  modifierNameEn: string;
  actionType: ModifierActionType;
  ingredientId: string;
  qtyOrFactor: number; // +30g for add, -20g for remove, 2 for multiply
  extraPriceMinor: number;
  simulatedSelected: boolean;
}

interface RecipeDefinition {
  id: string;
  code: string;
  targetType: 'menu_item' | 'sub_recipe_prep';
  nameAr: string;
  nameEn: string;
  yieldLabelAr: string;
  yieldLabelEn: string;
  directSalePriceMinor: number;
  talabatSalePriceMinor: number;
  previousCostMinor: number;
  targetFoodCostPct: number;
  ingredients: RecipeIngredientLine[];
  modifierRules: ModifierInventoryRule[];
}

interface PrepBatchLog {
  id: string;
  batchCode: string;
  createdAt: string;
  branchAr: string;
  branchEn: string;
  subRecipeNameAr: string;
  subRecipeNameEn: string;
  producedLitersOrKg: number;
  unitAr: string;
  unitEn: string;
  totalBatchCostMinor: number;
  unitCostPerMlOrGramPiasters: number;
  chefName: string;
  deductedSummaryAr: string;
}

const INGREDIENT_CATALOG: IngredientCatalogOption[] = [
  {
    id: 'ing-beef-patty',
    nameAr: 'لحم بقري بلدي مفروم طازج',
    nameEn: 'Fresh Local Ground Beef',
    isPrepSubRecipe: false,
    recipeUnitAr: 'جم',
    recipeUnitEn: 'g',
    costPerRecipeUnitPiasters: 41.5, // 415 EGP/kg after recent supplier hike!
  },
  {
    id: 'ing-shawarma-prep',
    nameAr: 'شاورما دجاج متبلة جاهزة (نصف مصنّع)',
    nameEn: 'Marinated Chicken Shawarma (Sub-Recipe)',
    isPrepSubRecipe: true,
    recipeUnitAr: 'جم',
    recipeUnitEn: 'g',
    costPerRecipeUnitPiasters: 22.4,
  },
  {
    id: 'ing-toumeya-prep',
    nameAr: 'صوص الثومية السري الجاهز (نصف مصنّع)',
    nameEn: 'Signature Garlic Toumeya (Sub-Recipe)',
    isPrepSubRecipe: true,
    recipeUnitAr: 'مل',
    recipeUnitEn: 'ml',
    costPerRecipeUnitPiasters: 7.8,
  },
  {
    id: 'ing-cheddar',
    nameAr: 'جبنة شيدر أحمر مستورد',
    nameEn: 'Imported Red Cheddar',
    isPrepSubRecipe: false,
    recipeUnitAr: 'جم',
    recipeUnitEn: 'g',
    costPerRecipeUnitPiasters: 56.0, // 560 EGP/kg after import surge
  },
  {
    id: 'ing-brioche',
    nameAr: 'خبز بريوش طازج بالزبدة',
    nameEn: 'Butter Brioche Bun',
    isPrepSubRecipe: false,
    recipeUnitAr: 'قطعة',
    recipeUnitEn: 'pc',
    costPerRecipeUnitPiasters: 850,
  },
  {
    id: 'ing-saj-bread',
    nameAr: 'خبز صاج سوري طازج',
    nameEn: 'Fresh Syrian Saj Bread',
    isPrepSubRecipe: false,
    recipeUnitAr: 'رغيف',
    recipeUnitEn: 'loaf',
    costPerRecipeUnitPiasters: 350,
  },
  {
    id: 'ing-onion',
    nameAr: 'بصل أحمر حلقات طازج',
    nameEn: 'Fresh Red Onion Rings',
    isPrepSubRecipe: false,
    recipeUnitAr: 'جم',
    recipeUnitEn: 'g',
    costPerRecipeUnitPiasters: 3.5,
  },
  {
    id: 'ing-mayo-raw',
    nameAr: 'مايونيز خام أساسي',
    nameEn: 'Base Raw Mayonnaise',
    isPrepSubRecipe: false,
    recipeUnitAr: 'جم',
    recipeUnitEn: 'g',
    costPerRecipeUnitPiasters: 11.5,
  },
  {
    id: 'ing-garlic-raw',
    nameAr: 'ثوم بلدي مقشر طازج',
    nameEn: 'Peeled Fresh Garlic',
    isPrepSubRecipe: false,
    recipeUnitAr: 'جم',
    recipeUnitEn: 'g',
    costPerRecipeUnitPiasters: 9.0,
  },
  {
    id: 'ing-oil-raw',
    nameAr: 'زيت عباد شمس نقي',
    nameEn: 'Pure Sunflower Oil',
    isPrepSubRecipe: false,
    recipeUnitAr: 'مل',
    recipeUnitEn: 'ml',
    costPerRecipeUnitPiasters: 9.2,
  },
];

const INITIAL_RECIPES: RecipeDefinition[] = [
  {
    id: 'rcp-smash-burger',
    code: 'BOM-BRG-01',
    targetType: 'menu_item',
    nameAr: 'كلاسيك سماش برجر المحروسة',
    nameEn: 'El-Mahrousa Classic Smash Burger',
    yieldLabelAr: 'ساندوتش واحد جاهز للبيع',
    yieldLabelEn: '1 Ready Sandwich',
    directSalePriceMinor: 21500, // 215.00 EGP — note: high beef & cheddar pushes food cost > 35%!
    talabatSalePriceMinor: 26500,
    previousCostMinor: 6850,
    targetFoodCostPct: 35,
    ingredients: [
      { id: 'ln-1', ingredientId: 'ing-beef-patty', qtyInRecipeUnit: 150, wastePct: 12 },
      { id: 'ln-2', ingredientId: 'ing-cheddar', qtyInRecipeUnit: 25, wastePct: 0 },
      { id: 'ln-3', ingredientId: 'ing-brioche', qtyInRecipeUnit: 1, wastePct: 0 },
      { id: 'ln-4', ingredientId: 'ing-onion', qtyInRecipeUnit: 20, wastePct: 10 },
      { id: 'ln-5', ingredientId: 'ing-toumeya-prep', qtyInRecipeUnit: 25, wastePct: 0 },
    ],
    modifierRules: [
      {
        id: 'mod-extra-cheese',
        modifierNameAr: 'جبنة شيدر زيادة (+30 جم)',
        modifierNameEn: 'Extra Cheddar (+30g)',
        actionType: 'add',
        ingredientId: 'ing-cheddar',
        qtyOrFactor: 30,
        extraPriceMinor: 3000,
        simulatedSelected: false,
      },
      {
        id: 'mod-no-onion',
        modifierNameAr: 'بدون بصل (إلغاء خصم 20 جم)',
        modifierNameEn: 'No Onion (Cancel 20g deduction)',
        actionType: 'remove',
        ingredientId: 'ing-onion',
        qtyOrFactor: 20,
        extraPriceMinor: 0,
        simulatedSelected: false,
      },
      {
        id: 'mod-double-patty',
        modifierNameAr: 'دبل برجر (مضاعفة اللحم ×2)',
        modifierNameEn: 'Double Burger (Multiply Beef ×2)',
        actionType: 'multiply',
        ingredientId: 'ing-beef-patty',
        qtyOrFactor: 2,
        extraPriceMinor: 8500,
        simulatedSelected: false,
      },
    ],
  },
  {
    id: 'rcp-shawarma-saj',
    code: 'BOM-SHW-02',
    targetType: 'menu_item',
    nameAr: 'ساندوتش شاورما فراخ سوري لارج',
    nameEn: 'Large Syrian Chicken Shawarma Wrap',
    yieldLabelAr: 'ساندوتش لارج جاهز',
    yieldLabelEn: '1 Large Wrap',
    directSalePriceMinor: 14500, // 145.00 EGP
    talabatSalePriceMinor: 18000,
    previousCostMinor: 4100,
    targetFoodCostPct: 35,
    ingredients: [
      { id: 'ln-s1', ingredientId: 'ing-shawarma-prep', qtyInRecipeUnit: 160, wastePct: 5 },
      { id: 'ln-s2', ingredientId: 'ing-toumeya-prep', qtyInRecipeUnit: 35, wastePct: 0 },
      { id: 'ln-s3', ingredientId: 'ing-saj-bread', qtyInRecipeUnit: 1, wastePct: 0 },
    ],
    modifierRules: [
      {
        id: 'mod-extra-toum',
        modifierNameAr: 'تومية زيادة (+30 مل)',
        modifierNameEn: 'Extra Toumeya (+30ml)',
        actionType: 'add',
        ingredientId: 'ing-toumeya-prep',
        qtyOrFactor: 30,
        extraPriceMinor: 1500,
        simulatedSelected: false,
      },
    ],
  },
  {
    id: 'rcp-toumeya-sub',
    code: 'SUB-SAU-10L',
    targetType: 'sub_recipe_prep',
    nameAr: 'صوص الثومية السري — دفعة تحضير 10 لتر (Sub-Recipe)',
    nameEn: 'Signature Garlic Toumeya — 10L Prep Batch',
    yieldLabelAr: 'ينتج 10 لتر (10,000 مل) جاهز بالمخزن',
    yieldLabelEn: 'Yields 10L (10,000 ml) in Stock',
    directSalePriceMinor: 0,
    talabatSalePriceMinor: 0,
    previousCostMinor: 74000,
    targetFoodCostPct: 35,
    ingredients: [
      { id: 'ln-t1', ingredientId: 'ing-mayo-raw', qtyInRecipeUnit: 3000, wastePct: 2 },
      { id: 'ln-t2', ingredientId: 'ing-oil-raw', qtyInRecipeUnit: 4000, wastePct: 0 },
      { id: 'ln-t3', ingredientId: 'ing-garlic-raw', qtyInRecipeUnit: 650, wastePct: 8 },
    ],
    modifierRules: [],
  },
];

const INITIAL_PREP_BATCHES: PrepBatchLog[] = [
  {
    id: 'pb-1',
    batchCode: 'PREP-2026-089',
    createdAt: 'اليوم 08:30 ص',
    branchAr: 'فرع المعادي',
    branchEn: 'Maadi Branch',
    subRecipeNameAr: 'صوص الثومية السري الجاهز',
    subRecipeNameEn: 'Signature Garlic Toumeya',
    producedLitersOrKg: 10,
    unitAr: 'لتر (10,000 مل)',
    unitEn: 'L (10,000 ml)',
    totalBatchCostMinor: 78200,
    unitCostPerMlOrGramPiasters: 7.82,
    chefName: 'الشيف محمود عبد السلام',
    deductedSummaryAr: 'خصم 3.06 كجم مايونيز خام + 4.00 لتر زيت + 702 جم ثوم مقشر',
  },
];

export default function AdminRecipesPage() {
  const { locale, t } = useI18n();
  const [activeTab, setActiveTab] = useState<RecipeTab>('builder');
  const [recipes, setRecipes] = useState<RecipeDefinition[]>(INITIAL_RECIPES);
  const [selectedRecipeId, setSelectedRecipeId] = useState<string>(INITIAL_RECIPES[0].id);
  const [supplierInflationPct, setSupplierInflationPct] = useState<number>(0);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);

  // Add Ingredient Form
  const [newIngId, setNewIngId] = useState<string>(INGREDIENT_CATALOG[0].id);
  const [newIngQty, setNewIngQty] = useState<string>('30');
  const [newIngWaste, setNewIngWaste] = useState<string>('5');

  // Add Modifier Rule Form
  const [newModName, setNewModName] = useState<string>('');
  const [newModAction, setNewModAction] = useState<ModifierActionType>('add');
  const [newModIngId, setNewModIngId] = useState<string>('ing-cheddar');
  const [newModQty, setNewModQty] = useState<string>('25');
  const [newModExtraPriceEGP, setNewModExtraPriceEGP] = useState<string>('25');

  // Morning Prep Batch Form
  const [prepBranch, setPrepBranch] = useState<'maadi' | 'nasr_city'>('maadi');
  const [prepTargetSubRecipe, setPrepTargetSubRecipe] = useState<'toumeya' | 'shawarma'>('toumeya');
  const [prepBatchQty, setPrepBatchQty] = useState<number>(15);
  const [prepChef, setPrepChef] = useState<string>('الشيف محمود عبد السلام');
  const [prepBatches, setPrepBatches] = useState<PrepBatchLog[]>(INITIAL_PREP_BATCHES);

  useEffect(() => {
    apiRequest('/inventory/dish-costing', { fallbackData: null }).catch(() => {});
  }, []);

  const inflationMultiplier = 1 + supplierInflationPct / 100;

  const computeRecipeMetrics = (recipe: RecipeDefinition) => {
    let totalCostPiasters = 0;
    let extraSaleMinor = 0;

    const lineBreakdowns = recipe.ingredients.map((line) => {
      const ing = INGREDIENT_CATALOG.find((c) => c.id === line.ingredientId) || INGREDIENT_CATALOG[0];
      let effectiveNetQty = line.qtyInRecipeUnit;

      // Apply simulated active modifier rules on matching ingredient
      for (const mod of recipe.modifierRules) {
        if (!mod.simulatedSelected || mod.ingredientId !== line.ingredientId) continue;
        if (mod.actionType === 'remove') {
          effectiveNetQty = Math.max(0, effectiveNetQty - mod.qtyOrFactor);
        } else if (mod.actionType === 'multiply') {
          effectiveNetQty = effectiveNetQty * mod.qtyOrFactor;
        }
      }

      const grossQtyWithWaste = effectiveNetQty * (1 + line.wastePct / 100);
      const unitCostInflated = ing.costPerRecipeUnitPiasters * inflationMultiplier;
      const lineCostMinor = Math.round(grossQtyWithWaste * unitCostInflated);
      totalCostPiasters += lineCostMinor;

      return {
        line,
        ing,
        effectiveNetQty,
        grossQtyWithWaste,
        lineCostMinor,
      };
    });

    // Add 'add' type modifiers even if ingredient wasn't in base lines or as extra portion
    for (const mod of recipe.modifierRules) {
      if (!mod.simulatedSelected) continue;
      extraSaleMinor += mod.extraPriceMinor;
      if (mod.actionType === 'add') {
        const ing = INGREDIENT_CATALOG.find((c) => c.id === mod.ingredientId) || INGREDIENT_CATALOG[0];
        totalCostPiasters += Math.round(
          mod.qtyOrFactor * ing.costPerRecipeUnitPiasters * inflationMultiplier
        );
      }
    }

    const effectiveDirectPriceMinor = recipe.directSalePriceMinor + extraSaleMinor;
    const foodCostPct =
      effectiveDirectPriceMinor > 0
        ? (totalCostPiasters / effectiveDirectPriceMinor) * 100
        : 0;
    const grossProfitMinor = effectiveDirectPriceMinor - totalCostPiasters;
    const suggestedPriceMinor =
      recipe.targetType === 'menu_item'
        ? Math.ceil(totalCostPiasters / (recipe.targetFoodCostPct / 100) / 500) * 500
        : 0;

    return {
      lineBreakdowns,
      totalCostMinor: totalCostPiasters,
      effectiveDirectPriceMinor,
      foodCostPct,
      grossProfitMinor,
      isEroded: recipe.targetType === 'menu_item' && foodCostPct > recipe.targetFoodCostPct,
      suggestedPriceMinor,
    };
  };

  const selectedRecipe = useMemo(
    () => recipes.find((r) => r.id === selectedRecipeId) || recipes[0],
    [recipes, selectedRecipeId]
  );

  const selectedMetrics = useMemo(
    () => computeRecipeMetrics(selectedRecipe),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selectedRecipe, supplierInflationPct]
  );

  const erodedDishes = useMemo(() => {
    return recipes
      .filter((r) => r.targetType === 'menu_item')
      .map((r) => ({ recipe: r, metrics: computeRecipeMetrics(r) }))
      .filter((x) => x.metrics.isEroded);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recipes, supplierInflationPct]);

  const handleAddIngredient = (e: React.FormEvent) => {
    e.preventDefault();
    const qty = parseFloat(newIngQty);
    const waste = parseFloat(newIngWaste) || 0;
    if (Number.isNaN(qty) || qty <= 0) return;

    setRecipes((prev) =>
      prev.map((r) =>
        r.id !== selectedRecipe.id
          ? r
          : {
              ...r,
              ingredients: [
                ...r.ingredients,
                {
                  id: `ln-${Date.now()}`,
                  ingredientId: newIngId,
                  qtyInRecipeUnit: qty,
                  wastePct: waste,
                },
              ],
            }
      )
    );
    setStatusBanner(t('تمت إضافة المكون وتحديث تكلفة الطبق بالقروش فوراً!', 'Added BOM ingredient & recalculated dish cost!'));
  };

  const handleRemoveIngredient = (lineId: string) => {
    setRecipes((prev) =>
      prev.map((r) =>
        r.id !== selectedRecipe.id
          ? r
          : { ...r, ingredients: r.ingredients.filter((l) => l.id !== lineId) }
      )
    );
  };

  const handleToggleModifierSim = (modId: string) => {
    setRecipes((prev) =>
      prev.map((r) =>
        r.id !== selectedRecipe.id
          ? r
          : {
              ...r,
              modifierRules: r.modifierRules.map((m) =>
                m.id === modId ? { ...m, simulatedSelected: !m.simulatedSelected } : m
              ),
            }
      )
    );
  };

  const handleAddModifierRule = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newModName.trim()) return;
    const qtyVal = parseFloat(newModQty) || 1;
    const extraMinor = Math.round((parseFloat(newModExtraPriceEGP) || 0) * 100);

    setRecipes((prev) =>
      prev.map((r) =>
        r.id !== selectedRecipe.id
          ? r
          : {
              ...r,
              modifierRules: [
                ...r.modifierRules,
                {
                  id: `mod-${Date.now()}`,
                  modifierNameAr: newModName,
                  modifierNameEn: newModName,
                  actionType: newModAction,
                  ingredientId: newModIngId,
                  qtyOrFactor: qtyVal,
                  extraPriceMinor: extraMinor,
                  simulatedSelected: true,
                },
              ],
            }
      )
    );
    setNewModName('');
    setStatusBanner(
      t(
        'تمت إضافة قاعدة مخزون الإضافة وتفعيل محاكاتها على تكلفة الساندوتش!',
        'Added modifier inventory rule and enabled live cost simulation!'
      )
    );
  };

  const handleRecordMorningPrepBatch = async () => {
    const isToumeya = prepTargetSubRecipe === 'toumeya';
    const costPerUnitMinor = isToumeya ? 7800 : 22400; // per L or per kg
    const totalBatchMinor = Math.round(prepBatchQty * costPerUnitMinor * inflationMultiplier);

    await apiRequest('/inventory/prep-batches', {
      method: 'POST',
      body: JSON.stringify({
        branch_code: prepBranch,
        sub_recipe_code: prepTargetSubRecipe,
        produced_quantity: prepBatchQty,
        chef_name: prepChef,
      }),
      fallbackData: { ok: true },
    });

    const deductedAr = isToumeya
      ? `خصم ${(prepBatchQty * 0.306).toFixed(2)} كجم مايونيز خام + ${(prepBatchQty * 0.4).toFixed(2)} لتر زيت عباد شمس + ${Math.round(prepBatchQty * 70)} جم ثوم مقشر`
      : `خصم ${(prepBatchQty * 0.92).toFixed(2)} كجم صدور دجاج طازجة + ${(prepBatchQty * 0.08).toFixed(2)} كجم زبادي وبهارات شاورما سوري`;

    const newLog: PrepBatchLog = {
      id: `pb-${Date.now()}`,
      batchCode: `PREP-2026-${Math.floor(100 + Math.random() * 899)}`,
      createdAt: 'الآن (تم الترحيل للمخزن)',
      branchAr: prepBranch === 'maadi' ? 'فرع المعادي' : 'فرع مدينة نصر',
      branchEn: prepBranch === 'maadi' ? 'Maadi Branch' : 'Nasr City Branch',
      subRecipeNameAr: isToumeya ? 'صوص الثومية السري الجاهز' : 'شاورما دجاج متبلة جاهزة للسيخ',
      subRecipeNameEn: isToumeya ? 'Signature Garlic Toumeya' : 'Marinated Chicken Shawarma',
      producedLitersOrKg: prepBatchQty,
      unitAr: isToumeya ? `لتر (${(prepBatchQty * 1000).toLocaleString()} مل)` : `كجم (${(prepBatchQty * 1000).toLocaleString()} جم)`,
      unitEn: isToumeya ? `L (${(prepBatchQty * 1000).toLocaleString()} ml)` : `kg (${(prepBatchQty * 1000).toLocaleString()} g)`,
      totalBatchCostMinor: totalBatchMinor,
      unitCostPerMlOrGramPiasters: Number((totalBatchMinor / (prepBatchQty * 1000)).toFixed(2)),
      chefName: prepChef,
      deductedSummaryAr: deductedAr,
    };

    setPrepBatches((prev) => [newLog, ...prev]);
    setStatusBanner(
      t(
        `تم إنتاج دفعة التحضير الصباحي (${prepBatchQty} ${isToumeya ? 'لتر ثومية' : 'كجم شاورما'}) وخصم الخامات وإضافة الرصيد الجاهز للمخزن!`,
        `Recorded morning prep batch (${prepBatchQty} ${isToumeya ? 'L Toumeya' : 'kg Shawarma'}), deducted raw materials & added ready stock!`
      )
    );
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-emerald-700 text-xs font-bold uppercase tracking-wider mb-1">
            <ChefHat className="w-4 h-4" />
            <span>{t('شجرة الوصفات متعددة المستويات وتكاليف الأطباق', 'Multi-Level BOM, Sub-Recipes & Dish Costing')}</span>
          </div>
          <h1 className="text-2xl font-extrabold text-slate-900">
            {t(
              'الوصفات (BOM)، التجهيزات الصباحية، قواعد الإضافات وتنبيهات الهامش',
              'BOM Recipes, Morning Prep Batches, Modifier Rules & Margin Alerts'
            )}
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            {t(
              'اربط كل صنف بالخامات والصوصات نصف المصنّعة ونسبة الهالك الحراري وقواعد الإضافات لحماية ربحيتك من تقلب الأسعار.',
              'Link menu items to raw materials, prepared sub-recipes, waste %, and modifier rules with real-time margin protection.'
            )}
          </p>
        </div>

        {/* Supplier Price Hike Simulator */}
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 min-w-[270px]">
          <div className="flex items-center justify-between text-xs font-bold text-amber-900 mb-1">
            <span>{t('محاكي تضخم أسعار الموردين:', 'Supplier Price Hike Stress-Test:')}</span>
            <span className="tabular-nums font-extrabold">+{supplierInflationPct}%</span>
          </div>
          <input
            type="range"
            min={0}
            max={30}
            step={5}
            value={supplierInflationPct}
            onChange={(e) => setSupplierInflationPct(parseInt(e.target.value, 10))}
            className="w-full accent-amber-600"
          />
          <div className="text-[11px] text-amber-800">
            {t('حرك المؤشر لاختبار تنبيهات تآكل الهامش فوق 35%', 'Slide to test real-time Margin Erosion Alerts > 35%')}
          </div>
        </div>
      </div>

      {/* Live Margin Erosion Alert Banner */}
      {erodedDishes.length > 0 && (
        <div className="bg-rose-50 border-2 border-rose-300 rounded-2xl p-4 space-y-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-rose-800 font-extrabold text-sm">
              <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0" />
              <span>
                {t(
                  `تنبيه تآكل هامش الربح اللحظي (Margin Erosion Alert): ${erodedDishes.length} أصناف تجاوزت حد تكلفة الطعام المستهدف (35%)!`,
                  `Real-Time Margin Erosion Alert: ${erodedDishes.length} dishes exceeded the 35% target Food Cost!`
                )}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab('costing_alerts')}
              className="px-3 py-1 rounded-lg bg-rose-600 text-white text-xs font-bold hover:bg-rose-700"
            >
              {t('مراجعة الأسعار المقترحة', 'Review Suggested Prices')}
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2 pt-1">
            {erodedDishes.map(({ recipe, metrics }) => (
              <div
                key={recipe.id}
                className="bg-white/90 rounded-xl px-3.5 py-2 border border-rose-200 flex items-center justify-between text-xs tabular-nums"
              >
                <div>
                  <span className="font-bold text-slate-900">
                    {locale === 'ar' ? recipe.nameAr : recipe.nameEn}
                  </span>
                  <span className="text-rose-700 font-extrabold ms-2">
                    Food Cost: {metrics.foodCostPct.toFixed(1)}%
                  </span>
                </div>
                <div className="text-slate-700">
                  {t('السعر المقترح:', 'Suggested:')}{' '}
                  <span className="font-extrabold text-emerald-700">
                    {formatEGP(metrics.suggestedPriceMinor, locale)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {statusBanner && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 px-4 py-3 rounded-xl text-sm font-bold flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            <span>{statusBanner}</span>
          </div>
          <button type="button" onClick={() => setStatusBanner(null)} className="text-xs underline">
            {t('إخفاء', 'Dismiss')}
          </button>
        </div>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-2">
        {(
          [
            {
              id: 'builder',
              icon: Layers,
              ar: 'بناء الوصفات وقواعد مخزون الإضافات (BOM Builder)',
              en: 'Interactive BOM & Modifier Rules',
            },
            {
              id: 'prep_batches',
              icon: Flame,
              ar: 'تسجيل دفعة تحضير صباحي (Morning Prep Batches)',
              en: 'Morning Prep Batch Production',
            },
            {
              id: 'costing_alerts',
              icon: TrendingUp,
              ar: 'تكلفة الأطباق وتنبيهات تآكل الهامش (> 35%)',
              en: 'Live Dish Costing & Margin Alerts',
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

      {/* TAB 1: INTERACTIVE BOM RECIPE BUILDER */}
      {activeTab === 'builder' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Selector + Live Cost Card */}
          <div className="lg:col-span-4 space-y-4">
            <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm space-y-3">
              <h2 className="text-sm font-extrabold text-slate-900">
                {t('اختر الصنف أو الوصفة الفرعية (Sub-Recipe)', 'Select Menu Item or Sub-Recipe')}
              </h2>
              <div className="space-y-2">
                {recipes.map((rcp) => {
                  const m = computeRecipeMetrics(rcp);
                  const selected = rcp.id === selectedRecipe.id;
                  return (
                    <button
                      key={rcp.id}
                      type="button"
                      onClick={() => setSelectedRecipeId(rcp.id)}
                      className={`w-full text-start p-3.5 rounded-xl border transition ${
                        selected
                          ? 'border-emerald-600 bg-emerald-50/70 shadow-sm'
                          : 'border-slate-200 bg-white hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-slate-900 text-sm">
                          {locale === 'ar' ? rcp.nameAr : rcp.nameEn}
                        </span>
                        {rcp.targetType === 'sub_recipe_prep' ? (
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-teal-100 text-teal-800">
                            {t('نصف مصنّع', 'Sub-Recipe')}
                          </span>
                        ) : m.isEroded ? (
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-rose-100 text-rose-800 tabular-nums">
                            {m.foodCostPct.toFixed(1)}% ⚠️
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-100 text-emerald-800 tabular-nums">
                            {m.foodCostPct.toFixed(1)}%
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-500 mt-1 flex items-center justify-between tabular-nums">
                        <span>{rcp.code}</span>
                        <span className="font-bold text-slate-800">
                          {t('التكلفة:', 'Cost:')} {formatEGP(m.totalCostMinor, locale)}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Live Costing Summary Box */}
            <div className="bg-slate-900 text-white p-5 rounded-2xl space-y-3">
              <div className="text-xs font-bold text-emerald-400 uppercase">
                {t('ملخص التكلفة النظرية اللحظية (Live BOM Snapshot)', 'Live BOM Costing Snapshot')}
              </div>
              <div className="flex items-baseline justify-between border-b border-slate-800 pb-3">
                <span className="text-sm text-slate-300">{t('التكلفة بالقروش الصحيحة:', 'Exact BOM Cost:')}</span>
                <div className="text-end tabular-nums">
                  <div className="text-2xl font-extrabold text-amber-300">
                    {formatEGP(selectedMetrics.totalCostMinor, locale)}
                  </div>
                  <div className="text-xs text-slate-400">
                    ({selectedMetrics.totalCostMinor.toLocaleString()} {t('قرش مصري', 'piasters')})
                  </div>
                </div>
              </div>

              {selectedRecipe.targetType === 'menu_item' ? (
                <div className="space-y-2 text-sm tabular-nums">
                  <div className="flex justify-between">
                    <span className="text-slate-300">{t('سعر البيع المباشر (مع الإضافات):', 'Direct Sale Price:')}</span>
                    <span className="font-bold">{formatEGP(selectedMetrics.effectiveDirectPriceMinor, locale)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-300">{t('مجمل الربح للطبق (Gross Profit):', 'Gross Profit:')}</span>
                    <span className="font-extrabold text-emerald-400">
                      {formatEGP(selectedMetrics.grossProfitMinor, locale)}
                    </span>
                  </div>
                  <div className="flex justify-between items-center pt-1">
                    <span className="text-slate-300">{t('نسبة تكلفة الطعام (Food Cost %):', 'Food Cost %:')}</span>
                    <span
                      className={`px-2.5 py-0.5 rounded-lg font-extrabold ${
                        selectedMetrics.isEroded
                          ? 'bg-rose-600 text-white'
                          : 'bg-emerald-600 text-white'
                      }`}
                    >
                      {selectedMetrics.foodCostPct.toFixed(1)}%
                    </span>
                  </div>
                </div>
              ) : (
                <div className="text-xs text-teal-300 tabular-nums">
                  {t('تكلفة الملليلتر الجاهز للمنيو:', 'Ready Sub-Recipe Cost per ml:')}{' '}
                  {(selectedMetrics.totalCostMinor / 10000).toFixed(2)} {t('قرش/مل', 'pt/ml')}
                </div>
              )}
            </div>
          </div>

          {/* Right BOM Ingredients & Modifier Inventory Rules */}
          <div className="lg:col-span-8 space-y-6">
            {/* Ingredients Table */}
            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-base font-extrabold text-slate-900">
                    {t('مكونات الوصفة ونسبة الهالك المعياري (BOM Ingredients & Waste %)', 'BOM Ingredients & Standard Waste %')}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {locale === 'ar' ? selectedRecipe.yieldLabelAr : selectedRecipe.yieldLabelEn}
                  </p>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-sm text-start">
                  <thead className="bg-slate-100 text-slate-700 text-xs font-bold">
                    <tr>
                      <th className="px-3 py-2.5 text-start">{t('المكون (خامة / نصف مصنّع)', 'Ingredient')}</th>
                      <th className="px-3 py-2.5 text-start">{t('المقدار الصافي', 'Net Qty')}</th>
                      <th className="px-3 py-2.5 text-start">{t('الهالك المعياري %', 'Waste %')}</th>
                      <th className="px-3 py-2.5 text-start">{t('إجمالي المخصوم', 'Gross Deducted')}</th>
                      <th className="px-3 py-2.5 text-start">{t('التكلفة', 'Line Cost')}</th>
                      <th className="px-3 py-2.5 text-end"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {selectedMetrics.lineBreakdowns.map(({ line, ing, effectiveNetQty, grossQtyWithWaste, lineCostMinor }) => (
                      <tr key={line.id}>
                        <td className="px-3 py-3">
                          <div className="font-bold text-slate-900">
                            {locale === 'ar' ? ing.nameAr : ing.nameEn}
                          </div>
                          {ing.isPrepSubRecipe && (
                            <span className="text-[11px] font-bold text-teal-700">
                              {t('← يُسحب من رصيد التجهيزات الصباحية', '← Deducted from Prepared Sub-Recipe')}
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-3 tabular-nums font-bold">
                          {effectiveNetQty} {locale === 'ar' ? ing.recipeUnitAr : ing.recipeUnitEn}
                        </td>
                        <td className="px-3 py-3 tabular-nums text-amber-800 font-semibold">
                          {line.wastePct}%
                        </td>
                        <td className="px-3 py-3 tabular-nums text-slate-700">
                          {grossQtyWithWaste.toFixed(1)} {locale === 'ar' ? ing.recipeUnitAr : ing.recipeUnitEn}
                        </td>
                        <td className="px-3 py-3 tabular-nums font-extrabold text-emerald-800">
                          {formatEGP(lineCostMinor, locale)}
                        </td>
                        <td className="px-3 py-3 text-end">
                          <button
                            type="button"
                            onClick={() => handleRemoveIngredient(line.id)}
                            className="text-rose-500 hover:text-rose-700 p-1"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Add Ingredient Row */}
              <form
                onSubmit={handleAddIngredient}
                className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 pt-3 border-t border-slate-200 items-end"
              >
                <div className="sm:col-span-5">
                  <label className="block text-xs font-bold text-slate-600 mb-1">
                    {t('إضافة خامة أو صوص مجهز', 'Add Raw / Prep Ingredient')}
                  </label>
                  <select
                    value={newIngId}
                    onChange={(e) => setNewIngId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold"
                  >
                    {INGREDIENT_CATALOG.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {locale === 'ar' ? opt.nameAr : opt.nameEn} ({locale === 'ar' ? opt.recipeUnitAr : opt.recipeUnitEn})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-slate-600 mb-1">
                    {t('المقدار', 'Qty')}
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    value={newIngQty}
                    onChange={(e) => setNewIngQty(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold tabular-nums"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-slate-600 mb-1">
                    {t('هالك %', 'Waste %')}
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={60}
                    value={newIngWaste}
                    onChange={(e) => setNewIngWaste(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold tabular-nums"
                  />
                </div>
                <div className="sm:col-span-3">
                  <button
                    type="submit"
                    className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
                  >
                    <Plus className="w-4 h-4" />
                    <span>{t('إضافة للوصفة', 'Add to BOM')}</span>
                  </button>
                </div>
              </form>
            </div>

            {/* Modifier Inventory Rules */}
            {selectedRecipe.targetType === 'menu_item' && (
              <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-4">
                <div className="flex items-center gap-2">
                  <Sliders className="w-5 h-5 text-indigo-600" />
                  <div>
                    <h3 className="text-base font-extrabold text-slate-900">
                      {t(
                        'قواعد التأثير المخزني للإضافات والاستبعادات (Modifier Inventory Rules)',
                        'Modifier Inventory Rules (Add / Remove / Multiply)'
                      )}
                    </h3>
                    <p className="text-xs text-slate-500">
                      {t(
                        'فعّل أي خيار بالأسفل لمحاكاة تأثير طلب العميل على خصم المخزون وتكلفة الطبق المجمدة وقت البيع.',
                        'Toggle any modifier below to simulate how customer selections adjust BOM deduction & cost snapshot.'
                      )}
                    </p>
                  </div>
                </div>

                <div className="space-y-2.5">
                  {selectedRecipe.modifierRules.map((mod) => {
                    const ing = INGREDIENT_CATALOG.find((i) => i.id === mod.ingredientId);
                    const badgeStyle =
                      mod.actionType === 'add'
                        ? 'bg-emerald-100 text-emerald-800'
                        : mod.actionType === 'remove'
                        ? 'bg-amber-100 text-amber-900'
                        : 'bg-indigo-100 text-indigo-800';
                    const actionLabel =
                      mod.actionType === 'add'
                        ? `+${mod.qtyOrFactor} ${ing?.recipeUnitAr || ''}`
                        : mod.actionType === 'remove'
                        ? `-${mod.qtyOrFactor} ${ing?.recipeUnitAr || ''} (إلغاء خصم)`
                        : `×${mod.qtyOrFactor} (مضاعفة)`;

                    return (
                      <label
                        key={mod.id}
                        className={`flex items-center justify-between p-3.5 rounded-xl border cursor-pointer transition ${
                          mod.simulatedSelected
                            ? 'border-indigo-500 bg-indigo-50/60'
                            : 'border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <input
                            type="checkbox"
                            checked={mod.simulatedSelected}
                            onChange={() => handleToggleModifierSim(mod.id)}
                            className="w-4 h-4 rounded text-indigo-600"
                          />
                          <div>
                            <div className="font-bold text-slate-900 text-sm">
                              {locale === 'ar' ? mod.modifierNameAr : mod.modifierNameEn}
                            </div>
                            <div className="text-xs text-slate-500">
                              {locale === 'ar' ? ing?.nameAr : ing?.nameEn}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 tabular-nums">
                          <span className={`px-2.5 py-1 rounded-lg text-xs font-extrabold ${badgeStyle}`}>
                            {actionLabel}
                          </span>
                          {mod.extraPriceMinor > 0 && (
                            <span className="text-xs font-bold text-slate-700">
                              +{formatEGP(mod.extraPriceMinor, locale)}
                            </span>
                          )}
                        </div>
                      </label>
                    );
                  })}
                </div>

                {/* Quick Add Modifier Rule */}
                <form
                  onSubmit={handleAddModifierRule}
                  className="grid grid-cols-1 sm:grid-cols-12 gap-2 pt-3 border-t border-slate-200 items-end"
                >
                  <div className="sm:col-span-4">
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      {t('اسم الإضافة بالمنيو', 'Modifier Label')}
                    </label>
                    <input
                      type="text"
                      value={newModName}
                      onChange={(e) => setNewModName(e.target.value)}
                      placeholder={t('مثال: هالبينو زيادة / بدون بصل', 'e.g. Extra Cheddar')}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      {t('النوع', 'Rule')}
                    </label>
                    <select
                      value={newModAction}
                      onChange={(e) => setNewModAction(e.target.value as ModifierActionType)}
                      className="w-full px-2 py-1.5 rounded-lg border border-slate-300 text-xs font-bold"
                    >
                      <option value="add">add (+)</option>
                      <option value="remove">remove (-)</option>
                      <option value="multiply">multiply (×)</option>
                    </select>
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      {t('الخامة المتأثرة', 'Target Item')}
                    </label>
                    <select
                      value={newModIngId}
                      onChange={(e) => setNewModIngId(e.target.value)}
                      className="w-full px-2 py-1.5 rounded-lg border border-slate-300 text-xs"
                    >
                      {INGREDIENT_CATALOG.map((c) => (
                        <option key={c.id} value={c.id}>
                          {locale === 'ar' ? c.nameAr : c.nameEn}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="sm:col-span-1">
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      {t('القيمة', 'Val')}
                    </label>
                    <input
                      type="number"
                      step="any"
                      value={newModQty}
                      onChange={(e) => setNewModQty(e.target.value)}
                      className="w-full px-2 py-1.5 rounded-lg border border-slate-300 text-xs font-bold tabular-nums"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <button
                      type="submit"
                      className="w-full px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold"
                    >
                      {t('+ حفظ القاعدة', '+ Add Rule')}
                    </button>
                  </div>
                </form>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: MORNING PREP BATCH PRODUCTION */}
      {activeTab === 'prep_batches' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
            <div className="flex items-center gap-2 text-teal-700 font-extrabold text-lg">
              <Flame className="w-5 h-5" />
              <span>{t('تسجيل دفعة تحضير صباحي بضغطة واحدة', '1-Click Morning Prep Batch Production')}</span>
            </div>
            <p className="text-xs text-slate-600">
              {t(
                'عند تسجيل إنتاج صوص أو تتبيلة صباحاً، يخصم النظام الخامات الأولية فوراً (prep_consumption_out) ويضيف الرصيد نصف المصنّع الجاهز للبيع (prep_production_in).',
                'Recording a morning batch automatically deducts raw materials and adds ready sub-recipe stock.'
              )}
            </p>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {t('فرع التحضير / المطبخ', 'Kitchen / Branch')}
                </label>
                <select
                  value={prepBranch}
                  onChange={(e) => setPrepBranch(e.target.value as 'maadi' | 'nasr_city')}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm font-bold"
                >
                  <option value="maadi">{t('فرع المعادي', 'Maadi Branch')}</option>
                  <option value="nasr_city">{t('فرع مدينة نصر', 'Nasr City Branch')}</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {t('الوصفة الفرعية (Sub-Recipe)', 'Prepared Sub-Recipe')}
                </label>
                <select
                  value={prepTargetSubRecipe}
                  onChange={(e) => setPrepTargetSubRecipe(e.target.value as 'toumeya' | 'shawarma')}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm font-bold"
                >
                  <option value="toumeya">
                    {t('صوص الثومية السري الجاهز (باللتر)', 'Signature Garlic Toumeya Sauce (Liters)')}
                  </option>
                  <option value="shawarma">
                    {t('شاورما دجاج متبلة جاهزة للسيخ (بالكجم)', 'Marinated Chicken Shawarma (kg)')}
                  </option>
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {t('الكمية المنتجة', 'Produced Yield')}
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={200}
                    value={prepBatchQty}
                    onChange={(e) => setPrepBatchQty(parseFloat(e.target.value) || 1)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-extrabold tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {t('الشيف المسؤول', 'Chef in Charge')}
                  </label>
                  <input
                    type="text"
                    value={prepChef}
                    onChange={(e) => setPrepChef(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-semibold"
                  />
                </div>
              </div>

              {/* Preview Box */}
              <div className="bg-teal-50 border border-teal-200 rounded-xl p-3.5 text-xs space-y-1.5">
                <div className="font-extrabold text-teal-900">
                  {t('معاينة الأثر المخزني التلقائي:', 'Automatic Stock Impact Preview:')}
                </div>
                <div className="text-teal-800 tabular-nums">
                  • {t('إضافة مخزون جاهز:', 'Ready Stock Added:')}{' '}
                  <strong>
                    +{(prepBatchQty * 1000).toLocaleString()} {prepTargetSubRecipe === 'toumeya' ? 'مل' : 'جم'}
                  </strong>
                </div>
                <div className="text-teal-800 tabular-nums">
                  • {t('التكلفة المركبة للتشغيلة:', 'Computed Batch Cost:')}{' '}
                  <strong>
                    {formatEGP(
                      Math.round(
                        prepBatchQty * (prepTargetSubRecipe === 'toumeya' ? 7800 : 22400) * inflationMultiplier
                      ),
                      locale
                    )}
                  </strong>
                </div>
              </div>

              <button
                type="button"
                onClick={handleRecordMorningPrepBatch}
                className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-sm font-extrabold shadow-sm transition"
              >
                <Play className="w-4 h-4" />
                <span>{t('تسجيل دفعة التحضير الصباحي الآن', 'Record Morning Prep Batch Now')}</span>
              </button>
            </div>
          </div>

          <div className="lg:col-span-7 bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
            <h3 className="text-base font-extrabold text-slate-900">
              {t('سجل دفعات التحضير المنفذة اليوم (prep_batches)', 'Today’s Executed Prep Batches')}
            </h3>
            <div className="space-y-3">
              {prepBatches.map((pb) => (
                <div key={pb.id} className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-mono text-xs font-bold text-teal-700 bg-teal-50 px-2 py-0.5 rounded border border-teal-200 me-2">
                        {pb.batchCode}
                      </span>
                      <span className="font-extrabold text-slate-900 text-sm">
                        {locale === 'ar' ? pb.subRecipeNameAr : pb.subRecipeNameEn}
                      </span>
                    </div>
                    <span className="text-xs text-slate-500">{pb.createdAt} • {locale === 'ar' ? pb.branchAr : pb.branchEn}</span>
                  </div>
                  <div className="text-xs text-slate-700 font-medium">{pb.deductedSummaryAr}</div>
                  <div className="flex flex-wrap items-center justify-between pt-2 border-t border-slate-200 text-xs tabular-nums">
                    <span className="font-bold text-emerald-700">
                      +{pb.producedLitersOrKg} {locale === 'ar' ? pb.unitAr : pb.unitEn}
                    </span>
                    <span className="font-extrabold text-slate-900">
                      {t('تكلفة التشغيلة:', 'Batch Cost:')} {formatEGP(pb.totalBatchCostMinor, locale)} ({pb.unitCostPerMlOrGramPiasters} {t('قرش/وحدة', 'pt/unit')})
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: LIVE DISH COSTING & MARGIN EROSION MATRIX */}
      {activeTab === 'costing_alerts' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="p-5 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
            <div>
              <h2 className="text-lg font-extrabold text-slate-900 flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-amber-500" />
                <span>
                  {t(
                    'مصفوفة تكلفة الأطباق وتنبيهات تآكل الهامش فوق 35%',
                    'Live Dish Costing & >35% Margin Erosion Matrix'
                  )}
                </span>
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                {t(
                  'مقارنة التكلفة السابقة بالتكلفة الحية بعد فواتير الموردين الأخيرة مع اقتراح السعر الأمثل لحماية الربحية.',
                  'Compares previous BOM cost against live cost and recommends menu price adjustments when Food Cost > 35%.'
                )}
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm text-start">
              <thead className="bg-slate-100 text-slate-700 text-xs font-bold uppercase">
                <tr>
                  <th className="px-4 py-3 text-start">{t('الطبق', 'Menu Dish')}</th>
                  <th className="px-4 py-3 text-start">{t('سعر الموقع المباشر', 'Direct Price')}</th>
                  <th className="px-4 py-3 text-start">{t('التكلفة السابقة', 'Prev Cost')}</th>
                  <th className="px-4 py-3 text-start">{t('التكلفة الحية (بالقروش)', 'Live BOM Cost')}</th>
                  <th className="px-4 py-3 text-start">{t('نسبة Food Cost %', 'Food Cost %')}</th>
                  <th className="px-4 py-3 text-start">{t('مجمل الربح', 'Gross Profit')}</th>
                  <th className="px-4 py-3 text-start">{t('الحالة والسعر المقترح', 'Status & Action')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {recipes
                  .filter((r) => r.targetType === 'menu_item')
                  .map((rcp) => {
                    const m = computeRecipeMetrics(rcp);
                    return (
                      <tr key={rcp.id} className={m.isEroded ? 'bg-rose-50/50' : 'hover:bg-slate-50'}>
                        <td className="px-4 py-3.5 font-extrabold text-slate-900">
                          {locale === 'ar' ? rcp.nameAr : rcp.nameEn}
                        </td>
                        <td className="px-4 py-3.5 tabular-nums font-bold">
                          {formatEGP(m.effectiveDirectPriceMinor, locale)}
                        </td>
                        <td className="px-4 py-3.5 tabular-nums text-slate-500">
                          {formatEGP(rcp.previousCostMinor, locale)}
                        </td>
                        <td className="px-4 py-3.5 tabular-nums font-extrabold text-slate-900">
                          {formatEGP(m.totalCostMinor, locale)}
                          <span className="block text-[11px] text-slate-500 font-normal">
                            {m.totalCostMinor.toLocaleString()} {t('قرش', 'pt')}
                          </span>
                        </td>
                        <td className="px-4 py-3.5 tabular-nums">
                          <span
                            className={`px-2.5 py-1 rounded-lg text-xs font-extrabold ${
                              m.isEroded
                                ? 'bg-rose-100 text-rose-800 border border-rose-300'
                                : 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                            }`}
                          >
                            {m.foodCostPct.toFixed(1)}%
                          </span>
                        </td>
                        <td className="px-4 py-3.5 tabular-nums font-bold text-emerald-800">
                          {formatEGP(m.grossProfitMinor, locale)}
                        </td>
                        <td className="px-4 py-3.5 tabular-nums">
                          {m.isEroded ? (
                            <div className="space-y-1">
                              <span className="inline-flex items-center gap-1 text-xs font-extrabold text-rose-700">
                                <AlertTriangle className="w-3.5 h-3.5" />
                                {t('تآكل هامش! يُنصح برفع السعر إلى:', 'Margin Eroded! Suggest:')}
                              </span>
                              <div className="font-extrabold text-slate-900">
                                {formatEGP(m.suggestedPriceMinor, locale)}
                              </div>
                            </div>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700">
                              <CheckCircle2 className="w-4 h-4" />
                              {t('هامش ربح صحي وآمن', 'Healthy Margin')}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
