import { shallowRef, watch } from 'vue';

export const changedPurchaseOrders = shallowRef<readonly string[]>([]);
export function notifyPurchaseSourceChange(ids: readonly (string | undefined)[]): void {
  changedPurchaseOrders.value = [...new Set(ids.filter((id): id is string => Boolean(id)))];
}

const changedReceipts = shallowRef(new Set<string>());

export function notifyPurchaseInboundChange(
  lines: readonly { source: { receiptId: string } | null }[],
): void {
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
