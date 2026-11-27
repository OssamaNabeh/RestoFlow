'use client';

import React, { Suspense, useState, useEffect, useMemo } from 'react';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import {
  ShoppingBag,
  Sparkles,
  Flame,
  Clock,
  Star,
  Plus,
  Minus,
  Check,
  X,
  MapPin,
  Phone,
  Banknote,
  CreditCard,
  Wallet,
  Smartphone,
  QrCode,
  Upload,
  FileCheck,
  AlertTriangle,
  CheckCircle2,
  Copy,
  ShieldCheck,
  Truck,
  ChefHat,
  Home,
} from 'lucide-react';
import { formatEGP, calculateEgyptTaxWaterfall } from '@/lib/money';
import { useI18n } from '@/lib/i18n';
import { apiRequest } from '@/lib/api';

interface StoreMenuItem {
  id: string;
  categoryId: string;
  nameAr: string;
  nameEn: string;
  descAr: string;
  descEn: string;
  priceMinor: number;
  aggregatorPriceMinor: number;
  calories: number;
  allergensAr: string[];
  allergensEn: string[];
  badgeAr?: string;
  badgeEn?: string;
  hasModifiers?: boolean;
}

interface DeliveryZoneOption {
  id: string;
  nameAr: string;
  nameEn: string;
  feeMinor: number;
  minOrderMinor: number;
  etaAr: string;
  etaEn: string;
}

interface StoreCartItem {
  key: string;
  item: StoreMenuItem;
  qty: number;
  modifiersAr: string[];
  modifiersPriceMinor: number;
}

type StorePaymentMethod = 'cod' | 'paymob_card' | 'mobile_wallet' | 'fawry_ref' | 'instapay_ocr';

const STORE_CATEGORIES = [
  { id: 'popular', nameAr: 'الأكثر مبيعاً 🔥', nameEn: 'Most Popular 🔥' },
  { id: 'grill', nameAr: 'مشويات الفحم', nameEn: 'Charcoal Grill' },
  { id: 'shawarma', nameAr: 'الشاورما والسندوتشات', nameEn: 'Shawarma & Wraps' },
  { id: 'tagines', nameAr: 'الطواجن المصرية', nameEn: 'Claypot Tagines' },
  { id: 'sides', nameAr: 'المقبلات والسلطات', nameEn: 'Sides & Dips' },
  { id: 'drinks', nameAr: 'المشروبات والحلويات', nameEn: 'Drinks & Desserts' },
];

const STORE_ITEMS: StoreMenuItem[] = [
  {
    id: 'st-mix-grill',
    categoryId: 'popular',
    nameAr: 'مشكل مشويات المحروسة الملكي (نصف كيلو)',
    nameEn: 'Mahrousa Royal Mixed Grill (500g)',
    descAr: 'كباب بتلو، كفتة حاتي ضاني، شيش طاووق، وطرب مشوي على الفحم مع أرز بسمتي وعيش سوري.',
    descEn: 'Veal kabab, lamb kofta, shish tawook & tarb over charcoal with basmati rice & bread.',
    priceMinor: 49500,
    aggregatorPriceMinor: 62000,
    calories: 920,
    allergensAr: ['جلوتين', 'زبادي (ألبان)'],
    allergensEn: ['Gluten', 'Dairy'],
    badgeAr: 'توفير 125 ج.م بالطلب المباشر',
    badgeEn: 'Save 125 EGP Direct',
    hasModifiers: true,
  },
  {
    id: 'st-kofta',
    categoryId: 'grill',
    nameAr: 'وجبة كفتة حاتي ضاني ع الفحم',
    nameEn: 'Charcoal Hati Lamb Kofta Meal',
    descAr: 'ربع كيلو كفتة حاتي بلدي متبلة بخلطة المحروسة السرية مع أرز بالشعرية وسلطة خضراء.',
    descEn: '250g authentic Egyptian lamb kofta with vermicelli rice & fresh salad.',
    priceMinor: 26500,
    aggregatorPriceMinor: 33000,
    calories: 680,
    allergensAr: ['جلوتين'],
    allergensEn: ['Gluten'],
    hasModifiers: true,
  },
  {
    id: 'st-shish',
    categoryId: 'grill',
    nameAr: 'شيش طاووق مشوي على الفحم',
    nameEn: 'Charcoal Shish Tawook Platter',
    descAr: 'قطع صدور وأوراك دجاج متبلة بالزبادي والزعتر البري مشوية على الفحم مع تومية وبطاطس.',
    descEn: 'Yogurt-herb marinated chicken skewers over charcoal with garlic dip & fries.',
    priceMinor: 24500,
    aggregatorPriceMinor: 30500,
    calories: 590,
    allergensAr: ['ألبان', 'بيض (التومية)'],
    allergensEn: ['Dairy', 'Egg'],
    hasModifiers: true,
  },
  {
    id: 'st-shawarma-box',
    categoryId: 'shawarma',
    nameAr: 'بوكس شاورما فراخ عربي ع الفحم',
    nameEn: 'Syrian Charcoal Shawarma Arabi Box',
    descAr: 'شرائح شاورما دجاج متبلة في عيش صاج محمص مقطعة مع بطاطس مقرمشة، مخلل وتومية.',
    descEn: 'Sliced toasted saj chicken shawarma bites with crispy fries, pickles & toumia.',
    priceMinor: 19000,
    aggregatorPriceMinor: 24000,
    calories: 740,
    allergensAr: ['جلوتين', 'بيض'],
    allergensEn: ['Gluten', 'Egg'],
    badgeAr: 'الأكثر طلباً',
    badgeEn: 'Bestseller',
    hasModifiers: true,
  },
  {
    id: 'st-hawawshi',
    categoryId: 'shawarma',
    nameAr: 'حواوشي المحروسة المخصوص ع الفحم',
    nameEn: 'Charcoal Stuffed Beef Hawawshi',
    descAr: 'رغيف بلدي مقرمش محشو لحم بلدي مفروم متبل ومشوي على شبكة الفحم.',
    descEn: 'Crispy baladi pita stuffed with spiced minced beef grilled over charcoal.',
    priceMinor: 12000,
    aggregatorPriceMinor: 15000,
    calories: 640,
    allergensAr: ['جلوتين', 'حار اختياري 🌶️'],
    allergensEn: ['Gluten'],
    hasModifiers: true,
  },
  {
    id: 'st-tagine-akkawi',
    categoryId: 'tagines',
    nameAr: 'طاجن عكاوي بالبصل المكرمل في الفخار',
    nameEn: 'Claypot Caramelized Onion Oxtail Tagine',
    descAr: 'مطهو ببطء في الفرن الفلاحي لمدة ٤ ساعات، يقدم ساخناً مع أرز أبيض بالسمن البلدي.',
    descEn: 'Slow-braised for 4 hours in earthenware claypot, served with ghee rice.',
    priceMinor: 36000,
    aggregatorPriceMinor: 45000,
    calories: 860,
    allergensAr: ['ألبان (سمن بلدي)'],
    allergensEn: ['Dairy (Ghee)'],
    hasModifiers: true,
  },
  {
    id: 'st-tahini',
    categoryId: 'sides',
    nameAr: 'علبة طحينة بلدي بالسمسم المحمص',
    nameEn: 'Fresh Roasted Sesame Tahini Dip',
    descAr: 'طحينة سمسم صافي متبلة بالكمون والليمون وزيت الزيتون.',
    descEn: 'Pure roasted sesame tahini whipped with lemon, cumin & olive oil.',
    priceMinor: 3500,
    aggregatorPriceMinor: 4500,
    calories: 210,
    allergensAr: ['سمسم'],
    allergensEn: ['Sesame'],
  },
  {
    id: 'st-pepsi',
    categoryId: 'drinks',
    nameAr: 'بيبسي مثلج ٣٣٠ مل',
    nameEn: 'Chilled Pepsi Can 330ml',
    descAr: 'مشروب غازي بارد منعش مع المشويات.',
    descEn: 'Ice-cold soft drink 330ml.',
    priceMinor: 3000,
    aggregatorPriceMinor: 4000,
    calories: 140,
    allergensAr: [],
    allergensEn: [],
  },
  {
    id: 'st-om-ali',
    categoryId: 'drinks',
    nameAr: 'طاجن أم علي بالمكسرات والقشطة البلدي',
    nameEn: 'Warm Om Ali with Nuts & Clotted Cream',
    descAr: 'رقائق ملفيه مخبوزة بالحليب الطازج، القشطة البلدي، الفستق والزبيب.',
    descEn: 'Baked puff pastry soaked in sweet milk, clotted cream, pistachios & raisins.',
    priceMinor: 8500,
    aggregatorPriceMinor: 11000,
    calories: 520,
    allergensAr: ['ألبان', 'مكسرات', 'جلوتين'],
    allergensEn: ['Dairy', 'Nuts', 'Gluten'],
  },
];

