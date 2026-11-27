/**
 * Realistic Egyptian Restaurant Seed & Preview Data (`مشويات ومطبخ المحروسة — demo-grill`).
 * Used for instant preview and standalone fallback when FastAPI backend is offline.
 * All monetary figures are in integer piasters (1 EGP = 100 piasters).
 */

export interface DemoBranch {
  id: string;
  code: string;
  nameAr: string;
  nameEn: string;
  cityAr: string;
  addressAr: string;
  phone: string;
  isDefault: boolean;
  isCentralKitchen?: boolean;
  isOpen: boolean;
  openingHours: string;
  serviceChargePct: number;
  vatPct: number;
  taxInclusive: boolean;
  taxRegistrationNumber: string;
  etaActivityCode: string;
  ereceiptEnabled: boolean;
  geofenceRadiusMeters: number;
  requireFirstQrApproval: boolean;
  stationsCount: number;
  activeTablesCount: number;
  todaySalesMinor: number;
  todayOrdersCount: number;
}

export interface DemoStation {
  id: string;
  nameAr: string;
  nameEn: string;
  printerMode: 'bridge' | 'webusb';
  printerIp: string;
  paperWidthMm: 80 | 58;
  slaWarningMinutes: number;
  slaOverdueMinutes: number;
}

export interface DemoCategory {
  id: string;
  nameAr: string;
  nameEn: string;
  daypart: 'all_day' | 'breakfast' | 'lunch_dinner' | 'ramadan';
  availableFrom: string;
  availableTo: string;
  sortOrder: number;
  itemsCount: number;
}

export interface DemoVariant {
  id: string;
  nameAr: string;
  nameEn: string;
  sku: string;
  priceMinor: number;
}

export interface DemoModifierOption {
  id: string;
  nameAr: string;
  nameEn: string;
  priceMinor: number;
  inventoryRule?: string;
}

export interface DemoModifierGroup {
  id: string;
  nameAr: string;
  nameEn: string;
  minSelect: number;
  maxSelect: number;
  isRequired: boolean;
  options: DemoModifierOption[];
}

export interface DemoChannelPrices {
  dine_in: number;
  direct_web: number;
  talabat: number;
  elmenus: number;
}

export interface DemoProduct {
  id: string;
  categoryId: string;
  stationId: string;
  sku: string;
  egsCode: string;
  nameAr: string;
  nameEn: string;
  descriptionAr: string;
  descriptionEn: string;
  basePriceMinor: number;
  theoreticalCostMinor: number;
  calories: number;
  allergens: string[];
  tags: string[];
  isAvailable: boolean;
  variants: DemoVariant[];
  modifierGroupIds: string[];
  channelPricesMinor: DemoChannelPrices;
}

export interface DemoCombo {
  id: string;
  nameAr: string;
  nameEn: string;
  descriptionAr: string;
  bundlePriceMinor: number;
  regularSumMinor: number;
  itemsSummaryAr: string[];
  isAvailable: boolean;
}

export interface DemoPriceList {
  id: string;
  channel: 'dine_in' | 'direct_web' | 'talabat' | 'elmenus';
  nameAr: string;
  nameEn: string;
  markupPct: number;
  taxInclusive: boolean;
  commissionPct: number;
  isActive: boolean;
}

export interface DemoStaffMember {
  id: string;
  fullNameAr: string;
  fullNameEn: string;
  email: string;
  phone: string;
  role:
    | 'Owner'
    | 'Chain Manager'
    | 'Branch Manager'
    | 'Supervisor'
    | 'Cashier'
    | 'Call Center Agent'
    | 'Waiter'
    | 'Kitchen Chef'
    | 'Accountant'
    | 'Driver';
  roleLabelAr: string;
  branchId: string;
  branchNameAr: string;
  pinHint: string;
  twoFactorEnabled: boolean;
  isActive: boolean;
  maxDiscountPct: number;
  canVoidPostPrint: boolean;
}

export interface DemoShift {
  id: string;
  shiftCode: string;
  branchId: string;
  branchNameAr: string;
  cashierNameAr: string;
  openedAt: string;
  closedAt?: string;
  status: 'open' | 'closed';
  openingCashMinor: number;
  cashSalesMinor: number;
  cardSalesMinor: number;
  instapaySalesMinor: number;
  walletSalesMinor: number;
  cashInMinor: number;
  cashOutMinor: number;
  refundsMinor: number;
  expectedCashMinor: number;
  actualCashMinor?: number;
  varianceMinor?: number;
  ordersCount: number;
  vatCollectedMinor: number;
  serviceCollectedMinor: number;
}

export interface DemoAuditEntry {
  id: string;
  createdAt: string;
  actorNameAr: string;
  actorRole: string;
  branchNameAr: string;
  action:
    | 'PRICE_LIST_UPDATED'
    | 'POST_PRINT_VOID'
    | 'MANUAL_DISCOUNT_APPLIED'
    | 'CASH_DRAWER_NO_SALE'
    | 'SHIFT_BLIND_CLOSE'
    | 'STOCK_ADJUSTMENT'
    | 'INSTAPAY_APPROVED'
    | 'RBAC_ROLE_CHANGED';
  severity: 'info' | 'warning' | 'critical';
  entityType: string;
  entityId: string;
  ipAddress: string;
  summaryAr: string;
  oldValues: Record<string, unknown>;
  newValues: Record<string, unknown>;
}

export const DEMO_RESTAURANT = {
  id: '11111111-1111-4111-8111-111111111111',
  slug: 'demo-grill',
  nameAr: 'مشويات ومطبخ المحروسة',
  nameEn: 'El-Mahrousa Charcoal Grill & Kitchen',
  sloganAr: 'أصل المشويات على الفحم والطواجن البلدي من ١٩٩٨',
  currency: 'EGP',
  planCode: 'Pro' as 'Basic' | 'Pro' | 'Enterprise',
  trialDaysLeft: 11,
  domain: 'mahrousa.restoflow.eg',
  hotline: '19842',
};

