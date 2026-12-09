import { Decimal } from 'decimal.js';

export const PURCHASE_ORDER_AMOUNT_TEXT_MAX_LENGTH = 100;
export const PURCHASE_ORDER_DEFAULT_TAX_RATE_PERCENT = '13';
const PURCHASE_ORDER_MAX_QUANTITY = 99_999_999;
const PURCHASE_ORDER_TAX_RATE_MAX_DECIMAL_PLACES = 4;
const PURCHASE_ORDER_TOTAL_AMOUNT_DECIMAL_PLACES = 2;
const MAX_RECEIPT_LINE_ID_DIGITS = 20;

export interface PurchaseLineAmountInput {
  plannedQuantity: number | string;
  taxExclusiveAmount?: string | null;
  taxRatePercent?: string | null;
}

export interface PurchaseLineAmountResult {
  taxExclusiveAmount: string | null;
  effectiveTaxInclusiveAmount: string | null;
  taxRatePercent: string;
  totalAmount: string | null;
}

// Cover every permitted unit-price digit, the quantity and the percentage factor before rounding.
// A private constructor prevents another consumer's Decimal configuration from changing this rule.
const MoneyDecimal = Decimal.clone({
  precision:
    PURCHASE_ORDER_AMOUNT_TEXT_MAX_LENGTH +
    String(PURCHASE_ORDER_MAX_QUANTITY).length +
    MAX_RECEIPT_LINE_ID_DIGITS +
    PURCHASE_ORDER_TAX_RATE_MAX_DECIMAL_PLACES +
    16,
  rounding: Decimal.ROUND_HALF_UP,
});

function decimalText(value: string | null | undefined, label: string): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string') throw new RangeError(`${label}须使用十进制字符串`);
  const text = value.trim();
  if (!text) return null;
  if (text.length > PURCHASE_ORDER_AMOUNT_TEXT_MAX_LENGTH)
    throw new RangeError(`${label}最多 ${PURCHASE_ORDER_AMOUNT_TEXT_MAX_LENGTH} 个字符`);
  if (!/^\d+(?:\.\d+)?$/.test(text))
    throw new RangeError(`${label}须为非负十进制数，不支持说明文字或科学计数法`);
  return text;
}

function quantityText(value: number | string): string {
  const text = typeof value === 'string' ? value.trim() : String(value);
  if (!/^\d+$/.test(text)) throw new RangeError('采购数量须为正整数');
  const quantity = Number(text);
  if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > PURCHASE_ORDER_MAX_QUANTITY)
    throw new RangeError(`采购数量须为 1～${PURCHASE_ORDER_MAX_QUANTITY} 的整数`);
  return String(quantity);
}

function roundedMoneyText(value: Decimal): string {
  return value.toFixed(PURCHASE_ORDER_TOTAL_AMOUNT_DECIMAL_PLACES, Decimal.ROUND_HALF_UP);
}

function taxedUnitAmount(
  taxExclusiveAmount: string | null,
  taxRatePercent: Decimal,
): Decimal | null {
  return taxExclusiveAmount === null
    ? null
    : new MoneyDecimal(taxExclusiveAmount).times(taxRatePercent.div('100').plus('1'));
}

export function normalizeManualBatchUnitPrice(input: string | null): string | null {
  return decimalText(input, '手动单价');
}

export function roundPurchasePriceForDisplay(value: string, decimalPlaces: number): string {
  const price = new MoneyDecimal(value);
  return price.decimalPlaces() <= decimalPlaces ? value : price.toFixed(decimalPlaces);
}

export function calculatePurchaseStockAmounts(
  inboundQuantity: string,
  billableQuantity: string | null,
  quote: Pick<PurchaseLineAmountResult, 'taxExclusiveAmount' | 'taxRatePercent'>,
): {
  taxInclusiveUnitPrice: string | null;
  accruedPurchaseAmount: string | null;
  purchaseUnitPrice: string | null;
} {
  const quoted = taxedUnitAmount(quote.taxExclusiveAmount, new MoneyDecimal(quote.taxRatePercent));
  const accrued = billableQuantity === null ? null : quoted?.times(billableQuantity);
  return {
    taxInclusiveUnitPrice: quoted?.toFixed() ?? null,
    accruedPurchaseAmount: accrued ? roundedMoneyText(accrued) : null,
    purchaseUnitPrice: accrued?.div(inboundQuantity).toFixed() ?? null,
  };
}

export function purchaseBillableQuantity(
  inboundQuantity: string,
  giftQuantity: string,
): string | null {
  const quantity = BigInt(inboundQuantity) - BigInt(giftQuantity);
  return quantity < 0n ? null : quantity.toString();
}

/** 入库累计按已校验的报价和计价数量计算。计价数量可为零或超过单行计划数量上限。 */
export function calculateAccruedPurchaseAmount(
  quantity: string,
  quote: Pick<PurchaseLineAmountResult, 'taxExclusiveAmount' | 'taxRatePercent'>,
): string | null {
  const unitAmount = taxedUnitAmount(
    quote.taxExclusiveAmount,
    new MoneyDecimal(quote.taxRatePercent),
  );
  return unitAmount === null ? null : roundedMoneyText(unitAmount.times(quantity));
}

/** Shared procurement price normalization and final total; never uses binary floating-point money. */
export function calculatePurchaseLineAmount(
  input: PurchaseLineAmountInput,
): PurchaseLineAmountResult {
  const quantity = quantityText(input.plannedQuantity);
  const taxExclusiveAmount = decimalText(input.taxExclusiveAmount, '无税单价');
  const rateText =
    decimalText(input.taxRatePercent, '税率') ?? PURCHASE_ORDER_DEFAULT_TAX_RATE_PERCENT;
  if ((rateText.split('.')[1]?.length ?? 0) > PURCHASE_ORDER_TAX_RATE_MAX_DECIMAL_PLACES)
    throw new RangeError(`税率最多 ${PURCHASE_ORDER_TAX_RATE_MAX_DECIMAL_PLACES} 位小数`);
  const rate = new MoneyDecimal(rateText);
  if (rate.gt('100')) throw new RangeError('税率须在 0%～100% 之间');

  const unitAmount = taxedUnitAmount(taxExclusiveAmount, rate);
  return {
    taxExclusiveAmount,
    effectiveTaxInclusiveAmount: unitAmount?.toFixed() ?? null,
    taxRatePercent: rate.toFixed(),
    totalAmount: unitAmount === null ? null : roundedMoneyText(unitAmount.times(quantity)),
  };
}
