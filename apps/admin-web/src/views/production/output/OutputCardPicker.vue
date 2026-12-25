<template>
  <div class="card-picker">
    <InlineHint>
      只列出工序齐全、待产出的追踪卡。烤盘已解绑时，请扫追踪卡号或勾选追踪卡。请核对卡号和每盘剩余数量，确认所选各盘整盘合格后再登记。仓管员另行办理入库，入库后不能撤销产出。
    </InlineHint>
    <div class="scan-row">
      <span>扫码选盘</span>
      <el-input
        ref="scanInput"
        v-model="scanText"
        aria-label="追踪卡号或烤盘号"
        placeholder="扫追踪卡号，也可输入卡号后按回车"
        clearable
        :disabled="!result || locked || loading"
        :readonly="scanning"
        @keydown.enter.prevent.stop="scan(scanText)"
      />
      <el-button
        type="primary"
        plain
        :loading="scanning"
        :disabled="!scanText.trim() || busy || locked"
        @click="scan(scanText)"
        >加入所选</el-button
      >
      <el-button
        :loading="loading"
        :disabled="scanning || submitting || unconfirmed"
        @click="$emit('reload')"
      >
        刷新待产出卡
      </el-button>
    </div>
    <el-alert
      v-if="error"
      :title="error"
      type="warning"
      show-icon
      :closable="false"
    />
    <div>
      <el-table
        v-loading="loading"
        :data="rows"
        row-key="cardId"
        border
        :max-height="260"
        :empty-text="
          result
            ? '暂无可登记的追踪卡，请核对各盘的随卡工序和产出记录。'
            : loading
              ? '正在加载'
              : '待产出卡未加载'
        "
      >
        <el-table-column
          width="48"
          align="center"
        >
          <template #header>
            <el-checkbox
              aria-label="全选本页追踪卡"
              :model-value="!!rows.length && pageSelected === rows.length"
              :indeterminate="pageSelected > 0 && pageSelected < rows.length"
              :disabled="!rows.length || busy || locked"
              @change="select(rows, !!$event)"
            />
          </template>
          <template #default="{ row }">
            <el-checkbox
              :aria-label="'选择 ' + row.cardNo"
              :model-value="selected.has(row.cardId)"
              :disabled="busy || locked"
              @change="select([row], !!$event)"
            />
          </template>
        </el-table-column>
        <el-table-column
          prop="cardNo"
          label="追踪卡号"
          min-width="165"
        />
        <el-table-column
          label="烤盘号"
          min-width="110"
        >
          <template #default="{ row }">{{ row.trayNo || '未绑定' }}</template>
        </el-table-column>
        <el-table-column
          label="本盘产出量"
          align="right"
          min-width="120"
        >
          <template #default="{ row }">{{ formatQuantity(row.quantity, result?.unit) }}</template>
        </el-table-column>
      </el-table>
      <PaginationFooter
        v-if="result"
        compact
        layout="prev, pager, next"
        total-suffix="盘"
        :total="result.total"
        :current-page="page"
        :page-size="pageSize"
        :disabled="busy || locked"
        @update:page-size="load(1, undefined, $event)"
        @page-change="load($event)"
      />
    </div>
    <div
      v-if="chosen.length"
      class="chosen-cards"
    >
      <el-tag
        v-for="card in chosen"
        :key="card.cardId"
        :closable="!busy && !locked"
        @close="select([card], false)"
      >
        {{ card.cardNo }}{{ card.trayNo ? ' / ' + card.trayNo : '' }} ·
        {{ formatQuantity(card.quantity, result?.unit) }}
      </el-tag>
    </div>
  </div>
</template>

<script setup lang="ts">
import { isScanTooLong } from '../tracking/tracking-scan';
import type { InputInstance } from 'element-plus';
import { computed, nextTick, useTemplateRef, watch } from 'vue';
import InlineHint from '../../../components/InlineHint.vue';
import PaginationFooter from '../../../components/PaginationFooter.vue';
import { useActivePageSerialScan } from '../../../devices/serial-scanner/use-active-page-serial-scan';
import { formatQuantity } from '../work-orders/work-order-presentation';
import type { WorkOrderPageScope } from '../work-orders/work-order-requests';
import type { useOutputCandidates } from './use-output-candidates';

const props = defineProps<{
  candidates: ReturnType<typeof useOutputCandidates>;
  visible: boolean;
  taskId: string;
  scope: WorkOrderPageScope;
  locked: boolean;
  submitting: boolean;
  unconfirmed: boolean;
}>();
defineEmits<{ reload: [] }>();
defineExpose({ focusScan });
const scanInput = useTemplateRef<InputInstance>('scanInput');
const {
  result,
  selected,
  chosen,
  page,
  pageSize,
  scanText,
  loading,
  scanning,
  busy,
  error,
  select,
  load,
} = props.candidates;
const rows = computed(() => result.value?.items ?? []);
const pageSelected = computed(
  () => rows.value.filter((card) => selected.value.has(card.cardId)).length,
);

watch(result, () => {
  if (page.value === 1) void nextTick(focusScan);
});

function focusScan(): void {
  if (props.visible) scanInput.value?.focus();
}

async function scan(code: string): Promise<void> {
  if (!code.trim() || props.locked || busy.value || !result.value) return;
  if (isScanTooLong(code)) return;
  scanText.value = '';
  await load(1, code.trim());
  await nextTick();
  focusScan();
}

useActivePageSerialScan(
  () => props.visible && props.scope.isCurrent() && !props.locked && !busy.value && !scanText.value,
  [() => props.taskId],
  scan,
  () => document.activeElement === scanInput.value?.input,
);
</script>

<style scoped>
.card-picker {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 12px;
}
.scan-row,
.chosen-cards {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
}
.scan-row .el-input {
  flex: 1 1 320px;
}
.scan-row .el-button {
  margin: 0;
}
.chosen-cards {
  max-height: 100px;
  overflow-y: auto;
}
.chosen-cards .el-tag {
  height: auto;
  min-height: 24px;
  max-width: 100%;
  white-space: normal;
  overflow-wrap: anywhere;
}
</style>