export const DEMO_BRANCHES: DemoBranch[] = [
  {
    id: 'br-maadi-01',
    code: 'CAI-MAA-01',
    nameAr: 'فرع المعادي — شارع 9',
    nameEn: 'Maadi Road 9 Flagship',
    cityAr: 'القاهرة',
    addressAr: '٧٤ شارع ٩، بجوار محطة مترو المعادي، القاهرة',
    phone: '01001234567',
    isDefault: true,
    isOpen: true,
    openingHours: '11:00 ص – 02:30 ص',
    serviceChargePct: 12,
    vatPct: 14,
    taxInclusive: false,
    taxRegistrationNumber: '618-492-771',
    etaActivityCode: '5610',
    ereceiptEnabled: true,
    geofenceRadiusMeters: 120,
    requireFirstQrApproval: true,
    stationsCount: 4,
    activeTablesCount: 18,
    todaySalesMinor: 6842500, // 68,425 EGP
    todayOrdersCount: 194,
  },
  {
    id: 'br-nasr-02',
    code: 'CAI-NSR-02',
    nameAr: 'فرع مدينة نصر — عباس العقاد',
    nameEn: 'Nasr City Abbas El-Akkad',
    cityAr: 'القاهرة',
    addressAr: '٣٨ شارع عباس العقاد، المنطقة الأولى، مدينة نصر',
    phone: '01009876543',
    isDefault: false,
    isOpen: true,
    openingHours: '11:00 ص – 03:00 ص',
    serviceChargePct: 12,
    vatPct: 14,
    taxInclusive: true,
    taxRegistrationNumber: '618-492-771',
    etaActivityCode: '5610',
    ereceiptEnabled: true,
    geofenceRadiusMeters: 100,
    requireFirstQrApproval: true,
    stationsCount: 4,
    activeTablesCount: 22,
    todaySalesMinor: 5418000, // 54,180 EGP
    todayOrdersCount: 162,
  },
  {
    id: 'br-central-03',
    code: 'CAI-CPU-03',
    nameAr: 'المطبخ المركزي والتجهيزات — التجمع الخامس',
    nameEn: 'New Cairo Central Commissary',
    cityAr: 'القاهرة الجديدة',
    addressAr: 'المنطقة الصناعية بالتجمع الثالث، القاهرة الجديدة',
    phone: '01223344556',
    isDefault: false,
    isCentralKitchen: true,
    isOpen: true,
    openingHours: '06:00 ص – 06:00 م',
    serviceChargePct: 0,
    vatPct: 14,
    taxInclusive: true,
    taxRegistrationNumber: '618-492-771',
    etaActivityCode: '1079',
    ereceiptEnabled: false,
    geofenceRadiusMeters: 150,
    requireFirstQrApproval: false,
    stationsCount: 2,
    activeTablesCount: 0,
    todaySalesMinor: 0,
    todayOrdersCount: 0,
  },
];

export const DEMO_STATIONS: DemoStation[] = [
  {
    id: 'st-grill',
    nameAr: 'محطة المشويات والفحم',
    nameEn: 'Charcoal Grill Station',
    printerMode: 'bridge',
    printerIp: '192.168.1.201:9100',
    paperWidthMm: 80,
    slaWarningMinutes: 10,
    slaOverdueMinutes: 16,
  },
  {
    id: 'st-shawarma',
    nameAr: 'محطة الشاورما والفرن',
    nameEn: 'Shawarma & Oven Station',
    printerMode: 'bridge',
    printerIp: '192.168.1.202:9100',
    paperWidthMm: 80,
    slaWarningMinutes: 7,
    slaOverdueMinutes: 12,
  },
  {
    id: 'st-cold',
    nameAr: 'محطة السلطات والمقبلات',
    nameEn: 'Mezze & Cold Station',
    printerMode: 'bridge',
    printerIp: '192.168.1.203:9100',
    paperWidthMm: 58,
    slaWarningMinutes: 5,
    slaOverdueMinutes: 9,
  },
  {
    id: 'st-bar',
    nameAr: 'محطة المشروبات والحلويات',
    nameEn: 'Drinks & Oriental Desserts',
    printerMode: 'webusb',
    printerIp: 'USB-DIRECT-BAR',
    paperWidthMm: 58,
    slaWarningMinutes: 4,
    slaOverdueMinutes: 8,
  },
];

export const DEMO_CATEGORIES: DemoCategory[] = [
  {
    id: 'cat-grill',
    nameAr: 'مشويات عالفحم بالكيلو والوجبات',
    nameEn: 'Charcoal Grills',
    daypart: 'lunch_dinner',
    availableFrom: '12:00',
    availableTo: '02:30',
    sortOrder: 1,
    itemsCount: 3,
  },
  {
    id: 'cat-shawarma',
    nameAr: 'شاورما وحواوشي بلدي',
    nameEn: 'Shawarma & Hawawshi',
    daypart: 'all_day',
    availableFrom: '11:00',
    availableTo: '02:30',
    sortOrder: 2,
    itemsCount: 2,
  },
  {
    id: 'cat-tagine',
    nameAr: 'طواجن الفخار المصرية',
    nameEn: 'Egyptian Clay Tagines',
    daypart: 'lunch_dinner',
    availableFrom: '12:00',
    availableTo: '01:00',
    sortOrder: 3,
    itemsCount: 2,
  },
  {
    id: 'cat-mezze',
    nameAr: 'مقبلات وسلطات المحروسة',
    nameEn: 'Oriental Mezze & Salads',
    daypart: 'all_day',
    availableFrom: '11:00',
    availableTo: '02:30',
    sortOrder: 4,
    itemsCount: 1,
  },
  {
    id: 'cat-drinks',
    nameAr: 'مشروبات وحلويات شرقية',
    nameEn: 'Drinks & Desserts',
    daypart: 'all_day',
    availableFrom: '11:00',
    availableTo: '02:30',
    sortOrder: 5,
    itemsCount: 2,
  },
];

