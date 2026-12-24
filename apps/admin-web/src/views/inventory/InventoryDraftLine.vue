<template>
  <tr>
    <th scope="row">
      <el-button
        v-if="direction === 'inbound'"
        link
        :icon="expanded ? ArrowDown : ArrowRight"
        :aria-expanded="expanded"
        :aria-label="`第 ${position} 行补充信息`"
        title="实际入库时间、有效期至、库位、参数和批次备注"
        @click="expanded = !expanded"
      />
      {{ position }}
    </th>
    <td>
      <el-form-item
        v-if="line.mode === 'new'"
        :error="showErrors && !line.item ? `${itemLabel}不能为空。` : undefined"
      >
        <RemoteSearchSelect
          :model-value="line.item?.id ?? null"
          :options="itemOptions"
          :loading="items.loading.value"
          :error="items.failed.value"
          :has-more="items.hasMore.value"
          :missing-selection-label="line.item ? itemName(line.item) : undefined"
          :placeholder="`搜索${itemLabel}编码或名称`"
          :aria-label="`第 ${position} 行${itemLabel}`"
          paginated
          @open="items.open"
          @search="items.search"
          @refresh="items.refresh"
          @load-more="items.loadMore"
          @update:model-value="selectItem"
        />
      </el-form-item>
      <template v-else-if="shipmentTask">
        <div>{{ shipmentTask.productName }}</div>
        <div class="secondary-line">{{ shipmentTask.productCode }}</div>
      </template>
      <template v-else-if="line.item">
        <div>{{ line.item.name }}</div>
        <div class="secondary-line">{{ line.item.code }}</div>
      </template>
      <span
        v-else
        class="secondary-line"
        >选择库存批次后带入对象</span
      >
    </td>
    <td>
      <el-radio-group
        v-if="direction === 'inbound'"
        :model-value="line.mode"
        :aria-label="`第 ${position} 行入库批次方式`"
        class="batch-mode"
        @change="changeMode"
      >
        <el-radio-button
          v-for="mode in inventoryTargetModes"
          :key="mode"
          :value="mode"
          >{{ inventoryTargetModeLabels[mode] }}</el-radio-button
        >
      </el-radio-group>
      <el-form-item
        v-if="line.mode === 'existing'"
        :error="showErrors && !line.batch ? '请选择库存批次。' : undefined"
      >
        <el-radio-group
          v-if="!shipmentTask"
          v-model="batchSearchField"
          class="batch-search-fields"
          size="small"
          :aria-label="`第 ${position} 行批次搜索范围`"
          @change="batches.search('')"
        >
          <el-radio value="batchCode">库存批号</el-radio>
          <el-radio value="itemKeyword">{{ itemLabel }}</el-radio>
          <el-radio
            v-if="kind === 'material'"
            value="supplierName"
            >供应商</el-radio
          >
        </el-radio-group>
        <RemoteSearchSelect
          :key="batchSearchField"
          :model-value="line.batch?.id ?? null"
          :options="batchOptions"
          :loading="batches.loading.value"
          :error="batches.failed.value"
          :has-more="batches.hasMore.value"
          :missing-selection-label="line.batch?.code"
          :selected-label="shipmentTask ? line.batch?.code : undefined"
          :placeholder="batchSearchPlaceholder"
          :empty-text="shipmentTask ? '该产品暂无匹配的可用批次，请核对入库情况' : undefined"
          :aria-label="`第 ${position} 行库存批次`"
          paginated
          @open="batches.open"
          @search="batches.search"
          @refresh="batches.refresh"
          @load-more="batches.loadMore"
          @update:model-value="selectBatch"
        />
      </el-form-item>
      <template v-else>
        <el-select
          v-if="matchingGroups.length"
          :model-value="ownGroup && ownGroup.positions.length > 1 ? ownGroup.key : ''"
          :empty-values="[null, undefined]"
          :disabled="disabled || !line.item"
          :aria-label="`第 ${position} 行新批次分组`"
          @change="selectGroup"
        >
          <el-option
            value=""
            label="独立新建"
          />
          <el-option
            v-for="group in matchingGroups"
            :key="group.key"
            :value="group.key"
            :label="groupLabel(group)"
          />
        </el-select>
      </template>
      <div
        v-if="direction === 'inbound' && kind === 'material' && line.batch"
        class="secondary-line"
      >
        供应商 {{ line.batch.supplierName || '—' }}
      </div>
      <div
        v-if="line.batch?.availableQuantity !== undefined"
        class="secondary-line"
      >
        {{ shipmentTask ? '查询时可用' : '可用库存' }}
        {{ formatInventoryQuantity(line.batch.availableQuantity) }} {{ line.item?.unit }}
      </div>
    </td>
    <td>
      <el-form-item :error="showErrors ? lineQuantityError(line.quantity) || undefined : undefined">
        <el-input-number
          :model-value="line.quantity"
          :aria-label="`第 ${position} 行本次数量`"
          :min="1"
          :max="inventoryMaxQuantity"
          :step="1"
          :precision="0"
          controls-position="right"
          @update:model-value="update({ quantity: $event ?? undefined })"
        />
      </el-form-item>
    </td>
    <td>{{ shipmentTask?.unit ?? line.item?.unit ?? '—' }}</td>
    <td>
      <el-input
        :model-value="line.remark"
        type="textarea"
        :autosize="{ minRows: 1, maxRows: 3 }"
        v-bind="textLimit(inventoryMaxLength.lineRemark)"
        show-word-limit
        word-limit-position="outside"
        :aria-label="`第 ${position} 行备注`"
        @update:model-value="update({ remark: $event })"
      />
    </td>
    <td class="remove-cell">
      <el-button
        type="danger"
        link
        :disabled="disabled"
        :aria-label="`移除第 ${position} 行`"
        @click="$emit('remove')"
        >移除</el-button
      >
    </td>
  </tr>
  <tr
    v-if="expanded && direction === 'inbound'"
    class="details-row"
  >
    <td colspan="7">
      <BatchDetailsFields
        :inbound="line"
        :fields="line.batchFields"
        :read-only="line.mode === 'existing'"
      />
    </td>
  </tr>
