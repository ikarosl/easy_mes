<template>
  <RouteDialog
    :model-value="visible"
    :title="title"
    width="min(706px, calc(100% - 32px))"
    :before-close="requestClose"
    :show-close="!submitting"
  >
    <div class="shipment-content">
      <el-descriptions
        :column="2"
        border
      >
        <el-descriptions-item
          label="任务号"
          :span="record ? 1 : 2"
          >{{ task.taskNo }}</el-descriptions-item
        >
        <el-descriptions-item
          v-if="record"
          label="发货单号"
          >{{ record.shipmentNo }}</el-descriptions-item
        >
        <el-descriptions-item
          label="产品"
          :span="2"
        >
          {{ record ? record.productCode + ' / ' + record.productName : taskProductLabel(task) }}
        </el-descriptions-item>
        <template v-if="record && (mode === 'detail' || mode === 'link')">
          <el-descriptions-item label="发货数量">{{
            formatQuantity(record.quantity, record.unit)
          }}</el-descriptions-item>
          <el-descriptions-item label="实际发货时间">{{
            formatOrderTime(record.shippedAt)
          }}</el-descriptions-item>
          <el-descriptions-item label="快递公司">{{ record.carrier || '—' }}</el-descriptions-item>
          <el-descriptions-item label="快递单号">{{
            record.trackingNo || '—'
          }}</el-descriptions-item>
          <el-descriptions-item
            label="备注"
            :span="2"
            ><span class="remark">{{ record.remark || '—' }}</span></el-descriptions-item
          >
        </template>
        <template v-if="record && mode === 'detail'">
          <el-descriptions-item label="登记人">{{
            record.createdByName || record.createdBy
          }}</el-descriptions-item>
          <el-descriptions-item label="登记时间">{{
            formatOrderTime(record.createdAt)
          }}</el-descriptions-item>
          <el-descriptions-item label="关联状态">{{
            record.outboundId ? '已关联' : '待关联'
          }}</el-descriptions-item>
          <el-descriptions-item label="出库单号">
            {{ record.outboundNo || '—' }}
            <span v-if="record.outboundStatus"
              >（{{ orderStatusMeta(record.outboundStatus).label }}）</span
            >
          </el-descriptions-item>
          <template v-if="record.outboundId">
            <el-descriptions-item label="关联人">{{
              record.linkedByName || record.linkedBy || '—'
            }}</el-descriptions-item>
            <el-descriptions-item label="关联时间">{{
              formatOrderTime(record.linkedAt)
            }}</el-descriptions-item>
          </template>
        </template>
      </el-descriptions>
      <InlineHint v-if="mode === 'create'">
        按实际发货数量登记。快递信息可后补，合并寄送的发货记录可填写同一快递单号。
        <template v-if="outbound">关联已确认的出库单后，不能解除关联或修改发货数量。</template>
      </InlineHint>
      <InlineHint v-else-if="mode === 'link'">
        请选择同一任务、同一产品且出库量与发货数量相同的发货出库单。关联后不能解除关联或修改发货数量。
      </InlineHint>
      <InlineHint v-else-if="mode === 'update' && record?.outboundId">
        已关联出库单 {{ record.outboundNo }}，不能修改发货数量。
      </InlineHint>
      <el-form
        v-if="mode !== 'detail'"
        label-position="top"
        :disabled="locked"
        @submit.prevent
      >
        <el-form-item
          v-if="showOutbounds"
          label="发货出库单"
          :required="mode === 'link'"
          :error="mismatch"
        >
          <RemoteSearchSelect
            :model-value="outbound?.id ?? null"
            :options="options"
            :selected-label="outbound && optionLabel(outbound)"
            :loading="orders.loading.value"
            :error="orders.failed.value"
            :has-more="orders.hasMore.value"
            :placeholder="
              mode === 'link' ? '搜索已确认的出库单号' : '选填，选择已确认的出库单或稍后关联'
            "
            empty-text="暂无匹配的已确认且未关联的发货出库单"
            paginated
            @update:model-value="selectOutbound"
            @open="orders.open"
            @search="orders.search"
            @refresh="orders.refresh"
            @load-more="orders.loadMore"
          />
        </el-form-item>
        <template v-if="mode !== 'link'">
          <div class="shipment-fields">
            <el-form-item
              label="发货数量"
              required
              :error="fields.quantity && quantity === null ? invalidProductionQuantityMessage : ''"
            >
              <ProductionQuantityInput
                v-model="fields.quantity"
                aria-label="发货数量"
                :disabled="!!record?.outboundId"
              />
              <span class="unit">{{ record?.unit ?? task.unit }}</span>
            </el-form-item>
            <el-form-item
              label="实际发货时间"
              required
            >
              <el-date-picker
                v-model="fields.shippedAt"
                type="datetime"
                :clearable="false"
                value-format="YYYY-MM-DD HH:mm:ss"
                placeholder="请选择实际发货时间"
              />
            </el-form-item>
            <el-form-item label="快递公司">
              <el-input
                v-model="fields.carrier"
                v-bind="textLimit(shipmentMaxLength.carrier)"
                placeholder="选填"
                clearable
              />
            </el-form-item>
            <el-form-item label="快递单号">
              <el-input
                v-model="fields.trackingNo"
                v-bind="textLimit(shipmentMaxLength.trackingNo)"
                placeholder="选填"
                clearable
              />
            </el-form-item>
          </div>
          <el-form-item label="备注">
            <el-input
              v-model="fields.remark"
              type="textarea"
              :autosize="{ minRows: 2, maxRows: 6 }"
              v-bind="textLimit(shipmentMaxLength.remark)"
              show-word-limit
              placeholder="选填"
            />
          </el-form-item>
        </template>
      </el-form>
      <SubmissionNotice
        :message="
          conflict ? failure + ' 关闭会放弃本次输入，返回发货记录后可核对最新资料。' : failure
        "
        :unconfirmed="unconfirmed"
        :retryable="retryable"
        :busy="submitting"
        allow-discard
        @retry="retryOriginal"
        @discard="requestClose"
      />
    </div>
    <template #footer>
      <el-button
        :disabled="submitting"
        @click="requestClose"
        >关闭</el-button
      >
      <el-button
        v-if="mode !== 'detail'"
        type="primary"
        :disabled="!canSubmit"
        :loading="submitting"
        @click="save"
        >{{
          mode === 'link' ? '确认关联' : mode === 'create' && outbound ? '登记并关联' : '保存'
        }}</el-button
      >
    </template>
  </RouteDialog>
