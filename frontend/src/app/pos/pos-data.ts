export type SalesChannel =
  | 'dine_in'
  | 'takeaway_pos'
  | 'call_center'
  | 'talabat'
  | 'elmenus';

export type OrderType = 'dine_in' | 'takeaway' | 'delivery';

export interface ChannelConfig {
  id: SalesChannel;
  labelAr: string;
  labelEn: string;
  defaultOrderType: OrderType;
  markupMultiplier: number;
  defaultTaxInclusive: boolean;
  isAggregator: boolean;
  commissionPct: number;
  badgeColor: string;
}

export const SALES_CHANNELS: ChannelConfig[] = [
  {
    id: 'dine_in',
    labelAr: 'صالة',
    labelEn: 'Dine-in',
    defaultOrderType: 'dine_in',
    markupMultiplier: 1.0,
    defaultTaxInclusive: false,
    isAggregator: false,
    commissionPct: 0,
    badgeColor: 'bg-emerald-600 text-white',
  },
  {
    id: 'takeaway_pos',
    labelAr: 'كاشير تيك أواي',
    labelEn: 'Takeaway POS',
    defaultOrderType: 'takeaway',
    markupMultiplier: 1.0,
    defaultTaxInclusive: true,
    isAggregator: false,
    commissionPct: 0,
    badgeColor: 'bg-teal-600 text-white',
  },
  {
    id: 'call_center',
    labelAr: 'كول سنتر',
    labelEn: 'Call Center',
    defaultOrderType: 'delivery',
    markupMultiplier: 1.0,
    defaultTaxInclusive: true,
    isAggregator: false,
    commissionPct: 0,
    badgeColor: 'bg-sky-600 text-white',
  },
  {
    id: 'talabat',
    labelAr: 'Talabat طلبات',
    labelEn: 'Talabat (+25%)',
    defaultOrderType: 'delivery',
    markupMultiplier: 1.25,
    defaultTaxInclusive: true,
    isAggregator: true,
    commissionPct: 25,
    badgeColor: 'bg-orange-600 text-white',
  },
  {
    id: 'elmenus',
    labelAr: 'Elmenus المنيوز',
    labelEn: 'Elmenus (+22%)',
    defaultOrderType: 'delivery',
    markupMultiplier: 1.22,
    defaultTaxInclusive: true,
    isAggregator: true,
    commissionPct: 22,
    badgeColor: 'bg-rose-600 text-white',
  },
];

export interface PosCategory {
  id: string;
  nameAr: string;
  nameEn: string;
}

export interface PosVariant {
  id: string;
  nameAr: string;
  nameEn: string;
  priceDeltaMinor: number;
}

export interface PosModifier {
  id: string;
  nameAr: string;
  nameEn: string;
  priceMinor: number;
  isExclusion?: boolean;
}

export interface PosModifierGroup {
  id: string;
  nameAr: string;
  nameEn: string;
  minSelect: number;
  maxSelect: number;
  options: PosModifier[];
}

export interface PosProduct {
  id: string;
  sku: string;
  categoryId: string;
  stationId: string;
  stationNameAr: string;
  stationNameEn: string;
  nameAr: string;
  nameEn: string;
  basePriceMinor: number;
  unitCostMinor: number;
  isAvailable: boolean;
  variants?: PosVariant[];
  modifierGroupIds: string[];
}

export interface CustomerAddress {
  id: string;
  labelAr: string;
  areaAr: string;
  detailsAr: string;
  deliveryFeeMinor: number;
}

export interface RepeatOrderLine {
  productId: string;
  variantId?: string;
  modifierIds: string[];
  qty: number;
  note?: string;
}

export interface CallCenterCustomer {
  id: string;
  phone: string;
  nameAr: string;
  nameEn: string;
  tier: 'Gold' | 'Silver' | 'Bronze';
  loyaltyPoints: number;
  totalOrders: number;
  notesAr?: string;
  addresses: CustomerAddress[];
  lastOrderSummaryAr: string;
  lastOrderDate: string;
  lastOrderItems: RepeatOrderLine[];
}

