<template>
  <article class="receipt-group">
    <header class="receipt-heading">
      <el-button
        text
        :icon="expanded ? ArrowDown : ArrowRight"
        :aria-label="`${expanded ? '收起' : '展开'} ${receipt.receiptNo}`"
        :aria-expanded="expanded"
        @click="$emit('toggle')"
      />
      <div class="receipt-identity">
        <strong>{{ receipt.receiptNo }}</strong>
        <span>{{ receipt.purchaseNo }}</span>
        <span
          class="supplier-name"
          :title="receipt.supplierName"
          >{{ receipt.supplierName }}</span
        >
      </div>
      <time :datetime="receipt.receivedAt">{{ formatBeijingDateTime(receipt.receivedAt) }}</time>
      <strong v-if="receipt.matchedLine">
        本次到货 {{ receipt.matchedLine.receivedQuantity }} {{ receipt.matchedLine.unit }}
      </strong>
      <span v-else>{{ receipt.lineCount }} 条物料</span>
      <el-tag
        :type="receipt.isVoided ? 'info' : 'success'"
        size="small"
      >
        {{ receipt.isVoided ? '已作废' : '有效' }}
      </el-tag>
      <el-button
        link
        type="primary"
        @click="$emit('detail', receipt.matchedLine?.receiptLineId)"
        >{{ receipt.matchedLine ? '查看本行' : '单据详情' }}</el-button
      >
    </header>
    <div
      v-if="expanded"
      v-loading="loading"
      class="receipt-lines"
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
        show-details
        @detail="$emit('detail', $event)"
      />
    </div>
  </article>
</template>

<script setup lang="ts">
import { ArrowDown, ArrowRight } from '@element-plus/icons-vue';
import { formatBeijingDateTime } from '@mes/utils';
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
}>();
defineEmits<{ toggle: []; detail: [lineId?: string] }>();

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
.receipt-group {
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 6px;
  margin: 8px 16px;
}

.receipt-heading {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 14px;
  padding: 10px 12px;
}

.receipt-identity {
  display: flex;
  align-items: baseline;
  flex: 1 1 300px;
  min-width: 0;
  gap: 12px;
  white-space: nowrap;
}

.supplier-name {
  overflow: hidden;
  text-overflow: ellipsis;
}

.receipt-identity span,
time {
  color: var(--el-text-color-secondary);
  font-size: 13px;
}

.receipt-lines {
  min-height: 44px;
  padding: 0 12px 12px;
}
</style>
