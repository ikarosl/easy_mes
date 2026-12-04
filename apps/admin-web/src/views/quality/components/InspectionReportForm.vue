<template>
  <el-form
    label-width="112px"
    :disabled="disabled"
    @submit.prevent
  >
    <el-form-item
      label="检验方式"
      required
    >
      <el-radio-group v-model="draft.inspectionMethod">
        <el-radio
          v-for="method in incomingInspectionMethods"
          :key="method"
          :value="method"
        >
          {{ incomingInspectionMethodLabels[method] }}
        </el-radio>
      </el-radio-group>
    </el-form-item>
    <div class="inspection-summary-fields">
      <div class="fields-grid">
        <el-form-item
          :label="sampling ? '样本合格数' : '合格数'"
          required
        >
          <div class="quantity-input">
            <el-input-number
              v-model="draft.qualifiedQuantity"
              :min="0"
              :max="incomingInspectionQuantityMax"
              :precision="0"
              controls-position="right"
              :aria-label="sampling ? '样本合格数' : '合格数'"
            />
            <span>{{ unit }}</span>
          </div>
        </el-form-item>
        <el-form-item
          :label="sampling ? '样本不合格数' : '不合格数'"
          required
        >
          <div class="quantity-input">
            <el-input-number
              v-model="draft.unqualifiedQuantity"
              :min="0"
              :max="incomingInspectionQuantityMax"
              :precision="0"
              controls-position="right"
              :aria-label="sampling ? '样本不合格数' : '不合格数'"
            />
            <span>{{ unit }}</span>
          </div>
        </el-form-item>
      </div>
      <InlineHint
        :tone="attempted && !quantities ? 'danger' : 'info'"
        class="quantity-hint"
      >
        {{ sampling ? '样本总数' : '检查总数' }}：
        <strong v-if="quantities">{{ quantities.inspectedQuantity }} {{ unit }}</strong>
        <template v-else>请填写合格数和不合格数，合计须为 1 至 99,999,999。</template>
        <template v-if="sampling && quantities">抽检只填写本次检查的样本数量。</template>
      </InlineHint>
      <div class="fields-grid">
        <el-form-item
          label="检验时间"
          :error="attempted && !draft.inspectedAt ? '请选择检验时间' : undefined"
          required
        >
          <el-date-picker
            :model-value="timeInput"
            type="datetime"
            value-format="YYYY-MM-DD HH:mm:ss"
            @update:model-value="setInspectedAt"
          />
        </el-form-item>
        <el-form-item label="有效期（选填）">
          <el-date-picker
            v-model="draft.expiresOn"
            type="date"
            value-format="YYYY-MM-DD"
            clearable
          />
        </el-form-item>
      </div>
    </div>
    <el-form-item
      label="检查记录"
      required
      :error="inspectionDetailsError"
    >
      <div class="check-table">
        <JsonTableEditor
          v-model="draft.inspectionDetails"
          :disabled="disabled"
        />
      </div>
    </el-form-item>
    <el-form-item label="异常说明（选填）">
      <el-input
        v-model="draft.resultNote"
        type="textarea"
        :rows="2"
        :maxlength="incomingInspectionTextMaxLength"
      />
    </el-form-item>
    <el-form-item label="检验凭据（选填）">
      <el-input
        v-model="draft.evidenceReference"
        type="textarea"
        :rows="2"
        :maxlength="incomingInspectionTextMaxLength"
      />
    </el-form-item>
    <el-form-item
      v-if="draft.previousRecordId"
      label="修订原因"
      :error="attempted && !draft.correctionReason.trim() ? '请填写修订原因' : undefined"
      required
    >
      <el-input
        v-model="draft.correctionReason"
        type="textarea"
        :rows="2"
        :maxlength="incomingInspectionTextMaxLength"
      />
    </el-form-item>
  </el-form>
</template>

<script setup lang="ts">
import {
  incomingInspectionMethodLabels,
  incomingInspectionMethods,
  incomingInspectionQuantityMax,
  incomingInspectionTextMaxLength,
} from '@mes/contracts/procurement';
import { beijingWallDateTimeToISOString, formatBeijingDateTime } from '@mes/utils';
import { computed } from 'vue';
import InlineHint from '../../../components/InlineHint.vue';
import {
  incomingInspectionQuantities,
  prepareIncomingInspectionDetails,
  type IncomingInspectionDraft,
} from '../incoming-inspection-form';
import JsonTableEditor from './JsonTableEditor.vue';

defineProps<{ unit: string; disabled: boolean; attempted: boolean }>();
const draft = defineModel<IncomingInspectionDraft>({ required: true });
const sampling = computed(() => draft.value.inspectionMethod === 'sampling');
const quantities = computed(() => incomingInspectionQuantities(draft.value));
const timeInput = computed(
  () => draft.value.inspectedAt && formatBeijingDateTime(draft.value.inspectedAt),
);
const inspectionDetailsError = computed(() => {
  try {
    prepareIncomingInspectionDetails(draft.value.inspectionDetails);
    return undefined;
  } catch (error) {
    return error instanceof Error ? error.message : '请核对检查记录';
  }
});

function setInspectedAt(value: unknown): void {
  draft.value.inspectedAt =
    typeof value === 'string' && value ? beijingWallDateTimeToISOString(value) : '';
}
</script>

<style scoped>
.inspection-summary-fields {
  width: min(100%, 43rem);
  container-type: inline-size;
}
.fields-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr);
  column-gap: 16px;
}
.fields-grid :deep(.el-date-editor) {
  width: 100%;
}
.quantity-input {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
}
.quantity-input :deep(.el-input-number) {
  flex: 1;
  min-width: 0;
}
.quantity-hint {
  margin: 0 0 16px;
}
.check-table {
  width: 100%;
  min-width: 0;
}
@container (max-width: 38rem) {
  .fields-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}
@container (max-width: 21rem) {
  .fields-grid :deep(.el-form-item) {
    flex-direction: column;
  }
  .fields-grid :deep(.el-form-item__label) {
    justify-content: flex-start;
  }
}
</style>
