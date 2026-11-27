/**
 * Egyptian Pound (EGP) integer-piaster arithmetic & Tax Waterfall Engine.
 * All monetary amounts in RestoFlow are stored in integer minor units (piasters: 1 EGP = 100 piasters).
 * Floating-point representation of stored balances is strictly avoided.
 */

export type SupportedLocale = 'ar' | 'en';
export type OrderType = 'dine_in' | 'takeaway' | 'delivery';

export interface TaxWaterfallParams {
  subtotalMinor: number;
  discountMinor?: number;
  orderType: OrderType | (string & {});
  serviceChargePct?: number;
  vatPct?: number;
  taxInclusive?: boolean;
  deliveryFeeMinor?: number;
  tipMinor?: number;
}

export interface TaxWaterfallResult {
  subtotalMinor: number;
  discountMinor: number;
  netSubtotalMinor: number;
  serviceChargeMinor: number;
  vatMinor: number;
  deliveryFeeMinor: number;
  totalMinor: number;
}

/**
 * Half-up rounding to integer piasters.
 */
export function roundHalfUp(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const sign = value < 0 ? -1 : 1;
  return sign * Math.floor(Math.abs(value) + 0.5 + 1e-9);
}

/**
 * Converts major EGP (e.g., 145.5) into integer piasters (14550).
 */
export function toMinor(egp: number): number {
  if (!Number.isFinite(egp)) return 0;
  return roundHalfUp(egp * 100);
}

/**
 * Converts integer piasters (14550) into major EGP (145.5).
 */
export function fromMinor(minor: number): number {
  if (!Number.isFinite(minor)) return 0;
  return roundHalfUp(minor) / 100;
}

/**
 * Formats integer piasters into human-readable EGP currency string with Latin digits (tabular-nums friendly).
 */
export function formatEGP(
  amountMinor: number,
  locale: 'ar' | 'en' | (string & {}) = 'ar'
): string {
  const safeMinor = Number.isFinite(amountMinor) ? roundHalfUp(amountMinor) : 0;
  const isNegative = safeMinor < 0;
  const absMajor = Math.abs(safeMinor) / 100;
  const hasFraction = Math.abs(safeMinor) % 100 !== 0;

  const formattedNumber = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: hasFraction ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(absMajor);

  const signPrefix = isNegative ? '-' : '';
  if (locale === 'en') {
    return `${signPrefix}EGP ${formattedNumber}`;
  }
  return `${signPrefix}${formattedNumber} ج.م`;
}

/**
 * Calculates the Egyptian Restaurant Tax & Service Waterfall in exact integer piasters:
 * - Dine-in applies configurable service charge (default 12%) + 14% VAT on (netSubtotal + serviceCharge).
 * - Takeaway & Delivery apply 0% service charge + 14% VAT.
 * - Supports both Tax-Exclusive and Tax-Inclusive menu pricing modes.
 */
export function calculateEgyptTaxWaterfall(params: TaxWaterfallParams): TaxWaterfallResult {
  const subtotalMinor = Math.max(0, roundHalfUp(params.subtotalMinor || 0));
  const rawDiscount = Math.max(0, roundHalfUp(params.discountMinor ?? 0));
  const discountMinor = Math.min(rawDiscount, subtotalMinor);
  const netSubtotalMinor = Math.max(0, subtotalMinor - discountMinor);

  const isDineIn = params.orderType === 'dine_in';
  const serviceChargePct = isDineIn ? Math.max(0, params.serviceChargePct ?? 12) : 0;
  const vatPct = Math.max(0, params.vatPct ?? 14);
  const taxInclusive = Boolean(params.taxInclusive);
  const deliveryFeeMinor =
    params.orderType === 'dine_in'
      ? 0
      : Math.max(0, roundHalfUp(params.deliveryFeeMinor ?? 0));
  const tipMinor = Math.max(0, roundHalfUp(params.tipMinor ?? 0));

  if (taxInclusive) {
    // Net subtotal already includes VAT (e.g. 114.00 EGP = 100.00 base + 14.00 VAT).
    const baseExVatMinor =
      vatPct > 0 ? roundHalfUp((netSubtotalMinor * 100) / (100 + vatPct)) : netSubtotalMinor;
    const embeddedVatMinor = Math.max(0, netSubtotalMinor - baseExVatMinor);

    const serviceChargeMinor =
      serviceChargePct > 0 ? roundHalfUp((baseExVatMinor * serviceChargePct) / 100) : 0;
    const vatOnServiceMinor =
      serviceChargeMinor > 0 && vatPct > 0
        ? roundHalfUp((serviceChargeMinor * vatPct) / 100)
        : 0;

    const vatMinor = embeddedVatMinor + vatOnServiceMinor;
    const totalMinor =
      netSubtotalMinor + serviceChargeMinor + vatOnServiceMinor + deliveryFeeMinor + tipMinor;

    return {
      subtotalMinor,
      discountMinor,
      netSubtotalMinor,
      serviceChargeMinor,
      vatMinor,
      deliveryFeeMinor,
      totalMinor,
    };
  }

  // Tax-Exclusive mode: service charge on netSubtotal, then 14% VAT on (netSubtotal + serviceCharge).
  const serviceChargeMinor =
    serviceChargePct > 0 ? roundHalfUp((netSubtotalMinor * serviceChargePct) / 100) : 0;
  const taxableBaseMinor = netSubtotalMinor + serviceChargeMinor;
  const vatMinor = vatPct > 0 ? roundHalfUp((taxableBaseMinor * vatPct) / 100) : 0;
  const totalMinor =
    netSubtotalMinor + serviceChargeMinor + vatMinor + deliveryFeeMinor + tipMinor;

  return {
    subtotalMinor,
    discountMinor,
    netSubtotalMinor,
    serviceChargeMinor,
    vatMinor,
    deliveryFeeMinor,
    totalMinor,
  };
}

/**
 * Splits an integer-piaster total across N guests with exact remainder distribution
 * so the sum of shares always equals totalMinor to the exact piaster.
 */
export function splitEqualMinor(totalMinor: number, guests: number): number[] {
  const safeGuests = Math.max(1, Math.floor(guests));
  const safeTotal = Math.max(0, roundHalfUp(totalMinor));
  const baseShare = Math.floor(safeTotal / safeGuests);
  const remainder = safeTotal - baseShare * safeGuests;
  return Array.from({ length: safeGuests }, (_, idx) =>
    idx < remainder ? baseShare + 1 : baseShare
  );
}
