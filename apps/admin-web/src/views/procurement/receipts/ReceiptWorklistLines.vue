<template>
  <div
    v-if="expanded"
    v-loading="loading"
    class="worklist-lines"
  >
    <el-alert
      v-if="error"
      :title="error"
      type="error"
      :closable="false"
      show-icon
    >
      <el-button
        link
        type="primary"
        @click="load"
        >重试读取明细</el-button
      >
    </el-alert>
    <ReceiptLinesTable
      v-if="detail"
      :lines="detail.lines"
      hide-line-number
      show-details
      :highlighted-line-id="
        highlightedLineId ||
        detail.lines.find((line) => line.purchaseOrderLineId === highlightedPurchaseLineId)?.id
      "
      @detail="$emit('detail', $event)"
    />
  </div>
</template>

<script setup lang="ts">
import { onActivated, ref, shallowRef, watch } from 'vue';
import type { ReceiptDetailDto, ReceiptListItemDto } from '../../../api/generated/api.schemas';
import { getPurchaseReceipt } from '../../../api/generated/procurement-receipts';
import { useLatestReadRequest } from '../../../composables/requests/use-latest-read-request';
import ReceiptLinesTable from './ReceiptLinesTable.vue';
import type { ReceiptPageScope } from './receipt-page-scope';

const props = defineProps<{
  receipt: ReceiptListItemDto;
  expanded: boolean;
  revision: number;
  scope: ReceiptPageScope;
  highlightedLineId?: string;
  highlightedPurchaseLineId?: string;
}>();
defineEmits<{ detail: [lineId: string] }>();

const loading = ref(false);
const error = ref('');
const detail = shallowRef<ReceiptDetailDto>();
let loadedRevision = -1;
const request = useLatestReadRequest(() => (loading.value = false));

async function load(): Promise<void> {
  if (!props.expanded || !request.isActive() || !props.scope.isCurrent()) return;
  const revision = props.revision;
  const current = request.begin(() => props.expanded && props.scope.isCurrent());
  loading.value = true;
  error.value = '';
  try {
    const { data } = await getPurchaseReceipt(props.receipt.id, {
      signal: current.signal,
      skipErrorHandling: true,
    });
    if (!current.isCurrent()) return;
    detail.value = data;
    loadedRevision = revision;
  } catch (cause) {
    if (current.isCurrent()) error.value = props.scope.readError(cause, '到货明细读取失败。');
  } finally {
    if (current.isCurrent()) loading.value = false;
  }
}

function checkExpansion(): void {
  if (!props.expanded) request.invalidate();
  else if (!loading.value && loadedRevision !== props.revision) void load();
}
watch(() => props.expanded, checkExpansion, { immediate: true });
watch(
  () => props.revision,
  () => {
    if (props.expanded) void load();
  },
);
onActivated(checkExpansion);
</script>

<style scoped>
.worklist-lines {
  min-height: 44px;
}
</style>
