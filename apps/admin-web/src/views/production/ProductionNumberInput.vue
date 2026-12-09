<template>
  <el-form-item
    :label="kind === 'work_order' ? '工单号' : '任务号'"
    required
    :error="error || inputError"
  >
    <div class="number-input">
      <el-input
        :model-value="model"
        :placeholder="loading ? '正在获取建议单号' : '可手填或重新生成'"
        :readonly="loading"
        @input="edit"
        @blur="validate"
      />
      <el-button
        :loading="loading"
        @click="suggest"
        >重新生成</el-button
      >
    </div>
  </el-form-item>
</template>

<script setup lang="ts">
import { parseProductionNumber, type ProductionNumberKind } from '@mes/contracts/production';
import { toBeijingDateString } from '@mes/utils';
import { onMounted, ref } from 'vue';
import { suggestWorkOrderNumber } from '../../api/generated/work-orders';
import { suggestProductionTaskNumber } from '../../api/generated/production-tasks';
import { useLatestReadRequest } from '../../composables/requests/use-latest-read-request';

const props = defineProps<{ kind: ProductionNumberKind; error?: string }>();
const model = defineModel<string>({ required: true });
const emit = defineEmits<{ suggested: [value: string] }>();
const inputError = ref('');
const loading = defineModel<boolean>('loading', { required: true });
const read = useLatestReadRequest(() => (loading.value = false));

function edit(value: string): void {
  model.value = value.trim().toUpperCase();
  inputError.value = '';
}

function validate(): void {
  inputError.value =
    parseProductionNumber(props.kind, model.value, toBeijingDateString(new Date())).error ?? '';
}

async function suggest(): Promise<void> {
  const request = read.begin();
  loading.value = true;
  try {
    const fetchNumber =
      props.kind === 'work_order' ? suggestWorkOrderNumber : suggestProductionTaskNumber;
    const { data } = await fetchNumber({ signal: request.signal, skipErrorHandling: true });
    if (!request.isCurrent()) return;
    model.value = data.number;
    emit('suggested', data.number);
    inputError.value = '';
  } catch {
    if (request.isCurrent()) inputError.value = '获取建议单号失败，请手填或重新生成。';
  } finally {
    if (request.isCurrent()) loading.value = false;
  }
}

onMounted(() => {
  if (!model.value) void suggest();
});
</script>

<style scoped>
.number-input {
  display: flex;
  width: 100%;
  gap: 8px;
}
.number-input .el-input {
  flex: 1;
  min-width: 0;
}
</style>
