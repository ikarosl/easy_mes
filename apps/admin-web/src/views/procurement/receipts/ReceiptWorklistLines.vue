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
      show-line-id
      show-details
      :highlighted-line-id="locatedLineId"
      @detail="$emit('detail', $event)"
    >
      <template #material="{ line }">
        <el-button
          class="line-focus-button"
          link
          type="primary"
          :aria-label="`定位 ${line.materialCode} · ${line.materialName} · ID ${line.id}`"
          :aria-pressed="line.id === locatedLineId"
          :title="line.id === locatedLineId ? '取消此行定位' : '定位此行'"
          @click="line.id === locatedLineId ? $emit('clear-location') : $emit('locate', line.id)"
        >
          {{ line.materialName }}
        </el-button>
      </template>
      <template
        v-if="canViewInbound"
        #inbound="{ line }"
      >
        <ReceiptInboundOrders
          :line="line"
          :receipt-no="detail.receiptNo"
        />
      </template>
      <template
        v-if="canCreateInbound && !detail.isVoided"
        #actions="{ line }"
      >
        <ReceiptInboundActions
          compact
          :receipt-line-id="line.id"
          :voided="detail.isVoided"
        />
      </template>
    </ReceiptLinesTable>
  </div>
</template>

<script setup lang="ts">
import { purchaseInboundPermissions, readablePurchaseSourceOrders } from '@mes/contracts/inventory';
import { computed, nextTick, onActivated, ref, shallowRef, watch } from 'vue';
import type { ReceiptDetailDto, ReceiptListItemDto } from '../../../api/generated/api.schemas';
import { getPurchaseReceipt } from '../../../api/generated/procurement-receipts';
import { useLatestReadRequest } from '../../../composables/requests/use-latest-read-request';
import { useAuthStore } from '../../../stores/auth';
import { onPurchaseInboundChange } from '../../inventory/purchase-inbound-changes';
import ReceiptInboundActions from './ReceiptInboundActions.vue';
import ReceiptInboundOrders from './ReceiptInboundOrders.vue';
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
defineEmits<{ detail: [lineId: string]; locate: [lineId: string]; 'clear-location': [] }>();

const auth = useAuthStore();
const canViewInbound = computed(() => readablePurchaseSourceOrders(auth.hasPermission).length > 0);
const canCreateInbound = computed(() => auth.hasPermission(purchaseInboundPermissions.create));
const loading = ref(false);
const error = ref('');
const detail = shallowRef<ReceiptDetailDto>();
const locatedLineId = computed(
  () =>
    props.highlightedLineId ||
    detail.value?.lines.find((line) => line.purchaseOrderLineId === props.highlightedPurchaseLineId)
      ?.id ||
    '',
);
let loadedRevision = -1;
onPurchaseInboundChange(
  () => props.receipt.id,
  () => {
    loadedRevision = -1;
  },
);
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
onActivated(() => nextTick(checkExpansion));
</script>

<style scoped>
.worklist-lines {
  min-height: 44px;
}
.line-focus-button {
  max-inline-size: 100%;
  height: auto;
  text-align: start;
  white-space: normal;
  overflow-wrap: anywhere;
}
</style>
