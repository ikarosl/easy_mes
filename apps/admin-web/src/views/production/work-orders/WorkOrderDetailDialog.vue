<template>
  <RouteDialog
    :model-value="visible"
    title="工单详情"
    width="min(1160px, calc(100% - 32px))"
    body-class="detail-aside-dialog-body"
    :before-close="() => $emit('close')"
  >
    <el-alert
      v-if="detailFailed"
      type="error"
      title="工单详情未加载，请点“刷新详情”重试。"
      :closable="false"
      class="detail-alert"
    />
    <el-skeleton
      v-if="!order && loading"
      :rows="8"
      animated
    />
    <DetailAsideLayout v-if="order">
      <div class="order-identity">
        <div class="order-heading">
          <strong>{{ order.workOrderNo }}</strong>
          <el-tag
            :type="orderTypeMeta(order.orderType).type"
            effect="light"
          >
            {{ orderTypeMeta(order.orderType).label }}
          </el-tag>
          <el-tag :type="orderStatusMeta(order.status).type">
            {{ orderStatusMeta(order.status).label }}
          </el-tag>
        </div>
        <div class="product-heading">
          <strong>{{ order.productName }}</strong>
          <span v-if="order.productCode">{{ order.productCode }}</span>
        </div>
      </div>

      <el-descriptions
        class="order-descriptions"
        :column="2"
        border
      >
        <el-descriptions-item label="单位">{{ order.unit }}</el-descriptions-item>
        <el-descriptions-item label="负责人">{{ formatOwner(order) }}</el-descriptions-item>
        <el-descriptions-item label="客户名称">{{
          order.customerName || '—'
        }}</el-descriptions-item>
        <el-descriptions-item label="外部订单号">{{
          order.externalOrderNo || '—'
        }}</el-descriptions-item>
        <el-descriptions-item label="质量等级">{{
          order.qualityLevel || '—'
        }}</el-descriptions-item>
        <el-descriptions-item label="计划开始">{{ order.planStartDate }}</el-descriptions-item>
        <el-descriptions-item label="计划完成">{{ order.planEndDate }}</el-descriptions-item>
        <el-descriptions-item
          label="创建时间"
          :span="order.releasedAt ? 1 : 2"
        >
          {{ formatOrderTime(order.createdAt) }}
        </el-descriptions-item>
        <el-descriptions-item
          v-if="order.releasedAt"
          label="下达时间"
        >
          {{ formatOrderTime(order.releasedAt) }}
        </el-descriptions-item>
        <el-descriptions-item
          label="备注"
          :span="2"
        >
          <span class="multiline-text">{{ order.remark || '—' }}</span>
        </el-descriptions-item>
      </el-descriptions>

      <section
        class="detail-section"
        aria-label="计划与实际产出"
      >
        <h3 class="dialog-section-title">计划与实际产出</h3>
        <el-descriptions
          class="order-descriptions"
          :column="2"
          border
        >
          <el-descriptions-item label="计划数量">
            <strong>{{ formatQuantity(order.plannedQuantity, order.unit) }}</strong>
          </el-descriptions-item>
          <el-descriptions-item label="累计已分配">
            <strong>{{ formatQuantity(order.assignedQuantity, order.unit) }}</strong>
            <span
              v-if="orderAllocationOverage(order)"
              class="allocation-overage"
              >{{ orderAllocationOverage(order) }}</span
            >
          </el-descriptions-item>
          <el-descriptions-item label="已确认产出">
            <strong>{{ formatQuantity(order.finalOutput.availableQuantity, order.unit) }}</strong>
          </el-descriptions-item>
          <el-descriptions-item label="已确认产出笔数">
            {{ order.finalOutput.confirmedOutputCount }} 笔
          </el-descriptions-item>
          <el-descriptions-item label="已入库">
            {{ formatQuantity(order.finalOutput.inboundQuantity, order.unit) }}
          </el-descriptions-item>
          <el-descriptions-item label="待入库">
            {{ formatQuantity(order.finalOutput.pendingInboundQuantity, order.unit) }}
          </el-descriptions-item>
          <el-descriptions-item
            label="产出与计划比较"
            :span="2"
          >
            <strong>{{
              plannedOutputGapText(order.finalOutput.plannedShortfallQuantity, order.unit)
            }}</strong>
          </el-descriptions-item>
        </el-descriptions>
        <InlineHint class="output-note">
          累计已分配按未取消任务的计划量合计。产出按当前关联的任务汇总，只统计当前成品未撤销的产出。
        </InlineHint>
        <ProductionOutputRecords
          kind="workOrder"
          :owner="order"
          :scope="scope"
          :visible="visible"
        />
      </section>

      <section
        v-if="order.status === 'cancelled'"
        class="detail-section"
        aria-label="取消记录"
      >
        <h3 class="dialog-section-title">取消记录</h3>
        <el-descriptions
          class="order-descriptions"
          :column="2"
          border
        >
          <el-descriptions-item label="取消人">
            {{ order.cancelledByName || order.cancelledBy || '—' }}
          </el-descriptions-item>
          <el-descriptions-item label="取消时间">
            {{ formatOrderTime(order.cancelledAt) }}
          </el-descriptions-item>
          <el-descriptions-item
            label="取消原因"
            :span="2"
          >
            <span class="multiline-text">{{ order.cancelReason || '历史数据未记录' }}</span>
          </el-descriptions-item>
        </el-descriptions>
      </section>

      <section
        v-if="order.status === 'closed'"
        class="detail-section"
        aria-label="关闭记录"
      >
        <h3 class="dialog-section-title">关闭记录</h3>
        <el-descriptions
          class="order-descriptions"
          :column="2"
          border
        >
          <el-descriptions-item label="关闭类型">{{
            formatCloseType(order.closeType)
          }}</el-descriptions-item>
          <el-descriptions-item label="关闭人">
            {{ order.closedByName || order.closedBy || '—' }}
          </el-descriptions-item>
          <el-descriptions-item
            label="关闭时间"
            :span="2"
          >
            {{ formatOrderTime(order.closedAt) }}
          </el-descriptions-item>
          <el-descriptions-item
            v-if="order.closeType !== 'completed_archive' || order.closeReason"
            :label="order.closeType === 'completed_archive' ? '归档备注' : '关闭原因'"
            :span="2"
          >
            <span class="multiline-text">{{ order.closeReason || '历史数据未记录' }}</span>
          </el-descriptions-item>
        </el-descriptions>
      </section>

      <section
        class="detail-section"
        aria-label="关联任务"
      >
        <h3 class="dialog-section-title">
          关联任务 <span class="section-count">{{ order.batches.length }} 张</span>
        </h3>
        <div
          v-if="order.batches.length"
          class="task-progress"
        >
          <span
            v-for="entry in orderTaskProgress(order.taskProgress)"
            :key="entry.label"
            >{{ entry.label }} {{ entry.count }} 张</span
          >
        </div>
        <div
          v-if="!order.batches.length"
          class="empty-hint"
        >
          暂无生产任务
        </div>
        <el-table
          v-else
          :data="order.batches"
          row-key="id"
          :scrollbar-tabindex="0"
          border
        >
          <el-table-column
            label="任务号"
            min-width="135"
          >
            <template #default="{ row }">
              <el-button
                v-if="canViewTask"
                link
                type="primary"
                @click="$emit('open-task', row.id)"
                >{{ row.taskNo }}</el-button
              >
              <strong v-else>{{ row.taskNo }}</strong>
            </template>
          </el-table-column>
          <el-table-column
            label="状态"
            min-width="90"
          >
            <template #default="{ row }"
              ><el-tag :type="taskStatusMeta(row.status).type">{{
                taskStatusMeta(row.status).label
              }}</el-tag></template
            >
          </el-table-column>
          <el-table-column
            label="计划数量"
            min-width="105"
            align="right"
          >
            <template #default="{ row }">{{
              formatQuantity(row.plannedQuantity, order.unit)
            }}</template>
          </el-table-column>
        </el-table>
      </section>
      <template #aside>
        <ChangeHistoryTimeline
          :state="history.state.value"
          @load-earlier="history.loadEarlier"
          @retry="history.retry"
        />
      </template>
    </DetailAsideLayout>

    <template #footer>
      <el-button
        v-if="canConfigureBom"
        @click="$emit('open-bom', 'configure')"
        >配置 BOM</el-button
      >
      <el-button
        v-if="order"
        @click="$emit('open-bom', 'reference')"
        >查看备料参考</el-button
      >
      <el-button @click="$emit('close')">关闭</el-button>
      <el-button
        :loading="loading"
        @click="$emit('refresh')"
        >刷新详情</el-button
      >
    </template>
  </RouteDialog>