const DELIVERY_ZONES: DeliveryZoneOption[] = [
  {
    id: 'zn-maadi',
    nameAr: 'المعادي سرايات ودجلة',
    nameEn: 'Maadi Sarayat & Degla',
    feeMinor: 2500,
    minOrderMinor: 15000,
    etaAr: '25 - 35 دقيقة',
    etaEn: '25 - 35 mins',
  },
  {
    id: 'zn-zahraa',
    nameAr: 'زهراء المعادي والأتوستراد',
    nameEn: 'Zahraa El-Maadi',
    feeMinor: 3500,
    minOrderMinor: 20000,
    etaAr: '35 - 45 دقيقة',
    etaEn: '35 - 45 mins',
  },
  {
    id: 'zn-nasr',
    nameAr: 'مدينة نصر ومصر الجديدة',
    nameEn: 'Nasr City & Heliopolis',
    feeMinor: 4000,
    minOrderMinor: 25000,
    etaAr: '35 - 50 دقيقة',
    etaEn: '35 - 50 mins',
  },
  {
    id: 'zn-dokki',
    nameAr: 'الدقي والمهندسين',
    nameEn: 'Dokki & Mohandessin',
    feeMinor: 4500,
    minOrderMinor: 28000,
    etaAr: '40 - 55 دقيقة',
    etaEn: '40 - 55 mins',
  },
];

const MODIFIER_CHOICES = [
  { id: 'spicy', labelAr: 'سبايسي حار 🌶️', labelEn: 'Spicy 🌶️', priceMinor: 0 },
  { id: 'cheddar', labelAr: 'جبنة شيدر زيادة', labelEn: 'Extra Cheddar', priceMinor: 2500 },
  { id: 'no-onion', labelAr: 'بدون بصل', labelEn: 'No Onion', priceMinor: 0 },
  { id: 'extra-bread', labelAr: 'عيش سوري إضافي', labelEn: 'Extra Saj Bread', priceMinor: 1000 },
];

