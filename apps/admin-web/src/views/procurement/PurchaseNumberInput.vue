<template>
  <el-input
    v-model="input"
    class="purchase-number-input"
    :aria-label="label"
    :inputmode="decimalPlaces === 0 ? 'numeric' : 'decimal'"
    :maxlength="maxLength"
    :disabled="disabled"
    @keydown.up="change('increase', $event)"
    @keydown.down="change('decrease', $event)"
  >
    <template
      v-if="unit"
      #suffix
    >
      <span
        class="number-unit"
        :title="unit"
        >{{ unit }}</span
      >
    </template>
    <template
      v-if="!hideStepButtons"
      #append
    >
      <div class="step-buttons">
        <button
          type="button"
          :aria-label="`增加${label}`"
          :disabled="steps.increase === undefined"
          @mousedown.prevent
          @click="change('increase')"
        >
          <el-icon><Plus /></el-icon>
        </button>
        <button
          type="button"
          :aria-label="`减少${label}`"
          :disabled="steps.decrease === undefined"
          @mousedown.prevent
          @click="change('decrease')"
        >
          <el-icon><Minus /></el-icon>
        </button>
      </div>
    </template>
  </el-input>
</template>

<script setup lang="ts">
import { Minus, Plus } from '@element-plus/icons-vue';
import { useFormItem } from 'element-plus';
import { computed } from 'vue';

type Direction = 'increase' | 'decrease';

const props = withDefaults(
  defineProps<{
    label: string;
    hideStepButtons?: boolean;
    unit?: string;
    min?: number;
    max?: number | string;
    decimalPlaces?: number;
    step?: string;
    maxLength?: number;
    emptyValue?: string;
    disabled?: boolean;
  }>(),
  { min: 0, step: '1', emptyValue: '0' },
);
const input = defineModel<string>({ required: true });
const { form } = useFormItem();
const disabled = computed(() => props.disabled || Boolean(form?.disabled));
const steps = computed<Partial<Record<Direction, string>>>(() => {
  if (disabled.value) return {};
  const text = input.value.trim();
  const source = text || props.emptyValue;
  const parts = /^(\d+)(?:\.(\d+))?$/.exec(source);
  if (!parts || (props.maxLength !== undefined && source.length > props.maxLength)) return {};

  const [, integer, fraction = ''] = parts;
  const whole = integer.replace(/^0+(?=\d)/, '');
  if (props.decimalPlaces !== undefined && fraction.length > props.decimalPlaces) return {};
  if (props.max !== undefined && whole.length > String(props.max).length) return {};

  // 统一小数位后再用整数步进，保留长单价和累计免收费数量的精度。
  const [stepWhole, stepFraction = ''] = props.step.split('.');
  const precision = Math.max(fraction.length, stepFraction.length);
  const scale = 10n ** BigInt(precision);
  const current = BigInt(whole + fraction.padEnd(precision, '0'));
  const increment = BigInt(stepWhole + stepFraction.padEnd(precision, '0'));
  const min = BigInt(props.min) * scale;
  const max = props.max === undefined ? undefined : BigInt(props.max) * scale;
  if (current < min) return text ? {} : { increase: String(props.min) };
  if (max !== undefined && current > max) return {};

  const next = current + increment;
  const previous = current - increment;
  return {
    increase:
      current === max ? undefined : format(max !== undefined && next > max ? max : next, precision),
    decrease: current === min ? undefined : format(previous < min ? min : previous, precision),
  };
});

function format(value: bigint, precision: number): string | undefined {
  const digits = value.toString().padStart(precision + 1, '0');
  const text = precision ? `${digits.slice(0, -precision)}.${digits.slice(-precision)}` : digits;
  return props.maxLength === undefined || text.length <= props.maxLength ? text : undefined;
}

function change(direction: Direction, event?: KeyboardEvent): void {
  if (
    event &&
    (event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)
  )
    return;
  const value = steps.value[direction];
  if (value === undefined) return;
  event?.preventDefault();
  input.value = value;
}
</script>

<style scoped>
.purchase-number-input :deep(.el-input__wrapper) {
  padding-inline: 8px;
}
.purchase-number-input :deep(.el-input-group__append) {
  padding: 0;
}
.number-unit {
  display: block;
  max-width: 3em;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.step-buttons {
  display: grid;
  grid-template-rows: 1fr 1fr;
  align-self: stretch;
  width: 26px;
}
.step-buttons button {
  display: grid;
  place-items: center;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--el-text-color-regular);
  cursor: pointer;
}
.step-buttons button:first-child {
  border-bottom: 1px solid var(--el-input-border-color);
}
.step-buttons button:not(:disabled):hover {
  color: var(--el-color-primary);
}
.step-buttons button:focus-visible {
  outline: 1px solid var(--el-color-primary);
  outline-offset: -2px;
}
.step-buttons button:disabled {
  color: var(--el-text-color-disabled);
  cursor: not-allowed;
}
</style>
