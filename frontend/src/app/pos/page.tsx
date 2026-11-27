'use client';

import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import Link from 'next/link';
import {
  Search,
  Phone,
  ShoppingBag,
  Utensils,
  Truck,
  Printer,
  Wifi,
  WifiOff,
  RefreshCw,
  Plus,
  Minus,
  Trash2,
  Check,
  X,
  AlertTriangle,
  QrCode,
  Sparkles,
  CreditCard,
  Banknote,
  Smartphone,
  RotateCcw,
  Tag,
  MapPin,
  Home,
  Layers,
  ChefHat,
  CheckCircle2,
  Star,
} from 'lucide-react';
import { formatEGP, calculateEgyptTaxWaterfall } from '@/lib/money';
import { useI18n } from '@/lib/i18n';
import { apiRequest } from '@/lib/api';
import { sendSilentPrintJob } from '@/lib/print-client';
import {
  enqueueOfflineOrder,
  getPendingOfflineOrders,
  syncOfflineOutbox,
} from '@/lib/offline-queue';
import {
  SALES_CHANNELS,
  POS_CATEGORIES,
  POS_PRODUCTS,
  POS_MODIFIER_GROUPS,
  CALL_CENTER_CUSTOMERS,
  resolveChannelPriceMinor,
  type SalesChannel,
  type OrderType,
  type PosProduct,
  type CallCenterCustomer,
  type CustomerAddress,
} from './pos-data';

interface CartLineItem {
  lineKey: string;
  product: PosProduct;
  variantId?: string;
  variantNameAr?: string;
  variantNameEn?: string;
  variantDeltaMinor: number;
  modifierIds: string[];
  modifiersSnapshot: Array<{
    id: string;
    nameAr: string;
    nameEn: string;
    priceMinor: number;
    isExclusion?: boolean;
  }>;
  qty: number;
  note?: string;
}

interface PrintedJobSummary {
  orderNumber: string;
  channel: SalesChannel;
  orderType: OrderType;
  paperWidthMm: 80 | 58;
  transportMessage: string;
  queuedOffline: boolean;
  localOfflineSeq?: number;
  ereceiptUuid: string;
  qrUrl?: string;
  qrCaption?: string;
  customerLines: Array<{ label: string; qty?: number; value?: string; bold?: boolean }>;
  totalFormatted: string;
  stationTickets: Array<{
    stationName: string;
    items: Array<{ qty: number; label: string; modifiers: string[] }>;
  }>;
}