export const DEMO_MODIFIER_GROUPS: DemoModifierGroup[] = [
  {
    id: 'mod-bread',
    nameAr: 'اختيار نوع الخبز (إجباري)',
    nameEn: 'Bread Choice (Required)',
    minSelect: 1,
    maxSelect: 1,
    isRequired: true,
    options: [
      { id: 'opt-baladi', nameAr: 'عيش بلدي ردة ساخن', nameEn: 'Hot Baladi Bread', priceMinor: 0 },
      { id: 'opt-shami', nameAr: 'عيش شامي أبيض', nameEn: 'Shami Bread', priceMinor: 0 },
      { id: 'opt-saj', nameAr: 'خبز صاج سوري محمص', nameEn: 'Toasted Syrian Saj', priceMinor: 1000 },
    ],
  },
  {
    id: 'mod-spice',
    nameAr: 'درجة الحرارة والتسوية',
    nameEn: 'Spice & Doneness',
    minSelect: 1,
    maxSelect: 1,
    isRequired: true,
    options: [
      { id: 'opt-regular', nameAr: 'عادي (تتبيلة المحروسة)', nameEn: 'Original Mild', priceMinor: 0 },
      { id: 'opt-spicy', nameAr: 'سبايسي نار 🌶️', nameEn: 'Egyptian Spicy', priceMinor: 0 },
      { id: 'opt-well', nameAr: 'تسوية زيادة (Well Done)', nameEn: 'Well Done', priceMinor: 0 },
    ],
  },
  {
    id: 'mod-extras',
    nameAr: 'إضافات واستبعادات المطبخ',
    nameEn: 'Extras & Kitchen Exclusions',
    minSelect: 0,
    maxSelect: 4,
    isRequired: false,
    options: [
      {
        id: 'opt-extra-tahini',
        nameAr: 'طحينة بلدي زيادة',
        nameEn: 'Extra Sesame Tahini',
        priceMinor: 2000,
        inventoryRule: '+45g طحينة مجهزة',
      },
      {
        id: 'opt-extra-cheddar',
        nameAr: 'جبنة شيدر سايحة',
        nameEn: 'Melted Cheddar',
        priceMinor: 3000,
        inventoryRule: '+30g جبنة شيدر',
      },
      {
        id: 'opt-no-onion',
        nameAr: 'بدون بصل',
        nameEn: 'No Onion',
        priceMinor: 0,
        inventoryRule: '-20g بصل أحمر',
      },
      {
        id: 'opt-no-garlic',
        nameAr: 'بدون تومية',
        nameEn: 'No Garlic Sauce',
        priceMinor: 0,
        inventoryRule: '-25g تومية',
      },
    ],
  },
];