</template>

<script setup lang="ts">
import type { WorkOrderDetailDto } from '../../../api/generated/api.schemas';
import ChangeHistoryTimeline from '../../../components/ChangeHistoryTimeline.vue';
import DetailAsideLayout from '../../../components/DetailAsideLayout.vue';
import InlineHint from '../../../components/InlineHint.vue';
import RouteDialog from '../../../components/RouteDialog.vue';
import type { ProductionHistory } from '../history/use-production-history';
import ProductionOutputRecords from '../output/ProductionOutputRecords.vue';
import { taskStatusMeta } from '../tasks/task-presentation';
import type { WorkOrderPageScope } from './work-order-requests';
import {
  formatCloseType,
  formatOrderTime,
  formatOwner,
  formatQuantity,
  orderAllocationOverage,
  orderStatusMeta,
  orderTaskProgress,
  orderTypeMeta,
  plannedOutputGapText,
} from './work-order-presentation';

defineProps<{
  visible: boolean;
  loading: boolean;
  order?: WorkOrderDetailDto;
  history: ProductionHistory;
  detailFailed: boolean;
  scope: WorkOrderPageScope;
  canViewTask: boolean;
  canConfigureBom: boolean;
}>();
defineEmits<{
  close: [];
  refresh: [];
  'open-task': [id: string];
  'open-bom': [mode: 'configure' | 'reference'];
}>();
</script>

