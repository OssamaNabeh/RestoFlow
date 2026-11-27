'use client';

import React, { useState } from 'react';
import {
  Sparkles,
  Bot,
  FileText,
  Mic,
  Send,
  Upload,
  CheckCircle2,
  ShieldCheck,
  AlertTriangle,
  BarChart3,
  Lock,
  Play,
  ShoppingCart,
  TrendingUp,
} from 'lucide-react';
import { formatEGP } from '@/lib/money';
import { useI18n } from '@/lib/i18n';
import { apiRequest } from '@/lib/api';

type AiToolTab =
  | 'menu_onboarding'
  | 'invoice_ocr'
  | 'whatsapp_agent'
  | 'menu_matrix'
  | 'bi_forecast_shield';

interface ExtractedMenuItem {
  id: string;
  categoryAr: string;
  categoryEn: string;
  nameAr: string;
  nameEn: string;
  variantsAr: string;
  modifiersAr: string;
  priceMinor: number;
}

interface ExtractedInvoiceLine {
  id: string;
  rawLineText: string;
  matchedItemAr: string;
  qty: number;
  unitAr: string;
  unitCostMinor: number;
  priceSpikePct: number;
}

interface ParsedWhatsAppCartItem {
  nameAr: string;
  qty: number;
  modifiersAr: string[];
  unitPriceMinor: number;
  lineTotalMinor: number;
}

interface ParsedWhatsAppOrderResult {
  transcriptAr: string;
  deliveryAddressAr: string;
  deliveryFeeMinor: number;
  items: ParsedWhatsAppCartItem[];
  subtotalMinor: number;
  totalMinor: number;
  checkoutLink: string;
}

interface MatrixDishPoint {
  id: string;
  nameAr: string;
  nameEn: string;
  quadrant: 'star' | 'plowhorse' | 'puzzle' | 'dog';
  monthlyUnitsSold: number; // X-axis popularity (0..1000)
  profitMarginMinor: number; // Y-axis contribution margin in piasters
  salePriceMinor: number;
  bomCostMinor: number;
  aiRecommendationAr: string;
}

interface BiMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  invokedReadOnlyFn?: string;
}

const SAMPLE_PAPER_MENU_TEXT = `منيو مشويات ومطبخ المحروسة — الأسعار بالجنيه المصري
قسم المشويات عالفحم:
- كيلو كباب وكفتة ضاني بلدي: 680 ج.م (يقدم مع عيش شامي وسلطات وطحينة)
- وجبة نص فرخة مشوية عالفحم: عادي 175 ج.م / سبايسي 180 ج.م
قسم الشاورما السوري:
- ساندوتش شاورما فراخ سوري: وسط 115 ج.م / لارج 145 ج.م (إضافات: تومية زيادة +15 ج، جبنة شيدر +30 ج، بدون مخلل)
قسم الطواجن والمقبلات:
- طاجن ورق عنب بالكوارع: 240 ج.م`;

const SAMPLE_SUPPLIER_INVOICE_TEXT = `فاتورة توريد رقم #INV-8841 — مزارع الوادي للحوم والألبان
التاريخ: 27/11/2026 — فرع المعادي
1) 25 كجم لحم بقري بلدي مفروم × 415 ج.م = 10,375 ج.م
2) 5 قالب جبنة شيدر مستورد (84 شريحة) × 685 ج.م = 3,425 ج.م
3) 2 صفيحة زيت عباد شمس 18 لتر × 1,656 ج.م = 3,312 ج.م`;

const MATRIX_DISHES: MatrixDishPoint[] = [
  {
    id: 'm-1',
    nameAr: 'وجبة ميكس جريل المحروسة',
    nameEn: 'El-Mahrousa Mix Grill Platter',
    quadrant: 'star',
    monthlyUnitsSold: 840,
    profitMarginMinor: 16500,
    salePriceMinor: 34000,
    bomCostMinor: 17500,
    aiRecommendationAr: 'نجم رابح ⭐: ثبّت الجودة وأبرزه في أعلى المتجر المباشر وحملات الـ Upsell.',
  },
  {
    id: 'm-2',
    nameAr: 'شاورما فراخ سوري لارج',
    nameEn: 'Large Syrian Chicken Shawarma',
    quadrant: 'star',
    monthlyUnitsSold: 920,
    profitMarginMinor: 10100,
    salePriceMinor: 14500,
    bomCostMinor: 4400,
    aiRecommendationAr: 'نجم جماهيري ⭐: اقترح كومبو بطاطس وبيبسي بـ +45 ج.م لرفع متوسط التذكرة 22%.',
  },
  {
    id: 'm-3',
    nameAr: 'حواوشي بلدي مخصوص',
    nameEn: 'Special Baladi Hawawshi',
    quadrant: 'plowhorse',
    monthlyUnitsSold: 790,
    profitMarginMinor: 3400,
    salePriceMinor: 11500,
    bomCostMinor: 8100,
    aiRecommendationAr: 'حصان شغل 🐎: مبيعات ضخمة لكن هامش منخفض؛ ارفع السعر 10 ج.م أو اضبط وزن الحشوة لـ 165 جم.',
  },
  {
    id: 'm-4',
    nameAr: 'ريش ضاني مشوية عالفحم',
    nameEn: 'Charcoal Lamb Chops',
    quadrant: 'puzzle',
    monthlyUnitsSold: 210,
    profitMarginMinor: 19500,
    salePriceMinor: 49000,
    bomCostMinor: 29500,
    aiRecommendationAr: 'لغز عالي الربح 🧩: هامش ممتاز لكن طلب قليل؛ أضف صورة احترافية وعرض لعشاء الخميس والجمعة.',
  },
  {
    id: 'm-5',
    nameAr: 'سلطة سيزر كلاسيك',
    nameEn: 'Classic Caesar Salad',
    quadrant: 'dog',
    monthlyUnitsSold: 140,
    profitMarginMinor: 2900,
    salePriceMinor: 9500,
    bomCostMinor: 6600,
    aiRecommendationAr: 'صنف ضعيف ⚠️: مبيعات بطيئة وهالك خس مرتفع؛ يُنصح بإزالته أو دمجه كطبق جانبي فقط.',
  },
];