export const DEMO_PRODUCTS: DemoProduct[] = [
  {
    id: 'prd-mix-grill',
    categoryId: 'cat-grill',
    stationId: 'st-grill',
    sku: 'GRL-MIX-01',
    egsCode: 'EG-618492771-1001',
    nameAr: 'مشكل مشويات المحروسة ملكي',
    nameEn: 'Royal Mahrousa Mixed Grill',
    descriptionAr: 'كباب بتلو، كفتة ضاني عالفحم، شيش طاووق متبل، مع أرز بسمتي وسلطة طحينة وخضار مشوي',
    descriptionEn: 'Veal kebab, lamb kofta, shish tawook over oak charcoal with basmati rice & tahini',
    basePriceMinor: 34000, // 340 EGP
    theoreticalCostMinor: 11900, // 119 EGP (35%)
    calories: 1180,
    allergens: ['سمسم (طحينة)', 'زبادي'],
    tags: ['الأكثر مبيعاً ⭐', 'عالفحم'],
    isAvailable: true,
    variants: [
      { id: 'var-mix-ind', nameAr: 'وجبة فردي (350 جم)', nameEn: 'Single Platter (350g)', sku: 'GRL-MIX-350', priceMinor: 34000 },
      { id: 'var-mix-half', nameAr: 'نصف كيلو مشكل', nameEn: 'Half Kilo (500g)', sku: 'GRL-MIX-500', priceMinor: 48000 },
      { id: 'var-mix-kilo', nameAr: 'كيلو عائلي مشكل', nameEn: 'Full Kilo Family (1kg)', sku: 'GRL-MIX-1000', priceMinor: 92000 },
    ],
    modifierGroupIds: ['mod-bread', 'mod-spice', 'mod-extras'],
    channelPricesMinor: {
      dine_in: 34000,
      direct_web: 32500, // Incentivized direct price!
      talabat: 42500, // +25% commission shield
      elmenus: 41500,
    },
  },
  {
    id: 'prd-kofta-lamb',
    categoryId: 'cat-grill',
    stationId: 'st-grill',
    sku: 'GRL-KFT-02',
    egsCode: 'EG-618492771-1002',
    nameAr: 'كفتة الحاتي الضاني عالفحم',
    nameEn: 'Authentic Hati Lamb Kofta',
    descriptionAr: 'كفتة ضاني بلدي مفرومة مع البقدونس والتوابل المصرية الأصيلة مشوية على الفحم',
    descriptionEn: 'Charcoal-grilled minced local lamb kofta with fresh parsley and Egyptian spices',
    basePriceMinor: 24500,
    theoreticalCostMinor: 8300,
    calories: 890,
    allergens: ['سمسم (طحينة)'],
    tags: ['عالفحم'],
    isAvailable: true,
    variants: [
      { id: 'var-kft-quarter', nameAr: 'ربع كيلو (وجبة)', nameEn: 'Quarter Kilo Meal', sku: 'GRL-KFT-250', priceMinor: 24500 },
      { id: 'var-kft-half', nameAr: 'نصف كيلو', nameEn: 'Half Kilo', sku: 'GRL-KFT-500', priceMinor: 44000 },
      { id: 'var-kft-kilo', nameAr: 'كيلو كامل', nameEn: 'Full Kilo', sku: 'GRL-KFT-1000', priceMinor: 86000 },
    ],
    modifierGroupIds: ['mod-bread', 'mod-spice', 'mod-extras'],
    channelPricesMinor: {
      dine_in: 24500,
      direct_web: 23500,
      talabat: 30500,
      elmenus: 30000,
    },
  },
  {
    id: 'prd-half-chicken',
    categoryId: 'cat-grill',
    stationId: 'st-grill',
    sku: 'GRL-CHK-03',
    egsCode: 'EG-618492771-1003',
    nameAr: 'نصف فرخة مسحب مشوية عالفحم',
    nameEn: 'Boneless Half Charcoal Chicken',
    descriptionAr: 'نصف دجاجة مخلية بتتبيلة الزبادي والأعشاب مع أرز بسمتي وتومية وعيش محمص',
    descriptionEn: 'Herb-marinated boneless half chicken with basmati rice, garlic dip & bread',
    basePriceMinor: 21500,
    theoreticalCostMinor: 6800,
    calories: 760,
    allergens: ['زبادي', 'ثوم'],
    tags: ['بروتين عالي'],
    isAvailable: true,
    variants: [
      { id: 'var-chk-half', nameAr: 'نصف فرخة', nameEn: 'Half Chicken', sku: 'GRL-CHK-HALF', priceMinor: 21500 },
      { id: 'var-chk-full', nameAr: 'فرخة كاملة عائلية', nameEn: 'Whole Chicken', sku: 'GRL-CHK-FULL', priceMinor: 39500 },
    ],
    modifierGroupIds: ['mod-bread', 'mod-spice', 'mod-extras'],
    channelPricesMinor: {
      dine_in: 21500,
      direct_web: 20500,
      talabat: 27000,
      elmenus: 26500,
    },
  },
  {
    id: 'prd-shawarma-saj',
    categoryId: 'cat-shawarma',
    stationId: 'st-shawarma',
    sku: 'SHW-CHK-01',
    egsCode: 'EG-618492771-2001',
    nameAr: 'شاورما فراخ سوري صاج محمص',
    nameEn: 'Syrian Saj Chicken Shawarma',
    descriptionAr: 'شرائح شاورما الدجاج المتبلة مع التومية الكريمي والخيار المخلل في خبز الصاج المحمص',
    descriptionEn: 'Marinated chicken shawarma with creamy toum & pickles in toasted saj bread',
    basePriceMinor: 11500,
    theoreticalCostMinor: 3450,
    calories: 620,
    allergens: ['جلوتين', 'بيض (تومية)'],
    tags: ['الأكثر مبيعاً ⭐', 'سريع التحضير'],
    isAvailable: true,
    variants: [
      { id: 'var-shw-single', nameAr: 'ساندوتش صاج كبير', nameEn: 'Large Saj Wrap', sku: 'SHW-CHK-L', priceMinor: 11500 },
      { id: 'var-shw-arabi', nameAr: 'وجبة عربي متقطعة + بطاطس', nameEn: 'Arabi Meal + Fries', sku: 'SHW-CHK-ARB', priceMinor: 17500 },
    ],
    modifierGroupIds: ['mod-spice', 'mod-extras'],
    channelPricesMinor: {
      dine_in: 11500,
      direct_web: 11000,
      talabat: 14500,
      elmenus: 14000,
    },
  },
  {
    id: 'prd-hawawshi',
    categoryId: 'cat-shawarma',
    stationId: 'st-shawarma',
    sku: 'HWW-BLD-02',
    egsCode: 'EG-618492771-2002',
    nameAr: 'حواوشي المحروسة البلدي المخصوص',
    nameEn: 'Signature Baladi Beef Hawawshi',
    descriptionAr: 'رغيف بلدي مقرمش محشو لحم بقري طازج متبل بالبصل والفلفل الحار والسمن البلدي',
    descriptionEn: 'Crispy baladi loaf stuffed with spiced beef, peppers & ghee baked in stone oven',
    basePriceMinor: 10500,
    theoreticalCostMinor: 3600,
    calories: 740,
    allergens: ['جلوتين', 'ألبان (سمن بلدي)'],
    tags: ['حار 🌶️'],
    isAvailable: true,
    variants: [
      { id: 'var-hww-classic', nameAr: 'رغيف سادة', nameEn: 'Classic Loaf', sku: 'HWW-REG', priceMinor: 10500 },
      { id: 'var-hww-mozza', nameAr: 'وش موتزاريلا وبسطرمة', nameEn: 'Mozzarella & Pastrami Top', sku: 'HWW-MOZ', priceMinor: 14500 },
    ],
    modifierGroupIds: ['mod-spice', 'mod-extras'],
    channelPricesMinor: {
      dine_in: 10500,
      direct_web: 9900,
      talabat: 13500,
      elmenus: 13000,
    },
  },
  {
    id: 'prd-waraq-enab',
    categoryId: 'cat-tagine',
    stationId: 'st-grill',
    sku: 'TGN-WRQ-01',
    egsCode: 'EG-618492771-3001',
    nameAr: 'طاجن ورق عنب بالكوارع البلدي',
    nameEn: 'Vine Leaves Clay Tagine with Trotters',
    descriptionAr: 'ورق عنب ملفوف يدوياً مطهو ببطء في الفخار مع قطع الكوارع المخلية والليمون',
    descriptionEn: 'Hand-rolled stuffed vine leaves slow-baked in clay pot with boneless trotters',
    basePriceMinor: 26500,
    theoreticalCostMinor: 8900,
    calories: 950,
    allergens: [],
    tags: ['تراثي مصري 🏺'],
    isAvailable: true,
    variants: [
      { id: 'var-wrq-std', nameAr: 'طاجن فخار وسط', nameEn: 'Medium Clay Tagine', sku: 'TGN-WRQ-M', priceMinor: 26500 },
    ],
    modifierGroupIds: ['mod-bread'],
    channelPricesMinor: {
      dine_in: 26500,
      direct_web: 25500,
      talabat: 33000,
      elmenus: 32500,
    },
  },
  {
    id: 'prd-molokhia',
    categoryId: 'cat-tagine',
    stationId: 'st-shawarma',
    sku: 'TGN-MLK-02',
    egsCode: 'EG-618492771-3002',
    nameAr: 'طاجن ملوخية خضراء بالطشة البلدي',
    nameEn: 'Egyptian Molokhia with Garlic Tasha',
    descriptionAr: 'ملوخية خضراء طازجة بطشة الثوم والكزبرة المحمصة بالسمن البلدي',
    descriptionEn: 'Fresh Egyptian green molokhia topped with sizzling coriander-garlic ghee tasha',
    basePriceMinor: 8500,
    theoreticalCostMinor: 2100,
    calories: 310,
    allergens: ['ألبان (سمن)'],
    tags: ['نباتي اختياري'],
    isAvailable: false, // Demonstrates instant Out-of-Stock (86) toggle!
    variants: [
      { id: 'var-mlk-std', nameAr: 'طاجن ملوخية', nameEn: 'Standard Bowl', sku: 'TGN-MLK-S', priceMinor: 8500 },
    ],
    modifierGroupIds: [],
    channelPricesMinor: {
      dine_in: 8500,
      direct_web: 8000,
      talabat: 11000,
      elmenus: 10500,
    },
  },
  {
    id: 'prd-mezze-trio',
    categoryId: 'cat-mezze',
    stationId: 'st-cold',
    sku: 'MZZ-TRI-01',
    egsCode: 'EG-618492771-4001',
    nameAr: 'ثلاثية مقبلات المحروسة (طحينة + بابا غنوج + تومية)',
    nameEn: 'Mahrousa Mezze Trio',
    descriptionAr: 'تشكيلة طازجة من سلطة الطحينة بالسمسم، بابا غنوج مشوي عالفحم، وتومية سوري',
    descriptionEn: 'Fresh sesame tahini, charcoal-smoked baba ghanoush, and garlic dip',
    basePriceMinor: 7500,
    theoreticalCostMinor: 1950,
    calories: 440,
    allergens: ['سمسم', 'بيض'],
    tags: ['نباتي 🌿'],
    isAvailable: true,
    variants: [
      { id: 'var-mzz-std', nameAr: 'طبق ثلاثي', nameEn: 'Trio Platter', sku: 'MZZ-TRI', priceMinor: 7500 },
    ],
    modifierGroupIds: ['mod-bread'],
    channelPricesMinor: {
      dine_in: 7500,
      direct_web: 7000,
      talabat: 9500,
      elmenus: 9500,
    },
  },
  {
    id: 'prd-sobia',
    categoryId: 'cat-drinks',
    stationId: 'st-bar',
    sku: 'DRK-SOB-01',
    egsCode: 'EG-618492771-5001',
    nameAr: 'سوبيا المحروسة بالقشطة وجوز الهند',
    nameEn: 'Creamy Coconut Sobia Bottle',
    descriptionAr: 'مشروب سوبيا مصري مثلج محضر يومياً بالحليب الطازج وجوز الهند',
    descriptionEn: 'Chilled handcrafted Egyptian coconut milk sobia',
    basePriceMinor: 5500,
    theoreticalCostMinor: 1400,
    calories: 360,
    allergens: ['ألبان', 'جوز هند'],
    tags: ['منعش ❄️'],
    isAvailable: true,
    variants: [
      { id: 'var-sob-cup', nameAr: 'زجاجة 400 مل', nameEn: '400ml Bottle', sku: 'DRK-SOB-400', priceMinor: 5500 },
      { id: 'var-sob-liter', nameAr: 'زجاجة لتر عائلي', nameEn: '1 Liter Bottle', sku: 'DRK-SOB-1L', priceMinor: 11000 },
    ],
    modifierGroupIds: [],
    channelPricesMinor: {
      dine_in: 5500,
      direct_web: 5000,
      talabat: 7000,
      elmenus: 7000,
    },
  },
  {
    id: 'prd-om-ali',
    categoryId: 'cat-drinks',
    stationId: 'st-bar',
    sku: 'DST-OMA-02',
    egsCode: 'EG-618492771-5002',
    nameAr: 'طاجن أم علي بالقشطة الفلاحي والمكسرات',
    nameEn: 'Baked Om Ali with Clotted Cream & Nuts',
    descriptionAr: 'رقائق الملفيه المخبوزة بالحليب الساخن والقشطة البلدي والفستق والزبيب',
    descriptionEn: 'Warm puff pastry baked in sweet milk, clotted cream, pistachios & raisins',
    basePriceMinor: 9500,
    theoreticalCostMinor: 2700,
    calories: 640,
    allergens: ['ألبان', 'جلوتين', 'مكسرات'],
    tags: ['الأكثر مبيعاً ⭐'],
    isAvailable: true,
    variants: [
      { id: 'var-oma-std', nameAr: 'طاجن فخار ساخن', nameEn: 'Hot Clay Pot', sku: 'DST-OMA', priceMinor: 9500 },
    ],
    modifierGroupIds: [],
    channelPricesMinor: {
      dine_in: 9500,
      direct_web: 9000,
      talabat: 12000,
      elmenus: 12000,
    },
  },
];

