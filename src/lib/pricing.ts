import type { EquipmentCategory, QuoteLineItem } from "@/types";

export const BASE_DELIVERY_FEE_USD = 45;
export const DELIVERY_RATE_PER_KM_USD = 2.5;
export const MARKETPLACE_SERVICE_FEE_RATE = 0.05;
export const MIN_SERVICE_FEE_USD = 10;

/**
 * Computes inclusive rental duration in days (minimum 1 day),
 * mirroring equiploop-server/src/controllers/bookings.controller.js.
 */
export function calculateRentalDays(startDate: string, endDate: string): number {
  if (!startDate || !endDate) return 1;
  const start = new Date(startDate);
  const end = new Date(endDate);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) {
    return 1;
  }
  const diffMs = Math.abs(end.getTime() - start.getTime());
  return Math.max(1, Math.ceil(diffMs / (1000 * 60 * 60 * 24)));
}

/**
 * Computes the 5% marketplace service fee (minimum $10),
 * mirroring booking creation and equipment detail checkout math.
 */
export function calculateServiceFee(rentalFee: number): number {
  return Math.round(Math.max(0, rentalFee) * MARKETPLACE_SERVICE_FEE_RATE) || MIN_SERVICE_FEE_USD;
}

/**
 * Computes full booking checkout totals for a single equipment item.
 */
export function calculateBookingTotals(params: {
  dailyRate: number;
  totalDays: number;
  quantity?: number;
  securityDeposit?: number;
}): {
  rentalFee: number;
  securityDeposit: number;
  serviceFee: number;
  totalAmount: number;
} {
  const safeRate = Math.max(0, Number(params.dailyRate) || 0);
  const safeDays = Math.max(1, Math.round(params.totalDays || 1));
  const safeQty = Math.max(1, Math.round(params.quantity ?? 1));
  const safeDepositUnit = Math.max(0, Number(params.securityDeposit ?? 0));

  const rentalFee = Math.round(safeRate * safeDays * safeQty);
  const securityDeposit = Math.round(safeDepositUnit * safeQty);
  const serviceFee = calculateServiceFee(rentalFee);
  const totalAmount = rentalFee + securityDeposit + serviceFee;

  return {
    rentalFee,
    securityDeposit,
    serviceFee,
    totalAmount,
  };
}

/**
 * Estimates job-site delivery fee based on distance from depot in kilometers.
 * Pickup / 0 km incurs no delivery charge.
 */
export function calculateEstimatedDeliveryFee(locationKm?: number): number {
  if (locationKm === undefined || !Number.isFinite(locationKm) || locationKm <= 0) {
    return 0;
  }
  return Math.round(BASE_DELIVERY_FEE_USD + locationKm * DELIVERY_RATE_PER_KM_USD);
}

/**
 * Builds a single server-authoritative quote line item from a MongoDB rate.
 */
export function buildQuoteLineItem(params: {
  equipmentId: string;
  title: string;
  category: EquipmentCategory;
  dailyRate: number;
  durationDays: number;
  quantity?: number;
  imageUrl?: string;
}): QuoteLineItem {
  const safeRate = Math.max(0, Math.round(Number(params.dailyRate) || 0));
  const safeDays = Math.max(1, Math.round(params.durationDays || 1));
  const safeQty = Math.max(1, Math.round(params.quantity ?? 1));
  const lineTotal = safeRate * safeDays * safeQty;

  return {
    equipmentId: params.equipmentId,
    title: params.title,
    category: params.category,
    dailyRate: safeRate,
    durationDays: safeDays,
    quantity: safeQty,
    lineTotal,
    imageUrl: params.imageUrl || "",
  };
}

/**
 * Computes authoritative quote subtotal, delivery fee, and grand total
 * strictly from server-derived line items and optional delivery distance.
 */
export function calculateQuoteTotals(
  lineItems: readonly QuoteLineItem[],
  locationKm?: number
): {
  subtotal: number;
  estimatedDeliveryFee: number;
  estimatedTotal: number;
} {
  const subtotal = lineItems.reduce((sum, item) => sum + item.lineTotal, 0);
  const estimatedDeliveryFee = calculateEstimatedDeliveryFee(locationKm);
  const estimatedTotal = subtotal + estimatedDeliveryFee;

  return {
    subtotal,
    estimatedDeliveryFee,
    estimatedTotal,
  };
}
