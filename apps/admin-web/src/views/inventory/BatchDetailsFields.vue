<template>
  <div
    class="batch-fields"
    :class="{ 'inbound-fields': inbound }"
  >
    <label v-if="inbound">
      实际入库时间
      <el-date-picker
        v-model="inbound.receivedAt"
        size="small"
        type="datetime"
        value-format="YYYY-MM-DD HH:mm:ss"
        :clearable="false"
        aria-label="实际入库时间"
        :disabled-date="outsideDatabaseRange"
      />
    </label>
    <div class="expiry">
      <div class="expiry-label">
        <span>有效期至</span>
        <el-button
          v-if="inbound && !readOnly"
          link
          type="primary"
          size="small"
          :aria-expanded="calculating"
          @click="calculating = !calculating"
          >{{ calculating ? '收起' : '推算' }}</el-button
        >
      </div>
      <el-date-picker
        v-model="fields.expiresOn"
        size="small"
        type="date"
        aria-label="有效期至"
        :disabled="readOnly"
        :placeholder="readOnly ? '—' : '选填'"
        value-format="YYYY-MM-DD"
        :disabled-date="outsideDatabaseRange"
      />
    </div>
    <label
      >库位
      <RemoteSearchSelect
        v-model="fields.storageLocation"
        size="small"
        aria-label="库位"
        :options="locations.items.value"
        :loading="locations.loading.value"
        :error="locations.failed.value"
        :has-more="locations.hasMore.value"
        :missing-selection-label="fields.storageLocation ?? undefined"
        :disabled="readOnly"
        :placeholder="readOnly ? '—' : '选填，可搜索'"
        empty-text="暂无匹配的库位"
        paginated
        @open="locations.open"
        @search="locations.search"
        @refresh="locations.refresh"
        @load-more="locations.loadMore"
      />
    </label>
    <label
      >参数/信息
      <el-input
        v-model="fields.batchParameter"
        size="small"
        aria-label="参数/信息"
        clearable
        v-bind="textLimit(inventoryMaxLength.batchParameter)"
        :disabled="readOnly"
        :placeholder="readOnly ? '—' : `选填，最多 ${inventoryMaxLength.batchParameter} 字`"
      />
    </label>
    <label
      >批次备注
      <el-input
        v-model="fields.batchRemark"
        type="textarea"
        size="small"
        aria-label="批次备注"
        v-bind="textLimit(inventoryMaxLength.batchRemark)"
        show-word-limit
        word-limit-position="outside"
        :autosize="{ minRows: 1, maxRows: 3 }"
        resize="none"
        :disabled="readOnly"
        :placeholder="readOnly ? '—' : '选填'"
      />
    </label>
    <div
      v-if="calculating && inbound && !readOnly"
      class="expiry-calculator"
    >
      <span>从 {{ inbound.receivedAt.slice(0, 10) }} 起算</span>
      <el-input-number
        v-model="duration"
        :min="1"
        :precision="0"
        size="small"
        controls-position="right"
        aria-label="有效期时长"
      />
      <el-radio-group
        v-model="unit"
        size="small"
        aria-label="有效期单位"
      >
        <el-radio-button
          v-for="value in units"
          :key="value"
          :value="value"
          >{{ value }}</el-radio-button
        >
      </el-radio-group>
      <el-button
        size="small"
        type="primary"
        :disabled="!calculatedDate"
        @click="applyDate"
      >
        {{ calculatedDate ? '填入 ' + calculatedDate : '请核对有效期' }}
      </el-button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { inventoryMaxLength, storageLocationNameMaxLength } from '@mes/contracts/inventory';
import { computed, ref } from 'vue';
import { listStorageLocationOptions } from '../../api/generated/storage-locations';
import RemoteSearchSelect from '../../components/RemoteSearchSelect.vue';
import { usePagedSearchOptions } from '../../composables/use-paged-search-options';
import { textLimit } from '../../text-limit';
import type { BatchFields, InboundFields } from './inventory-draft';

const props = defineProps<{ fields: BatchFields; inbound?: InboundFields; readOnly?: boolean }>();
const locations = usePagedSearchOptions({
  keywordLimit: storageLocationNameMaxLength,
  active: () => !props.readOnly,
  async fetchPage(query, signal) {
    const { data } = await listStorageLocationOptions(query, { signal, skipErrorHandling: true });
    return {
      total: data.total,
      items: data.items.map((name) => ({ id: name, value: name, label: name })),
    };
  },
});

const calculating = ref(false);
const units = ['天', '个月', '年'] as const;
const unit = ref<(typeof units)[number]>('个月');
const duration = ref<number>();
const outsideDatabaseRange = (date: Date) => date.getFullYear() < 1000 || date.getFullYear() > 9999;
const calculatedDate = computed(() => {
  const start = props.inbound?.receivedAt;
  if (!start || !duration.value) return;
  const date = new Date(start.slice(0, 10) + 'T00:00:00Z');
  if (unit.value === '天') {
    date.setUTCDate(date.getUTCDate() + duration.value);
  } else {
    // 月末起算时，目标月没有同一天就取该月最后一天。
    const day = date.getUTCDate();
    const months = unit.value === '年' ? duration.value * 12 : duration.value;
    date.setUTCMonth(date.getUTCMonth() + months + 1, 0);
    date.setUTCDate(Math.min(day, date.getUTCDate()));
  }
  if (!Number.isFinite(date.getTime()) || date.getUTCFullYear() > 9999) return;
  return date.toISOString().slice(0, 10);
});
function applyDate() {
  if (calculatedDate.value) props.fields.expiresOn = calculatedDate.value;
  calculating.value = false;
}
</script>

<style scoped>
.el-textarea:not(.is-disabled) {
  margin-bottom: 14px;
}
.batch-fields {
  display: grid;
  grid-template-columns: 150px minmax(0, 0.85fr) minmax(0, 1fr) minmax(0, 1.35fr);
  align-items: start;
  gap: 10px;
  font-size: var(--el-font-size-extra-small);
  color: var(--el-text-color-regular);
  line-height: 20px;
}
.inbound-fields {
  grid-template-columns: 196px 150px minmax(0, 0.8fr) minmax(0, 1fr) minmax(0, 1.35fr);
  padding: 2px 28px 5px;
}
.batch-fields label,
.expiry {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 3px;
  min-width: 0;
}
.batch-fields :deep(.el-date-editor.el-input) {
  width: 100%;
}
.batch-fields :deep(.el-input__suffix) {
  min-width: 20px;
  justify-content: flex-end;
}
.batch-fields :deep(.el-textarea__inner) {
  padding: 3px 7px;
}
.expiry-label {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.expiry-calculator {
  grid-column: 1 / -1;
  display: flex;
  justify-content: center;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}
@media (max-width: 740px) {
  .batch-fields:not(.inbound-fields) {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
@media (max-width: 480px) {
  .batch-fields:not(.inbound-fields) {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
