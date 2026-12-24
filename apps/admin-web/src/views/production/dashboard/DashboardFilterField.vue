<template>
  <el-input
    :model-value="text"
    :title="selectedId ? selected?.label : undefined"
    :aria-label="name"
    :placeholder="placeholder"
    v-bind="textLimit(workOrderMaxLength.keyword)"
    clearable
    @update:model-value="editText"
    @clear="emit('clear')"
  >
    <template
      v-if="selectedId"
      #prefix
    >
      <el-tag size="small">已选</el-tag>
    </template>
    <template #append>
      <el-button @click="choosing = true">选{{ name }}</el-button>
    </template>
  </el-input>
  <RouteDialog
    v-if="choosing"
    :model-value="active"
    :title="'选择' + name"
    width="min(520px, calc(100% - 24px))"
    :before-close="() => (choosing = false)"
  >
    <div @keydown.enter.prevent>
      <DashboardSelect
        :kind="kind"
        :scope="scope"
        :model-value="selectedId"
        :selected-label="selectedId ? (selected?.label ?? text) : undefined"
        :label="kind === 'products' ? '搜索产品编码或名称' : '搜索' + name + '号'"
        @selected="select"
      />
    </div>
    <template #footer>
      <el-button @click="choosing = false">取消</el-button>
    </template>
  </RouteDialog>
</template>

<script setup lang="ts">
import { workOrderMaxLength, type dashboardOptionKinds } from '@mes/contracts/production';
import { computed, onActivated, onDeactivated, ref, shallowRef } from 'vue';
import type {
  DashboardOptionDto,
  GetDashboardOptionsParams,
} from '../../../api/generated/api.schemas';
import RouteDialog from '../../../components/RouteDialog.vue';
import { textLimit } from '../../../text-limit';
import DashboardSelect from './DashboardSelect.vue';

const props = defineProps<{
  kind: (typeof dashboardOptionKinds)[number];
  scope?: GetDashboardOptionsParams;
}>();
const emit = defineEmits<{ changed: []; clear: [] }>();
const selectedId = defineModel<string>('selectedId');
const text = defineModel<string>();
const selected = shallowRef<DashboardOptionDto | null>(null);
const choosing = ref(false);
const active = ref(true);
const name = computed(
  () => ({ tasks: '任务', 'work-orders': '工单', products: '产品' })[props.kind],
);
const placeholder = computed(() =>
  props.kind === 'products' ? '编码或名称' : '可输入部分' + name.value + '号',
);

function editText(value: string): void {
  selected.value = null;
  selectedId.value = undefined;
  text.value = value;
  emit('changed');
}

function select(item: DashboardOptionDto | null): void {
  const changed = selectedId.value !== item?.id;
  selected.value = item;
  selectedId.value = item?.id;
  text.value = item ? item.code || item.label || '#' + item.id : undefined;
  choosing.value = false;
  if (changed) emit('changed');
  if (!item) emit('clear');
}
onActivated(() => (active.value = true));
onDeactivated(() => (active.value = false));
</script>
