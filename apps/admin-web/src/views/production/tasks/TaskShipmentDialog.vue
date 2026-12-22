<template>
  <RouteDialog
    :model-value="recordsVisible"
    title="发货记录"
    width="min(1160px, calc(100% - 32px))"
    :before-close="requestClose"
  >
    <el-descriptions
      :column="3"
      border
    >
      <el-descriptions-item label="任务号">{{ task.taskNo }}</el-descriptions-item>
      <el-descriptions-item
        label="产品"
        :span="2"
        >{{ taskProductLabel(task) }}</el-descriptions-item
      >
      <el-descriptions-item label="订单数量">{{
        formatQuantity(task.plannedQuantity, task.unit)
      }}</el-descriptions-item>
      <el-descriptions-item label="已发货">
        {{ records ? formatInventoryQuantity(records.shippedQuantity) + ' ' + task.unit : '—' }}
      </el-descriptions-item>
      <el-descriptions-item label="已关联并确认出库">
        {{ records ? formatInventoryQuantity(records.linkedQuantity) + ' ' + task.unit : '—' }}
      </el-descriptions-item>
    </el-descriptions>
    <InlineHint class="shipment-hint">
      可先登记发货，之后再关联出库单。只有确认出库才扣减库存。上方合计包含本任务当前产品和单位的全部记录。
    </InlineHint>
    <TableToolbar>
      <template #actions>
        <el-button
          v-if="canCreate"
          type="primary"
          :icon="Plus"
          @click="action = { mode: 'create' }"
          >登记发货</el-button
        >
        <el-radio-group
          v-model="linkStatus"
          aria-label="关联状态"
          @change="load(1)"
        >
          <el-radio-button value="all">全部</el-radio-button>
          <el-radio-button value="unlinked">待关联</el-radio-button>
          <el-radio-button value="linked">已关联</el-radio-button>
        </el-radio-group>
      </template>
      <template #tools>
        <el-button
          :loading="loading"
          @click="load()"
          >刷新记录</el-button
        >
      </template>
    </TableToolbar>
    <el-table
      v-loading="loading"
      :data="records?.items ?? []"
      :empty-text="failed ? '发货记录未加载，请刷新记录。' : '暂无发货记录'"
      row-key="id"
      :max-height="372"
      border
    >
      <el-table-column
        label="发货单号 / 发货时间"
        min-width="168"
      >
        <template #default="{ row }">
          <el-button
            link
            type="primary"
            @click="action = { mode: 'detail', record: row }"
            >{{ row.shipmentNo }}</el-button
          >
          <div class="secondary">{{ formatOrderTime(row.shippedAt) }}</div>
        </template>
      </el-table-column>
      <el-table-column
        label="登记时的产品"
        min-width="135"
      >
        <template #default="{ row }">
          {{ row.productName }}
          <div class="secondary">{{ row.productCode }}</div>
        </template>
      </el-table-column>
      <el-table-column
        label="发货数量"
        align="right"
        min-width="104"
      >
        <template #default="{ row }">{{ formatQuantity(row.quantity, row.unit) }}</template>
      </el-table-column>
      <el-table-column
        label="快递公司 / 快递单号"
        min-width="166"
      >
        <template #default="{ row }">
          {{ row.carrier || '—' }}
          <div class="secondary">{{ row.trackingNo || '—' }}</div>
        </template>
      </el-table-column>
      <el-table-column
        label="关联状态 / 出库单号"
        min-width="160"
      >
        <template #default="{ row }">
          <template v-if="row.outboundId">
            <el-tag :type="row.outboundStatus === 'completed' ? 'success' : 'warning'">
              已关联 · {{ orderStatusMeta(row.outboundStatus).label }}
            </el-tag>
            <div>
              <RouterLink
                v-if="auth.hasPermission(shipmentOutboundPermissions.view)"
                class="outbound-link"
                :to="{
                  ...inventoryOrderLocation('finished_product', 'outbound', {
                    id: row.outboundId,
                    sourceType: 'shipment',
                  }),
                  state: { inventoryParent: route.fullPath },
                }"
                >{{ row.outboundNo }}</RouterLink
              >
              <span v-else>{{ row.outboundNo }}</span>
            </div>
          </template>
          <el-tag
            v-else
            type="warning"
            >待关联</el-tag
          >
        </template>
      </el-table-column>
      <el-table-column
        v-if="canUpdate || canLink"
        label="操作"
        :width="canUpdate && canLink && records?.items.some((row) => !row.outboundId) ? 150 : 108"
        fixed="right"
      >
        <template #default="{ row }">
          <el-button
            v-if="canUpdate"
            type="primary"
            link
            @click="action = { mode: 'update', record: row }"
            >编辑</el-button
          >
          <el-button
            v-if="canLink && !row.outboundId"
            type="primary"
            link
            @click="action = { mode: 'link', record: row }"
            >关联出库单</el-button
          >
        </template>
      </el-table-column>
    </el-table>
    <PaginationFooter
      v-if="records?.total"
      :total="records.total"
      :current-page="records.page"
      :page-size="records.pageSize"
      :disabled="loading"
      @update:page-size="load(1, $event)"
      @page-change="load($event)"
    />
    <template #footer>
      <el-button @click="requestClose">关闭</el-button>
    </template>
  </RouteDialog>
  <ShipmentFormDialog
    v-if="action"
    :visible="visible"
    :scope="scope"
    :task="task"
    :action="action"
    @close="action = undefined"
    @saved="onSaved"
  />
