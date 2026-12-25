<template>
  <RouteDialog
    :model-value="visible"
    title="撤销产出"
    width="min(540px, calc(100% - 32px))"
    :before-close="requestClose"
  >
    <div class="revoke-output">
      <el-descriptions
        :column="1"
        border
      >
        <el-descriptions-item label="产出编号">{{
          productionOutputNo(record.id)
        }}</el-descriptions-item>
        <el-descriptions-item :label="record.cardId ? '追踪卡号' : '登记方式'">{{
          record.cardNo || '手动登记'
        }}</el-descriptions-item>
        <el-descriptions-item
          v-if="record.remark"
          label="备注"
          >{{ record.remark }}</el-descriptions-item
        >
        <el-descriptions-item label="登记时的产品"
          >{{ record.productCode }} / {{ record.productName }}</el-descriptions-item
        >
        <el-descriptions-item label="产出量">{{
          formatQuantity(record.quantity, record.unit)
        }}</el-descriptions-item>
      </el-descriptions>
      <InlineHint tone="warning">
        撤销后，这笔产出不再计入统计，仓库不能凭它入库。{{
          record.cardId ? '追踪卡恢复流转。' : ''
        }}任务已结束时，须先重新打开任务才能再登记。关联工单已完工或关闭时，任务不能重新打开，撤销后无法再登记。
      </InlineHint>
      <el-form label-position="top">
        <el-form-item
          label="撤销原因"
          required
        >
          <el-input
            v-model="reason"
            type="textarea"
            :autosize="{ minRows: 3, maxRows: 8 }"
            v-bind="textLimit(workOrderMaxLength.reason)"
            :disabled="locked"
            show-word-limit
            placeholder="请填写撤销原因"
          />
        </el-form-item>
      </el-form>
      <SubmissionNotice
        :message="failure"
        :unconfirmed="unconfirmed"
        :retryable="retryable"
        :busy="submitting"
        :conflict="changed"
        allow-discard
        can-refresh
        @retry="retryOriginal"
        @discard="requestClose"
        @refresh="requestClose"
      />
    </div>
    <template #footer>
      <el-button
        :disabled="submitting"
        @click="requestClose"
        >取消</el-button
      >
      <el-button
        type="danger"
        :loading="submitting"
        :disabled="locked || !reason.trim()"
        @click="confirm"
      >
        确认撤销
      </el-button>
    </template>
  </RouteDialog>
</template>

<script setup lang="ts">
import { textLimit } from '../../../text-limit';
import {
  productionOutputNo,
  productionOutputPermissions,
  workOrderMaxLength,
} from '@mes/contracts/production';
import { ElMessage } from 'element-plus';
import { computed, ref } from 'vue';
import type { ProductionOutputRecordDto } from '../../../api/generated/api.schemas';
import { revokeProductionOutput } from '../../../api/generated/production-output';
import InlineHint from '../../../components/InlineHint.vue';
import RouteDialog from '../../../components/RouteDialog.vue';
import SubmissionNotice from '../../../components/requests/SubmissionNotice.vue';
import { useAuthStore } from '../../../stores/auth';
import { useTrackingCloseGuard } from '../tracking/tracking-requests';
import { formatQuantity } from '../work-orders/work-order-presentation';
import type { WorkOrderPageScope } from '../work-orders/work-order-requests';
import { refreshOutputAndTracking, useOutputSubmission } from './use-output-submission';

const props = defineProps<{
  record: ProductionOutputRecordDto;
  scope: WorkOrderPageScope;
  visible: boolean;
}>();
const emit = defineEmits<{ close: [] }>();
const auth = useAuthStore();
const reason = ref('');
const { submitting, failure, changed, unconfirmed, retryable, submit, retry, confirmDiscard } =
  useOutputSubmission<{ id: string }>(props.scope, (data) => data.id === props.record.id);
const locked = computed(
  () =>
    submitting.value ||
    changed.value ||
    unconfirmed.value ||
    !auth.hasPermission(productionOutputPermissions.revoke),
);
useTrackingCloseGuard('production-tasks', () =>
  submitting.value ? 'saving' : reason.value.trim() || unconfirmed.value ? 'dirty' : 'clean',
);

async function requestClose(): Promise<void> {
  if (!(await confirmDiscard(!!reason.value.trim()))) return;
  if (changed.value || unconfirmed.value) {
    refreshOutputAndTracking(props.record.taskId, props.record.cardId ?? undefined);
  }
  emit('close');
}
function saved(result?: { id: string }): void {
  if (!result) return;
  const { taskId, cardId } = props.record;
  if (props.visible) ElMessage.success('已撤销产出 ' + productionOutputNo(props.record.id) + '。');
  refreshOutputAndTracking(taskId, cardId ?? undefined);
  emit('close');
}

async function confirm(): Promise<void> {
  if (locked.value || !props.visible || !reason.value.trim()) return;
  const payload = { version: props.record.version, reason: reason.value.trim() };
  saved(await submit((options) => revokeProductionOutput(props.record.id, payload, options)));
}
async function retryOriginal(): Promise<void> {
  saved(await retry());
}
</script>

<style scoped>
.revoke-output {
  display: grid;
  gap: 16px;
}
.revoke-output :deep(.el-form-item) {
  margin-bottom: 0;
}
</style>