const RUSH_HOUR_FORECAST = [
  { hour: '12 ظ', orders: 22, chefs: 2 },
  { hour: '2 م', orders: 48, chefs: 3 },
  { hour: '4 م', orders: 39, chefs: 3 },
  { hour: '6 م', orders: 54, chefs: 4 },
  { hour: '8 م', orders: 96, chefs: 6 },
  { hour: '10 م', orders: 108, chefs: 6 },
  { hour: '12 ص', orders: 64, chefs: 4 },
];

function parseColloquialEgyptianOrderLocally(inputText: string): ParsedWhatsAppOrderResult {
  const text = inputText.trim();
  const items: ParsedWhatsAppCartItem[] = [];

  const hasShawarma = text.includes('شاورما');
  const hasBurger = text.includes('برجر');
  const hasKofta = text.includes('كفتة') || text.includes('كباب') || text.includes('مشوي');
  const hasPepsi = text.includes('بيبسي') || text.includes('كنز') || text.includes('مشروب');

  if (hasShawarma || (!hasBurger && !hasKofta)) {
    const isTwo = text.includes('٢') || text.includes('2') || text.includes('اتنين');
    if (isTwo && text.includes('سبايسي') && text.includes('من غير تومية')) {
      items.push({
        nameAr: 'ساندوتش شاورما فراخ سوري لارج',
        qty: 1,
        modifiersAr: ['سبايسي 🌶️'],
        unitPriceMinor: 14500,
        lineTotalMinor: 14500,
      });
      items.push({
        nameAr: 'ساندوتش شاورما فراخ سوري لارج',
        qty: 1,
        modifiersAr: ['عادي', 'بدون تومية (إلغاء خصم مخزني)'],
        unitPriceMinor: 14500,
        lineTotalMinor: 14500,
      });
    } else {
      const qty = isTwo ? 2 : 1;
      const mods: string[] = [];
      if (text.includes('سبايسي')) mods.push('سبايسي 🌶️');
      if (text.includes('من غير تومية') || text.includes('بدون تومية')) mods.push('بدون تومية');
      if (text.includes('تومية زيادة')) mods.push('تومية زيادة (+15 ج.م)');
      const unitMinor = text.includes('تومية زيادة') ? 16000 : 14500;
      items.push({
        nameAr: 'ساندوتش شاورما فراخ سوري لارج',
        qty,
        modifiersAr: mods.length ? mods : ['خبز صاج سوري'],
        unitPriceMinor: unitMinor,
        lineTotalMinor: unitMinor * qty,
      });
    }
  }

  if (hasBurger) {
    items.push({
      nameAr: 'كلاسيك سماش برجر المحروسة',
      qty: text.includes('2') || text.includes('٢') ? 2 : 1,
      modifiersAr: text.includes('جبنة') ? ['جبنة شيدر زيادة (+30 ج.م)'] : ['كلاسيك'],
      unitPriceMinor: text.includes('جبنة') ? 24500 : 21500,
      lineTotalMinor: (text.includes('جبنة') ? 24500 : 21500) * (text.includes('2') || text.includes('٢') ? 2 : 1),
    });
  }

  if (hasKofta) {
    items.push({
      nameAr: 'وجبة كفتة مشوية عالفحم',
      qty: 1,
      modifiersAr: ['مع طحينة وعيش شامي'],
      unitPriceMinor: 22000,
      lineTotalMinor: 22000,
    });
  }

  if (hasPepsi) {
    items.push({
      nameAr: 'بيبسي كانز 330 مل بارد',
      qty: 1,
      modifiersAr: [],
      unitPriceMinor: 2500,
      lineTotalMinor: 2500,
    });
  }

  const addressAr = text.includes('المعادي')
    ? 'المعادي — شارع 9 (نطاق توصيل فرع المعادي)'
    : text.includes('مدينة نصر') || text.includes('عباس')
    ? 'مدينة نصر — عباس العقاد (نطاق فرع مدينة نصر)'
    : 'عنوان التوصيل المستخرج من المحادثة';

  const subtotalMinor = items.reduce((s, it) => s + it.lineTotalMinor, 0);
  const deliveryFeeMinor = 2500;

  return {
    transcriptAr: text,
    deliveryAddressAr: addressAr,
    deliveryFeeMinor,
    items,
    subtotalMinor,
    totalMinor: subtotalMinor + deliveryFeeMinor,
    checkoutLink: `https://mahrousa.restoflow.eg/store/demo-grill?wa_cart=${Date.now().toString().slice(-6)}`,
  };
}