function StorefrontContent() {
  const params = useParams();
  const searchParams = useSearchParams();
  const { locale, dir, toggleLocale, t } = useI18n();

  const slug = typeof params?.slug === 'string' ? params.slug : 'demo-grill';

  // Auto-read ?promo=DIRECT15&src=talabat from Aggregator-to-Direct QR Receipts!
  const urlPromo = searchParams.get('promo');
  const urlSrc = searchParams.get('src');

  const [promoCode, setPromoCode] = useState<string>('');
  const [promoSource, setPromoSource] = useState<string>('');
  const [discountPct, setDiscountPct] = useState<number>(0);

  useEffect(() => {
    if (urlPromo && urlPromo.toUpperCase() === 'DIRECT15') {
      setPromoCode('DIRECT15');
      setPromoSource(urlSrc || 'talabat');
      setDiscountPct(15);
    }
  }, [urlPromo, urlSrc]);

  const [activeCategory, setActiveCategory] = useState<string>('popular');
  const [cart, setCart] = useState<StoreCartItem[]>([
    {
      key: 'st-mix-grill::base',
      item: STORE_ITEMS[0],
      qty: 1,
      modifiersAr: [],
      modifiersPriceMinor: 0,
    },
  ]);

  // Modifier customization sheet
  const [sheetItem, setSheetItem] = useState<StoreMenuItem | null>(null);
  const [sheetMods, setSheetMods] = useState<string[]>([]);

  // Checkout Drawer / Modal state
  const [checkoutOpen, setCheckoutOpen] = useState<boolean>(false);
  const [customerName, setCustomerName] = useState<string>('أحمد محمد الشافعي');
  const [customerPhone, setCustomerPhone] = useState<string>('01012345678');
  const [selectedZoneId, setSelectedZoneId] = useState<string>('zn-maadi');
  const [addressDetails, setAddressDetails] = useState<string>(
    'شارع 9، عمارة 18، الدور 4، شقة 8 — بجوار محطة مترو المعادي'
  );
  const [paymentMethod, setPaymentMethod] = useState<StorePaymentMethod>('cod');
  const [walletProvider, setWalletProvider] = useState<'vodafone' | 'orange' | 'etisalat'>('vodafone');
  const [walletPhone, setWalletPhone] = useState<string>('01012345678');

  // Fawry Reference Code live countdown timer
  const [fawryRefCode] = useState<string>('984-210-5539');
  const [fawryRemainingSec, setFawryRemainingSec] = useState<number>(30 * 60 - 1);

  // Hardened InstaPay OCR + Unique Reference Deduplication state
  const [usedInstapayRefs, setUsedInstapayRefs] = useState<string[]>(['IPN-2026-USED9901']);
  const [instapayFileName, setInstapayFileName] = useState<string>('');
  const [ocrStatus, setOcrStatus] = useState<
    'idle' | 'scanning' | 'verified' | 'duplicate_error' | 'mismatch_warning'
  >('idle');
  const [ocrExtractedRef, setOcrExtractedRef] = useState<string>('');
  const [ocrExtractedMinor, setOcrExtractedMinor] = useState<number>(0);
  const [copiedIpa, setCopiedIpa] = useState<boolean>(false);

  // Live Order Status Tracker after submission
  const [submittedOrder, setSubmittedOrder] = useState<{
    orderNumber: string;
    totalMinor: number;
    paymentLabelAr: string;
    stage: 0 | 1 | 2 | 3;
  } | null>(null);

  useEffect(() => {
    if (paymentMethod !== 'fawry_ref' || !checkoutOpen) return;
    const tId = setInterval(() => {
      setFawryRemainingSec((s) => (s > 0 ? s - 1 : 0));
    }, 1000);
    return () => clearInterval(tId);
  }, [paymentMethod, checkoutOpen]);

  const selectedZone = useMemo(
    () => DELIVERY_ZONES.find((z) => z.id === selectedZoneId) || DELIVERY_ZONES[0],
    [selectedZoneId]
  );

  const subtotalMinor = useMemo(
    () =>
      cart.reduce(
        (sum, c) => sum + (c.item.priceMinor + c.modifiersPriceMinor) * c.qty,
        0
      ),
    [cart]
  );

  const discountMinor = useMemo(
    () => Math.round((subtotalMinor * discountPct) / 100),
    [subtotalMinor, discountPct]
  );

  const waterfall = useMemo(
    () =>
      calculateEgyptTaxWaterfall({
        subtotalMinor,
        discountMinor,
        orderType: 'delivery',
        vatPct: 14,
        taxInclusive: true,
        deliveryFeeMinor: cart.length > 0 ? selectedZone.feeMinor : 0,
      }),
    [subtotalMinor, discountMinor, cart.length, selectedZone.feeMinor]
  );

  const belowMinOrder = subtotalMinor < selectedZone.minOrderMinor;
  const remainingForMinMinor = Math.max(0, selectedZone.minOrderMinor - subtotalMinor);

  // Smart AI Upsell Strip items (recommends Tahini & Pepsi when grill/shawarma is in cart!)
  const upsellCandidates = useMemo(() => {
    const inCartIds = new Set(cart.map((c) => c.item.id));
    return STORE_ITEMS.filter(
      (i) => (i.id === 'st-tahini' || i.id === 'st-pepsi' || i.id === 'st-om-ali') && !inCartIds.has(i.id)
    );
  }, [cart]);

  const addItemToCart = (item: StoreMenuItem, modIds: string[] = []) => {
    const chosenMods = MODIFIER_CHOICES.filter((m) => modIds.includes(m.id));
    const modPrice = chosenMods.reduce((s, m) => s + m.priceMinor, 0);
    const key = `${item.id}::${[...modIds].sort().join(',') || 'base'}`;

    setCart((prev) => {
      const idx = prev.findIndex((x) => x.key === key);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = { ...copy[idx], qty: copy[idx].qty + 1 };
        return copy;
      }
      return [
        ...prev,
        {
          key,
          item,
          qty: 1,
          modifiersAr: chosenMods.map((m) => (locale === 'ar' ? m.labelAr : m.labelEn)),
          modifiersPriceMinor: modPrice,
        },
      ];
    });
  };

  const changeQty = (key: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((c) => (c.key === key ? { ...c, qty: c.qty + delta } : c))
        .filter((c) => c.qty > 0)
    );
  };

  // Run InstaPay Receipt OCR & Unique Reference Number Deduplication Check
  const runInstaPayOcrCheck = async (fileName: string, simulatedRef: string, amountMinor: number) => {
    setInstapayFileName(fileName);
    setOcrStatus('scanning');

    const normalizedRef = simulatedRef.trim().toUpperCase();
    const isDuplicateLocal = usedInstapayRefs.includes(normalizedRef);

    const apiRes = await apiRequest<{
      valid?: boolean;
      duplicate?: boolean;
      reference_number?: string;
      extracted_amount_minor?: number;
    }>('/payments/instapay/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        reference_number: normalizedRef,
        ocr_extracted_amount_minor: amountMinor,
        expected_amount_minor: waterfall.totalMinor,
        receipt_filename: fileName,
      }),
      fallbackData: {
        valid: !isDuplicateLocal && amountMinor === waterfall.totalMinor,
        duplicate: isDuplicateLocal,
        reference_number: normalizedRef,
        extracted_amount_minor: amountMinor,
      },
    });

    setOcrExtractedRef(apiRes.reference_number || normalizedRef);
    setOcrExtractedMinor(apiRes.extracted_amount_minor ?? amountMinor);

    if (apiRes.duplicate || isDuplicateLocal) {
      setOcrStatus('duplicate_error');
    } else if ((apiRes.extracted_amount_minor ?? amountMinor) !== waterfall.totalMinor) {
      setOcrStatus('mismatch_warning');
    } else {
      setOcrStatus('verified');
    }
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const generatedRef = `IPN-2026-${Math.floor(100000 + Math.random() * 900000)}`;
    runInstaPayOcrCheck(file.name, generatedRef, waterfall.totalMinor);
  };

  const isPhoneValid = /^01[0125][0-9]{8}$/.test(customerPhone.replace(/\s+/g, ''));

  const canSubmitOrder =
    cart.length > 0 &&
    !belowMinOrder &&
    isPhoneValid &&
    (paymentMethod !== 'instapay_ocr' || ocrStatus === 'verified');

  const handlePlaceDirectOrder = async () => {
    if (!canSubmitOrder) return;
    const orderNumber = `WEB-${Math.floor(20000 + Math.random() * 79000)}`;

    await apiRequest(`/public/${slug}/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        order_number: orderNumber,
        customer_name: customerName,
        customer_phone: customerPhone,
        delivery_zone_id: selectedZone.id,
        address: addressDetails,
        promo_code: promoCode || null,
        source_aggregator: promoSource || null,
        payment_method: paymentMethod,
        instapay_ref: paymentMethod === 'instapay_ocr' ? ocrExtractedRef : null,
        total_minor: waterfall.totalMinor,
      }),
      fallbackData: { ok: true, order_number: orderNumber },
    });

    if (paymentMethod === 'instapay_ocr' && ocrExtractedRef) {
      setUsedInstapayRefs((prev) => [...prev, ocrExtractedRef.toUpperCase()]);
    }

    const paymentNames: Record<StorePaymentMethod, string> = {
      cod: t('الدفع نقداً عند الاستلام (COD)', 'Cash on Delivery (COD)'),
      paymob_card: t('بطاقة بنكية / ميزة (Paymob 3DS)', 'Bank Card / Meeza (3DS)'),
      mobile_wallet: t('محفظة إلكترونية (فودافون/أورانج/اتصالات كاش)', 'Mobile Wallet'),
      fawry_ref: `${t('كود فوري المرجعي', 'Fawry Reference')} #${fawryRefCode}`,
      instapay_ocr: `InstaPay OCR (${ocrExtractedRef})`,
    };

    setSubmittedOrder({
      orderNumber,
      totalMinor: waterfall.totalMinor,
      paymentLabelAr: paymentNames[paymentMethod],
      stage: 1,
    });
    setCheckoutOpen(false);
  };

  const visibleItems = useMemo(() => {
    if (activeCategory === 'popular') return STORE_ITEMS;
    return STORE_ITEMS.filter((i) => i.categoryId === activeCategory);
  }, [activeCategory]);

  const fawryMmSs = `${String(Math.floor(fawryRemainingSec / 60)).padStart(2, '0')}:${String(
    fawryRemainingSec % 60
  ).padStart(2, '0')}`;

  return (
    <div dir={dir} className="min-h-screen bg-slate-50 text-slate-900 pb-28">
      {/* Aggregator-to-Direct Auto-Applied Promo Banner */}
      {discountPct > 0 ? (
        <div className="bg-gradient-to-r from-emerald-700 via-teal-700 to-emerald-800 text-white px-4 py-2.5 text-center text-xs font-extrabold flex flex-wrap items-center justify-center gap-2">
          <Sparkles className="w-4 h-4 text-amber-300 shrink-0" />
          <span>
            {t(
              `🎉 أهلاً بك من إيصال ${promoSource === 'elmenus' ? 'المنيوز' : 'طلبات'}! تم تفعيل خصم الطلب المباشر 15% تلقائياً بكود (${promoCode}) — بدون أي عمولة وسيطة!`,
              `🎉 Welcome from ${promoSource}! 15% Direct Promo (${promoCode}) applied automatically!`
            )}
          </span>
        </div>
      ) : (
        <div className="bg-slate-900 text-amber-300 px-4 py-2 text-xs flex flex-wrap items-center justify-center gap-2">
          <QrCode className="w-4 h-4" />
          <span>
            {t(
              'هل مسحت كود QR من إيصال طلبات أو المنيوز؟',
              'Scanned an Aggregator-to-Direct QR receipt?'
            )}
          </span>
          <button
            type="button"
            onClick={() => {
              setPromoCode('DIRECT15');
              setPromoSource('talabat');
              setDiscountPct(15);
            }}
            className="px-2.5 py-0.5 rounded-full bg-amber-400 text-slate-950 font-extrabold hover:bg-amber-300 transition"
          >
            {t('تفعيل عرض إيصال QR (?promo=DIRECT15&src=talabat)', 'Activate DIRECT15 (15% OFF)')}
          </button>
        </div>
      )}

      {/* Branded Restaurant Hero Banner */}
      <header className="bg-gradient-to-br from-slate-950 via-slate-900 to-emerald-950 text-white px-4 pt-5 pb-7">
        <div className="max-w-4xl mx-auto space-y-4">
          <div className="flex items-center justify-between">
            <Link
              href="/"
              className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold flex items-center gap-1.5"
            >
              <Home className="w-3.5 h-3.5" />
              <span>{t('بوابة النظام', 'Portal')}</span>
            </Link>
            <button
              type="button"
              onClick={toggleLocale}
              className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold"
            >
              {locale === 'ar' ? 'English' : 'عربي'}
            </button>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/30 text-emerald-300 text-xs font-extrabold">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
                <span>{t('مفتوح الآن • الطلب المباشر بدون عمولة', 'OPEN NOW • Zero-Commission Direct Store')}</span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
                {t('مشويات ومطبخ المحروسة', 'Al-Mahrousa Charcoal Grill & Kitchen')}
              </h1>
              <p className="text-xs sm:text-sm text-slate-300">
                {t(
                  'أصل المشويات على الفحم البلدي والطواجن الفلاحي في مصر • أسعار الموقع الرسمي أوفر بـ 20% من تطبيقات التوصيل!',
                  'Authentic Egyptian charcoal grill & claypot tagines • Direct store prices are 20% lower than food apps!'
                )}
              </p>
            </div>

            <div className="flex items-center gap-3 text-xs tabular-nums">
              <div className="px-3 py-2 rounded-xl bg-white/10 backdrop-blur-sm">
                <div className="font-extrabold text-amber-300 flex items-center gap-1">
                  <Star className="w-3.5 h-3.5 fill-amber-300" />
                  <span>4.9 (1,420+)</span>
                </div>
                <div className="text-[11px] text-slate-300">{t('تقييم موثق', 'Verified Reviews')}</div>
              </div>
              <div className="px-3 py-2 rounded-xl bg-white/10 backdrop-blur-sm">
                <div className="font-extrabold text-emerald-300 flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5" />
                  <span>{locale === 'ar' ? selectedZone.etaAr : selectedZone.etaEn}</span>
                </div>
                <div className="text-[11px] text-slate-300">{t('زمن التوصيل', 'Delivery ETA')}</div>
              </div>
            </div>
          </div>
        </div>
      </header>

      {/* Live Order Status Tracker (Shown after placing order!) */}
      {submittedOrder && (
        <section className="max-w-4xl mx-auto px-4 mt-5">
          <div className="bg-white rounded-2xl border-2 border-emerald-500 p-5 shadow-lg space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="text-xs font-extrabold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-full">
                  {t('متتبع حالة الطلب الحي • إشعار WhatsApp مرسل ✓', 'Live Order Tracker • WhatsApp Sent ✓')}
                </span>
                <h2 className="text-lg font-extrabold text-slate-900 mt-1 tabular-nums">
                  {t(`طلبك رقم #${submittedOrder.orderNumber}`, `Order #${submittedOrder.orderNumber}`)}
                </h2>
                <p className="text-xs text-slate-600">
                  {submittedOrder.paymentLabelAr} •{' '}
                  <strong className="tabular-nums">
                    {formatEGP(submittedOrder.totalMinor, locale)}
                  </strong>
                </p>
              </div>

              <button
                type="button"
                onClick={() =>
                  setSubmittedOrder((prev) =>
                    prev
                      ? { ...prev, stage: Math.min(3, prev.stage + 1) as 0 | 1 | 2 | 3 }
                      : null
                  )
                }
                className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold"
              >
                {t('تحديث المرحلة التالية (محاكاة)', 'Advance Status Stage')}
              </button>
            </div>

            <div className="grid grid-cols-4 gap-2 text-center text-xs">
              {[
                { labelAr: 'تم استلام الطلب', labelEn: 'Confirmed', icon: CheckCircle2 },
                { labelAr: 'على الفحم بالمطبخ', labelEn: 'On Grill (KDS)', icon: ChefHat },
                { labelAr: 'الكابتن في الطريق', labelEn: 'Out for Delivery', icon: Truck },
                { labelAr: 'تم التسليم', labelEn: 'Delivered', icon: Sparkles },
              ].map((step, idx) => {
                const Icon = step.icon;
                const done = submittedOrder.stage >= idx;
                return (
                  <div
                    key={idx}
                    className={`p-3 rounded-xl border transition ${
                      done
                        ? 'bg-emerald-50 border-emerald-400 text-emerald-900 font-extrabold'
                        : 'bg-slate-50 border-slate-200 text-slate-400'
                    }`}
                  >
                    <Icon className="w-5 h-5 mx-auto mb-1" />
                    <div>{locale === 'ar' ? step.labelAr : step.labelEn}</div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* Sticky Category Navigation Bar */}
      <nav className="sticky top-0 z-20 bg-white/95 backdrop-blur-sm border-b border-slate-200 shadow-sm">
        <div className="max-w-4xl mx-auto px-4 py-2.5 flex items-center gap-2 overflow-x-auto">
          {STORE_CATEGORIES.map((cat) => {
            const active = activeCategory === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setActiveCategory(cat.id)}
                className={`px-4 py-2 rounded-full text-xs font-extrabold whitespace-nowrap transition ${
                  active
                    ? 'bg-emerald-600 text-white shadow-sm'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {locale === 'ar' ? cat.nameAr : cat.nameEn}
              </button>
            );
          })}
        </div>
      </nav>

      {/* Menu Item Cards */}
      <main className="max-w-4xl mx-auto px-4 pt-5 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {visibleItems.map((item) => (
            <article
              key={item.id}
              className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm hover:shadow-md transition flex flex-col justify-between gap-3"
            >
              <div className="space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <h3 className="font-extrabold text-base text-slate-900">
                    {locale === 'ar' ? item.nameAr : item.nameEn}
                  </h3>
                  {item.badgeAr && (
                    <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[10px] font-extrabold whitespace-nowrap">
                      {locale === 'ar' ? item.badgeAr : item.badgeEn}
                    </span>
                  )}
                </div>

                <p className="text-xs text-slate-600 leading-relaxed">
                  {locale === 'ar' ? item.descAr : item.descEn}
                </p>

                {/* Calories & Allergen Tags */}
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[11px] font-semibold tabular-nums flex items-center gap-1">
                    <Flame className="w-3 h-3 text-orange-500" />
                    {item.calories} {t('سعرة حرارية', 'kcal')}
                  </span>
                  {(locale === 'ar' ? item.allergensAr : item.allergensEn).map((alg, i) => (
                    <span
                      key={i}
                      className="px-2 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-semibold"
                    >
                      {t('حساسية:', 'Allergen:')} {alg}
                    </span>
                  ))}
                </div>
              </div>

              <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between">
                <div className="tabular-nums">
                  <span className="font-extrabold text-base text-emerald-700">
                    {formatEGP(item.priceMinor, locale)}
                  </span>
                  <span className="ms-2 text-xs text-slate-400 line-through">
                    {formatEGP(item.aggregatorPriceMinor, locale)}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    if (item.hasModifiers) {
                      setSheetItem(item);
                      setSheetMods([]);
                    } else {
                      addItemToCart(item, []);
                    }
                  }}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold flex items-center gap-1.5 shadow-sm transition"
                >
                  <Plus className="w-4 h-4" />
                  <span>{t('أضف للسلة', 'Add')}</span>
                </button>
              </div>
            </article>
          ))}
        </div>

        {/* Smart AI Upsell Strip right on the storefront */}
        {cart.length > 0 && upsellCandidates.length > 0 && (
          <section className="rounded-2xl bg-gradient-to-r from-amber-50 to-emerald-50 border border-amber-200 p-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-extrabold text-amber-950">
              <Sparkles className="w-4 h-4 text-amber-600 shrink-0" />
              <span>
                {t(
                  'اقتراح الذكاء الاصطناعي: اللي طلب مشويات غالباً بيضيف طحينة بلدي وبيبسي — أضف بضغطة واحدة!',
                  'Smart AI Upsell: Guests ordering grill usually add fresh Tahini & chilled Pepsi — 1-tap add!'
                )}
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {upsellCandidates.map((up) => (
                <button
                  key={up.id}
                  type="button"
                  onClick={() => addItemToCart(up, [])}
                  className="px-3 py-2 rounded-xl bg-white hover:bg-emerald-600 hover:text-white border border-amber-300 text-xs font-extrabold text-slate-900 flex items-center gap-2 transition shadow-sm tabular-nums"
                >
                  <Plus className="w-3.5 h-3.5 text-emerald-600" />
                  <span>{locale === 'ar' ? up.nameAr : up.nameEn}</span>
                  <span className="text-emerald-700 font-bold">
                    +{formatEGP(up.priceMinor, locale)}
                  </span>
                </button>
              ))}
            </div>
          </section>
        )}
      </main>

      {/* Floating Mobile Cart Bar */}
      {cart.length > 0 && (
        <div className="fixed bottom-0 inset-x-0 z-30 p-3 bg-gradient-to-t from-slate-950/30 to-transparent pointer-events-none">
          <div className="max-w-2xl mx-auto pointer-events-auto">
            <button
              type="button"
              onClick={() => setCheckoutOpen(true)}
              className="w-full py-3.5 px-5 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white shadow-2xl flex items-center justify-between font-extrabold text-sm transition"
            >
              <span className="flex items-center gap-2.5">
                <span className="px-2.5 py-0.5 rounded-lg bg-emerald-800 text-xs tabular-nums">
                  {cart.reduce((s, c) => s + c.qty, 0)}
                </span>
                <ShoppingBag className="w-4 h-4" />
                <span>{t('عرض السلة وإتمام الطلب المباشر', 'View Cart & Direct Checkout')}</span>
              </span>
              <span className="tabular-nums text-base">
                {formatEGP(waterfall.totalMinor, locale)}
              </span>
            </button>
          </div>
        </div>
      )}

      {/* Modifier Sheet Modal */}
      {sheetItem && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white rounded-t-3xl sm:rounded-2xl max-w-md w-full p-5 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="font-extrabold text-base text-slate-900">
                  {locale === 'ar' ? sheetItem.nameAr : sheetItem.nameEn}
                </h3>
                <p className="text-xs text-slate-500">
                  {t('اختر التفضيلات والإضافات الخاصة بك', 'Customize your dish')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSheetItem(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-2">
              {MODIFIER_CHOICES.map((m) => {
                const selected = sheetMods.includes(m.id);
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() =>
                      setSheetMods((prev) =>
                        prev.includes(m.id) ? prev.filter((x) => x !== m.id) : [...prev, m.id]
                      )
                    }
                    className={`w-full p-3 rounded-xl border text-xs flex items-center justify-between transition ${
                      selected
                        ? 'bg-emerald-50 border-emerald-600 font-extrabold text-emerald-950'
                        : 'bg-white border-slate-200 text-slate-700'
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      {selected && <Check className="w-4 h-4 text-emerald-600" />}
                      <span>{locale === 'ar' ? m.labelAr : m.labelEn}</span>
                    </span>
                    <span className="tabular-nums font-bold text-emerald-700">
                      {m.priceMinor > 0 ? `+${formatEGP(m.priceMinor, locale)}` : t('مجاناً', 'Free')}
                    </span>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => {
                addItemToCart(sheetItem, sheetMods);
                setSheetItem(null);
              }}
              className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold text-sm"
            >
              {t('تأكيد وإضافة للسلة', 'Add to Cart')}
            </button>
          </div>
        </div>
      )}

      {/* Full Direct Checkout Modal (Delivery Zones + 5 Egyptian Payment Methods + InstaPay OCR) */}
      {checkoutOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white rounded-t-3xl sm:rounded-2xl max-w-2xl w-full max-h-[94vh] overflow-y-auto p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="font-extrabold text-lg text-slate-900 flex items-center gap-2">
                <ShoppingBag className="w-5 h-5 text-emerald-600" />
                <span>{t('سلة الطلب والدفع الآمن — مصر', 'Direct Cart & Egyptian Checkout')}</span>
              </h3>
              <button
                type="button"
                onClick={() => setCheckoutOpen(false)}
                className="p-2 rounded-lg hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Cart Items + Quantity */}
            <div className="space-y-2">
              {cart.map((c) => (
                <div
                  key={c.key}
                  className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2"
                >
                  <div>
                    <div className="font-bold text-xs text-slate-900">
                      {locale === 'ar' ? c.item.nameAr : c.item.nameEn}
                    </div>
                    {c.modifiersAr.length > 0 && (
                      <div className="text-[11px] text-emerald-700 font-semibold">
                        {c.modifiersAr.join(' • ')}
                      </div>
                    )}
                    <div className="text-xs font-extrabold text-slate-700 tabular-nums mt-0.5">
                      {formatEGP((c.item.priceMinor + c.modifiersPriceMinor) * c.qty, locale)}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 bg-white border border-slate-200 rounded-lg p-1">
                    <button
                      type="button"
                      onClick={() => changeQty(c.key, -1)}
                      className="w-6 h-6 rounded hover:bg-slate-100 flex items-center justify-center"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="w-6 text-center text-xs font-extrabold tabular-nums">
                      {c.qty}
                    </span>
                    <button
                      type="button"
                      onClick={() => changeQty(c.key, 1)}
                      className="w-6 h-6 rounded hover:bg-emerald-50 text-emerald-700 flex items-center justify-center"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {/* Smart AI Upsell Strip Inside Cart */}
            {upsellCandidates.length > 0 && (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 space-y-2">
                <p className="text-xs font-extrabold text-amber-950 flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-amber-600" />
                  <span>
                    {t(
                      'اللي طلب مشويات غالباً بيضيف طحينة وبيبسي — أضف بضغطة واحدة:',
                      'Frequently added with Charcoal Grill — 1-click add:'
                    )}
                  </span>
                </p>
                <div className="flex flex-wrap gap-2">
                  {upsellCandidates.map((up) => (
                    <button
                      key={up.id}
                      type="button"
                      onClick={() => addItemToCart(up, [])}
                      className="px-2.5 py-1.5 rounded-lg bg-white border border-amber-300 text-xs font-bold hover:bg-emerald-600 hover:text-white transition tabular-nums"
                    >
                      + {locale === 'ar' ? up.nameAr : up.nameEn} ({formatEGP(up.priceMinor, locale)})
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Customer Phone & Delivery Zone Selector (enforcing min_order_minor) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {t('الاسم بالكامل', 'Full Name')}
                </label>
                <input
                  type="text"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {t('رقم الموبايل المصري (010 / 011 / 012 / 015)', 'Egyptian Mobile Number')}
                </label>
                <div className="relative">
                  <Phone className="w-3.5 h-3.5 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="tel"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    placeholder="01012345678"
                    className={`w-full ps-8 pe-3 py-2 rounded-xl border text-xs font-mono tabular-nums ${
                      isPhoneValid ? 'border-slate-300' : 'border-rose-400 bg-rose-50'
                    }`}
                  />
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-bold text-slate-700">
                {t('منطقة التوصيل (تحدد الرسوم والحد الأدنى للطلب):', 'Delivery Zone (Fee & Minimum Order):')}
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {DELIVERY_ZONES.map((zn) => {
                  const active = zn.id === selectedZoneId;
                  return (
                    <button
                      key={zn.id}
                      type="button"
                      onClick={() => setSelectedZoneId(zn.id)}
                      className={`p-2.5 rounded-xl border text-start transition ${
                        active
                          ? 'bg-emerald-50 border-emerald-600'
                          : 'bg-white border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center justify-between text-xs font-extrabold">
                        <span className="flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5 text-emerald-600" />
                          {locale === 'ar' ? zn.nameAr : zn.nameEn}
                        </span>
                        <span className="text-emerald-700 tabular-nums">
                          {formatEGP(zn.feeMinor, locale)}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                        {t('حد أدنى:', 'Min:')} {formatEGP(zn.minOrderMinor, locale)} •{' '}
                        {locale === 'ar' ? zn.etaAr : zn.etaEn}
                      </div>
                    </button>
                  );
                })}
              </div>

              {belowMinOrder && (
                <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold flex items-center gap-2 tabular-nums">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>
                    {t(
                      `الحد الأدنى للتوصيل لمنطقة "${selectedZone.nameAr}" هو ${formatEGP(
                        selectedZone.minOrderMinor,
                        locale
                      )} — أضف أصناف بقيمة ${formatEGP(remainingForMinMinor, locale)} للمتابعة.`,
                      `Minimum order for ${selectedZone.nameEn} is ${formatEGP(
                        selectedZone.minOrderMinor,
                        locale
                      )} — add ${formatEGP(remainingForMinMinor, locale)} more.`
                    )}
                  </span>
                </div>
              )}

              <input
                type="text"
                value={addressDetails}
                onChange={(e) => setAddressDetails(e.target.value)}
                placeholder={t('الشارع، رقم العقار، الدور، الشقة، وعلامة مميزة...', 'Street, building, floor, landmark...')}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
              />
            </div>

            {/* 5 Egyptian Payment Method Tabs */}
            <div className="space-y-2.5">
              <label className="block text-xs font-bold text-slate-700">
                {t('وسيلة الدفع:', 'Select Payment Method:')}
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
                {(
                  [
                    { id: 'cod', ar: 'نقداً عند الاستلام', en: 'Cash (COD)', icon: Banknote },
                    { id: 'paymob_card', ar: 'بطاقة بنكية / ميزة', en: 'Card / Meeza 3DS', icon: CreditCard },
                    { id: 'mobile_wallet', ar: 'محفظة إلكترونية', en: 'Mobile Wallet', icon: Wallet },
                    { id: 'fawry_ref', ar: 'كود فوري المرجعي', en: 'Fawry Code', icon: QrCode },
                    { id: 'instapay_ocr', ar: 'تحويل InstaPay OCR', en: 'InstaPay OCR', icon: Smartphone },
                  ] as const
                ).map((pm) => {
                  const Icon = pm.icon;
                  const active = paymentMethod === pm.id;
                  return (
                    <button
                      key={pm.id}
                      type="button"
                      onClick={() => setPaymentMethod(pm.id)}
                      className={`p-2.5 rounded-xl border text-[11px] font-extrabold flex flex-col items-center gap-1 text-center transition ${
                        active
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                      <span>{locale === 'ar' ? pm.ar : pm.en}</span>
                    </button>
                  );
                })}
              </div>

              {/* Payment Method Details Panel */}
              {paymentMethod === 'paymob_card' && (
                <div className="p-3.5 rounded-xl bg-sky-50 border border-sky-200 text-xs space-y-2">
                  <div className="flex items-center justify-between font-extrabold text-sky-950">
                    <span>{t('بوابة Paymob المؤمنة (Visa / Mastercard / بطاقة ميزة الوطنية)', 'Paymob Hosted 3DS2 Checkout')}</span>
                    <ShieldCheck className="w-4 h-4 text-sky-700" />
                  </div>
                  <p className="text-sky-900">
                    {t(
                      'إطار معزول PCI-DSS SAQ-A يدعم التحقق الثلاثي 3D Secure 2.0 بدون تخزين بيانات البطاقة.',
                      'Tokenized 3DS2 frame — raw PAN/CVV never touches restaurant servers.'
                    )}
                  </p>
                </div>
              )}

              {paymentMethod === 'mobile_wallet' && (
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-xs">
                  <div className="flex items-center gap-2">
                    {[
                      { id: 'vodafone', label: 'فودافون كاش Vodafone' },
                      { id: 'orange', label: 'أورانج كاش Orange' },
                      { id: 'etisalat', label: 'اتصالات كاش e& money' },
                    ].map((w) => (
                      <button
                        key={w.id}
                        type="button"
                        onClick={() => setWalletProvider(w.id as 'vodafone' | 'orange' | 'etisalat')}
                        className={`px-2.5 py-1 rounded-lg font-bold border ${
                          walletProvider === w.id
                            ? 'bg-rose-600 text-white border-rose-600'
                            : 'bg-white text-slate-700 border-slate-300'
                        }`}
                      >
                        {w.label}
                      </button>
                    ))}
                  </div>
                  <input
                    type="tel"
                    value={walletPhone}
                    onChange={(e) => setWalletPhone(e.target.value)}
                    placeholder="رقم المحفظة 010..."
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 font-mono"
                  />
                </div>
              )}

              {paymentMethod === 'fawry_ref' && (
                <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-300 flex items-center justify-between text-xs">
                  <div>
                    <div className="font-extrabold text-amber-950">
                      {t('كود فوري المرجعي للدفع من أي منفذ أو تطبيق بنكي:', 'Fawry Reference Code:')}
                    </div>
                    <div className="font-mono font-extrabold text-lg text-slate-900 mt-0.5 tabular-nums">
                      {fawryRefCode}
                    </div>
                  </div>
                  <div className="text-end">
                    <span className="text-[11px] text-amber-800 block">
                      {t('عداد صلاحية الكود:', 'Expires in:')}
                    </span>
                    <span className="font-mono font-extrabold text-base text-rose-700 tabular-nums">
                      {fawryMmSs}
                    </span>
                  </div>
                </div>
              )}

              {paymentMethod === 'instapay_ocr' && (
                <div className="p-4 rounded-xl bg-violet-50 border border-violet-300 space-y-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="text-violet-900 font-bold block">
                        {t('عنوان الدفع اللحظي للمطعم (IPA):', 'Restaurant InstaPay IPA:')}
                      </span>
                      <span className="font-mono font-extrabold text-sm text-violet-950">
                        mahrousa.grill@instapay
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText('mahrousa.grill@instapay').catch(() => {});
                        setCopiedIpa(true);
                        setTimeout(() => setCopiedIpa(false), 2000);
                      }}
                      className="px-3 py-1.5 rounded-lg bg-violet-700 hover:bg-violet-600 text-white font-bold flex items-center gap-1"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>{copiedIpa ? t('تم النسخ ✓', 'Copied ✓') : t('نسخ الـ IPA', 'Copy IPA')}</span>
                    </button>
                  </div>

                  {/* Upload Receipt Image OR 1-Click OCR Test Buttons */}
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="cursor-pointer px-3 py-2 rounded-xl bg-white border border-violet-300 hover:bg-violet-100 font-bold text-violet-950 flex items-center gap-1.5">
                      <Upload className="w-4 h-4 text-violet-700" />
                      <span>{t('رفع صورة إيصال إنستاباي للفحص بالـ OCR', 'Upload InstaPay Receipt (OCR)')}</span>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handleFileInputChange}
                        className="hidden"
                      />
                    </label>

                    <button
                      type="button"
                      onClick={() =>
                        runInstaPayOcrCheck(
                          'instapay-valid-receipt.jpg',
                          `IPN-2026-${Math.floor(300000 + Math.random() * 600000)}`,
                          waterfall.totalMinor
                        )
                      }
                      className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold"
                    >
                      {t('محاكاة إيصال سليم (OCR فريد)', 'Simulate Valid OCR Receipt')}
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        runInstaPayOcrCheck(
                          'reused-screenshot.jpg',
                          'IPN-2026-USED9901',
                          waterfall.totalMinor
                        )
                      }
                      className="px-3 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-bold"
                    >
                      {t('اختبار كشف إيصال مكرر (UNIQUE)', 'Test Duplicate Ref Shield')}
                    </button>
                  </div>

                  {ocrStatus === 'verified' && (
                    <div className="p-3 rounded-xl bg-emerald-100 border border-emerald-400 text-emerald-950 flex items-start gap-2">
                      <FileCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                      <div>
                        <div className="font-extrabold">
                          {t(
                            'تم التحقق بالـ OCR بنجاح • الرقم المرجعي فريد ومطابق للمبلغ!',
                            'OCR Verified • Unique Reference & Exact Amount Match!'
                          )}
                        </div>
                        <div className="font-mono text-[11px] mt-0.5 tabular-nums">
                          File: {instapayFileName} | Ref: {ocrExtractedRef} | Amount:{' '}
                          {formatEGP(ocrExtractedMinor, locale)}
                        </div>
                      </div>
                    </div>
                  )}

                  {ocrStatus === 'duplicate_error' && (
                    <div className="p-3 rounded-xl bg-rose-100 border border-rose-400 text-rose-950 flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" />
                      <div>
                        <div className="font-extrabold">
                          {t(
                            `تحذير احتيال: الرقم المرجعي (${ocrExtractedRef}) مستخدم مسبقاً في طلب آخر — تم الرفض تلقائياً بواسطة قيد UNIQUE!`,
                            `Fraud Shield: Reference (${ocrExtractedRef}) was already used! Blocked by UNIQUE constraint.`
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Order Financial Summary */}
            <div className="p-3.5 rounded-xl bg-slate-900 text-white space-y-1.5 text-xs tabular-nums">
              <div className="flex justify-between text-slate-300">
                <span>{t('إجمالي الأصناف (شامل ضريبة القيمة المضافة 14%):', 'Items Subtotal (incl. 14% VAT):')}</span>
                <span>{formatEGP(waterfall.subtotalMinor, locale)}</span>
              </div>
              {waterfall.discountMinor > 0 && (
                <div className="flex justify-between text-emerald-400 font-bold">
                  <span>{t(`خصم الطلب المباشر (${promoCode} - 15%):`, `Direct Promo (${promoCode}):`)}</span>
                  <span>- {formatEGP(waterfall.discountMinor, locale)}</span>
                </div>
              )}
              <div className="flex justify-between text-slate-300">
                <span>{t(`رسوم توصيل (${selectedZone.nameAr}):`, 'Delivery Fee:')}</span>
                <span>{formatEGP(waterfall.deliveryFeeMinor, locale)}</span>
              </div>
              <div className="pt-2 mt-1 border-t border-slate-700 flex items-center justify-between text-base font-extrabold">
                <span>{t('الإجمالي النهائي المطلوب:', 'Final Total:')}</span>
                <span className="text-emerald-400">{formatEGP(waterfall.totalMinor, locale)}</span>
              </div>
            </div>

            <button
              type="button"
              disabled={!canSubmitOrder}
              onClick={handlePlaceDirectOrder}
              className="w-full py-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-300 text-white font-extrabold text-sm transition shadow-md"
            >
              {t('تأكيد وإرسال الطلب للمطبخ الآن', 'Confirm & Place Direct Order')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default function DirectStorefrontPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-slate-950 text-white flex items-center justify-center text-sm font-bold">
          جاري تحميل متجر مشويات المحروسة المباشر...
        </div>
      }
    >
      <StorefrontContent />
    </Suspense>
  );
}