</template>

<script setup lang="ts">
import { shipmentMaxLength, shipmentPermissions } from '@mes/contracts/inventory';
import { beijingWallDateTimeToISOString, formatBeijingDateTime } from '@mes/utils';
import { ElMessage } from 'element-plus';
import { computed, reactive, shallowRef } from 'vue';
import { textLimit } from '../../../text-limit';
import type { ShipmentOutboundOptionDto } from '../../../api/generated/api.schemas';
import {
  createShipment,
  linkShipment,
  listUnlinkedShipmentOutbounds,
  updateShipment,
} from '../../../api/generated/inventory';
import InlineHint from '../../../components/InlineHint.vue';
import RemoteSearchSelect from '../../../components/RemoteSearchSelect.vue';
import RouteDialog from '../../../components/RouteDialog.vue';
import SubmissionNotice from '../../../components/requests/SubmissionNotice.vue';
import { useIdempotentSubmission } from '../../../composables/requests/use-idempotent-submission';
import { usePagedSearchOptions } from '../../../composables/use-paged-search-options';
import { useAuthStore } from '../../../stores/auth';
import { orderStatusMeta } from '../../inventory/inventory-presentation';
import ProductionQuantityInput from '../ProductionQuantityInput.vue';
import { invalidProductionQuantityMessage, parseProductionQuantity } from '../production-quantity';
import { useTrackingCloseGuard } from '../tracking/tracking-requests';
import { formatOrderTime, formatQuantity } from '../work-orders/work-order-presentation';
import type { WorkOrderPageScope } from '../work-orders/work-order-requests';
import { taskProductLabel } from './task-presentation';
import type { ProductionTaskItem, ShipmentAction } from './task-requests';

const props = defineProps<{
  action: ShipmentAction;
  task: ProductionTaskItem;
  scope: WorkOrderPageScope;
  visible: boolean;
}>();
const emit = defineEmits<{ close: []; saved: [] }>();
const auth = useAuthStore();
const { mode, record } = props.action;
const title = {
  create: '登记发货',
  update: '编辑发货记录',
  link: '关联出库单',
  detail: '发货记录详情',
}[mode];
const initial = {
  shippedAt: formatBeijingDateTime(record?.shippedAt ?? Date.now()),
  quantity: record ? String(record.quantity) : '',
  carrier: record?.carrier ?? '',
  trackingNo: record?.trackingNo ?? '',
  remark: record?.remark ?? '',
};
const fields = reactive({ ...initial });
const quantity = computed(() => parseProductionQuantity(fields.quantity));
const outbound = shallowRef<ShipmentOutboundOptionDto>();
const dirty = computed(
  () => !!outbound.value || JSON.stringify(fields) !== JSON.stringify(initial),
);
const { submitting, failure, conflict, unconfirmed, retryable, submit, retry, confirmDiscard } =
  useIdempotentSubmission<{ id: string }>(
    props.scope,
    (data) => (record ? data.id === record.id : !!data.id),
    'transport',
  );