export const DEMO_COMBOS: DemoCombo[] = [
  {
    id: 'cmb-family-feast',
    nameAr: 'وليمة العيلة المصرية (تكفي 4–5 أفراد)',
    nameEn: 'Egyptian Family Charcoal Feast (4-5 Pax)',
    descriptionAr: 'كيلو مشويات مشكل + نصف فرخة عالفحم + طاجن ورق عنب + ثلاثية مقبلات + لتر سوبيا',
    bundlePriceMinor: 129500, // 1,295 EGP instead of 1,485 EGP
    regularSumMinor: 148500,
    itemsSummaryAr: [
      '1× كيلو مشكل مشويات المحروسة',
      '1× نصف فرخة مسحب عالفحم',
      '1× طاجن ورق عنب بالكوارع',
      '1× ثلاثية مقبلات + 1× لتر سوبيا',
    ],
    isAvailable: true,
  },
  {
    id: 'cmb-quick-lunch',
    nameAr: 'كومبو الغداء السريع (شاورما دبل + سوبيا)',
    nameEn: 'Express Shawarma Double Combo',
    descriptionAr: '2 ساندوتش شاورما فراخ سوري صاج + بطاطس متبلة + تومية زيادة + سوبيا 400 مل',
    bundlePriceMinor: 24500,
    regularSumMinor: 28500,
    itemsSummaryAr: [
      '2× شاورما فراخ سوري صاج',
      '1× باكت بطاطس بهارات المحروسة',
      '1× سوبيا المحروسة 400 مل',
    ],
    isAvailable: true,
  },
];

export const DEMO_PRICE_LISTS: DemoPriceList[] = [
  {
    id: 'pl-dine-in',
    channel: 'dine_in',
    nameAr: 'قائمة أسعار الصالة الداخلية',
    nameEn: 'Dine-In Floor Price List',
    markupPct: 0,
    taxInclusive: false,
    commissionPct: 0,
    isActive: true,
  },
  {
    id: 'pl-direct-web',
    channel: 'direct_web',
    nameAr: 'المتجر المباشر والتيك أواي (تشجيعي 0% عمولة)',
    nameEn: 'Direct Website & Takeaway (0% Commission)',
    markupPct: -5,
    taxInclusive: true,
    commissionPct: 0,
    isActive: true,
  },
  {
    id: 'pl-talabat',
    channel: 'talabat',
    nameAr: 'منصة طلبات (Talabat +25% حماية هامش)',
    nameEn: 'Talabat Aggregator (+25% Shield)',
    markupPct: 25,
    taxInclusive: true,
    commissionPct: 25,
    isActive: true,
  },
  {
    id: 'pl-elmenus',
    channel: 'elmenus',
    nameAr: 'منصة المنيوز (Elmenus +22% حماية هامش)',
    nameEn: 'Elmenus Aggregator (+22% Shield)',
    markupPct: 22,
    taxInclusive: true,
    commissionPct: 23,
    isActive: true,
  },
];

