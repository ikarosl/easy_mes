<template>
  <el-form
    label-position="top"
    :size="direction === 'inbound' ? 'small' : 'default'"
    :disabled="disabled"
    class="inventory-draft-form"
    @submit.prevent
  >
    <ShipmentOutboundFields
      v-if="draft.shipment"
      v-model="draft"
      :active="active && !disabled"
      :show-errors="showErrors"
      :total="total"
    />
    <el-form-item
      v-else
      label="办理原因"
      required
      :error="showErrors && !draft.reason.trim() ? '请填写办理原因。' : undefined"
    >
      <el-input
        v-model="draft.reason"
        type="textarea"
        :rows="2"
        v-bind="textLimit(inventoryMaxLength.reason)"
        show-word-limit
        placeholder="填写实际出入库的原因"
      />
    </el-form-item>
    <template v-if="!draft.shipment || draft.shipment.task">
      <div class="draft-actions">
        <el-button
          :icon="Plus"
          :disabled="disabled || draft.lines.length >= inventoryMaxLines"
          @click="draft.lines.push(newInventoryLine(direction))"
          >添加明细</el-button
        >
        <span>有效明细 {{ draft.lines.length }} / {{ inventoryMaxLines }}</span>
        <span
          v-if="draft.shipment?.task"
          class="shipment-total"
          >出库量 {{ formatInventoryQuantity(total) }} {{ draft.shipment.task.unit }}</span
        >
      </div>
      <InlineHint
        v-if="draft.shipment && total > inventoryMaxQuantity"
        tone="danger"
      >
        出库量合计不能超过 {{ formatInventoryQuantity(inventoryMaxQuantity) }}。
      </InlineHint>
      <InlineHint
        v-if="draft.shipment?.original?.shipmentId && total !== draft.shipment.original.quantity"
        tone="danger"
      >
        已关联发货单，出库量合计须为 {{ formatInventoryQuantity(draft.shipment.original.quantity) }}
        {{ draft.shipment.original.unit }}。
      </InlineHint>
      <InlineHint
        v-if="batchIssue"
        tone="danger"
      >
        {{ batchIssue.message }}
        {{
          batchIssue.kind === 'duplicate'
            ? '请核对数量和备注，只保留一行或更换批次。'
            : '请减少该批次的出库量或更换批次。'
        }}
      </InlineHint>
      <InlineHint
        v-if="showErrors && !draft.lines.length"
        tone="danger"
        >请添加至少一条明细。</InlineHint
      >
      <div class="draft-table-wrapper">
        <table
          class="draft-table"
          aria-label="出入库明细"
        >
          <colgroup>
            <col
              class="position-col"
              :class="{ expandable: direction === 'inbound' }"
            />
            <col class="item-col" />
            <col class="batch-col" />
            <col class="quantity-col" />
            <col class="unit-col" />
            <col class="remark-col" />
            <col class="action-col" />
          </colgroup>
          <thead>
            <tr>
              <th scope="col">序号</th>
              <th scope="col">{{ inventoryItemKindLabels[kind] }}</th>
              <th scope="col">库存批次</th>
              <th scope="col">本次数量</th>
              <th scope="col">单位</th>
              <th scope="col">备注</th>
              <th
                scope="col"
                class="remove-heading"
              >
                操作
              </th>
            </tr>
          </thead>
          <tbody>
            <InventoryDraftLine
              v-for="(line, index) in draft.lines"
              :key="line.key"
              :model-value="line"
              :position="index + 1"
              :kind="kind"
              :direction="direction"
              :groups="groups"
              :shipment-task="draft.shipment?.task"
              :shipment-batch-ids="shipmentBatchIds"
              :show-errors="showErrors"
              :disabled="disabled"
              @update:model-value="draft.lines[index] = $event"
              @refresh-stock="refreshStock"
              @remove="draft.lines.splice(index, 1)"
            />
          </tbody>
        </table>
      </div>
    </template>
  </el-form>
</template>

<script setup lang="ts">
import { Plus } from '@element-plus/icons-vue';
import {
  inventoryItemKindLabels,
  inventoryMaxLength,
  inventoryMaxLines,
  inventoryMaxQuantity,
  type InventoryDirection,
  type InventoryItemKind,
} from '@mes/contracts/inventory';
import { computed } from 'vue';
import type { InventoryBatchDto } from '../../api/generated/api.schemas';
import InlineHint from '../../components/InlineHint.vue';
import { textLimit } from '../../text-limit';
import InventoryDraftLine from './InventoryDraftLine.vue';
import ShipmentOutboundFields from './ShipmentOutboundFields.vue';
import { formatInventoryQuantity } from './inventory-presentation';
import {
  buildBatchGroups,
  newInventoryLine,
  shipmentOutboundTotal,
  shipmentBatchIssue,
  type InventoryDraft,
} from './inventory-draft';

defineProps<{
  kind: InventoryItemKind;
  direction: InventoryDirection;
  disabled: boolean;
  active: boolean;
  showErrors: boolean;
}>();
const draft = defineModel<InventoryDraft>({ required: true });
const groups = computed(() => buildBatchGroups(draft.value.lines));
const total = computed(() => shipmentOutboundTotal(draft.value.lines));
const shipmentBatchIds = computed(() =>
  draft.value.shipment ? draft.value.lines.map((line) => line.batch?.id) : undefined,
);
const batchIssue = computed(() => draft.value.shipment && shipmentBatchIssue(draft.value.lines));

function refreshStock(batches: InventoryBatchDto[]): void {
  const balances = new Map(batches.map((batch) => [batch.id, batch.availableQuantity]));
  for (const { batch } of draft.value.lines) {
    if (!batch) continue;
    const available = balances.get(batch.id);
    if (available !== undefined) batch.availableQuantity = available;
  }
}
</script>

<style scoped>
.draft-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
  margin-bottom: 8px;
}
.draft-actions > span {
  color: var(--el-text-color-secondary);
}
.draft-actions > .shipment-total {
  color: var(--el-color-primary);
  margin-left: auto;
}
.draft-table-wrapper {
  overflow: auto;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 6px;
}
.draft-table {
  width: 100%;
  min-width: 800px;
  border-collapse: separate;
  border-spacing: 0;
  table-layout: fixed;
}
.draft-table thead th {
  background: var(--el-fill-color-light);
  padding: 8px;
  text-align: left;
  font-weight: 600;
}
.draft-table thead th:first-child,
.draft-table thead th:last-child {
  text-align: center;
}
.draft-table thead .remove-heading {
  position: sticky;
  right: 0;
  z-index: 1;
}
.position-col {
  width: 52px;
}
.position-col.expandable {
  width: 64px;
}
.inventory-draft-form.el-form--small .draft-table {
  font-size: 13px;
}
.item-col {
  width: 23%;
}
.batch-col {
  width: 27%;
}
.quantity-col {
  width: 120px;
}
.unit-col {
  width: 65px;
}
.action-col {
  width: 70px;
}
</style>