<style scoped>
.detail-alert,
.order-identity {
  margin-bottom: 16px;
}
.order-identity {
  color: var(--el-text-color-primary);
  overflow-wrap: anywhere;
}
.order-heading,
.product-heading {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}
.order-heading > strong {
  font-size: 16px;
}
.product-heading {
  margin-top: 8px;
  line-height: 1.6;
}
.product-heading > span,
.section-count {
  color: var(--el-text-color-regular);
}
.task-progress {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
  margin-bottom: 12px;
  color: var(--el-text-color-regular);
}
.allocation-overage {
  display: block;
  color: var(--el-color-warning-dark-2);
}
.order-descriptions :deep(.el-descriptions__table) {
  table-layout: fixed;
}
.order-descriptions :deep(.el-descriptions__cell) {
  overflow-wrap: anywhere;
}
.order-descriptions :deep(.el-descriptions__label) {
  width: clamp(54px, 12cqw, 110px);
}
.order-descriptions :deep(.el-descriptions__content) {
  font-variant-numeric: tabular-nums;
}
.multiline-text {
  white-space: pre-wrap;
}
.detail-section {
  margin-top: 20px;
}
.dialog-section-title {
  margin: 0 0 12px;
  color: var(--el-text-color-primary);
  font-size: 16px;
  font-weight: 600;
}
.section-count {
  margin-left: 8px;
  font-weight: 400;
}
.output-note {
  margin-top: 10px;
}
.empty-hint {
  padding: 16px;
  text-align: center;
  color: var(--el-text-color-regular);
}
</style>
