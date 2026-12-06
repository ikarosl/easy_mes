import { calculatePurchaseStockAmounts } from '@mes/utils/procurement-amount';
import type { PurchasePricingQuote } from '../../../procurement/public.js';
import type { PurchasePriceStatus, PurchaseStockPrice } from './inventory-pricing.repository.js';

export function pricePurchaseStock(
  quote: PurchasePricingQuote,
  cumulativeInboundQuantity: string,
): PurchaseStockPrice {
  const inbound = BigInt(cumulativeInboundQuantity);
  const billable = inbound - BigInt(quote.giftQuantity);
  let purchasePriceStatus: PurchasePriceStatus = 'calculated';
  let billableQuantity: string | null = null;
  if (inbound <= 0n) purchasePriceStatus = 'no_inbound';
  else if (billable < 0n) purchasePriceStatus = 'quantity_mismatch';
  else if (quote.pricingStatus === 'pending') purchasePriceStatus = 'pending';
  else {
    billableQuantity = billable.toString();
    if (quote.taxExclusiveAmount === null) purchasePriceStatus = 'unpriced';
  }

  return {
    ...quote,
    cumulativeInboundQuantity,
    billableQuantity,
    ...calculatePurchaseStockAmounts(cumulativeInboundQuantity, billableQuantity, quote),
    purchasePriceStatus,
  };
}
