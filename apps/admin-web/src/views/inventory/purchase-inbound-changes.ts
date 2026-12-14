import { shallowRef, watch } from 'vue';

export const changedPurchaseOrders = shallowRef<readonly string[]>([]);
const changedReceipts = shallowRef(new Set<string>());

export function notifyPurchaseInboundChange(
  lines: readonly {
    source: { receiptId: string } | null;
    purchaseSource?: { purchaseOrderId: string } | null;
  }[],
): void {
  const orders = new Set(
    lines.flatMap(({ purchaseSource }) => (purchaseSource ? [purchaseSource.purchaseOrderId] : [])),
  );
  if (orders.size) changedPurchaseOrders.value = [...orders];
  changedReceipts.value = new Set(
    lines.flatMap(({ source }) => (source ? [source.receiptId] : [])),
  );
}

export function onPurchaseInboundChange(receiptId: () => string, invalidate: () => void): void {
  watch(
    changedReceipts,
    (ids) => {
      if (ids.has(receiptId())) invalidate();
    },
    { flush: 'sync' },
  );
}