useTrackingCloseGuard('production-tasks', () =>
  submitting.value ? 'saving' : dirty.value || unconfirmed.value ? 'dirty' : 'clean',
);
const showOutbounds = computed(
  () => (mode === 'create' || mode === 'link') && auth.hasPermission(shipmentPermissions.link),
);
const locked = computed(
  () =>
    submitting.value ||
    conflict.value ||
    unconfirmed.value ||
    mode === 'detail' ||
    !auth.hasPermission(shipmentPermissions[mode]) ||
    (!!outbound.value && !showOutbounds.value),
);
const orders = usePagedSearchOptions<ShipmentOutboundOptionDto>({
  active: () => props.visible && props.scope.isCurrent() && showOutbounds.value && !locked.value,
  async fetchPage({ page, pageSize, keyword }, signal) {
    const { data } = await listUnlinkedShipmentOutbounds(
      { taskId: props.task.id, orderNo: keyword, page, pageSize },
      { signal, skipErrorHandling: true },
    );
    return data;
  },
});

function optionLabel(order: ShipmentOutboundOptionDto): string {
  return [
    order.orderNo,
    '出库量 ' + formatQuantity(order.quantity, order.unit),
    formatOrderTime(order.confirmedAt),
  ].join(' · ');
}
const options = computed(() =>
  orders.items.value.map((order) => ({
    value: order.id,
    label: optionLabel(order),
  })),
);
function selectOutbound(id: string | null): void {
  const order = orders.items.value.find((item) => item.id === id);
  if (mode === 'create' && order && !fields.quantity) {
    fields.quantity = String(order.quantity);
  }
  outbound.value = order;
}

const mismatch = computed(() => {
  const order = outbound.value;
  if (!order) return '';
  if (order.productId !== (record?.productId ?? props.task.productId))
    return '产品不一致，请重新选择出库单。';
  if (quantity.value !== order.quantity)
    return `出库量为 ${formatQuantity(order.quantity, order.unit)}，请核对发货数量，改正后再关联。`;
  return '';
});
const canSubmit = computed(
  () =>
    !locked.value &&
    !mismatch.value &&
    dirty.value &&
    !!fields.shippedAt &&
    quantity.value !== null &&
    (mode !== 'link' || !!outbound.value),
);

async function requestClose(): Promise<void> {
  if (await confirmDiscard(dirty.value)) emit('close');
}
function saved(result?: { id: string }): void {
  if (!result) return;
  if (props.visible) ElMessage.success(mode === 'link' ? '已关联出库单。' : '发货记录已保存。');
  emit('saved');
}
async function retryOriginal(): Promise<void> {
  saved(await retry());
}
async function save(): Promise<void> {
  if (!canSubmit.value || !props.visible || quantity.value === null) return;
  const order = outbound.value;
  const link = order && { outboundId: order.id, outboundVersion: order.version };
  if (mode === 'link') {
    if (!link) return;
    const payload = { version: record.version, ...link };
    saved(await submit((options) => linkShipment(record.id, payload, options)));
    return;
  }
  const details = {
    quantity: quantity.value,
    shippedAt:
      record && fields.shippedAt === initial.shippedAt
        ? record.shippedAt
        : beijingWallDateTimeToISOString(fields.shippedAt),
    carrier: fields.carrier.trim() || null,
    trackingNo: fields.trackingNo.trim() || null,
    remark: fields.remark.trim() || null,
  };
  if (mode === 'create' && props.task.productId) {
    const payload = { taskId: props.task.id, productId: props.task.productId, ...details, ...link };
    saved(await submit((options) => createShipment(payload, options)));
  } else if (mode === 'update') {
    const payload = { version: record.version, ...details };
    saved(await submit((options) => updateShipment(record.id, payload, options)));
  }
}
</script>

<style scoped>
.shipment-content {
  display: grid;
  gap: 14px;
  overflow-wrap: anywhere;
}
.shipment-fields {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 260px), 1fr));
  column-gap: 16px;
}
.shipment-fields :deep(.el-date-editor) {
  width: 100%;
}
.unit {
  margin-left: 8px;
}
.remark {
  white-space: pre-wrap;
}
</style>