export const DEMO_DASHBOARD_METRICS = {
  todayGrossSalesMinor: 12260500, // 122,605 EGP across branches
  todayNetRevenueMinor: 10754800,
  todayOrdersCount: 356,
  avgOrderValueMinor: 34440, // 344.40 EGP
  theoreticalFoodCostPct: 31.4,
  activeKitchenTickets: 9,
  occupiedTables: 23,
  totalTables: 40,
  onlinePendingOutbox: 0,
  ereceiptAcceptedCount: 349,
  ereceiptQueuedCount: 7,
  // Saved-Commission ROI Engine stats
  savedCommissionMonthMinor: 2845000, // 28,450 EGP saved this month!
  convertedDirectOrdersMonth: 412,
  convertedRevenueMonthMinor: 14225000, // 142,250 EGP direct orders from former aggregator users
  avgAggregatorCommissionPct: 25,
  avgWelcomePromoCostPct: 5,
  subscriptionMonthlyMinor: 180000, // 1,800 EGP Pro plan -> 15.8x ROI!
  channelBreakdown: [
    { channel: 'المتجر المباشر والواتساب', orders: 138, salesMinor: 4890000, sharePct: 40, color: 'bg-emerald-500' },
    { channel: 'الصالة (Dine-in & QR)', orders: 96, salesMinor: 3920500, sharePct: 32, color: 'bg-teal-500' },
    { channel: 'الكاشير والكول سنتر', orders: 74, salesMinor: 2140000, sharePct: 17, color: 'bg-amber-500' },
    { channel: 'منصات خارجية (Talabat/Elmenus)', orders: 48, salesMinor: 1310000, sharePct: 11, color: 'bg-rose-500' },
  ],
  hourlySalesSeries: [
    { hour: '12 م', salesEgp: 6400 },
    { hour: '02 م', salesEgp: 14200 },
    { hour: '04 م', salesEgp: 19800 },
    { hour: '06 م', salesEgp: 16500 },
    { hour: '08 م', salesEgp: 26400 },
    { hour: '10 م', salesEgp: 24900 },
    { hour: '12 ص', salesEgp: 14405 },
  ],
  recentLiveOrders: [
    {
      id: 'ORD-9842',
      channelAr: 'متجر مباشر (محوّل QR)',
      branchAr: 'المعادي',
      customerAr: 'أ. محمود عبد الرحمن',
      totalMinor: 46500,
      statusAr: 'في المطبخ — محطة الفحم',
      badgeTone: 'emerald' as const,
      timeAgo: 'منذ دقيقتين',
    },
    {
      id: 'ORD-9841',
      channelAr: 'صالة طاولة T-05 (QR موثق)',
      branchAr: 'المعادي',
      customerAr: 'جلسة طاولة (4 ضيوف)',
      totalMinor: 98200,
      statusAr: 'تم التقديم للصالة',
      badgeTone: 'sky' as const,
      timeAgo: 'منذ 6 دقائق',
    },
    {
      id: 'ORD-9840',
      channelAr: 'كول سنتر (إعادة آخر طلب)',
      branchAr: 'مدينة نصر',
      customerAr: 'د. سارة الشناوي',
      totalMinor: 35500,
      statusAr: 'خرج مع الكابتن (COD)',
      badgeTone: 'amber' as const,
      timeAgo: 'منذ 11 دقيقة',
    },
    {
      id: 'ORD-9839',
      channelAr: 'Talabat (+كوبون تحويل مطبوع)',
      branchAr: 'مدينة نصر',
      customerAr: 'طلب خارجي #TLB-441',
      totalMinor: 42500,
      statusAr: 'تم التسليم للطيار',
      badgeTone: 'slate' as const,
      timeAgo: 'منذ 15 دقيقة',
    },
  ],
};

export const DEMO_STAFF: DemoStaffMember[] = [
  {
    id: 'usr-01',
    fullNameAr: 'الحاج طارق المحروقي',
    fullNameEn: 'Tarek El-Mahrouky',
    email: 'owner@mahrousa.eg',
    phone: '01001112233',
    role: 'Owner',
    roleLabelAr: 'مالك السلسلة (Owner)',
    branchId: 'all',
    branchNameAr: 'جميع الفروع (صلاحية كاملة)',
    pinHint: '1111',
    twoFactorEnabled: true,
    isActive: true,
    maxDiscountPct: 100,
    canVoidPostPrint: true,
  },
  {
    id: 'usr-02',
    fullNameAr: 'م. كريم عادل',
    fullNameEn: 'Karim Adel',
    email: 'karim.maadi@mahrousa.eg',
    phone: '01004445566',
    role: 'Branch Manager',
    roleLabelAr: 'مدير فرع (Branch Manager)',
    branchId: 'br-maadi-01',
    branchNameAr: 'فرع المعادي — شارع 9',
    pinHint: '2222',
    twoFactorEnabled: true,
    isActive: true,
    maxDiscountPct: 25,
    canVoidPostPrint: true,
  },
  {
    id: 'usr-03',
    fullNameAr: 'مصطفى حسن',
    fullNameEn: 'Mostafa Hassan',
    email: 'mostafa.pos@mahrousa.eg',
    phone: '01112223344',
    role: 'Cashier',
    roleLabelAr: 'كاشير أول (Cashier)',
    branchId: 'br-maadi-01',
    branchNameAr: 'فرع المعادي — شارع 9',
    pinHint: '1234',
    twoFactorEnabled: false,
    isActive: true,
    maxDiscountPct: 10,
    canVoidPostPrint: false,
  },
  {
    id: 'usr-04',
    fullNameAr: 'ندى أشرف',
    fullNameEn: 'Nada Ashraf',
    email: 'nada.cc@mahrousa.eg',
    phone: '01228889900',
    role: 'Call Center Agent',
    roleLabelAr: 'مسؤولة كول سنتر وواتساب',
    branchId: 'all',
    branchNameAr: 'مركز الاتصال الموحد',
    pinHint: '4321',
    twoFactorEnabled: false,
    isActive: true,
    maxDiscountPct: 10,
    canVoidPostPrint: false,
  },
  {
    id: 'usr-05',
    fullNameAr: 'الشيف عبده السوهاجي',
    fullNameEn: 'Chef Abdo',
    email: 'kitchen.maadi@mahrousa.eg',
    phone: '01099887766',
    role: 'Kitchen Chef',
    roleLabelAr: 'شيف محطة الفحم (KDS)',
    branchId: 'br-maadi-01',
    branchNameAr: 'فرع المعادي — شارع 9',
    pinHint: '5555',
    twoFactorEnabled: false,
    isActive: true,
    maxDiscountPct: 0,
    canVoidPostPrint: false,
  },
  {
    id: 'usr-06',
    fullNameAr: 'كابتن سيد رمضان',
    fullNameEn: 'Capt. Sayed Ramadan',
    email: 'driver1@mahrousa.eg',
    phone: '01144556677',
    role: 'Driver',
    roleLabelAr: 'كابتن توصيل (Driver)',
    branchId: 'br-maadi-01',
    branchNameAr: 'فرع المعادي — شارع 9',
    pinHint: '7777',
    twoFactorEnabled: false,
    isActive: true,
    maxDiscountPct: 0,
    canVoidPostPrint: false,
  },
];

