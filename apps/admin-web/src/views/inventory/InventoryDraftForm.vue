<template>
  <el-form
    label-position="top"
    :size="direction === 'inbound' ? 'small' : 'default'"
    :disabled="disabled"
    class="inventory-draft-form"
    @submit.prevent
  >
    <div class="draft-fields">
      <el-form-item
        label="办理原因"
        required
        :error="showErrors && !draft.reason.trim() ? '请填写办理原因。' : undefined"
      >
        <el-input
          v-model="draft.reason"
          type="textarea"
          :rows="2"
          :maxlength="inventoryTextLimit"
          show-word-limit
          placeholder="填写实际出入库的原因"
        />
      </el-form-item>
      <el-form-item
        v-if="direction === 'outbound'"
        label="单据备注"
      >
        <el-input
          v-model="draft.remark"
          type="textarea"
          :rows="2"
          :maxlength="inventoryTextLimit"
          placeholder="选填"
        />
      </el-form-item>
    </div>
    <div class="draft-actions">
      <el-button
        :icon="Plus"
        :disabled="disabled || draft.lines.length >= inventoryMaxLines"
        @click="draft.lines.push(newInventoryLine(direction))"
        >添加明细</el-button
      >
      <span>有效明细 {{ draft.lines.length }} / {{ inventoryMaxLines }}</span>
    </div>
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
            :show-errors="showErrors"
            :disabled="disabled"
            @update:model-value="draft.lines[index] = $event"
            @remove="draft.lines.splice(index, 1)"
          />
        </tbody>
      </table>
    </div>
  </el-form>
</template>

<script setup lang="ts">
import { Plus } from '@element-plus/icons-vue';
import {
  inventoryItemKindLabels,
  inventoryMaxLines,
  type InventoryDirection,
  type InventoryItemKind,
} from '@mes/contracts/inventory';
import { computed } from 'vue';
import InlineHint from '../../components/InlineHint.vue';
import InventoryDraftLine from './InventoryDraftLine.vue';
import {
  buildBatchGroups,
  inventoryTextLimit,
  newInventoryLine,
  type InventoryDraft,
} from './inventory-draft';

defineProps<{
  kind: InventoryItemKind;
  direction: InventoryDirection;
  disabled: boolean;
  showErrors: boolean;
}>();
const draft = defineModel<InventoryDraft>({ required: true });
const groups = computed(() => buildBatchGroups(draft.value.lines));
</script>

<style scoped>
.draft-fields {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(240px, 100%), 1fr));
  gap: 12px;
}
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