export const POS_CATEGORIES: PosCategory[] = [
  { id: 'all', nameAr: 'كل الأصناف', nameEn: 'All Items' },
  { id: 'grill', nameAr: 'مشويات الفحم', nameEn: 'Charcoal Grill' },
  { id: 'shawarma', nameAr: 'الشاورما والسندوتشات', nameEn: 'Shawarma & Wraps' },
  { id: 'tagines', nameAr: 'الطواجن المصرية', nameEn: 'Egyptian Tagines' },
  { id: 'appetizers', nameAr: 'المقبلات والسلطات', nameEn: 'Appetizers & Salads' },
  { id: 'drinks', nameAr: 'المشروبات والحلويات', nameEn: 'Drinks & Desserts' },
];

export const POS_MODIFIER_GROUPS: Record<string, PosModifierGroup> = {
  spice: {
    id: 'spice',
    nameAr: 'التتبيلة ودرجة الحرارة (إجباري)',
    nameEn: 'Spice Level (Required)',
    minSelect: 1,
    maxSelect: 1,
    options: [
      { id: 'mod-reg', nameAr: 'عادي (تتبيلة المحروسة)', nameEn: 'Regular', priceMinor: 0 },
      { id: 'mod-spicy', nameAr: 'سبايسي', nameEn: 'Spicy Chili', priceMinor: 0 },
    ],
  },
  addons: {
    id: 'addons',
    nameAr: 'إضافات مميزة (حد أقصى 3)',
    nameEn: 'Extra Add-ons (Max 3)',
    minSelect: 0,
    maxSelect: 3,
    options: [
      { id: 'mod-cheddar', nameAr: 'جبنة شيدر زيادة', nameEn: 'Extra Cheddar', priceMinor: 2500 },
      { id: 'mod-toumia', nameAr: 'صوص تومية زيادة', nameEn: 'Extra Garlic Sauce', priceMinor: 1500 },
      { id: 'mod-tahini', nameAr: 'طحينة بلدي زيادة', nameEn: 'Extra Tahini', priceMinor: 1500 },
      { id: 'mod-bread', nameAr: 'عيش سوري محمص إضافي', nameEn: 'Extra Saj Bread', priceMinor: 1000 },
    ],
  },
  exclusions: {
    id: 'exclusions',
    nameAr: 'استبعادات المطبخ (تؤثر على الـ BOM)',
    nameEn: 'Kitchen Exclusions',
    minSelect: 0,
    maxSelect: 3,
    options: [
      { id: 'mod-no-onion', nameAr: 'بدون بصل', nameEn: 'No Onion', priceMinor: 0, isExclusion: true },
      { id: 'mod-no-pickles', nameAr: 'بدون مخلل', nameEn: 'No Pickles', priceMinor: 0, isExclusion: true },
      { id: 'mod-no-garlic', nameAr: 'بدون تومية', nameEn: 'No Garlic Sauce', priceMinor: 0, isExclusion: true },
    ],
  },
};