export const DEMO_SHIFTS: DemoShift[] = [
  {
    id: 'shf-maadi-evening',
    shiftCode: 'SHF-2026-1127-B',
    branchId: 'br-maadi-01',
    branchNameAr: 'فرع المعادي — شارع 9',
    cashierNameAr: 'مصطفى حسن',
    openedAt: 'اليوم 04:00 م',
    status: 'open',
    openingCashMinor: 250000, // 2,500 EGP opening float
    cashSalesMinor: 2945000, // 29,450 EGP cash sales
    cardSalesMinor: 1820000,
    instapaySalesMinor: 1410000,
    walletSalesMinor: 667500,
    cashInMinor: 50000, // +500 EGP change replenish
    cashOutMinor: 38000, // -380 EGP urgent ice/supplies voucher
    refundsMinor: 22000, // -220 EGP cash refund
    expectedCashMinor: 3185000, // 2500 + 29450 + 500 - 380 - 220 = 31,850 EGP
    ordersCount: 118,
    vatCollectedMinor: 782400,
    serviceCollectedMinor: 314000,
  },
  {
    id: 'shf-maadi-morning',
    shiftCode: 'SHF-2026-1127-A',
    branchId: 'br-maadi-01',
    branchNameAr: 'فرع المعادي — شارع 9',
    cashierNameAr: 'أحمد سمير',
    openedAt: 'اليوم 09:00 ص',
    closedAt: 'اليوم 04:00 م',
    status: 'closed',
    openingCashMinor: 200000,
    cashSalesMinor: 1680000,
    cardSalesMinor: 940000,
    instapaySalesMinor: 620000,
    walletSalesMinor: 210000,
    cashInMinor: 0,
    cashOutMinor: 45000,
    refundsMinor: 0,
    expectedCashMinor: 1835000, // 18,350 EGP
    actualCashMinor: 1830000, // 18,300 EGP (-50 EGP variance)
    varianceMinor: -5000,
    ordersCount: 76,
    vatCollectedMinor: 412000,
    serviceCollectedMinor: 164000,
  },
];

export const DEMO_PLANS = [
  {
    code: 'Basic' as const,
    nameAr: 'باقة البداية (Basic)',
    nameEn: 'Basic Starter',
    monthlyMinor: 85000, // 850 EGP/mo
    annualMinor: 816000, // 680 EGP/mo billed annually
    branchesLimit: 'فرع واحد (1 Branch)',
    staffLimit: 'حتى 5 موظفين',
    ordersLimit: '2,000 طلب / شهر',
    aiTokensQuota: '10,000 توكن تأسيسي',
    highlightsAr: [
      'شاشة الكاشير السريع + الكول سنتر برقم الهاتف',
      'الطباعة الحرارية الصامتة (80mm / 58mm ESC/POS)',
      'متجر الطلب المباشر COD + كوبون تحويل QR تلقائي',
      'إدارة الورديات وتقرير الإغلاق اليومي Z-Report',
    ],
  },
  {
    code: 'Pro' as const,
    nameAr: 'باقة النمو الذكي (Pro)',
    nameEn: 'Pro Growth',
    monthlyMinor: 180000, // 1,800 EGP/mo
    annualMinor: 1728000,
    branchesLimit: 'حتى 3 فروع نشطة',
    staffLimit: 'حتى 25 موظفاً + شاشات KDS',
    ordersLimit: 'طلبات غير محدودة',
    aiTokensQuota: '250,000 توكن شهرياً',
    highlightsAr: [
      'كل مزايا Basic + وضع العمل بدون إنترنت (Offline POS PWA)',
      'خريطة الطاولات ومنيو QR المحمي ضد الطلبات الوهمية + KDS',
      'المخزون والوصفات BOM والوصفات الفرعية وتنبيه تآكل الهامش',
      'بوابات الدفع المصرية (Paymob/Fawry) + فحص إيصالات InstaPay بالـ OCR',
      'قراءة فواتير الموردين وهندسة المنيو بالذكاء الاصطناعي',
    ],
  },
  {
    code: 'Enterprise' as const,
    nameAr: 'باقة السلاسل والمطابخ المركزية (Enterprise)',
    nameEn: 'Enterprise Chains',
    monthlyMinor: 420000, // 4,200 EGP/mo
    annualMinor: 4032000,
    branchesLimit: 'فروع غير محدودة + مطبخ مركزي',
    staffLimit: 'غير محدود + SSO وصلاحيات دقيقة',
    ordersLimit: 'غير محدود + SLA 99.95%',
    aiTokensQuota: '1,500,000 توكن شهرياً',
    highlightsAr: [
      'إدارة المطبخ المركزي والتحويلات المخزنية بين الفروع',
      'وكيل طلبات واتساب بالعامية المصرية والفويس نوت 24/7',
      'مساعد ذكاء الأعمال الآمن (Read-Only BI) وكشف التلاعب والهدر',
      'نطاقات مخصصة White-label + ربط منظومة الإيصال الإلكتروني الضريبي',
    ],
  },
];

