<template>
  <el-input
    v-model="input"
    class="purchase-number-input"
    :aria-label="label"
    :inputmode="decimalPlaces === 0 ? 'numeric' : 'decimal'"
    v-bind="maxLength ? textLimit(maxLength) : {}"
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
  </el-input>
</template>

<script setup lang="ts">
import { useFormItem } from 'element-plus';
import { computed } from 'vue';
import { textLimit } from '../../text-limit';

type Direction = 'increase' | 'decrease';

const props = withDefaults(
  defineProps<{
    label: string;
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

function change(direction: Direction, event: KeyboardEvent): void {
  if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  const value = steps.value[direction];
  if (value === undefined) return;
  event.preventDefault();
  input.value = value;
}
</script>

<style scoped>
.purchase-number-input :deep(.el-input__wrapper) {
  padding-inline: 8px;
}
.number-unit {
  display: block;
  max-width: 3em;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