</template>

<script setup lang="ts">
import { Plus } from '@element-plus/icons-vue';
import {
  shipmentOutboundPermissions,
  shipmentPermissions,
  type shipmentLinkStatuses,
} from '@mes/contracts/inventory';
import { computed, ref, shallowRef, watch } from 'vue';
import { RouterLink, useRoute } from 'vue-router';
import { listShipments } from '../../../api/generated/inventory';
import InlineHint from '../../../components/InlineHint.vue';
import PaginationFooter from '../../../components/PaginationFooter.vue';
import RouteDialog from '../../../components/RouteDialog.vue';
import TableToolbar from '../../../components/TableToolbar.vue';
import { useLatestReadRequest } from '../../../composables/requests/use-latest-read-request';
import { useAuthStore } from '../../../stores/auth';
import { inventoryOrderLocation } from '../../inventory/inventory-navigation';
import { formatInventoryQuantity, orderStatusMeta } from '../../inventory/inventory-presentation';
import { shipmentRevision } from '../../shipment-revision';
import { formatOrderTime, formatQuantity } from '../work-orders/work-order-presentation';
import type { WorkOrderPageScope } from '../work-orders/work-order-requests';
import ShipmentFormDialog from './ShipmentFormDialog.vue';
import { taskProductLabel } from './task-presentation';
import { showTaskReadError, type ProductionTaskItem, type ShipmentAction } from './task-requests';

const props = defineProps<{
  task: ProductionTaskItem;
  visible: boolean;
  scope: WorkOrderPageScope;
}>();
const emit = defineEmits<{ close: [] }>();
const auth = useAuthStore();
const route = useRoute();
const canCreate = computed(
  () =>
    props.task.releasedAt &&
    props.task.productId &&
    props.task.status !== 'cancelled' &&
    auth.hasPermission(shipmentPermissions.create),
);
const canUpdate = computed(() => auth.hasPermission(shipmentPermissions.update));
const canLink = computed(() => auth.hasPermission(shipmentPermissions.link));
const action = shallowRef<ShipmentAction>();
const recordsVisible = computed(() => props.visible && !action.value);
const linkStatus = ref<'all' | (typeof shipmentLinkStatuses)[number]>('all');
const records = shallowRef<Awaited<ReturnType<typeof listShipments>>['data']>();
const loading = ref(false);
const failed = ref(false);
const reads = useLatestReadRequest(() => (loading.value = false));

function requestClose(): void {
  if (!action.value) emit('close');
}

function onSaved(): void {
  if (action.value?.mode === 'create') {
    linkStatus.value = 'all';
    records.value = undefined;
  }
  action.value = undefined;
  shipmentRevision.value++;
}

async function load(
  page = records.value?.page ?? 1,
  pageSize = records.value?.pageSize ?? 10,
): Promise<void> {
  if (!recordsVisible.value || !props.scope.isCurrent()) return;
  const read = reads.begin(() => recordsVisible.value && props.scope.isCurrent());
  loading.value = true;
  failed.value = false;
  try {
    const { data } = await listShipments(
      {
        taskId: props.task.id,
        linkStatus: linkStatus.value === 'all' ? undefined : linkStatus.value,
        page,
        pageSize,
      },
      { signal: read.signal, skipErrorHandling: true },
    );
    if (!read.isCurrent()) return;
    if (page > 1 && (page - 1) * pageSize >= data.total) {
      await load(Math.max(1, Math.ceil(data.total / pageSize)), pageSize);
      return;
    }
    records.value = data;
  } catch (cause) {
    if (!read.isCurrent()) return;
    failed.value = true;
    records.value = undefined;
    showTaskReadError(cause, '发货记录未加载，请刷新记录。', props.visible);
  } finally {
    if (read.isCurrent()) loading.value = false;
  }
}

watch(
  [recordsVisible, shipmentRevision],
  ([visible]) => {
    if (visible) void load();
    else reads.invalidate();
  },
  { immediate: true },
);
</script>

<style scoped>
.shipment-hint {
  margin: 12px 0 6px;
}
.secondary {
  font-size: 12px;
  color: var(--el-text-color-regular);
}
.outbound-link {
  color: var(--el-color-primary);
}
</style>