</template>

<script setup lang="ts">
import {
  inventoryItemKindLabels,
  inventoryMaxLength,
  inventoryMaxQuantity,
  inventoryTargetModeLabels,
  inventoryTargetModes,
  type InventoryDirection,
  type InventoryItemKind,
} from '@mes/contracts/inventory';
import { computed, ref, watch } from 'vue';
import { ArrowDown, ArrowRight } from '@element-plus/icons-vue';
import BatchDetailsFields from './BatchDetailsFields.vue';
import type { InventoryBatchDto, InventoryItemOptionDto } from '../../api/generated/api.schemas';
import { listInventoryBatchOptions, listInventoryItemOptions } from '../../api/generated/inventory';
import RemoteSearchSelect from '../../components/RemoteSearchSelect.vue';
import { usePagedSearchOptions } from '../../composables/use-paged-search-options';
import { textLimit } from '../../text-limit';
import {
  batchFieldsFrom,
  lineQuantityError,
  newBatchKey,
  type BatchGroup,
  type InventoryDraftLine,
  type ShipmentDraftTask,
} from './inventory-draft';
import { formatInventoryQuantity } from './inventory-presentation';

const props = defineProps<{
  kind: InventoryItemKind;
  direction: InventoryDirection;
  position: number;
  groups: BatchGroup[];
  shipmentTask?: ShipmentDraftTask;
  shipmentBatchIds?: readonly (string | undefined)[];
  showErrors: boolean;
  disabled: boolean;
}>();
const line = defineModel<InventoryDraftLine>({ required: true });
const emit = defineEmits<{ remove: []; refreshStock: [batches: InventoryBatchDto[]] }>();
const expanded = ref(false);
const itemLabel = computed(() => inventoryItemKindLabels[props.kind]);
const items = usePagedSearchOptions({
  active: () => !props.disabled && line.value.mode === 'new',
  async fetchPage(query, signal) {
    const { data } = await listInventoryItemOptions(
      { ...query, kind: props.kind },
      { signal, skipErrorHandling: true },
    );
    return data;
  },
});
const batchSearchField = ref<'batchCode' | 'itemKeyword' | 'supplierName'>('batchCode');
const batchSearchPlaceholder = computed(() => {
  if (batchSearchField.value === 'itemKeyword') return `搜索${itemLabel.value}编码或名称`;
  if (batchSearchField.value === 'supplierName') return '搜索供应商名称';
  return '搜索库存批号';
});
const batches = usePagedSearchOptions({
  active: () => !props.disabled && line.value.mode === 'existing',
  async fetchPage({ keyword, ...page }, signal) {
    const { data } = await listInventoryBatchOptions(
      {
        ...page,
        [batchSearchField.value]: keyword,
        kind: props.kind,
        forOtherInbound: props.direction === 'inbound' || undefined,
        productId: props.shipmentTask?.productId,
        batchStatus: props.shipmentTask ? 'available' : undefined,
      },
      { signal, skipErrorHandling: true },
    );
    return data;
  },
});
const itemOptions = computed(() =>
  items.items.value.map((item) => ({ value: item.id, label: itemName(item) })),
);
watch(batches.items, (current, previous) => {
  if (!props.shipmentTask || !current.length) return;
  // 加载下一页时，已有候选的库存可能早于其他明细刷新到的余额。
  const retained = new Set(previous);
  emit(
    'refreshStock',
    current.filter((batch) => !retained.has(batch)),
  );
});