export const POS_PRODUCTS: PosProduct[] = [
  {
    id: 'prd-mix-grill',
    sku: 'GRL-101',
    categoryId: 'grill',
    stationId: 'grill',
    stationNameAr: 'محطة المشويات Grill',
    stationNameEn: 'Grill Station',
    nameAr: 'مشكل مشويات المحروسة على الفحم',
    nameEn: 'Mahrousa Mixed Charcoal Grill',
    basePriceMinor: 38000,
    unitCostMinor: 13200,
    isAvailable: true,
    variants: [
      { id: 'var-third', nameAr: 'ثلث كيلو فردي', nameEn: '330g Single', priceDeltaMinor: 0 },
      { id: 'var-half', nameAr: 'نصف كيلو بلس', nameEn: '500g Plus', priceDeltaMinor: 14000 },
      { id: 'var-kilo', nameAr: 'كيلو عائلي ملكي', nameEn: '1kg Family Platter', priceDeltaMinor: 49000 },
    ],
    modifierGroupIds: ['spice', 'addons', 'exclusions'],
  },
  {
    id: 'prd-kofta',
    sku: 'GRL-102',
    categoryId: 'grill',
    stationId: 'grill',
    stationNameAr: 'محطة المشويات Grill',
    stationNameEn: 'Grill Station',
    nameAr: 'كفتة حاتي ضاني بلدي',
    nameEn: 'Egyptian Hati Kofta',
    basePriceMinor: 26500,
    unitCostMinor: 9100,
    isAvailable: true,
    variants: [
      { id: 'var-quarter', nameAr: 'ربع كيلو مع أرز وسلطات', nameEn: '250g Meal', priceDeltaMinor: 0 },
      { id: 'var-half-k', nameAr: 'نصف كيلو كفتة حاتي', nameEn: '500g Kofta', priceDeltaMinor: 21000 },
    ],
    modifierGroupIds: ['spice', 'addons', 'exclusions'],
  },
  {
    id: 'prd-shish',
    sku: 'GRL-103',
    categoryId: 'grill',
    stationId: 'grill',
    stationNameAr: 'محطة المشويات Grill',
    stationNameEn: 'Grill Station',
    nameAr: 'شيش طاووق متبل بالزبادي والفحم',
    nameEn: 'Charcoal Shish Tawook',
    basePriceMinor: 24500,
    unitCostMinor: 7800,
    isAvailable: true,
    modifierGroupIds: ['spice', 'addons', 'exclusions'],
  },
  {
    id: 'prd-tarb',
    sku: 'GRL-104',
    categoryId: 'grill',
    stationId: 'grill',
    stationNameAr: 'محطة المشويات Grill',
    stationNameEn: 'Grill Station',
    nameAr: 'طرب ضاني على الفحم',
    nameEn: 'Grilled Lamb Tarb',
    basePriceMinor: 34000,
    unitCostMinor: 12500,
    isAvailable: true,
    modifierGroupIds: ['spice', 'exclusions'],
  },
  {
    id: 'prd-shawarma-chk',
    sku: 'SHW-201',
    categoryId: 'shawarma',
    stationId: 'shawarma',
    stationNameAr: 'الشاورما والمقليات',
    stationNameEn: 'Shawarma & Fry',
    nameAr: 'شاورما فراخ سوري ع الفحم',
    nameEn: 'Syrian Chicken Shawarma',
    basePriceMinor: 11500,
    unitCostMinor: 3600,
    isAvailable: true,
    variants: [
      { id: 'var-saj-reg', nameAr: 'ساندوتش سوري لارج', nameEn: 'Large Saj Wrap', priceDeltaMinor: 0 },
      { id: 'var-arabi', nameAr: 'بوكس شاورما عربي + بطاطس', nameEn: 'Arabi Box + Fries', priceDeltaMinor: 7500 },
    ],
    modifierGroupIds: ['spice', 'addons', 'exclusions'],
  },
  {
    id: 'prd-shawarma-meat',
    sku: 'SHW-202',
    categoryId: 'shawarma',
    stationId: 'shawarma',
    stationNameAr: 'الشاورما والمقليات',
    stationNameEn: 'Shawarma & Fry',
    nameAr: 'شاورما لحم بلدي بالطحينة',
    nameEn: 'Egyptian Beef Shawarma',
    basePriceMinor: 13500,
    unitCostMinor: 4700,
    isAvailable: true,
    variants: [
      { id: 'var-kaiser', nameAr: 'عيش كيزر دبل', nameEn: 'Double Kaiser', priceDeltaMinor: 0 },
      { id: 'var-saj-meat', nameAr: 'ساندوتش صاج سوري', nameEn: 'Syrian Saj Wrap', priceDeltaMinor: 2000 },
    ],
    modifierGroupIds: ['spice', 'addons', 'exclusions'],
  },
  {
    id: 'prd-hawawshi',
    sku: 'SHW-203',
    categoryId: 'shawarma',
    stationId: 'shawarma',
    stationNameAr: 'الشاورما والمقليات',
    stationNameEn: 'Shawarma & Fry',
    nameAr: 'حواوشي المحروسة المخصوص ع الفحم',
    nameEn: 'Charcoal Stuffed Hawawshi',
    basePriceMinor: 12000,
    unitCostMinor: 4100,
    isAvailable: true,
    modifierGroupIds: ['spice', 'addons', 'exclusions'],
  },
  {
    id: 'prd-tagine-akkawi',
    sku: 'TAG-301',
    categoryId: 'tagines',
    stationId: 'grill',
    stationNameAr: 'محطة المشويات Grill',
    stationNameEn: 'Grill Station',
    nameAr: 'طاجن عكاوي بالبصل المكرمل في الفخار',
    nameEn: 'Claypot Oxtail Akkawi Tagine',
    basePriceMinor: 36000,
    unitCostMinor: 12900,
    isAvailable: true,
    modifierGroupIds: ['spice', 'exclusions'],
  },
  {
    id: 'prd-molokhia',
    sku: 'TAG-302',
    categoryId: 'tagines',
    stationId: 'shawarma',
    stationNameAr: 'الشاورما والمقليات',
    stationNameEn: 'Shawarma & Fry',
    nameAr: 'طاجن ملوخية بالطشة المصرية مع أرز بالشعرية',
    nameEn: 'Egyptian Molokhia & Vermicelli Rice',
    basePriceMinor: 9500,
    unitCostMinor: 2400,
    isAvailable: true,
    modifierGroupIds: [],
  },
  {
    id: 'prd-mombar',
    sku: 'APP-401',
    categoryId: 'appetizers',
    stationId: 'shawarma',
    stationNameAr: 'الشاورما والمقليات',
    stationNameEn: 'Shawarma & Fry',
    nameAr: 'ممبار بلدي محمر بالخلطة',
    nameEn: 'Crispy Egyptian Mombar',
    basePriceMinor: 13000,
    unitCostMinor: 4200,
    isAvailable: true,
    modifierGroupIds: ['spice'],
  },
  {
    id: 'prd-tahini-salad',
    sku: 'APP-402',
    categoryId: 'appetizers',
    stationId: 'cold',
    stationNameAr: 'المقبلات والسلطات',
    stationNameEn: 'Cold & Salads',
    nameAr: 'تشكيلة مقبلات (طحينة + بابا غنوج + سلطة بلدي)',
    nameEn: 'Mezze Trio (Tahini, Baba Ghanoush, Salad)',
    basePriceMinor: 7500,
    unitCostMinor: 1800,
    isAvailable: true,
    modifierGroupIds: ['exclusions'],
  },
  {
    id: 'prd-sobia',
    sku: 'DRK-501',
    categoryId: 'drinks',
    stationId: 'drinks',
    stationNameAr: 'المشروبات والحلويات',
    stationNameEn: 'Drinks & Desserts',
    nameAr: 'سوبيا المحروسة بالقشطة وجوز الهند',
    nameEn: 'Fresh Coconut Cream Sobia',
    basePriceMinor: 5500,
    unitCostMinor: 1400,
    isAvailable: true,
    modifierGroupIds: [],
  },
  {
    id: 'prd-om-ali',
    sku: 'DRK-502',
    categoryId: 'drinks',
    stationId: 'drinks',
    stationNameAr: 'المشروبات والحلويات',
    stationNameEn: 'Drinks & Desserts',
    nameAr: 'طاجن أم علي بالمكسرات والقشطة البلدي',
    nameEn: 'Oven-Baked Om Ali with Nuts',
    basePriceMinor: 8500,
    unitCostMinor: 2300,
    isAvailable: true,
    modifierGroupIds: [],
  },
  {
    id: 'prd-pepsi',
    sku: 'DRK-503',
    categoryId: 'drinks',
    stationId: 'drinks',
    stationNameAr: 'المشروبات والحلويات',
    stationNameEn: 'Drinks & Desserts',
    nameAr: 'بيبسي / مشروب غازي مثلج ٣٣٠ مل',
    nameEn: 'Chilled Soft Drink 330ml',
    basePriceMinor: 3000,
    unitCostMinor: 1600,
    isAvailable: true,
    modifierGroupIds: [],
  },
];