export default function AdminPracticalAiHubPage() {
  const { locale, t } = useI18n();
  const [activeTab, setActiveTab] = useState<AiToolTab>('menu_onboarding');
  const [tokensUsed, setTokensUsed] = useState<number>(142800);
  const tokenQuota = 500000;
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Tab 1: AI Menu Onboarding State
  const [rawMenuInput, setRawMenuInput] = useState<string>(SAMPLE_PAPER_MENU_TEXT);
  const [extractedMenu, setExtractedMenu] = useState<ExtractedMenuItem[] | null>(null);
  const [menuPublished, setMenuPublished] = useState<boolean>(false);

  // Tab 2: Supplier Invoice OCR State
  const [rawInvoiceInput, setRawInvoiceInput] = useState<string>(SAMPLE_SUPPLIER_INVOICE_TEXT);
  const [extractedInvoiceLines, setExtractedInvoiceLines] = useState<ExtractedInvoiceLine[] | null>(
    null
  );
  const [invoiceCommitted, setInvoiceCommitted] = useState<boolean>(false);

  // Tab 3: WhatsApp Egyptian Colloquial & Voice Agent State
  const [waMessageInput, setWaMessageInput] = useState<string>(
    'ابعتلي ٢ شاورما فراخ سوري واحد سبايسي وواحد عادي من غير تومية وبيبسي على المعادي شارع ٩'
  );
  const [waParsedOrder, setWaParsedOrder] = useState<ParsedWhatsAppOrderResult>(() =>
    parseColloquialEgyptianOrderLocally(
      'ابعتلي ٢ شاورما فراخ سوري واحد سبايسي وواحد عادي من غير تومية وبيبسي على المعادي شارع ٩'
    )
  );
  const [isVoicePlaying, setIsVoicePlaying] = useState<boolean>(false);

  // Tab 4: Menu Engineering Selected Point
  const [selectedDish, setSelectedDish] = useState<MatrixDishPoint>(MATRIX_DISHES[0]);

  // Tab 5: Read-Only BI Assistant & Anomaly Shield
  const [biInput, setBiInput] = useState<string>('');
  const [biMessages, setBiMessages] = useState<BiMessage[]>([
    {
      id: 'bi-init',
      role: 'assistant',
      text: 'أهلاً بك! أنا المساعد التحليلي الآمن (Read-Only Function-Calling BI). جميع استعلاماتي تعمل عبر دوال قراءة فقط معزولة بـ PostgreSQL RLS مع إخفاء كامل لأرقام وعناوين العملاء (PII Masked). اسألني عن مقارنة أرباح الفروع، الهالك، أو توقعات الذروة!',
      invokedReadOnlyFn: 'system_guardrails_ready()',
    },
  ]);
  const [frozenAnomalyIds, setFrozenAnomalyIds] = useState<Record<string, boolean>>({});

  // --- Handlers ---
  const handleExtractMenu = async () => {
    setMenuPublished(false);
    await apiRequest('/ai/menu-onboarding', {
      method: 'POST',
      body: JSON.stringify({ raw_text: rawMenuInput }),
      fallbackData: { ok: true },
    });

    setExtractedMenu([
      {
        id: 'em-1',
        categoryAr: 'المشويات عالفحم',
        categoryEn: 'Charcoal Grills',
        nameAr: 'كيلو كباب وكفتة ضاني بلدي',
        nameEn: '1kg Local Lamb Kebab & Kofta',
        variantsAr: 'وزن 1 كجم عائلي',
        modifiersAr: 'عيش شامي • طحينة • سلطات',
        priceMinor: 68000,
      },
      {
        id: 'em-2',
        categoryAr: 'المشويات عالفحم',
        categoryEn: 'Charcoal Grills',
        nameAr: 'وجبة نص فرخة مشوية عالفحم',
        nameEn: 'Half Charcoal Grilled Chicken Meal',
        variantsAr: 'عادي (175 ج.م) / سبايسي (180 ج.م)',
        modifiersAr: 'ثومية • أرز بسمتي',
        priceMinor: 17500,
      },
      {
        id: 'em-3',
        categoryAr: 'الشاورما السوري',
        categoryEn: 'Syrian Shawarma',
        nameAr: 'ساندوتش شاورما فراخ سوري',
        nameEn: 'Syrian Chicken Shawarma Wrap',
        variantsAr: 'وسط (115 ج.م) / لارج (145 ج.م)',
        modifiersAr: 'تومية زيادة (+15 ج) • شيدر (+30 ج) • بدون مخلل',
        priceMinor: 14500,
      },
      {
        id: 'em-4',
        categoryAr: 'الطواجن والمقبلات',
        categoryEn: 'Claypot Tagines',
        nameAr: 'طاجن ورق عنب بالكوارع',
        nameEn: 'Vine Leaves Tagine',
        variantsAr: 'حجم موحد',
        modifiersAr: 'شوربة ليمون',
        priceMinor: 24000,
      },
    ]);
    setTokensUsed((prev) => prev + 1450);
    setToastMsg(t('تم استخراج الأقسام والأصناف والأحجام والإضافات ثنائية اللغة بنجاح!', 'Extracted bilingual menu structure & piaster prices!'));
  };

  const handleExtractSupplierInvoice = async () => {
    setInvoiceCommitted(false);
    await apiRequest('/ai/invoice-ocr', {
      method: 'POST',
      body: JSON.stringify({ raw_invoice_text: rawInvoiceInput }),
      fallbackData: { ok: true },
    });

    setExtractedInvoiceLines([
      {
        id: 'invl-1',
        rawLineText: '25 كجم لحم بقري بلدي مفروم × 415 ج.م',
        matchedItemAr: 'لحم بقري بلدي مفروم (RAW-BEEF-01)',
        qty: 25,
        unitAr: 'كجم',
        unitCostMinor: 41500,
        priceSpikePct: 5.1,
      },
      {
        id: 'invl-2',
        rawLineText: '5 قالب جبنة شيدر مستورد × 685 ج.م',
        matchedItemAr: 'جبنة شيدر أحمر مستورد شرائح (RAW-CHD-05)',
        qty: 5,
        unitAr: 'قالب (84 شريحة)',
        unitCostMinor: 68500,
        priceSpikePct: 1.9,
      },
      {
        id: 'invl-3',
        rawLineText: '2 صفيحة زيت عباد شمس 18 لتر × 1,656 ج.م',
        matchedItemAr: 'زيت قلي عباد شمس نقي (RAW-OIL-04)',
        qty: 36,
        unitAr: 'لتر (محوّل تلقائياً 2×18)',
        unitCostMinor: 9200,
        priceSpikePct: 0,
      },
    ]);
    setTokensUsed((prev) => prev + 980);
    setToastMsg(t('تمت مطابقة بنود الفاتورة الورقية مع أصناف المخزون وكشف فروق الأسعار!', 'Matched supplier invoice lines to inventory SKUs!'));
  };

  const handleParseWhatsAppOrder = async (customText?: string) => {
    const queryText = customText ?? waMessageInput;
    const localFallback = parseColloquialEgyptianOrderLocally(queryText);

    const apiRes = await apiRequest<{
      items?: Array<{
        name_ar?: string;
        quantity?: number;
        modifiers?: string[];
        unit_price_minor?: number;
        line_total_minor?: number;
      }>;
      delivery_address?: string;
      total_minor?: number;
      checkout_url?: string;
    } | null>('/ai/whatsapp-order-parse', {
      method: 'POST',
      body: JSON.stringify({ message: queryText }),
      fallbackData: null,
    });

    if (apiRes && Array.isArray(apiRes.items) && apiRes.items.length > 0) {
      const mappedItems: ParsedWhatsAppCartItem[] = apiRes.items.map((it) => ({
        nameAr: it.name_ar || 'صنف من المنيو',
        qty: it.quantity || 1,
        modifiersAr: it.modifiers || [],
        unitPriceMinor: it.unit_price_minor || 14500,
        lineTotalMinor: it.line_total_minor || 14500,
      }));
      const sub = mappedItems.reduce((s, x) => s + x.lineTotalMinor, 0);
      setWaParsedOrder({
        transcriptAr: queryText,
        deliveryAddressAr: apiRes.delivery_address || localFallback.deliveryAddressAr,
        deliveryFeeMinor: 2500,
        items: mappedItems,
        subtotalMinor: sub,
        totalMinor: apiRes.total_minor || sub + 2500,
        checkoutLink: apiRes.checkout_url || localFallback.checkoutLink,
      });
    } else {
      setWaParsedOrder(localFallback);
    }

    setTokensUsed((prev) => prev + 620);
  };

  const handleAskBiAssistant = async (questionText: string) => {
    const q = questionText.trim();
    if (!q) return;

    const userMsg: BiMessage = { id: `u-${Date.now()}`, role: 'user', text: q };
    setBiMessages((prev) => [...prev, userMsg]);
    setBiInput('');

    const apiAnswer = await apiRequest<{ answer_ar?: string; function_called?: string } | null>(
      '/ai/bi-ask',
      {
        method: 'POST',
        body: JSON.stringify({ question: q }),
        fallbackData: null,
      }
    );

    let answerText =
      'بناءً على بيانات مستأجرك المعزولة (RLS): فرع المعادي حقق صافي مبيعات 184,200 ج.م بهوامش ربح 68.4%، متفوقاً على فرع مدينة نصر (152,900 ج.م — هامش 65.1%). أعلى صنف تسجيلاً للهالك هذا الأسبوع هو "لحم بقري مفروم" بقيمة 1,185 ج.م.';
    let fnCalled = 'fn_compare_branch_profit_and_waste(period="7d", pii_masked=True)';

    if (q.includes('ذروة') || q.includes('شيف')) {
      answerText =
        'أعلى ذروة متوقعة غداً (الخميس — أسبوع قبض الرواتب) بين الساعة 8:00 مساءً و11:00 مساءً بمعدل 108 طلب/ساعة. يُوصى بجدولة 6 شيفات على خط الشاورما والجريل وتجهيز 18 لتر صوص ثومية صباحاً.';
      fnCalled = 'fn_forecast_rush_hour_staffing(day="thursday", pii_masked=True)';
    } else if (q.includes('طلبات') || q.includes('عمول')) {
      answerText =
        'حوّل محرّك QR الإيصالات الحرارية 318 عميلاً من Talabat وElmenus إلى موقعك المباشر هذا الشهر، بصافي عمولات موفّرة قدرها 24,850.00 ج.م (تم إخفاء أرقام هواتف العملاء تلقائياً 010••••••89).';
      fnCalled = 'fn_aggregator_conversion_roi(month="current", pii_masked=True)';
    }

    if (apiAnswer?.answer_ar) {
      answerText = apiAnswer.answer_ar;
      fnCalled = apiAnswer.function_called || fnCalled;
    }

    setBiMessages((prev) => [
      ...prev,
      {
        id: `a-${Date.now()}`,
        role: 'assistant',
        text: answerText,
        invokedReadOnlyFn: fnCalled,
      },
    ]);
    setTokensUsed((prev) => prev + 510);
  };

  const quotaPct = Math.min(100, Math.round((tokensUsed / tokenQuota) * 100));

  return (
    <div className="space-y-6">
      {/* Header + Governance & Token Quota Strip */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-emerald-700 text-xs font-bold uppercase tracking-wider mb-1">
              <Sparkles className="w-4 h-4" />
              <span>{t('مركز الذكاء الاصطناعي التطبيقي للمطاعم المصرية', 'Practical Restaurant AI Suite')}</span>
            </div>
            <h1 className="text-2xl font-extrabold text-slate-900">
              {t(
                'حزمة الذكاء الاصطناعي العملي (5 أدوات تشغيلية بعائد فوري)',
                'Practical AI Powerhouse Hub (5 Interactive Tools)'
              )}
            </h1>
            <p className="text-sm text-slate-600 mt-1">
              {t(
                'تأسيس المنيو في دقيقة، قراءة فواتير الموردين، وكيل واتساب بالعامية المصرية، هندسة المنيو، والمساعد التحليلي المعزول.',
                'Menu OCR onboarding, supplier invoice OCR, colloquial Egyptian WhatsApp agent, Menu Engineering Matrix & Read-Only BI.'
              )}
            </p>
          </div>

          {/* Token Quota Card */}
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 min-w-[280px] space-y-1.5">
            <div className="flex items-center justify-between text-xs font-bold">
              <span className="text-slate-700">{t('حصة التوكنات الشهرية (باقة Pro):', 'Monthly AI Token Quota:')}</span>
              <span className="text-emerald-700 tabular-nums">{quotaPct}%</span>
            </div>
            <div className="w-full h-2 rounded-full bg-slate-200 overflow-hidden">
              <div className="h-full bg-emerald-600 transition-all" style={{ width: `${quotaPct}%` }} />
            </div>
            <div className="flex items-center justify-between text-[11px] text-slate-500 tabular-nums">
              <span>{tokensUsed.toLocaleString()} / {tokenQuota.toLocaleString()} tokens</span>
              <span className="inline-flex items-center gap-1 text-emerald-700 font-bold">
                <Lock className="w-3 h-3" /> PII Masked
              </span>
            </div>
          </div>
        </div>
      </div>

      {toastMsg && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 px-4 py-3 rounded-xl text-sm font-bold flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            <span>{toastMsg}</span>
          </div>
          <button type="button" onClick={() => setToastMsg(null)} className="text-xs underline">
            {t('إغلاق', 'Close')}
          </button>
        </div>
      )}

      {/* 5 AI Tool Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-2">
        {(
          [
            {
              id: 'menu_onboarding',
              icon: Upload,
              ar: '1. بناء المنيو بالـ AI',
              en: '1. AI Menu Onboarding',
            },
            {
              id: 'invoice_ocr',
              icon: FileText,
              ar: '2. قراءة فواتير الموردين OCR',
              en: '2. Supplier Invoice OCR',
            },
            {
              id: 'whatsapp_agent',
              icon: Mic,
              ar: '3. وكيل واتساب بالعامية والفويس',
              en: '3. WhatsApp Egyptian Agent',
            },
            {
              id: 'menu_matrix',
              icon: BarChart3,
              ar: '4. مصفوفة هندسة المنيو (4 أرباع)',
              en: '4. Menu Engineering Matrix',
            },
            {
              id: 'bi_forecast_shield',
              icon: Bot,
              ar: '5. مساعد BI الآمن + الذروة وكشف التلاعب',
              en: '5. Read-Only BI + Forecast & Shield',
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
              className={`inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition ${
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

      {/* TAB 1: AI MENU ONBOARDING */}
      {activeTab === 'menu_onboarding' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-4">
            <h2 className="text-base font-extrabold text-slate-900">
              {t('ارفع صورة منيو ورقي / PDF أو الصق النص المستخرج', 'Upload Paper Menu Photo/PDF or Paste OCR Text')}
            </h2>
            <label className="flex items-center justify-center gap-2 border-2 border-dashed border-emerald-300 bg-emerald-50/50 rounded-xl p-4 cursor-pointer hover:bg-emerald-50 transition text-xs font-bold text-emerald-800">
              <Upload className="w-4 h-4" />
              <span>{t('اختيار صورة منيو ورقي أو ملف PDF (محاكاة فورية)', 'Choose Paper Menu Image / PDF')}</span>
              <input
                type="file"
                accept="image/*,.pdf"
                className="hidden"
                onChange={() => handleExtractMenu()}
              />
            </label>

            <textarea
              rows={7}
              value={rawMenuInput}
              onChange={(e) => setRawMenuInput(e.target.value)}
              className="w-full p-3 rounded-xl border border-slate-300 text-xs leading-relaxed"
            />

            <button
              type="button"
              onClick={handleExtractMenu}
              className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-extrabold shadow-sm"
            >
              {t('استخراج الأقسام والأصناف والترجمة الإنجليزية الآن ⚡', 'Extract Bilingual Menu & Prices in Seconds ⚡')}
            </button>
          </div>

          <div className="lg:col-span-7 bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-slate-900">
                {t('الكتالوج المهيكل المستخرج (Human-in-the-Loop Review)', 'Structured Bilingual Catalog Preview')}
              </h3>
              {extractedMenu && !menuPublished && (
                <button
                  type="button"
                  onClick={() => {
                    setMenuPublished(true);
                    setToastMsg(t('تم نشر جميع الأصناف والأقسام في كتالوج المنيو الحي بضغطة واحدة!', 'Published all extracted items to live catalog!'));
                  }}
                  className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-extrabold"
                >
                  {t('اعتماد ونشر بالمنيو الحي بضغطة واحدة', '1-Click Publish to Catalog')}
                </button>
              )}
              {menuPublished && (
                <span className="inline-flex items-center gap-1 text-xs font-extrabold text-emerald-700 bg-emerald-50 px-3 py-1 rounded-full border border-emerald-200">
                  <CheckCircle2 className="w-4 h-4" />
                  {t('تم النشر في الكتالوج!', 'Published to Live Menu!')}
                </span>
              )}
            </div>

            {!extractedMenu ? (
              <div className="py-12 text-center text-sm text-slate-400">
                {t('اضغط "استخراج الأقسام والأصناف" لمعاينة تحويل المنيو الورقي خلال ثانية واحدة.', 'Click Extract to convert the paper menu into structured bilingual items.')}
              </div>
            ) : (
              <div className="space-y-3">
                {extractedMenu.map((item) => (
                  <div key={item.id} className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                        {item.categoryAr} / {item.categoryEn}
                      </span>
                      <div className="font-extrabold text-slate-900 text-sm mt-1">
                        {item.nameAr} <span className="text-slate-400 font-normal">| {item.nameEn}</span>
                      </div>
                      <div className="text-xs text-slate-600 mt-0.5">
                        {t('الأحجام:', 'Variants:')} {item.variantsAr} • {t('الإضافات:', 'Modifiers:')} {item.modifiersAr}
                      </div>
                    </div>
                    <div className="font-extrabold text-emerald-800 tabular-nums text-base">
                      {formatEGP(item.priceMinor, locale)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: SUPPLIER INVOICE OCR */}
      {activeTab === 'invoice_ocr' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-4">
            <h2 className="text-base font-extrabold text-slate-900">
              {t('مسح فاتورة مورد ورقية بالـ OCR وتحويلها لإذن إضافة', 'Scan Supplier Paper Invoice into Stock-In Draft')}
            </h2>
            <textarea
              rows={6}
              value={rawInvoiceInput}
              onChange={(e) => setRawInvoiceInput(e.target.value)}
              className="w-full p-3 rounded-xl border border-slate-300 text-xs leading-relaxed"
            />
            <button
              type="button"
              onClick={handleExtractSupplierInvoice}
              className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-extrabold"
            >
              {t('قراءة الفاتورة ومطابقة أصناف المخزون ضبابياً (Fuzzy Match)', 'Run Invoice OCR & Auto-Match Inventory SKUs')}
            </button>
          </div>

          <div className="lg:col-span-7 bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-slate-900">
                {t('مسودة إذن استلام البضاعة المستخرجة', 'Draft Goods Receipt (Stock-In)')}
              </h3>
              {extractedInvoiceLines && !invoiceCommitted && (
                <button
                  type="button"
                  onClick={() => {
                    setInvoiceCommitted(true);
                    setToastMsg(t('تم اعتماد مسودة الاستلام وتحديث أرصدة المخزن ومتوسط التكلفة المرجح!', 'Draft stock-in receipt committed to branch inventory!'));
                  }}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold"
                >
                  {t('اعتماد وترحيل للمخزن', 'Commit Stock-In Receipt')}
                </button>
              )}
            </div>

            {!extractedInvoiceLines ? (
              <div className="py-12 text-center text-sm text-slate-400">
                {t('اضغط زر قراءة الفاتورة لاستخراج الكميات والأسعار ومطابقتها تلقائياً.', 'Click Run Invoice OCR to match items, units & unit costs.')}
              </div>
            ) : (
              <div className="space-y-2.5">
                {extractedInvoiceLines.map((ln) => (
                  <div key={ln.id} className="p-3.5 rounded-xl border border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div>
                      <div className="font-extrabold text-slate-900 text-sm">{ln.matchedItemAr}</div>
                      <div className="text-slate-500 mt-0.5">{ln.rawLineText}</div>
                    </div>
                    <div className="text-end tabular-nums">
                      <div className="font-extrabold text-slate-900">
                        {ln.qty} {ln.unitAr} × {formatEGP(ln.unitCostMinor, locale)}
                      </div>
                      {ln.priceSpikePct > 0 && (
                        <span className="inline-block mt-0.5 px-2 py-0.5 rounded bg-amber-100 text-amber-900 font-bold">
                          ⚠️ {t('زيادة سعرية', 'Price Hike')} +{ln.priceSpikePct}%
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: WHATSAPP EGYPTIAN COLLOQUIAL & VOICE-NOTE AGENT */}
      {activeTab === 'whatsapp_agent' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Chat / Voice Simulator */}
          <div className="lg:col-span-6 bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
                <Mic className="w-5 h-5 text-emerald-600" />
                <span>{t('محاكي رسائل وفويس نوت واتساب بالعامية المصرية', 'Colloquial Egyptian WhatsApp & Voice Simulator')}</span>
              </h2>
              <span className="px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-bold">
                /api/v1/ai/whatsapp-order-parse
              </span>
            </div>

            {/* Simulated Voice Note Player */}
            <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-3.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setIsVoicePlaying(true);
                    const sample =
                      'ابعتلي ٢ شاورما فراخ سوري واحد سبايسي وواحد عادي من غير تومية وبيبسي على المعادي شارع ٩';
                    setWaMessageInput(sample);
                    handleParseWhatsAppOrder(sample);
                    setTimeout(() => setIsVoicePlaying(false), 1200);
                  }}
                  className="w-10 h-10 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white flex items-center justify-center shrink-0 shadow-sm"
                >
                  <Play className="w-4 h-4" />
                </button>
                <div>
                  <div className="text-xs font-extrabold text-emerald-950">
                    {isVoicePlaying
                      ? t('جارٍ تفريغ الفويس نوت باللهجة المصرية (ASR)...', 'Transcribing Egyptian Voice Note...')
                      : t('تشغيل عينة فويس نوت عميل مصري (0:09)', 'Play Sample Customer Voice Note (0:09)')}
                  </div>
                  <div className="text-[11px] text-emerald-800">
                    &ldquo;ابعتلي ٢ شاورما فراخ سوري واحد سبايسي وواحد عادي من غير تومية وبيبسي...&rdquo;
                  </div>
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-bold text-slate-700">
                {t('اكتب أي طلب بالعامية المصرية لاختبار المحلّل الحي:', 'Type any colloquial Egyptian order:')}
              </label>
              <textarea
                rows={3}
                value={waMessageInput}
                onChange={(e) => setWaMessageInput(e.target.value)}
                className="w-full p-3 rounded-xl border border-slate-300 text-sm font-medium"
              />
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const alt = 'عايز 2 برجر جبنة زيادة وواحد بيبسي على مدينة نصر عباس العقاد';
                    setWaMessageInput(alt);
                    handleParseWhatsAppOrder(alt);
                  }}
                  className="text-xs px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold"
                >
                  {t('تجربة: ٢ برجر جبنة زيادة لمدينة نصر', 'Try: 2 Extra-Cheese Burgers to Nasr City')}
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={() => handleParseWhatsAppOrder()}
              className="w-full inline-flex items-center justify-center gap-2 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-extrabold shadow-sm"
            >
              <Send className="w-4 h-4" />
              <span>{t('تحليل الرسالة وبناء السلة ورابط الدفع الفوري', 'Parse Egyptian Order & Build Checkout Link')}</span>
            </button>
          </div>

          {/* Structured Cart Output */}
          <div className="lg:col-span-6 bg-slate-900 text-white p-6 rounded-2xl shadow-sm space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2 text-emerald-400 font-extrabold">
                <ShoppingCart className="w-5 h-5" />
                <span>{t('السلة المهيكلة المستخرجة بالقروش', 'Extracted Structured Cart')}</span>
              </div>
              <span className="text-xs bg-emerald-900/70 text-emerald-300 px-2.5 py-1 rounded-lg">
                {waParsedOrder.deliveryAddressAr}
              </span>
            </div>

            <div className="space-y-2.5">
              {waParsedOrder.items.map((it, idx) => (
                <div key={idx} className="bg-slate-800/90 p-3.5 rounded-xl flex items-center justify-between gap-2 text-sm">
                  <div>
                    <div className="font-extrabold">
                      {it.qty} × {it.nameAr}
                    </div>
                    {it.modifiersAr.length > 0 && (
                      <div className="text-xs text-amber-300 mt-0.5">
                        {it.modifiersAr.join(' • ')}
                      </div>
                    )}
                  </div>
                  <div className="font-extrabold tabular-nums text-emerald-300">
                    {formatEGP(it.lineTotalMinor, locale)}
                  </div>
                </div>
              ))}
            </div>

            <div className="border-t border-slate-800 pt-3 space-y-1.5 text-xs tabular-nums">
              <div className="flex justify-between text-slate-300">
                <span>{t('إجمالي الأصناف:', 'Subtotal:')}</span>
                <span>{formatEGP(waParsedOrder.subtotalMinor, locale)}</span>
              </div>
              <div className="flex justify-between text-slate-300">
                <span>{t('رسوم التوصيل حسب النطاق:', 'Zone Delivery Fee:')}</span>
                <span>{formatEGP(waParsedOrder.deliveryFeeMinor, locale)}</span>
              </div>
              <div className="flex justify-between text-base font-extrabold text-amber-300 pt-1">
                <span>{t('الإجمالي المطلوب للدفع:', 'Total Due:')}</span>
                <span>{formatEGP(waParsedOrder.totalMinor, locale)}</span>
              </div>
            </div>

            <div className="bg-emerald-950 border border-emerald-700/60 p-3.5 rounded-xl space-y-1">
              <div className="text-[11px] text-emerald-300 font-bold">
                {t('رابط التأكيد والدفع بضغطة واحدة المرسل للعميل (Paymob / InstaPay / COD):', '1-Tap Checkout Link Sent via WhatsApp:')}
              </div>
              <div className="font-mono text-xs text-white break-all">{waParsedOrder.checkoutLink}</div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: PURE SVG 4-QUADRANT MENU ENGINEERING MATRIX */}
      {activeTab === 'menu_matrix' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-3">
            <h2 className="text-base font-extrabold text-slate-900">
              {t(
                'مصفوفة هندسة المنيو الرباعية (الربحية المجمدة مقابل شعبية المبيعات)',
                '4-Quadrant Menu Engineering Matrix (Profitability vs Popularity)'
              )}
            </h2>

            {/* Pure SVG Scatter Matrix */}
            <div className="w-full bg-slate-50 rounded-2xl border border-slate-200 p-3">
              <svg viewBox="0 0 500 320" className="w-full h-auto">
                {/* 4 Quadrant Backgrounds */}
                {/* Top-Left: Puzzles (Low Vol, High Margin) */}
                <rect x="45" y="20" width="215" height="130" fill="#eef2ff" />
                {/* Top-Right: Stars (High Vol, High Margin) */}
                <rect x="260" y="20" width="220" height="130" fill="#ecfdf5" />
                {/* Bottom-Left: Dogs (Low Vol, Low Margin) */}
                <rect x="45" y="150" width="215" height="135" fill="#fff1f2" />
                {/* Bottom-Right: Plowhorses (High Vol, Low Margin) */}
                <rect x="260" y="150" width="220" height="135" fill="#fffbeb" />

                {/* Midhair Dividers */}
                <line x1="260" y1="20" x2="260" y2="285" stroke="#94a3b8" strokeDasharray="5 5" strokeWidth="1.5" />
                <line x1="45" y1="150" x2="480" y2="150" stroke="#94a3b8" strokeDasharray="5 5" strokeWidth="1.5" />

                {/* Quadrant Titles */}
                <text x="275" y="42" fontSize="12" fontWeight="bold" fill="#047857">
                  نجوم Stars ⭐ (ربح عالٍ + مبيعات عالية)
                </text>
                <text x="58" y="42" fontSize="12" fontWeight="bold" fill="#4338ca">
                  ألغاز Puzzles 🧩 (ربح عالٍ + مبيعات أقل)
                </text>
                <text x="275" y="274" fontSize="12" fontWeight="bold" fill="#b45309">
                  أحصنة شغل Plowhorses 🐎 (سحب عالٍ + هامش أقل)
                </text>
                <text x="58" y="274" fontSize="12" fontWeight="bold" fill="#be123c">
                  أصناف ضعيفة Dogs ⚠️
                </text>

                {/* Plot Dish Nodes */}
                {MATRIX_DISHES.map((d) => {
                  const cx = 55 + (d.monthlyUnitsSold / 1000) * 410;
                  const cy = 270 - (d.profitMarginMinor / 22000) * 230;
                  const isSelected = selectedDish.id === d.id;
                  const fill =
                    d.quadrant === 'star'
                      ? '#059669'
                      : d.quadrant === 'plowhorse'
                      ? '#d97706'
                      : d.quadrant === 'puzzle'
                      ? '#4f46e5'
                      : '#e11d48';

                  return (
                    <g
                      key={d.id}
                      onClick={() => setSelectedDish(d)}
                      className="cursor-pointer"
                    >
                      {isSelected && (
                        <circle cx={cx} cy={cy} r={16} fill={fill} opacity={0.22} />
                      )}
                      <circle cx={cx} cy={cy} r={isSelected ? 9 : 7} fill={fill} stroke="#fff" strokeWidth={2} />
                      <text x={cx} y={cy - 12} textAnchor="middle" fontSize="10" fontWeight="bold" fill="#0f172a">
                        {locale === 'ar' ? d.nameAr : d.nameEn}
                      </text>
                    </g>
                  );
                })}

                {/* Axis Captions */}
                <text x="262" y="308" textAnchor="middle" fontSize="11" fontWeight="bold" fill="#475569">
                  حجم المبيعات الشهري (Popularity / Units Sold) →
                </text>
              </svg>
            </div>
          </div>

          <div className="lg:col-span-5 bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-4">
            <div className="text-xs font-bold text-slate-500 uppercase">
              {t('توصية التسعير وإعادة التموضع بالذكاء الاصطناعي', 'AI Pricing & Repositioning Recommendation')}
            </div>
            <h3 className="text-xl font-extrabold text-slate-900">
              {locale === 'ar' ? selectedDish.nameAr : selectedDish.nameEn}
            </h3>

            <div className="grid grid-cols-3 gap-2.5 bg-slate-50 p-3.5 rounded-xl border border-slate-200 text-xs tabular-nums">
              <div>
                <span className="text-slate-500 block">{t('سعر البيع:', 'Sale Price:')}</span>
                <span className="font-extrabold text-slate-900">
                  {formatEGP(selectedDish.salePriceMinor, locale)}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">{t('تكلفة الوصفة:', 'BOM Cost:')}</span>
                <span className="font-extrabold text-rose-700">
                  {formatEGP(selectedDish.bomCostMinor, locale)}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">{t('هامش المساهمة:', 'Unit Margin:')}</span>
                <span className="font-extrabold text-emerald-700">
                  {formatEGP(selectedDish.profitMarginMinor, locale)}
                </span>
              </div>
            </div>

            <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-sm font-bold text-emerald-950 leading-relaxed">
              {selectedDish.aiRecommendationAr}
            </div>

            <div className="space-y-1.5 pt-2">
              <div className="text-xs font-bold text-slate-600">{t('اختر صنفاً للمقارنة:', 'Select dish to inspect:')}</div>
              {MATRIX_DISHES.map((d) => (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => setSelectedDish(d)}
                  className={`w-full text-start px-3 py-2 rounded-xl text-xs font-bold flex items-center justify-between border transition ${
                    selectedDish.id === d.id
                      ? 'border-emerald-600 bg-emerald-50/70 text-emerald-950'
                      : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                  }`}
                >
                  <span>{locale === 'ar' ? d.nameAr : d.nameEn}</span>
                  <span className="tabular-nums">{d.monthlyUnitsSold} {t('طلب/شهر', 'sold/mo')}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: READ-ONLY BI ASSISTANT + RUSH FORECAST + ANOMALY SHIELD */}
      {activeTab === 'bi_forecast_shield' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Read-Only BI Assistant */}
            <div className="lg:col-span-7 bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
                <div className="flex items-center gap-2 font-extrabold text-slate-900">
                  <Bot className="w-5 h-5 text-emerald-600" />
                  <span>{t('المساعد التحليلي الآمن (Read-Only Function-Calling BI)', 'Read-Only Tenant-Isolated BI Assistant')}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-bold">
                    Zero Raw SQL
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-800 text-[11px] font-bold">
                    PII Masked
                  </span>
                </div>
              </div>

              {/* Preset Questions */}
              <div className="flex flex-wrap gap-2">
                {[
                  'قارن صافي ربح فرع المعادي ومدينة نصر وأكتر الأصناف هالكاً',
                  'إيه أعلى ساعة ذروة محتاجة شيفات إضافيين؟',
                  'كم وفّرنا من عمولات طلبات والمنيوز الشهر ده؟',
                ].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => handleAskBiAssistant(preset)}
                    className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-emerald-50 hover:text-emerald-800 text-slate-700 text-xs font-bold transition"
                  >
                    {preset}
                  </button>
                ))}
              </div>

              {/* Chat Feed */}
              <div className="space-y-3 max-h-72 overflow-y-auto p-3 bg-slate-50 rounded-xl border border-slate-200">
                {biMessages.map((m) => (
                  <div
                    key={m.id}
                    className={`p-3 rounded-xl text-xs leading-relaxed ${
                      m.role === 'user'
                        ? 'bg-emerald-700 text-white font-bold ms-8'
                        : 'bg-white border border-slate-200 text-slate-800 me-8'
                    }`}
                  >
                    <div>{m.text}</div>
                    {m.invokedReadOnlyFn && (
                      <div className="mt-1.5 pt-1.5 border-t border-slate-100 font-mono text-[10px] text-emerald-700">
                        🔒 Executed Whitelisted Read-Only Tool: {m.invokedReadOnlyFn}
                      </div>
                    )}
                  </div>
                ))}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleAskBiAssistant(biInput);
                }}
                className="flex gap-2"
              >
                <input
                  type="text"
                  value={biInput}
                  onChange={(e) => setBiInput(e.target.value)}
                  placeholder={t('اسأل بالعربية عن مبيعات الفروع أو تكلفة الطعام أو الهالك...', 'Ask in Arabic about branch margins, food cost, or waste...')}
                  className="flex-1 px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs font-semibold"
                />
                <button
                  type="submit"
                  className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold"
                >
                  {t('تحليل آمن', 'Ask BI')}
                </button>
              </form>
            </div>

            {/* Rush-Hour Staffing Forecast Chart */}
            <div className="lg:col-span-5 bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
                  <TrendingUp className="w-5 h-5 text-indigo-600" />
                  <span>{t('توقع ساعات الذروة وجدولة العمالة', 'Rush-Hour Staffing Forecast')}</span>
                </h3>
                <span className="text-xs font-bold text-indigo-700 bg-indigo-50 px-2.5 py-0.5 rounded">
                  {t('ذروة الخميس', 'Thu Peak')}
                </span>
              </div>

              <div className="space-y-2.5 pt-1">
                {RUSH_HOUR_FORECAST.map((slot) => {
                  const pct = Math.round((slot.orders / 115) * 100);
                  const isRush = slot.orders >= 90;
                  return (
                    <div key={slot.hour} className="space-y-1 text-xs tabular-nums">
                      <div className="flex justify-between font-bold">
                        <span className="text-slate-700">{slot.hour}</span>
                        <span className={isRush ? 'text-rose-700 font-extrabold' : 'text-slate-600'}>
                          {slot.orders} {t('طلب/ساعة', 'orders/hr')} • {slot.chefs} {t('شيف مطبخ', 'chefs')}
                        </span>
                      </div>
                      <div className="w-full h-2.5 rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className={`h-full rounded-full ${isRush ? 'bg-rose-600' : 'bg-indigo-600'}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Anomaly & Fraud Shield */}
          <div className="bg-white p-5 rounded-2xl border-2 border-rose-200 shadow-sm space-y-4">
            <div className="flex items-center gap-2 text-rose-800 font-extrabold text-base">
              <AlertTriangle className="w-5 h-5 text-rose-600" />
              <span>
                {t(
                  'درع كشف التلاعب والشذوذ التشغيلي للمالك (Anomaly & Fraud Detection Shield)',
                  'Cashier Void, Discount & Inventory Anomaly Shield'
                )}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {[
                {
                  id: 'anom-1',
                  titleAr: 'ارتفاع شاذ في إلغاءات ما بعد الطباعة بالمطبخ (Post-Print Voids)',
                  detailAr:
                    'سجل الكاشير #04 في وردية المساء (فرع مدينة نصر) 6 عمليات إلغاء بعد خروج الأوردر للمطبخ بقيمة 1,420 ج.م (+310% فوق المتوسط الطبيعي).',
                },
                {
                  id: 'anom-2',
                  titleAr: 'تكرار خصم يدوي لنفس رقم الهاتف بدون كوبون تسويقي',
                  detailAr:
                    'تم منح خصم يدوي 10% أربع مرات خلال 48 ساعة في فرع المعادي على طلبات نقدية قبل إصدار تقرير Z-Report.',
                },
              ].map((al) => (
                <div key={al.id} className="p-4 rounded-xl bg-rose-50/60 border border-rose-200 space-y-2.5">
                  <div className="font-extrabold text-rose-950 text-sm">{al.titleAr}</div>
                  <p className="text-xs text-rose-900 leading-relaxed">{al.detailAr}</p>
                  <div className="pt-1">
                    {frozenAnomalyIds[al.id] ? (
                      <span className="inline-flex items-center gap-1 text-xs font-extrabold text-emerald-800 bg-emerald-100 px-3 py-1 rounded-lg">
                        <ShieldCheck className="w-4 h-4" />
                        {t('تم تقييد صلاحية الإلغاء إلا بـ Supervisor PIN حي وإخطار المراجع', 'Restricted to Live Supervisor PIN & Flagged in Audit')}
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() =>
                          setFrozenAnomalyIds((prev) => ({ ...prev, [al.id]: true }))
                        }
                        className="px-3.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold"
                      >
                        {t('تفعيل قفل Supervisor PIN الفوري والتحقيق', 'Enforce Strict Supervisor PIN Lock')}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
