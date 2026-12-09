import {
  calculatePurchaseStockAmounts,
  purchaseBillableQuantity,
} from '@mes/utils/procurement-amount';
import type { PurchasePricingQuote } from '../../../procurement/public.js';
import type { PurchasePriceStatus, PurchaseStockPrice } from './inventory-pricing.repository.js';

export function pricePurchaseStock(
  quote: PurchasePricingQuote,
  cumulativeInboundQuantity: string,
): PurchaseStockPrice {
  const billableQuantity =
    cumulativeInboundQuantity === '0'
      ? null
      : purchaseBillableQuantity(cumulativeInboundQuantity, quote.giftQuantity);
  let purchasePriceStatus: PurchasePriceStatus = 'calculated';
  if (cumulativeInboundQuantity === '0') purchasePriceStatus = 'no_inbound';
  else if (billableQuantity === null) purchasePriceStatus = 'quantity_mismatch';
  else if (quote.taxExclusiveAmount === null) purchasePriceStatus = 'unpriced';

  return {
    ...quote,
    cumulativeInboundQuantity,
    billableQuantity,
    ...calculatePurchaseStockAmounts(cumulativeInboundQuantity, billableQuantity, quote),
    purchasePriceStatus,
  };
}