export const CALL_CENTER_CUSTOMERS: CallCenterCustomer[] = [
  {
    id: 'cust-01',
    phone: '01012345678',
    nameAr: 'أ/ طارق عبد العزيز المنياوي',
    nameEn: 'Tarek Abdelaziz',
    tier: 'Gold',
    loyaltyPoints: 1840,
    totalOrders: 27,
    notesAr: 'عميل VIP - يفضل العيش السوري المحمص والطحينة الزيادة',
    addresses: [
      {
        id: 'addr-1',
        labelAr: 'المنزل - المعادي',
        areaAr: 'المعادي سرايات',
        detailsAr: 'شارع 9، عمارة 14، الدور 3، شقة 6 - بجوار محطة مترو المعادي',
        deliveryFeeMinor: 3000,
      },
      {
        id: 'addr-2',
        labelAr: 'المكتب - القرية الذكية / القطامية',
        areaAr: 'زهراء المعادي',
        detailsAr: 'شارع الخمسين، برج النخيل الإداري، الدور 5',
        deliveryFeeMinor: 4000,
      },
    ],
    lastOrderSummaryAr: '1× مشكل مشويات نصف كيلو بلس (سبايسي، طحينة زيادة) + 2× شاورما فراخ سوري (جبنة شيدر زيادة، بدون بصل) + 2× سوبيا',
    lastOrderDate: 'منذ 3 أيام',
    lastOrderItems: [
      {
        productId: 'prd-mix-grill',
        variantId: 'var-half',
        modifierIds: ['mod-spicy', 'mod-tahini'],
        qty: 1,
      },
      {
        productId: 'prd-shawarma-chk',
        variantId: 'var-saj-reg',
        modifierIds: ['mod-reg', 'mod-cheddar', 'mod-no-onion'],
        qty: 2,
      },
      {
        productId: 'prd-sobia',
        modifierIds: [],
        qty: 2,
      },
    ],
  },
  {
    id: 'cust-02',
    phone: '01122334455',
    nameAr: 'د/ مريم حسن الشاذلي',
    nameEn: 'Dr. Mariam El-Shazly',
    tier: 'Silver',
    loyaltyPoints: 760,
    totalOrders: 11,
    notesAr: 'يرجى عدم رن الجرس بعد 10 مساءً - الاتصال هاتفياً فقط',
    addresses: [
      {
        id: 'addr-3',
        labelAr: 'المنزل - مدينة نصر',
        areaAr: 'مدينة نصر - مكرم عبيد',
        detailsAr: 'شارع مكرم عبيد الرئيسي، عمارة 42، الدور 7، شقة 72',
        deliveryFeeMinor: 3500,
      },
    ],
    lastOrderSummaryAr: '2× شيش طاووق (عادي، بدون بصل) + 1× تشكيلة مقبلات + 1× طاجن أم علي',
    lastOrderDate: 'الأسبوع الماضي',
    lastOrderItems: [
      {
        productId: 'prd-shish',
        modifierIds: ['mod-reg', 'mod-no-onion'],
        qty: 2,
      },
      {
        productId: 'prd-tahini-salad',
        modifierIds: [],
        qty: 1,
      },
      {
        productId: 'prd-om-ali',
        modifierIds: [],
        qty: 1,
      },
    ],
  },
  {
    id: 'cust-03',
    phone: '01288776655',
    nameAr: 'م/ كريم فؤاد الجندي',
    nameEn: 'Eng. Karim Fouad',
    tier: 'Gold',
    loyaltyPoints: 2310,
    totalOrders: 34,
    notesAr: 'محول من طلبات عبر كوبون DIRECT15 - يفضل الدفع InstaPay أو كاش',
    addresses: [
      {
        id: 'addr-4',
        labelAr: 'فيلا 18 - دجلة المعادي',
        areaAr: 'دجلة المعادي',
        detailsAr: 'شارع 216، فيلا 18، أمام نادي المعادي الرياضي',
        deliveryFeeMinor: 2500,
      },
    ],
    lastOrderSummaryAr: '1× مشكل مشويات كيلو عائلي ملكي (عادي) + 2× حواوشي المحروسة (سبايسي، جبنة شيدر زيادة)',
    lastOrderDate: 'أمس',
    lastOrderItems: [
      {
        productId: 'prd-mix-grill',
        variantId: 'var-kilo',
        modifierIds: ['mod-reg'],
        qty: 1,
      },
      {
        productId: 'prd-hawawshi',
        modifierIds: ['mod-spicy', 'mod-cheddar'],
        qty: 2,
      },
    ],
  },
];

/**
 * Resolves channel-specific price in integer piasters (`_minor`).
 * Aggregator channels apply configured markup rounded to nearest 500 piasters (5 EGP)
 * to preserve restaurant net margins after 22%-25% commissions.
 */
export function resolveChannelPriceMinor(baseMinor: number, channel: SalesChannel): number {
  const cfg = SALES_CHANNELS.find((c) => c.id === channel);
  if (!cfg || cfg.markupMultiplier === 1) return baseMinor;
  const raw = Math.round(baseMinor * cfg.markupMultiplier);
  return Math.ceil(raw / 500) * 500;
}