export const DEMO_FEATURE_FLAGS = [
  {
    key: 'offline_indexeddb_pos',
    nameAr: 'وضع الكاشير بدون إنترنت (Offline IndexedDB Outbox)',
    descriptionAr: 'تخزين الطلبات محلياً برقم تسلسلي ومفتاح عدم تكرار عند انقطاع الإنترنت ومزامنتها تلقائياً',
    minPlan: 'Pro',
    enabled: true,
  },
  {
    key: 'anti_spam_qr_sessions',
    nameAr: 'حماية منيو الطاولات الرباعية (Anti-Spam QR + Rotating PIN)',
    descriptionAr: 'توليد PIN متجدد من 4 أرقام لكل جلسة طاولة مع تحقق السياج الجغرافي واعتماد أول طلب',
    minPlan: 'Pro',
    enabled: true,
  },
  {
    key: 'instapay_ocr_dedup',
    nameAr: 'درع منع تكرار إيصالات إنستاباي (InstaPay OCR Unique Ref)',
    descriptionAr: 'قراءة الرقم المرجعي والمبلغ آلياً ورفض أي لقطة شاشة مكررة عبر قيد UNIQUE الصارم',
    minPlan: 'Pro',
    enabled: true,
  },
  {
    key: 'eta_ereceipt_live_sync',
    nameAr: 'الربط اللحظي مع منظومة الإيصال الإلكتروني الضريبي المصري (ETA eReceipt)',
    descriptionAr: 'توقيع وإرسال الفواتير الضريبية غير المتزامن باستخدام أكواد EGS/GS1',
    minPlan: 'Pro',
    enabled: true,
  },
  {
    key: 'whatsapp_egyptian_voice_ai',
    nameAr: 'وكيل طلبات واتساب باللهجة المصرية والرسائل الصوتية',
    descriptionAr: 'تحويل رسائل الصوت والنص العامية إلى سلة مهيكلة ورابط دفع فوري',
    minPlan: 'Enterprise',
    enabled: true,
  },
  {
    key: 'third_party_fleet_dispatch',
    nameAr: 'طلب طيار فوري خارجي عند الذروة (On-Demand 3rd-Party Dispatch)',
    descriptionAr: 'إسناد التوصيل تلقائياً لأساطيل خارجية عند تجاوز حمل طياري الفرع',
    minPlan: 'Enterprise',
    enabled: false,
  },
];

export const DEMO_AUDIT_LOGS: DemoAuditEntry[] = [
  {
    id: 'aud-9012',
    createdAt: '2026-11-27 02:18:44',
    actorNameAr: 'م. كريم عادل',
    actorRole: 'Branch Manager',
    branchNameAr: 'فرع المعادي — شارع 9',
    action: 'POST_PRINT_VOID',
    severity: 'critical',
    entityType: 'order_item',
    entityId: 'ORD-9831 / ITM-02',
    ipAddress: '197.54.118.42',
    summaryAr: 'إلغاء بند بعد الطباعة بالمطبخ (1× طاجن ورق عنب) بموافقة PIN المدير — سبب: تغيير رأي الضيف قبل التقديم',
    oldValues: { status: 'in_kitchen', qty: 1, line_total_minor: 26500 },
    newValues: { status: 'voided', qty: 0, supervisor_pin_verified: true, waste_recorded: false },
  },
  {
    id: 'aud-9011',
    createdAt: '2026-11-27 01:52:10',
    actorNameAr: 'مصطفى حسن',
    actorRole: 'Cashier',
    branchNameAr: 'فرع المعادي — شارع 9',
    action: 'INSTAPAY_APPROVED',
    severity: 'info',
    entityType: 'instapay_verification',
    entityId: 'IPN-66294810394',
    ipAddress: '197.54.118.42',
    summaryAr: 'اعتماد إيصال تحويل InstaPay للطلب #ORD-9827 بعد مطابقة الرقم المرجعي الفريد والمبلغ (465 ج.م)',
    oldValues: { verification_status: 'pending_review' },
    newValues: {
      verification_status: 'approved',
      reference_number: '66294810394',
      ocr_amount_minor: 46500,
      unique_hash_verified: true,
    },
  },
  {
    id: 'aud-9010',
    createdAt: '2026-11-27 01:14:05',
    actorNameAr: 'الحاج طارق المحروقي',
    actorRole: 'Owner',
    branchNameAr: 'جميع الفروع',
    action: 'PRICE_LIST_UPDATED',
    severity: 'warning',
    entityType: 'price_list_item',
    entityId: 'prd-mix-grill / talabat',
    ipAddress: '156.204.89.11',
    summaryAr: 'تعديل سعر "مشكل مشويات المحروسة ملكي" على قائمة أسعار Talabat لحماية هامش الربح بعد زيادة أسعار الفحم',
    oldValues: { channel: 'talabat', price_minor: 40500 },
    newValues: { channel: 'talabat', price_minor: 42500, direct_web_price_minor: 32500 },
  },
  {
    id: 'aud-9009',
    createdAt: '2026-11-27 00:39:22',
    actorNameAr: 'مصطفى حسن',
    actorRole: 'Cashier',
    branchNameAr: 'فرع المعادي — شارع 9',
    action: 'CASH_DRAWER_NO_SALE',
    severity: 'warning',
    entityType: 'cash_drawer_session',
    entityId: 'shf-maadi-evening',
    ipAddress: '197.54.118.42',
    summaryAr: 'فتح درج النقدية بدون عملية بيع (فك عملة ورقية 200 ج.م لعميل صالة) بتفويض المشرف',
    oldValues: { drawer_open_no_sale_count: 0 },
    newValues: { drawer_open_no_sale_count: 1, reason: 'فكة نقدية لعميل طاولة 8' },
  },
  {
    id: 'aud-9008',
    createdAt: '2026-11-26 16:02:19',
    actorNameAr: 'أحمد سمير',
    actorRole: 'Cashier',
    branchNameAr: 'فرع المعادي — شارع 9',
    action: 'SHIFT_BLIND_CLOSE',
    severity: 'info',
    entityType: 'shift',
    entityId: 'SHF-2026-1127-A',
    ipAddress: '197.54.118.42',
    summaryAr: 'إغلاق الوردية الصباحية بنظام العد الأعمى وإصدار تقرير Z-Report (عجز طفيف -50 ج.م مسجل للمراجعة)',
    oldValues: { status: 'open', expected_cash_minor: 1835000 },
    newValues: { status: 'closed', actual_cash_minor: 1830000, variance_minor: -5000 },
  },
  {
    id: 'aud-9007',
    createdAt: '2026-11-26 14:20:51',
    actorNameAr: 'م. كريم عادل',
    actorRole: 'Branch Manager',
    branchNameAr: 'فرع المعادي — شارع 9',
    action: 'MANUAL_DISCOUNT_APPLIED',
    severity: 'warning',
    entityType: 'order',
    entityId: 'ORD-9788',
    ipAddress: '197.54.118.42',
    summaryAr: 'منح خصم تعويضي يدوي بنسبة 15% (72 ج.م) بسبب تأخر توصيل طلب وقت الذروة',
    oldValues: { discount_minor: 0, total_minor: 48000 },
    newValues: { discount_minor: 7200, total_minor: 40800, approved_by: 'usr-02' },
  },
];