const batchOptions = computed(() =>
  batches.items.value.map((batch) => {
    const selectedIndex =
      props.shipmentBatchIds?.findIndex(
        (id, index) => id === batch.id && index + 1 !== props.position,
      ) ?? -1;
    const selected = selectedIndex >= 0 ? ` · 第 ${selectedIndex + 1} 行已选` : '';
    const supplier = batch.supplierName ? ' · ' + batch.supplierName : '';
    return {
      value: batch.id,
      label: `${batch.batchCode}${selected} · ${batch.code} · ${batch.name}${supplier} · 可用 ${formatInventoryQuantity(batch.availableQuantity)} ${batch.unit}`,
      disabled:
        selectedIndex >= 0 ||
        (Boolean(props.shipmentTask) && BigInt(batch.availableQuantity) <= 0n),
    };
  }),
);
const ownGroup = computed(() => props.groups.find((group) => group.key === line.value.newBatchKey));
const matchingGroups = computed(() =>
  props.groups.filter(
    (group) =>
      group.itemId === line.value.item?.id &&
      group.unit === line.value.item?.unit &&
      (group.key !== ownGroup.value?.key || group.positions.length > 1),
  ),
);

function groupLabel(group: BatchGroup): string {
  return `与本单第 ${group.positions.filter((position) => position !== props.position).join('、')} 行共用新批次`;
}

function itemName(item: InventoryItemOptionDto): string {
  return `${item.code} · ${item.name}`;
}

function update(patch: Partial<InventoryDraftLine>): void {
  if (!props.disabled) line.value = { ...line.value, ...patch };
}

function changeMode(mode: unknown): void {
  if ((mode === 'new' || mode === 'existing') && mode !== line.value.mode) {
    update({
      mode,
      item: null,
      batch: null,
      newBatchKey: newBatchKey(),
      batchFields: batchFieldsFrom(),
    });
  }
}

function selectItem(id: string | null): void {
  const item = items.items.value.find((candidate) => candidate.id === id) ?? null;
  if (id && !item) return;
  if (item?.id !== line.value.item?.id)
    update({
      item,
      newBatchKey: newBatchKey(),
      batchFields: batchFieldsFrom(line.value.batchFields),
    });
}

function selectBatch(id: string | null): void {
  const batch = batches.items.value.find((candidate) => candidate.id === id);
  if (!batch) {
    if (!id) update({ item: null, batch: null, batchFields: batchFieldsFrom() });
    return;
  }
  if (batchOptions.value.find((option) => option.value === id)?.disabled) return;
  const itemId = props.kind === 'material' ? batch.materialId : batch.productId;
  if (itemId)
    update({
      batchFields: batchFieldsFrom(batch),
      item: { id: itemId, code: batch.code, name: batch.name, unit: batch.unit },
      batch: {
        id: batch.id,
        code: batch.batchCode,
        supplierName: batch.supplierName,
        availableQuantity: batch.availableQuantity,
      },
    });
}

function selectGroup(value: unknown): void {
  if (value === '') {
    if (ownGroup.value && ownGroup.value.positions.length > 1)
      update({ newBatchKey: newBatchKey(), batchFields: batchFieldsFrom(line.value.batchFields) });
  } else {
    const group = matchingGroups.value.find((candidate) => candidate.key === value);
    if (group) update({ newBatchKey: group.key, batchFields: group.batchFields });
  }
}
</script>

<style scoped>
.el-textarea {
  margin-bottom: 14px;
}
th,
td {
  padding: 7px;
  border-bottom: 1px solid var(--el-border-color-lighter);
  vertical-align: middle;
  text-align: left;
}
th {
  text-align: center;
  font-weight: 400;
}
.batch-mode {
  margin: 0 0 3px;
}
.batch-search-fields {
  column-gap: 8px;
}
.batch-search-fields .el-radio {
  margin-right: 0;
}
.secondary-line {
  margin-top: 4px;
  color: var(--el-text-color-secondary);
  font-size: var(--el-font-size-small);
  overflow-wrap: anywhere;
}
.remove-cell {
  position: sticky;
  right: 0;
  background: var(--el-bg-color);
  text-align: center;
}
.el-form-item {
  margin-bottom: 0;
}
.el-form-item :deep(.el-form-item__error) {
  position: static;
}
.el-input-number {
  max-width: 100%;
}
.details-row {
  background: var(--el-fill-color-lighter);
}
th {
  white-space: nowrap;
}
</style>