export default function QuickPosPage() {
  const { locale, dir, toggleLocale, t } = useI18n();

  // Channel & Order Type state
  const [channel, setChannel] = useState<SalesChannel>('dine_in');
  const [orderType, setOrderType] = useState<OrderType>('dine_in');
  const [selectedTableCode, setSelectedTableCode] = useState<string>('T-03');
  const [taxInclusive, setTaxInclusive] = useState<boolean>(false);

  // Catalog filter state
  const [activeCategory, setActiveCategory] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [products, setProducts] = useState<PosProduct[]>(POS_PRODUCTS);

  // Cart & Park/Hold state
  const [cart, setCart] = useState<CartLineItem[]>([]);
  const [parkedCart, setParkedCart] = useState<CartLineItem[] | null>(null);
  const [couponCode, setCouponCode] = useState<string>('');
  const [appliedDiscountPct, setAppliedDiscountPct] = useState<number>(0);
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'card' | 'instapay' | 'aggregator'>('cash');

  // Call Center Drawer state
  const [callerDrawerOpen, setCallerDrawerOpen] = useState<boolean>(false);
  const [phoneInput, setPhoneInput] = useState<string>('');
  const [activeCustomer, setActiveCustomer] = useState<CallCenterCustomer | null>(null);
  const [selectedAddress, setSelectedAddress] = useState<CustomerAddress | null>(null);
  const phoneInputRef = useRef<HTMLInputElement | null>(null);

  // Variant & Modifier Modal state
  const [customizingProduct, setCustomizingProduct] = useState<PosProduct | null>(null);
  const [selectedVariantId, setSelectedVariantId] = useState<string | undefined>(undefined);
  const [selectedModByGroup, setSelectedModByGroup] = useState<Record<string, string[]>>({});
  const [itemNote, setItemNote] = useState<string>('');
  const [modifierError, setModifierError] = useState<string | null>(null);

  // Printing & Offline Outbox state
  const [paperWidthMm, setPaperWidthMm] = useState<80 | 58>(80);
  const [printMode, setPrintMode] = useState<'bridge' | 'webusb' | 'simulate'>('bridge');
  const [openCashDrawer, setOpenCashDrawer] = useState<boolean>(true);
  const [isBrowserOffline, setIsBrowserOffline] = useState<boolean>(false);
  const [simulateOffline, setSimulateOffline] = useState<boolean>(false);
  const [pendingOfflineCount, setPendingOfflineCount] = useState<number>(0);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [isCheckingOut, setIsCheckingOut] = useState<boolean>(false);
  const [toastBanner, setToastBanner] = useState<string | null>(null);
  const [receiptPreview, setReceiptPreview] = useState<PrintedJobSummary | null>(null);

  const isOfflineActive = isBrowserOffline || simulateOffline;
  const currentChannelCfg = useMemo(
    () => SALES_CHANNELS.find((c) => c.id === channel) || SALES_CHANNELS[0],
    [channel]
  );

  const showToast = useCallback((msg: string) => {
    setToastBanner(msg);
    setTimeout(() => {
      setToastBanner((prev) => (prev === msg ? null : prev));
    }, 4200);
  }, []);

  // Load pending IndexedDB offline queue & optionally sync catalog from backend
  const refreshOfflineBadge = useCallback(async () => {
    try {
      const pending = await getPendingOfflineOrders();
      setPendingOfflineCount(Array.isArray(pending) ? pending.length : 0);
    } catch {
      setPendingOfflineCount(0);
    }
  }, []);

  useEffect(() => {
    refreshOfflineBadge();
    if (typeof window !== 'undefined') {
      setIsBrowserOffline(!window.navigator.onLine);
      const onOnline = () => setIsBrowserOffline(false);
      const onOffline = () => setIsBrowserOffline(true);
      window.addEventListener('online', onOnline);
      window.addEventListener('offline', onOffline);
      return () => {
        window.removeEventListener('online', onOnline);
        window.removeEventListener('offline', onOffline);
      };
    }
  }, [refreshOfflineBadge]);

  useEffect(() => {
    apiRequest<{ items?: PosProduct[] }>('/catalog/products', {
      fallbackData: { items: POS_PRODUCTS },
    })
      .then((res) => {
        if (res && Array.isArray(res.items) && res.items.length > 0 && res.items[0].basePriceMinor) {
          setProducts(res.items);
        }
      })
      .catch(() => {});
  }, []);

  // Switch channel -> auto-update default orderType & taxInclusive policy
  const handleChannelSelect = useCallback((nextChannel: SalesChannel) => {
    const cfg = SALES_CHANNELS.find((c) => c.id === nextChannel);
    setChannel(nextChannel);
    if (cfg) {
      setOrderType(cfg.defaultOrderType);
      setTaxInclusive(cfg.defaultTaxInclusive);
      if (cfg.isAggregator) {
        setPaymentMethod('aggregator');
      } else if (paymentMethod === 'aggregator') {
        setPaymentMethod('cash');
      }
      if (nextChannel === 'call_center') {
        setCallerDrawerOpen(true);
        setTimeout(() => phoneInputRef.current?.focus(), 60);
      }
    }
  }, [paymentMethod]);

  // Cycle order type (F4)
  const cycleOrderType = useCallback(() => {
    setOrderType((prev) => {
      if (prev === 'dine_in') return 'takeaway';
      if (prev === 'takeaway') return 'delivery';
      return 'dine_in';
    });
  }, []);

  // Compute unit price for any cart item dynamically under current SalesChannel
  const computeCartLineUnitMinor = useCallback(
    (item: CartLineItem): number => {
      const baseWithVariant = item.product.basePriceMinor + item.variantDeltaMinor;
      const channelBase = resolveChannelPriceMinor(baseWithVariant, channel);
      const modsTotal = item.modifiersSnapshot.reduce((acc, m) => acc + m.priceMinor, 0);
      return channelBase + modsTotal;
    },
    [channel]
  );

  // Subtotal & Egyptian Tax Waterfall
  const subtotalMinor = useMemo(
    () => cart.reduce((sum, item) => sum + computeCartLineUnitMinor(item) * item.qty, 0),
    [cart, computeCartLineUnitMinor]
  );

  const discountMinor = useMemo(
    () => Math.round((subtotalMinor * appliedDiscountPct) / 100),
    [subtotalMinor, appliedDiscountPct]
  );

  const deliveryFeeMinor = useMemo(() => {
    if (orderType !== 'delivery') return 0;
    if (currentChannelCfg.isAggregator) return 0;
    return selectedAddress ? selectedAddress.deliveryFeeMinor : 3000;
  }, [orderType, currentChannelCfg.isAggregator, selectedAddress]);

  const waterfall = useMemo(
    () =>
      calculateEgyptTaxWaterfall({
        subtotalMinor,
        discountMinor,
        orderType,
        serviceChargePct: 12,
        vatPct: 14,
        taxInclusive,
        deliveryFeeMinor,
      }),
    [subtotalMinor, discountMinor, orderType, taxInclusive, deliveryFeeMinor]
  );

  // Filtered products
  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return products.filter((p) => {
      if (activeCategory !== 'all' && p.categoryId !== activeCategory) return false;
      if (!q) return true;
      return (
        p.nameAr.toLowerCase().includes(q) ||
        p.nameEn.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q)
      );
    });
  }, [products, activeCategory, searchQuery]);

  // Open product modal or quick-add if no variants/modifiers
  const handleProductTap = (product: PosProduct) => {
    if (!product.isAvailable) return;
    const hasVariants = Boolean(product.variants && product.variants.length > 0);
    const hasModifiers = product.modifierGroupIds.length > 0;

    if (!hasVariants && !hasModifiers) {
      addConfiguredToCart(product, undefined, [], '');
      return;
    }

    setCustomizingProduct(product);
    setSelectedVariantId(product.variants?.[0]?.id);
    const initialMods: Record<string, string[]> = {};
    for (const gid of product.modifierGroupIds) {
      const grp = POS_MODIFIER_GROUPS[gid];
      if (grp && grp.minSelect > 0 && grp.options.length > 0) {
        initialMods[gid] = [grp.options[0].id];
      } else {
        initialMods[gid] = [];
      }
    }
    setSelectedModByGroup(initialMods);
    setItemNote('');
    setModifierError(null);
  };

  const toggleModifierOption = (groupId: string, optionId: string) => {
    const grp = POS_MODIFIER_GROUPS[groupId];
    if (!grp) return;
    setModifierError(null);
    setSelectedModByGroup((prev) => {
      const current = prev[groupId] || [];
      const exists = current.includes(optionId);
      if (grp.maxSelect === 1) {
        if (exists && grp.minSelect === 0) return { ...prev, [groupId]: [] };
        return { ...prev, [groupId]: [optionId] };
      }
      if (exists) {
        return { ...prev, [groupId]: current.filter((id) => id !== optionId) };
      }
      if (current.length >= grp.maxSelect) {
        setModifierError(
          t(
            `الحد الأقصى للاختيار في "${grp.nameAr}" هو ${grp.maxSelect} اختيارات`,
            `Maximum ${grp.maxSelect} selections allowed in "${grp.nameEn}"`
          )
        );
        return prev;
      }
      return { ...prev, [groupId]: [...current, optionId] };
    });
  };

  const confirmProductModal = () => {
    if (!customizingProduct) return;
    for (const gid of customizingProduct.modifierGroupIds) {
      const grp = POS_MODIFIER_GROUPS[gid];
      if (!grp) continue;
      const chosen = selectedModByGroup[gid] || [];
      if (chosen.length < grp.minSelect) {
        setModifierError(
          t(
            `يرجى اختيار على الأقل ${grp.minSelect} من "${grp.nameAr}"`,
            `Please select at least ${grp.minSelect} from "${grp.nameEn}"`
          )
        );
        return;
      }
    }
    const allModIds = customizingProduct.modifierGroupIds.flatMap(
      (gid) => selectedModByGroup[gid] || []
    );
    addConfiguredToCart(customizingProduct, selectedVariantId, allModIds, itemNote.trim());
    setCustomizingProduct(null);
  };

  const addConfiguredToCart = (
    product: PosProduct,
    variantId: string | undefined,
    modifierIds: string[],
    note: string,
    qtyToAdd = 1
  ) => {
    const variant = product.variants?.find((v) => v.id === variantId);
    const allOptions = Object.values(POS_MODIFIER_GROUPS).flatMap((g) => g.options);
    const modifiersSnapshot = modifierIds
      .map((id) => allOptions.find((o) => o.id === id))
      .filter((o): o is NonNullable<typeof o> => Boolean(o));

    const sortedModsKey = [...modifierIds].sort().join(',');
    const lineKey = `${product.id}::${variantId || 'base'}::${sortedModsKey}::${note}`;

    setCart((prev) => {
      const existingIdx = prev.findIndex((item) => item.lineKey === lineKey);
      if (existingIdx >= 0) {
        const updated = [...prev];
        updated[existingIdx] = {
          ...updated[existingIdx],
          qty: updated[existingIdx].qty + qtyToAdd,
        };
        return updated;
      }
      return [
        ...prev,
        {
          lineKey,
          product,
          variantId,
          variantNameAr: variant?.nameAr,
          variantNameEn: variant?.nameEn,
          variantDeltaMinor: variant?.priceDeltaMinor || 0,
          modifierIds,
          modifiersSnapshot,
          qty: qtyToAdd,
          note: note || undefined,
        },
      ];
    });
  };

  const updateCartQty = (lineKey: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((item) => (item.lineKey === lineKey ? { ...item, qty: item.qty + delta } : item))
        .filter((item) => item.qty > 0)
    );
  };

  // Call Center Phone Lookup
  const handlePhoneLookup = useCallback(
    async (phoneValue: string) => {
      setPhoneInput(phoneValue);
      const cleaned = phoneValue.replace(/\D/g, '');
      if (cleaned.length < 4) {
        setActiveCustomer(null);
        return;
      }
      const localMatch =
        CALL_CENTER_CUSTOMERS.find(
          (c) => c.phone.includes(cleaned) || cleaned.includes(c.phone)
        ) || null;

      const found = await apiRequest<CallCenterCustomer | null>(
        `/customers/lookup?phone=${encodeURIComponent(cleaned)}`,
        { fallbackData: localMatch }
      );
      if (found && found.nameAr) {
        setActiveCustomer(found);
        setSelectedAddress(found.addresses?.[0] || null);
      } else {
        setActiveCustomer(localMatch);
        setSelectedAddress(localMatch?.addresses?.[0] || null);
      }
    },
    []
  );

  // 1-Click Repeat Last Order!
  const handleRepeatLastOrder = async (customer: CallCenterCustomer) => {
    await apiRequest(`/customers/${customer.id}/repeat-last-order`, {
      fallbackData: { ok: true },
    });
    setCart([]);
    for (const line of customer.lastOrderItems) {
      const prod = products.find((p) => p.id === line.productId);
      if (prod && prod.isAvailable) {
        addConfiguredToCart(prod, line.variantId, line.modifierIds, line.note || '', line.qty);
      }
    }
    setChannel('call_center');
    setOrderType('delivery');
    setTaxInclusive(true);
    if (customer.addresses[0]) {
      setSelectedAddress(customer.addresses[0]);
    }
    setCallerDrawerOpen(false);
    showToast(
      t(
        `تم نسخ آخر طلب لـ "${customer.nameAr}" بالكامل إلى السلة بأسعار اليوم!`,
        `Repeated ${customer.nameEn}'s last order into cart!`
      )
    );
  };

  // Apply Coupon
  const handleApplyCoupon = () => {
    const code = couponCode.trim().toUpperCase();
    if (code === 'DIRECT15') {
      setAppliedDiscountPct(15);
      showToast(t('تم تطبيق كوبون التحويل المباشر DIRECT15 (خصم 15%)', 'Applied DIRECT15 (15% off)'));
    } else if (code === 'VIP10') {
      setAppliedDiscountPct(10);
      showToast(t('تم تطبيق خصم عملاء الـ VIP بنسبة 10%', 'Applied VIP10 (10% off)'));
    } else if (!code) {
      setAppliedDiscountPct(0);
    } else {
      showToast(t('كود الكوبون غير صالح — جرّب DIRECT15 أو VIP10', 'Invalid coupon — try DIRECT15 or VIP10'));
    }
  };

  // Park / Recall Order (F8)
  const handleParkOrRecall = useCallback(() => {
    if (cart.length > 0 && !parkedCart) {
      setParkedCart(cart);
      setCart([]);
      showToast(t('تم تعليق الفاتورة مؤقتاً لخدمة العميل التالي (F8)', 'Order parked (F8)'));
    } else if (parkedCart) {
      setCart(parkedCart);
      setParkedCart(null);
      showToast(t('تم استرجاع الفاتورة المعلقة بنجاح', 'Recalled parked order'));
    }
  }, [cart, parkedCart, showToast, t]);

  // Sync Offline Outbox
  const handleSyncOutbox = async () => {
    if (isOfflineActive) {
      showToast(
        t(
          'أنت في وضع عدم الاتصال حالياً — قم بإلغاء محاكاة الأوفلاين أولاً للمزامنة!',
          'Disable Offline Simulation first to sync pending orders!'
        )
      );
      return;
    }
    setIsSyncing(true);
    try {
      const res = await syncOfflineOutbox();
      await refreshOfflineBadge();
      showToast(
        t(
          `تمت مزامنة ${res.syncedCount} طلبات أوفلاين مع الخادم بنجاح بدون أي تكرار (Idempotent)!`,
          `Synced ${res.syncedCount} offline orders cleanly!`
        )
      );
    } finally {
      setIsSyncing(false);
    }
  };

  // Instant Checkout & Silent Print (F9)
  const handleCheckoutAndPrint = useCallback(async () => {
    if (cart.length === 0 || isCheckingOut) return;
    setIsCheckingOut(true);

    try {
      const orderNumber = `POS-${Math.floor(100000 + Math.random() * 900000)}`;
      const ereceiptUuid = `ETA-${Date.now().toString(36).toUpperCase()}-EG`;

      // Frozen Order Item Snapshots (piasters + theoretical BOM cost)
      const orderItemsSnapshot = cart.map((line) => {
        const unitPriceMinor = computeCartLineUnitMinor(line);
        return {
          product_id: line.product.id,
          variant_id: line.variantId || null,
          item_name_ar_snapshot: line.variantNameAr
            ? `${line.product.nameAr} (${line.variantNameAr})`
            : line.product.nameAr,
          item_name_en_snapshot: line.variantNameEn
            ? `${line.product.nameEn} (${line.variantNameEn})`
            : line.product.nameEn,
          unit_price_minor: unitPriceMinor,
          unit_cost_snapshot_minor: line.product.unitCostMinor,
          modifiers_snapshot: line.modifiersSnapshot,
          station_id: line.product.stationId,
          qty: line.qty,
          note: line.note || null,
        };
      });

      const orderPayload: Record<string, unknown> = {
        order_number: orderNumber,
        channel,
        order_type: orderType,
        table_code: orderType === 'dine_in' ? selectedTableCode : null,
        customer_id: activeCustomer?.id || null,
        customer_phone: activeCustomer?.phone || phoneInput || null,
        delivery_address: orderType === 'delivery' ? selectedAddress?.detailsAr || null : null,
        payment_method: paymentMethod,
        tax_inclusive_snapshot: taxInclusive,
        subtotal_minor: waterfall.subtotalMinor,
        discount_minor: waterfall.discountMinor,
        service_charge_minor: waterfall.serviceChargeMinor,
        vat_minor: waterfall.vatMinor,
        delivery_fee_minor: waterfall.deliveryFeeMinor,
        total_minor: waterfall.totalMinor,
        ereceipt_uuid: ereceiptUuid,
        ereceipt_status: 'queued',
        items: orderItemsSnapshot,
      };

      let queuedOffline = false;
      let localOfflineSeq: number | undefined;

      if (isOfflineActive) {
        const queued = await enqueueOfflineOrder(orderPayload);
        queuedOffline = true;
        localOfflineSeq = queued.localOfflineSeq;
        await refreshOfflineBadge();
      } else {
        await apiRequest('/orders', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(orderPayload),
          fallbackData: { id: orderNumber, status: 'confirmed' },
        });
      }

      // Build Customer Financial Receipt lines
      const receiptLines: Array<{ label: string; qty?: number; value?: string; bold?: boolean }> =
        cart.map((line) => ({
          label:
            locale === 'ar'
              ? `${line.product.nameAr}${line.variantNameAr ? ` (${line.variantNameAr})` : ''}`
              : `${line.product.nameEn}${line.variantNameEn ? ` (${line.variantNameEn})` : ''}`,
          qty: line.qty,
          value: formatEGP(computeCartLineUnitMinor(line) * line.qty, locale),
        }));

      receiptLines.push({
        label: t('إجمالي الأصناف', 'Subtotal'),
        value: formatEGP(waterfall.subtotalMinor, locale),
      });
      if (waterfall.discountMinor > 0) {
        receiptLines.push({
          label: t(`الخصم (${appliedDiscountPct}%)`, `Discount (${appliedDiscountPct}%)`),
          value: `- ${formatEGP(waterfall.discountMinor, locale)}`,
        });
      }
      if (waterfall.serviceChargeMinor > 0) {
        receiptLines.push({
          label: t('خدمة الصالة (12%)', 'Dine-in Service (12%)'),
          value: formatEGP(waterfall.serviceChargeMinor, locale),
        });
      }
      receiptLines.push({
        label: taxInclusive
          ? t('ضريبة القيمة المضافة 14% (مضمنة)', 'VAT 14% (Included)')
          : t('ضريبة القيمة المضافة (14%)', 'VAT (14%)'),
        value: formatEGP(waterfall.vatMinor, locale),
      });
      if (waterfall.deliveryFeeMinor > 0) {
        receiptLines.push({
          label: t('رسوم التوصيل', 'Delivery Fee'),
          value: formatEGP(waterfall.deliveryFeeMinor, locale),
        });
      }

      // Aggregator-to-Direct Conversion QR Auto-Footer when channel is Talabat or Elmenus!
      const qrUrl = currentChannelCfg.isAggregator
        ? `http://localhost:3000/store/demo-grill?promo=DIRECT15&src=${channel}`
        : undefined;
      const qrCaption = currentChannelCfg.isAggregator
        ? t(
            `امسح الـ QR في طلبك الجاي مباشر من موقع مشويات المحروسة واكسب خصم 15% فوري بكود DIRECT15 + توصيل أسرع بدون عمولة ${currentChannelCfg.labelAr}!`,
            `Scan next time on our direct site for 15% OFF with code DIRECT15!`
          )
        : undefined;

      const totalFormatted = formatEGP(waterfall.totalMinor, locale);

      // 1) Print Customer Financial Receipt + Cash Drawer Kick
      const customerPrintRes = await sendSilentPrintJob(
        {
          jobType: 'customer_receipt',
          paperWidthMm,
          orderNumber,
          lines: receiptLines,
          totalFormatted,
          qrUrl,
          qrCaption,
          openCashDrawer: openCashDrawer && paymentMethod === 'cash',
        },
        printMode
      );

      // 2) Group & Dispatch Station Kitchen Tickets silently
      const stationMap = new Map<
        string,
        { stationName: string; items: Array<{ qty: number; label: string; modifiers: string[] }> }
      >();

      for (const line of cart) {
        const stKey = line.product.stationId;
        const stName =
          locale === 'ar' ? line.product.stationNameAr : line.product.stationNameEn;
        if (!stationMap.has(stKey)) {
          stationMap.set(stKey, { stationName: stName, items: [] });
        }
        const mods = line.modifiersSnapshot.map((m) => (locale === 'ar' ? m.nameAr : m.nameEn));
        if (line.note) mods.push(line.note);
        stationMap.get(stKey)!.items.push({
          qty: line.qty,
          label:
            locale === 'ar'
              ? `${line.product.nameAr}${line.variantNameAr ? ` - ${line.variantNameAr}` : ''}`
              : `${line.product.nameEn}${line.variantNameEn ? ` - ${line.variantNameEn}` : ''}`,
          modifiers: mods,
        });
      }

      const stationTickets = Array.from(stationMap.values());
      for (const ticket of stationTickets) {
        await sendSilentPrintJob(
          {
            jobType: 'kitchen_ticket',
            paperWidthMm,
            stationName: ticket.stationName,
            orderNumber,
            lines: ticket.items.map((it) => ({
              qty: it.qty,
              label:
                it.modifiers.length > 0
                  ? `${it.label} [${it.modifiers.join(' ، ')}]`
                  : it.label,
              bold: true,
            })),
          },
          printMode
        );
      }

      setReceiptPreview({
        orderNumber,
        channel,
        orderType,
        paperWidthMm,
        transportMessage: `${customerPrintRes.transport}: ${customerPrintRes.message}`,
        queuedOffline,
        localOfflineSeq,
        ereceiptUuid,
        qrUrl,
        qrCaption,
        customerLines: receiptLines,
        totalFormatted,
        stationTickets,
      });

      setCart([]);
      setAppliedDiscountPct(0);
      setCouponCode('');
      showToast(
        queuedOffline
          ? t(
              `تم حفظ الطلب #${orderNumber} في طابور IndexedDB المحلي (#${localOfflineSeq}) وطباعة الإيصال صامتاً!`,
              `Order #${orderNumber} queued offline (#${localOfflineSeq}) & printed silently!`
            )
          : t(
              `تم إتمام الطلب #${orderNumber} وطباعة الفاتورة + ${stationTickets.length} تذاكر مطبخ صامتاً!`,
              `Order #${orderNumber} completed & printed silently!`
            )
      );
    } finally {
      setIsCheckingOut(false);
    }
  }, [
    cart,
    isCheckingOut,
    computeCartLineUnitMinor,
    channel,
    orderType,
    selectedTableCode,
    activeCustomer,
    phoneInput,
    selectedAddress,
    paymentMethod,
    taxInclusive,
    waterfall,
    isOfflineActive,
    refreshOfflineBadge,
    locale,
    t,
    appliedDiscountPct,
    currentChannelCfg,
    paperWidthMm,
    openCashDrawer,
    printMode,
    showToast,
  ]);

  // Global Keyboard Shortcuts: F2 (Caller Search), F4 (Cycle Order Type), F8 (Park/Recall), F9 (Instant Checkout & Print)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F2') {
        e.preventDefault();
        setCallerDrawerOpen(true);
        setTimeout(() => phoneInputRef.current?.focus(), 50);
      } else if (e.key === 'F4') {
        e.preventDefault();
        cycleOrderType();
      } else if (e.key === 'F8') {
        e.preventDefault();
        handleParkOrRecall();
      } else if (e.key === 'F9') {
        e.preventDefault();
        handleCheckoutAndPrint();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [cycleOrderType, handleParkOrRecall, handleCheckoutAndPrint]);

  return (
    <div dir={dir} className="min-h-screen bg-slate-100 text-slate-900 flex flex-col">
      {/* Top Operational POS Header */}
      <header className="bg-slate-900 text-white px-4 py-2.5 shadow-md border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link
            href="/"
            className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 transition"
            title={t('الرئيسية', 'Home')}
          >
            <Home className="w-4 h-4" />
          </Link>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-bold text-base tracking-tight">
                {t('كاشير المحروسة السريع — POS & Call Center', 'Mahrousa Quick POS & Call Center')}
              </span>
              <span className="text-xs px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                {t('فرع المعادي • وردية صباحية', 'Maadi Branch • AM Shift')}
              </span>
            </div>
            <p className="text-xs text-slate-400">
              {t(
                'اختصارات سريعة: F2 بحث هاتف العميل • F4 تبديل نوع الطلب • F8 تعليق فاتورة • F9 دفع وطباعة صامتة',
                'Shortcuts: F2 Phone Lookup • F4 Cycle Order Type • F8 Park • F9 Checkout & Silent Print'
              )}
            </p>
          </div>
        </div>

        {/* Right Controls: Caller Drawer, Offline Simulator & Sync, Nav, Lang */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setCallerDrawerOpen(true);
              setTimeout(() => phoneInputRef.current?.focus(), 50);
            }}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold transition shadow-sm"
          >
            <Phone className="w-3.5 h-3.5" />
            <span>{t('كول سنتر / بحث برقم الموبايل', 'Caller Lookup')}</span>
            <kbd className="px-1.5 py-0.5 text-[10px] rounded bg-sky-800 font-mono">F2</kbd>
          </button>

          {/* Offline Mode Toggle */}
          <button
            type="button"
            onClick={() => setSimulateOffline((prev) => !prev)}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${
              isOfflineActive
                ? 'bg-amber-500 text-slate-950 border-amber-400'
                : 'bg-slate-800 text-emerald-300 border-slate-700 hover:bg-slate-700'
            }`}
          >
            {isOfflineActive ? <WifiOff className="w-3.5 h-3.5" /> : <Wifi className="w-3.5 h-3.5" />}
            <span>
              {isOfflineActive
                ? t('وضع أوفلاين مفعل (IndexedDB)', 'Offline Mode Active')
                : t('متصل سحابياً (محاكاة أوفلاين)', 'Online (Simulate Offline)')}
            </span>
          </button>

          {/* Pending Offline Outbox Badge + 1-Click Sync */}
          <button
            type="button"
            onClick={handleSyncOutbox}
            disabled={isSyncing || pendingOfflineCount === 0}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition tabular-nums ${
              pendingOfflineCount > 0
                ? 'bg-rose-600 hover:bg-rose-500 text-white border-rose-500'
                : 'bg-slate-800 text-slate-400 border-slate-700'
            }`}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
            <span>
              {t(`طابور المزامنة (${pendingOfflineCount})`, `Outbox (${pendingOfflineCount})`)}
            </span>
          </button>

          <Link
            href="/kds"
            className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 flex items-center gap-1"
          >
            <ChefHat className="w-3.5 h-3.5 text-amber-400" />
            <span>KDS</span>
          </Link>
          <Link
            href="/tables"
            className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 flex items-center gap-1"
          >
            <Layers className="w-3.5 h-3.5 text-emerald-400" />
            <span>{t('الطاولات', 'Tables')}</span>
          </Link>
          <button
            type="button"
            onClick={toggleLocale}
            className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200"
          >
            {locale === 'ar' ? 'EN' : 'عربي'}
          </button>
        </div>
      </header>

      {/* Toast Notification */}
      {toastBanner && (
        <div className="bg-emerald-700 text-white px-4 py-2 text-sm font-medium flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{toastBanner}</span>
          </div>
          <button type="button" onClick={() => setToastBanner(null)} className="text-white/80 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Sales Channel Multi-Price Selector Strip */}
      <div className="bg-white border-b border-slate-200 px-4 py-2 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs font-bold text-slate-500 me-1">
            {t('قناة البيع وقائمة الأسعار:', 'Sales Channel & Price List:')}
          </span>
          {SALES_CHANNELS.map((ch) => {
            const active = channel === ch.id;
            return (
              <button
                key={ch.id}
                type="button"
                onClick={() => handleChannelSelect(ch.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition border ${
                  active
                    ? `${ch.badgeColor} border-transparent shadow-sm`
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {locale === 'ar' ? ch.labelAr : ch.labelEn}
                {ch.markupMultiplier > 1 && (
                  <span className="ms-1 opacity-90 tabular-nums">
                    (+{Math.round((ch.markupMultiplier - 1) * 100)}%)
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Order Type Cycle Buttons (F4) */}
        <div className="flex items-center gap-1.5">
          <span className="text-xs font-semibold text-slate-500">
            {t('نوع الطلب (F4):', 'Order Type (F4):')}
          </span>
          {(
            [
              { id: 'dine_in', ar: 'صالة Dine-in', en: 'Dine-in', icon: Utensils },
              { id: 'takeaway', ar: 'تيك أواي Takeaway', en: 'Takeaway', icon: ShoppingBag },
              { id: 'delivery', ar: 'دليفري Delivery', en: 'Delivery', icon: Truck },
            ] as const
          ).map((ot) => {
            const Icon = ot.icon;
            const active = orderType === ot.id;
            return (
              <button
                key={ot.id}
                type="button"
                onClick={() => setOrderType(ot.id)}
                className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold border transition ${
                  active
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{locale === 'ar' ? ot.ar : ot.en}</span>
              </button>
            );
          })}
          {orderType === 'dine_in' && (
            <select
              value={selectedTableCode}
              onChange={(e) => setSelectedTableCode(e.target.value)}
              className="px-2 py-1.5 rounded-lg border border-slate-300 bg-amber-50 text-xs font-bold text-slate-900"
            >
              {['T-01', 'T-02', 'T-03', 'T-04', 'T-05', 'T-06', 'VIP-1'].map((tb) => (
                <option key={tb} value={tb}>
                  {t(`طاولة ${tb}`, `Table ${tb}`)}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {/* Main Split Grid: Menu Catalog (Start) + Live Cashier Cart & Waterfall (End) */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-0 overflow-hidden">
        {/* Catalog Column */}
        <section className="lg:col-span-7 xl:col-span-8 p-4 flex flex-col gap-3 overflow-y-auto">
          {/* Search & Active Caller Strip */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t(
                  'ابحث باسم الصنف بالعربي أو الإنجليزي أو كود SKU (مثال: شاورما، كفتة، GRL-101)...',
                  'Search item name or SKU...'
                )}
                className="w-full ps-9 pe-3 py-2.5 rounded-xl bg-white border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            {activeCustomer && (
              <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-sky-50 border border-sky-200 text-xs">
                <Star className="w-4 h-4 text-amber-500 shrink-0" />
                <div>
                  <span className="font-bold text-slate-900">
                    {locale === 'ar' ? activeCustomer.nameAr : activeCustomer.nameEn}
                  </span>
                  <span className="ms-1.5 text-sky-700 font-mono tabular-nums">
                    ({activeCustomer.phone})
                  </span>
                  {selectedAddress && orderType === 'delivery' && (
                    <span className="ms-2 text-slate-600">• {selectedAddress.areaAr}</span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setCallerDrawerOpen(true)}
                  className="text-sky-700 underline font-semibold ms-1"
                >
                  {t('تغيير', 'Edit')}
                </button>
              </div>
            )}
          </div>

          {/* Category Pills */}
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            {POS_CATEGORIES.map((cat) => {
              const active = activeCategory === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setActiveCategory(cat.id)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition ${
                    active
                      ? 'bg-emerald-600 text-white shadow-sm'
                      : 'bg-white text-slate-700 border border-slate-200 hover:border-emerald-400'
                  }`}
                >
                  {locale === 'ar' ? cat.nameAr : cat.nameEn}
                </button>
              );
            })}
          </div>

          {/* High-Speed Touch Item Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3">
            {filteredProducts.map((product) => {
              const resolvedMinor = resolveChannelPriceMinor(product.basePriceMinor, channel);
              const hasCustomization =
                (product.variants && product.variants.length > 0) ||
                product.modifierGroupIds.length > 0;

              return (
                <button
                  key={product.id}
                  type="button"
                  onClick={() => handleProductTap(product)}
                  disabled={!product.isAvailable}
                  className="bg-white rounded-2xl p-3.5 border border-slate-200 hover:border-emerald-500 hover:shadow-md transition text-start flex flex-col justify-between min-h-[136px] group"
                >
                  <div>
                    <div className="flex items-center justify-between gap-1 mb-1.5">
                      <span className="text-[11px] font-mono text-slate-400">{product.sku}</span>
                      {hasCustomization && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-medium">
                          {t('خيارات / إضافات', 'Options')}
                        </span>
                      )}
                    </div>
                    <h3 className="font-bold text-sm text-slate-900 leading-snug group-hover:text-emerald-700">
                      {locale === 'ar' ? product.nameAr : product.nameEn}
                    </h3>
                    <p className="text-[11px] text-slate-500 mt-1">
                      {locale === 'ar' ? product.stationNameAr : product.stationNameEn}
                    </p>
                  </div>

                  <div className="mt-3 pt-2 border-t border-slate-100 flex items-center justify-between">
                    <span className="font-extrabold text-sm text-emerald-700 tabular-nums">
                      {formatEGP(resolvedMinor, locale)}
                    </span>
                    <span className="w-7 h-7 rounded-lg bg-emerald-50 text-emerald-700 group-hover:bg-emerald-600 group-hover:text-white flex items-center justify-center transition">
                      <Plus className="w-4 h-4" />
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Right / End Column: Cart, Egyptian Tax Waterfall, Aggregator QR Banner & Silent Print */}
        <aside className="lg:col-span-5 xl:col-span-4 bg-white border-s border-slate-200 flex flex-col justify-between">
          {/* Cart Header */}
          <div className="p-3.5 border-b border-slate-200 flex items-center justify-between bg-slate-50">
            <div>
              <h2 className="font-bold text-sm text-slate-900 flex items-center gap-1.5">
                <ShoppingBag className="w-4 h-4 text-emerald-600" />
                <span>{t('الفاتورة النشطة', 'Active Ticket')}</span>
                <span className="text-xs px-2 py-0.5 rounded-full bg-slate-200 text-slate-700 tabular-nums">
                  {cart.reduce((s, i) => s + i.qty, 0)}
                </span>
              </h2>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleParkOrRecall}
                disabled={cart.length === 0 && !parkedCart}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition ${
                  parkedCart
                    ? 'bg-amber-100 text-amber-900 border-amber-300'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100 disabled:opacity-40'
                }`}
              >
                {parkedCart
                  ? t('استرجاع معلقة (F8)', 'Recall (F8)')
                  : t('تعليق فاتورة (F8)', 'Park (F8)')}
              </button>
              {cart.length > 0 && (
                <button
                  type="button"
                  onClick={() => setCart([])}
                  className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50"
                  title={t('إفراغ السلة', 'Clear Cart')}
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          {/* Aggregator-to-Direct Auto-Footer Notice when Talabat or Elmenus */}
          {currentChannelCfg.isAggregator && (
            <div className="mx-3 mt-2.5 p-2.5 rounded-xl bg-orange-50 border border-orange-200 flex items-start gap-2">
              <QrCode className="w-5 h-5 text-orange-600 shrink-0 mt-0.5" />
              <div className="text-xs text-orange-950">
                <p className="font-bold">
                  {t(
                    `محول عملاء ${currentChannelCfg.labelAr} مفعل تلقائياً!`,
                    `${currentChannelCfg.labelEn} Direct Converter Active!`
                  )}
                </p>
                <p className="text-orange-800 mt-0.5">
                  {t(
                    'سيُطبع كود خصم DIRECT15 ورمز QR تلقائياً أسفل الفاتورة لتحويل العميل للطلب المباشر وتوفير 25% عمولة.',
                    'Auto-attaches DIRECT15 QR promo footer on the customer receipt to save 25% commission next order.'
                  )}
                </p>
              </div>
            </div>
          )}

          {/* Cart Items List */}
          <div className="flex-1 overflow-y-auto p-3 space-y-2 max-h-[340px] lg:max-h-none">
            {cart.length === 0 ? (
              <div className="h-44 flex flex-col items-center justify-center text-center text-slate-400 px-4">
                <ShoppingBag className="w-9 h-9 mb-2 opacity-40" />
                <p className="text-sm font-medium">
                  {t('اضغط على أي صنف أو اضغط F2 لبحث عميل كول سنتر', 'Tap items or press F2 for Caller Lookup')}
                </p>
              </div>
            ) : (
              cart.map((line) => {
                const unitMinor = computeCartLineUnitMinor(line);
                return (
                  <div
                    key={line.lineKey}
                    className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex items-start justify-between gap-2"
                  >
                    <div className="flex-1 min-w-0">
                      <div className="font-bold text-xs text-slate-900">
                        {locale === 'ar' ? line.product.nameAr : line.product.nameEn}
                        {line.variantNameAr && (
                          <span className="text-emerald-700 ms-1">
                            ({locale === 'ar' ? line.variantNameAr : line.variantNameEn})
                          </span>
                        )}
                      </div>
                      {line.modifiersSnapshot.length > 0 && (
                        <div className="flex flex-wrap gap-1 mt-1">
                          {line.modifiersSnapshot.map((m) => (
                            <span
                              key={m.id}
                              className={`text-[10px] px-1.5 py-0.5 rounded font-semibold ${
                                m.isExclusion
                                  ? 'bg-rose-100 text-rose-800'
                                  : 'bg-amber-100 text-amber-900'
                              }`}
                            >
                              {locale === 'ar' ? m.nameAr : m.nameEn}
                            </span>
                          ))}
                        </div>
                      )}
                      {line.note && (
                        <p className="text-[11px] text-slate-500 mt-0.5">📝 {line.note}</p>
                      )}
                      <div className="text-xs font-bold text-slate-700 mt-1 tabular-nums">
                        {formatEGP(unitMinor * line.qty, locale)}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 bg-white rounded-lg border border-slate-200 p-0.5">
                      <button
                        type="button"
                        onClick={() => updateCartQty(line.lineKey, -1)}
                        className="w-6 h-6 rounded flex items-center justify-center hover:bg-slate-100 text-slate-700"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <span className="w-6 text-center text-xs font-extrabold tabular-nums">
                        {line.qty}
                      </span>
                      <button
                        type="button"
                        onClick={() => updateCartQty(line.lineKey, 1)}
                        className="w-6 h-6 rounded flex items-center justify-center hover:bg-emerald-50 text-emerald-700"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Bottom Waterfall, Payment, Printer Settings & F9 Checkout */}
          <div className="border-t border-slate-200 p-3.5 bg-slate-50 space-y-2.5">
            {/* Coupon & Inclusive/Exclusive Tax Switch */}
            <div className="flex items-center gap-2">
              <div className="flex flex-1 items-center gap-1">
                <Tag className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <input
                  type="text"
                  value={couponCode}
                  onChange={(e) => setCouponCode(e.target.value)}
                  placeholder={t('كوبون خصم (DIRECT15)', 'Promo (DIRECT15)')}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs uppercase"
                />
                <button
                  type="button"
                  onClick={handleApplyCoupon}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-800 text-white text-xs font-semibold hover:bg-slate-700"
                >
                  {t('تطبيق', 'Apply')}
                </button>
              </div>

              <button
                type="button"
                onClick={() => setTaxInclusive((prev) => !prev)}
                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition whitespace-nowrap ${
                  taxInclusive
                    ? 'bg-emerald-100 text-emerald-900 border-emerald-300'
                    : 'bg-amber-100 text-amber-900 border-amber-300'
                }`}
              >
                {taxInclusive
                  ? t('شامل الضريبة 14%', 'Tax Inclusive')
                  : t('غير شامل الضريبة', 'Tax Exclusive')}
              </button>
            </div>

            {/* Live Egyptian Tax Waterfall Breakdown */}
            <div className="bg-white rounded-xl p-3 border border-slate-200 space-y-1 text-xs tabular-nums">
              <div className="flex justify-between text-slate-600">
                <span>{t('إجمالي الأصناف (Subtotal)', 'Subtotal')}</span>
                <span>{formatEGP(waterfall.subtotalMinor, locale)}</span>
              </div>
              {waterfall.discountMinor > 0 && (
                <div className="flex justify-between text-rose-600 font-semibold">
                  <span>{t(`الخصم (${appliedDiscountPct}%)`, `Discount (${appliedDiscountPct}%)`)}</span>
                  <span>- {formatEGP(waterfall.discountMinor, locale)}</span>
                </div>
              )}
              <div className="flex justify-between text-slate-600">
                <span>
                  {orderType === 'dine_in'
                    ? t('خدمة الصالة (12% Dine-in)', 'Dine-in Service (12%)')
                    : t('خدمة الصالة (0% لغير الصالة)', 'Dine-in Service (0%)')}
                </span>
                <span>{formatEGP(waterfall.serviceChargeMinor, locale)}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>
                  {taxInclusive
                    ? t('ضريبة القيمة المضافة 14% (مستخرجة ضمنياً)', 'VAT 14% (Extracted)')
                    : t('ضريبة القيمة المضافة المصرية (14% VAT)', 'Egypt VAT (14%)')}
                </span>
                <span>{formatEGP(waterfall.vatMinor, locale)}</span>
              </div>
              {waterfall.deliveryFeeMinor > 0 && (
                <div className="flex justify-between text-slate-600">
                  <span>{t('رسوم التوصيل', 'Delivery Fee')}</span>
                  <span>{formatEGP(waterfall.deliveryFeeMinor, locale)}</span>
                </div>
              )}
              <div className="pt-1.5 mt-1 border-t border-slate-200 flex justify-between items-center text-base font-extrabold text-slate-900">
                <span>{t('الإجمالي المستحق', 'Total Due')}</span>
                <span className="text-emerald-700">{formatEGP(waterfall.totalMinor, locale)}</span>
              </div>
            </div>

            {/* Payment Method Pills */}
            <div className="grid grid-cols-4 gap-1.5">
              {(
                [
                  { id: 'cash', ar: 'نقدي كاش', en: 'Cash', icon: Banknote },
                  { id: 'card', ar: 'بطاقة/ميزة', en: 'Card/Meeza', icon: CreditCard },
                  { id: 'instapay', ar: 'InstaPay', en: 'InstaPay', icon: Smartphone },
                  { id: 'aggregator', ar: 'آجل منصة', en: 'Aggregator', icon: Sparkles },
                ] as const
              ).map((pm) => {
                const Icon = pm.icon;
                const active = paymentMethod === pm.id;
                return (
                  <button
                    key={pm.id}
                    type="button"
                    onClick={() => setPaymentMethod(pm.id)}
                    className={`py-1.5 px-1 rounded-lg text-[11px] font-bold border flex flex-col items-center gap-0.5 transition ${
                      active
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{locale === 'ar' ? pm.ar : pm.en}</span>
                  </button>
                );
              })}
            </div>

            {/* Silent Thermal Printer Settings Bar */}
            <div className="flex items-center justify-between gap-2 text-[11px] text-slate-600">
              <div className="flex items-center gap-1.5">
                <Printer className="w-3.5 h-3.5 text-slate-500" />
                <button
                  type="button"
                  onClick={() => setPaperWidthMm((w) => (w === 80 ? 58 : 80))}
                  className="px-2 py-0.5 rounded bg-slate-200 font-mono font-bold text-slate-800"
                >
                  {paperWidthMm}mm ESC/POS
                </button>
                <select
                  value={printMode}
                  onChange={(e) => setPrintMode(e.target.value as 'bridge' | 'webusb' | 'simulate')}
                  className="px-1.5 py-0.5 rounded border border-slate-300 bg-white text-slate-700"
                >
                  <option value="bridge">Print Bridge (9123)</option>
                  <option value="webusb">WebUSB Direct</option>
                  <option value="simulate">Simulate Preview</option>
                </select>
              </div>
              <label className="flex items-center gap-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={openCashDrawer}
                  onChange={(e) => setOpenCashDrawer(e.target.checked)}
                  className="rounded text-emerald-600"
                />
                <span>{t('فتح الدرج', 'Kick Drawer')}</span>
              </label>
            </div>

            {/* Primary Checkout & Silent Print Button (F9) */}
            <button
              type="button"
              onClick={handleCheckoutAndPrint}
              disabled={cart.length === 0 || isCheckingOut}
              className="w-full py-3.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-300 text-white font-extrabold text-sm shadow-md transition flex items-center justify-between"
            >
              <span className="flex items-center gap-2">
                <Printer className="w-4 h-4" />
                <span>
                  {isOfflineActive
                    ? t('حفظ أوفلاين وطباعة صامتة فورية', 'Save Offline & Silent Print')
                    : t('إتمام البيع والطباعة الصامتة', 'Instant Checkout & Silent Print')}
                </span>
              </span>
              <span className="flex items-center gap-2 tabular-nums">
                <span>{formatEGP(waterfall.totalMinor, locale)}</span>
                <kbd className="px-2 py-0.5 rounded bg-emerald-800 text-xs font-mono">F9</kbd>
              </span>
            </button>
          </div>
        </aside>
      </div>

      {/* Call Center Phone Lookup Drawer */}
      {callerDrawerOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex justify-end">
          <div className="w-full max-w-lg bg-white h-full shadow-2xl p-5 flex flex-col justify-between overflow-y-auto">
            <div className="space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-slate-200">
                <div>
                  <h3 className="font-extrabold text-lg text-slate-900 flex items-center gap-2">
                    <Phone className="w-5 h-5 text-sky-600" />
                    <span>{t('كول سنتر — بحث فوري برقم الموبايل', 'Call Center Instant Caller Lookup')}</span>
                  </h3>
                  <p className="text-xs text-slate-500">
                    {t(
                      'اكتب رقم هاتف مصري (010 / 011 / 012) لإظهار العناوين وإعادة آخر طلب بضغطة واحدة',
                      'Type an Egyptian mobile number for saved addresses & 1-Click Repeat Last Order'
                    )}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setCallerDrawerOpen(false)}
                  className="p-2 rounded-lg hover:bg-slate-100 text-slate-500"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div>
                <input
                  ref={phoneInputRef}
                  type="tel"
                  value={phoneInput}
                  onChange={(e) => handlePhoneLookup(e.target.value)}
                  placeholder="01012345678..."
                  className="w-full px-4 py-3 rounded-xl border-2 border-sky-400 text-lg font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <span className="text-xs text-slate-500">{t('أرقام تجريبية سريعة:', 'Quick demo numbers:')}</span>
                  {CALL_CENTER_CUSTOMERS.map((demoCust) => (
                    <button
                      key={demoCust.id}
                      type="button"
                      onClick={() => handlePhoneLookup(demoCust.phone)}
                      className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-sky-100 text-xs font-mono text-slate-800 border border-slate-200"
                    >
                      {demoCust.phone} ({demoCust.tier})
                    </button>
                  ))}
                </div>
              </div>

              {activeCustomer ? (
                <div className="rounded-2xl border border-sky-200 bg-sky-50/50 p-4 space-y-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h4 className="font-extrabold text-base text-slate-900">
                        {locale === 'ar' ? activeCustomer.nameAr : activeCustomer.nameEn}
                      </h4>
                      <p className="text-xs text-slate-600 font-mono tabular-nums">
                        {activeCustomer.phone} • {t('عدد الطلبات:', 'Orders:')} {activeCustomer.totalOrders}
                      </p>
                    </div>
                    <span className="px-3 py-1 rounded-full bg-amber-400/20 text-amber-900 border border-amber-400/40 text-xs font-extrabold">
                      ★ {activeCustomer.tier} • {activeCustomer.loyaltyPoints} {t('نقطة', 'pts')}
                    </span>
                  </div>

                  {activeCustomer.notesAr && (
                    <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950">
                      <strong>{t('ملاحظة مسجلة:', 'Customer Note:')}</strong> {activeCustomer.notesAr}
                    </div>
                  )}

                  {/* Saved Egyptian Addresses */}
                  <div className="space-y-2">
                    <p className="text-xs font-bold text-slate-700">
                      {t('العناوين المحفوظة ومنطقة التوصيل:', 'Saved Addresses & Delivery Zone:')}
                    </p>
                    {activeCustomer.addresses.map((addr) => {
                      const selected = selectedAddress?.id === addr.id;
                      return (
                        <button
                          key={addr.id}
                          type="button"
                          onClick={() => {
                            setSelectedAddress(addr);
                            setOrderType('delivery');
                          }}
                          className={`w-full text-start p-3 rounded-xl border transition flex items-start justify-between gap-2 ${
                            selected
                              ? 'bg-white border-sky-600 ring-2 ring-sky-500/20'
                              : 'bg-white/70 border-slate-200 hover:bg-white'
                          }`}
                        >
                          <div className="flex items-start gap-2">
                            <MapPin className="w-4 h-4 text-sky-600 shrink-0 mt-0.5" />
                            <div>
                              <div className="text-xs font-bold text-slate-900">{addr.labelAr}</div>
                              <div className="text-xs text-slate-600 mt-0.5">{addr.detailsAr}</div>
                            </div>
                          </div>
                          <span className="text-xs font-bold text-emerald-700 whitespace-nowrap tabular-nums">
                            {formatEGP(addr.deliveryFeeMinor, locale)}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* 1-Click Repeat Last Order Card */}
                  <div className="p-3.5 rounded-xl bg-emerald-950 text-white space-y-2.5">
                    <div className="flex items-center justify-between text-xs text-emerald-300">
                      <span className="font-bold">{t('آخر طلب للعميل:', 'Last Order:')}</span>
                      <span>{activeCustomer.lastOrderDate}</span>
                    </div>
                    <p className="text-xs leading-relaxed text-slate-100">
                      {activeCustomer.lastOrderSummaryAr}
                    </p>
                    <button
                      type="button"
                      onClick={() => handleRepeatLastOrder(activeCustomer)}
                      className="w-full py-2.5 px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-xs flex items-center justify-center gap-2 transition shadow-md"
                    >
                      <RotateCcw className="w-4 h-4" />
                      <span>{t('إعادة آخر طلب بضغطة واحدة (Repeat Last Order)', '1-Click Repeat Last Order')}</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="p-6 rounded-2xl border border-dashed border-slate-300 text-center text-slate-500 text-xs">
                  {t(
                    'ابحث برقم العميل أو اختر أحد الأرقام التجريبية أعلاه لعرض ملفه الفوري',
                    'Enter phone number or tap a demo chip above'
                  )}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setCallerDrawerOpen(false)}
              className="mt-4 w-full py-2.5 rounded-xl bg-slate-900 text-white font-bold text-sm"
            >
              {t('متابعة لشاشة الكاشير', 'Back to POS')}
            </button>
          </div>
        </div>
      )}

      {/* Variant & Modifier Selection Modal with Min/Max Validation */}
      {customizingProduct && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-5 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="font-extrabold text-base text-slate-900">
                  {locale === 'ar' ? customizingProduct.nameAr : customizingProduct.nameEn}
                </h3>
                <p className="text-xs text-slate-500">
                  {t('تخصيص الحجم والإضافات واستبعادات المطبخ', 'Select size, add-ons & exclusions')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCustomizingProduct(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Variants */}
            {customizingProduct.variants && customizingProduct.variants.length > 0 && (
              <div className="space-y-2">
                <h4 className="text-xs font-bold text-slate-700">
                  {t('اختر الحجم:', 'Choose Size / Variant:')}
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {customizingProduct.variants.map((v) => {
                    const active = selectedVariantId === v.id;
                    const priceMinor = resolveChannelPriceMinor(
                      customizingProduct.basePriceMinor + v.priceDeltaMinor,
                      channel
                    );
                    return (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() => setSelectedVariantId(v.id)}
                        className={`p-3 rounded-xl border text-start transition flex items-center justify-between ${
                          active
                            ? 'border-emerald-600 bg-emerald-50 text-emerald-950 font-bold'
                            : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                        }`}
                      >
                        <span className="text-xs">{locale === 'ar' ? v.nameAr : v.nameEn}</span>
                        <span className="text-xs font-extrabold tabular-nums">
                          {formatEGP(priceMinor, locale)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Modifier Groups */}
            {customizingProduct.modifierGroupIds.map((gid) => {
              const grp = POS_MODIFIER_GROUPS[gid];
              if (!grp) return null;
              const chosen = selectedModByGroup[gid] || [];
              return (
                <div key={gid} className="space-y-2">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-bold text-slate-800">
                      {locale === 'ar' ? grp.nameAr : grp.nameEn}
                    </h4>
                    <span className="text-[11px] px-2 py-0.5 rounded bg-slate-100 text-slate-600 tabular-nums">
                      {t(`الحد الأدنى ${grp.minSelect} • الأقصى ${grp.maxSelect}`, `Min ${grp.minSelect} • Max ${grp.maxSelect}`)}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {grp.options.map((opt) => {
                      const active = chosen.includes(opt.id);
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => toggleModifierOption(gid, opt.id)}
                          className={`p-2.5 rounded-xl border text-xs text-start flex items-center justify-between transition ${
                            active
                              ? opt.isExclusion
                                ? 'border-rose-600 bg-rose-50 text-rose-950 font-bold'
                                : 'border-emerald-600 bg-emerald-50 text-emerald-950 font-bold'
                              : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                          }`}
                        >
                          <span className="flex items-center gap-1.5">
                            {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                            <span>{locale === 'ar' ? opt.nameAr : opt.nameEn}</span>
                          </span>
                          {opt.priceMinor > 0 && (
                            <span className="text-[11px] font-bold text-emerald-700 tabular-nums">
                              +{formatEGP(opt.priceMinor, locale)}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}

            {/* Kitchen Special Note */}
            <div>
              <input
                type="text"
                value={itemNote}
                onChange={(e) => setItemNote(e.target.value)}
                placeholder={t('ملاحظة خاصة للشيف (مثال: تسوية ويل دن)...', 'Kitchen note...')}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
              />
            </div>

            {modifierError && (
              <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center gap-2 font-semibold">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{modifierError}</span>
              </div>
            )}

            <div className="flex items-center gap-2 pt-2">
              <button
                type="button"
                onClick={confirmProductModal}
                className="flex-1 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold text-sm"
              >
                {t('إضافة للسلة', 'Add to Ticket')}
              </button>
              <button
                type="button"
                onClick={() => setCustomizingProduct(null)}
                className="px-4 py-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-sm"
              >
                {t('إلغاء', 'Cancel')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Visual Silent Thermal Receipt & Kitchen Tickets Preview Modal */}
      {receiptPreview && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 text-white rounded-2xl max-w-3xl w-full p-5 shadow-2xl max-h-[92vh] overflow-y-auto space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div>
                <h3 className="font-extrabold text-base flex items-center gap-2">
                  <Printer className="w-5 h-5 text-emerald-400" />
                  <span>
                    {t(
                      `تمت الطباعة الحرارية الصامتة بنجاح (${receiptPreview.paperWidthMm}mm ESC/POS)`,
                      `Silent Thermal Print Dispatched (${receiptPreview.paperWidthMm}mm ESC/POS)`
                    )}
                  </span>
                </h3>
                <p className="text-xs text-slate-400 mt-0.5 font-mono">
                  {receiptPreview.transportMessage} • {receiptPreview.ereceiptUuid}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReceiptPreview(null)}
                className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Customer Thermal Paper Receipt */}
              <div
                className={`mx-auto bg-amber-50/95 text-slate-950 rounded-lg p-4 font-mono text-xs shadow-inner border border-slate-300 ${
                  receiptPreview.paperWidthMm === 58 ? 'max-w-[250px]' : 'w-full max-w-[330px]'
                }`}
              >
                <div className="text-center border-b border-dashed border-slate-400 pb-2 mb-2">
                  <div className="font-extrabold text-sm">مشويات ومطبخ المحروسة</div>
                  <div className="text-[11px] text-slate-600">فرع المعادي • س.ض 548-912-301</div>
                  <div className="text-[11px] mt-1 font-bold">
                    #{receiptPreview.orderNumber} • {receiptPreview.channel.toUpperCase()}
                  </div>
                  {receiptPreview.queuedOffline && (
                    <div className="mt-1 px-2 py-0.5 bg-amber-200 text-amber-950 rounded text-[10px] font-bold">
                      OFFLINE SEQ #{receiptPreview.localOfflineSeq}
                    </div>
                  )}
                </div>

                <div className="space-y-1 border-b border-dashed border-slate-400 pb-2 mb-2 tabular-nums">
                  {receiptPreview.customerLines.map((ln, idx) => (
                    <div key={idx} className="flex justify-between gap-2">
                      <span>
                        {ln.qty ? `${ln.qty}× ` : ''}
                        {ln.label}
                      </span>
                      <span className="font-semibold whitespace-nowrap">{ln.value}</span>
                    </div>
                  ))}
                </div>

                <div className="flex justify-between font-extrabold text-sm pb-2 border-b border-dashed border-slate-400 tabular-nums">
                  <span>{t('الإجمالي النهائي', 'TOTAL')}</span>
                  <span>{receiptPreview.totalFormatted}</span>
                </div>

                {/* Aggregator-to-Direct QR Promo Footer */}
                {receiptPreview.qrUrl && (
                  <div className="mt-3 pt-2 border-t-2 border-slate-900 text-center space-y-1.5">
                    <div className="font-extrabold text-xs bg-slate-900 text-white py-1 px-2 rounded">
                      🎁 خصم 15% على طلبك المباشر القادم!
                    </div>
                    <p className="text-[10px] leading-snug text-slate-800">
                      {receiptPreview.qrCaption}
                    </p>
                    <div className="mx-auto w-24 h-24 bg-white p-1.5 rounded border border-slate-900 flex items-center justify-center">
                      <QrCode className="w-20 h-20 text-slate-950" />
                    </div>
                    <div className="text-[10px] font-bold">PROMO: DIRECT15</div>
                  </div>
                )}

                <div className="mt-2 text-center text-[10px] text-slate-500">
                  ETA eReceipt: {receiptPreview.ereceiptUuid}
                </div>
              </div>

              {/* Station-Routed Kitchen Tickets */}
              <div className="space-y-3">
                <h4 className="text-xs font-bold text-slate-300 uppercase tracking-wider">
                  {t('تذاكر أقسام المطبخ الموجهة عبر الشبكة (TCP 9100):', 'Station Kitchen Tickets (LAN TCP 9100):')}
                </h4>
                {receiptPreview.stationTickets.map((st, i) => (
                  <div
                    key={i}
                    className="bg-white text-slate-950 rounded-lg p-3.5 font-mono text-xs border-s-4 border-amber-500"
                  >
                    <div className="flex justify-between items-center border-b border-dashed border-slate-300 pb-1.5 mb-2">
                      <span className="font-extrabold text-sm">{st.stationName}</span>
                      <span className="font-bold bg-slate-900 text-white px-2 py-0.5 rounded">
                        #{receiptPreview.orderNumber}
                      </span>
                    </div>
                    <div className="space-y-1.5">
                      {st.items.map((it, j) => (
                        <div key={j}>
                          <div className="font-extrabold">
                            {it.qty}× {it.label}
                          </div>
                          {it.modifiers.length > 0 && (
                            <div className="text-rose-700 font-bold ps-3">
                              ⚡ {it.modifiers.join(' | ')}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setReceiptPreview(null)}
                className="px-6 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-sm"
              >
                {t('طلب جديد (Enter)', 'Next Order')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
