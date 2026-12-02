<template>
  <div class="owner-field">
    <div class="owner-picker">
      <el-select
        ref="ownerSelect"
        :model-value="ownerId"
        aria-label="负责人"
        clearable
        filterable
        remote
        :reserve-keyword="false"
        placeholder="请选择工单负责人"
        :loading="loading && !options.length"
        :remote-method="searchOwners"
        @update:model-value="ownerId = $event || null"
      >
        <el-option
          v-for="owner in options"
          :key="owner.id"
          :value="owner.id"
          :label="ownerLabel(owner)"
          :disabled="!owner.enabled || failed"
        />
        <el-option
          v-if="selectedOutsideSearch"
          :value="selectedOutsideSearch.id"
          :label="ownerLabel(selectedOutsideSearch)"
          disabled
        />
        <template #empty>
          <div class="candidate-empty">
            {{ failed ? '请刷新负责人候选后重试' : '暂无符合条件的用户' }}
          </div>
        </template>
        <template
          v-if="options.length < total"
          #footer
        >
          <el-button
            link
            type="primary"
            :loading="loading"
            @mousedown.prevent
            @click="loadOwners(loadedPage + 1)"
          >
            加载更多
          </el-button>
        </template>
      </el-select>
      <el-button
        :icon="Refresh"
        :loading="loading"
        aria-label="刷新负责人候选"
        @click="loadOwners(1)"
      />
    </div>
    <p
      v-if="failed"
      class="owner-warning"
      role="status"
    >
      负责人候选未加载，请刷新后再选择。
    </p>
  </div>
</template>

<script setup lang="ts">
import { Refresh } from '@element-plus/icons-vue';
import { computed, onMounted, onScopeDispose, ref, shallowRef, useTemplateRef, watch } from 'vue';
import { listWorkOrderOwnerOptions } from '../../../api/generated/work-orders';
import { showWorkOrderReadError, type WorkOrderPageScope } from './work-order-requests';

type Owner = Awaited<ReturnType<typeof listWorkOrderOwnerOptions>>['data']['items'][number];
type SelectedOwner = Omit<Owner, 'enabled'> & { enabled: boolean | null };

const props = defineProps<{
  originalOwner?: SelectedOwner;
  visible: boolean;
  scope: WorkOrderPageScope;
}>();
const ownerId = defineModel<string | null>({ required: true });
const ownerSelect = useTemplateRef<{ blur: () => void }>('ownerSelect');
const options = shallowRef<Owner[]>([]);
const rememberedOwner = shallowRef<Owner>();
const total = ref(0);
const loadedPage = ref(0);
const keyword = ref('');
const loading = ref(false);
const failed = ref(false);
let request: AbortController | undefined;

const selectedOwner = computed(() => options.value.find((owner) => owner.id === ownerId.value));
const selectedOutsideSearch = computed(() => {
  const id = ownerId.value;
  if (!id || selectedOwner.value) return undefined;
  if (rememberedOwner.value?.id === id) return rememberedOwner.value;
  if (props.originalOwner?.id === id) return props.originalOwner;
  return { id, displayName: id, enabled: null };
});

function ownerLabel(owner: SelectedOwner): string {
  return owner.enabled === false ? `${owner.displayName}（已停用）` : owner.displayName;
}

async function loadOwners(page: number): Promise<void> {
  if (!props.scope.isCurrent()) return;
  request?.abort();
  const current = new AbortController();
  request = current;
  loading.value = true;
  failed.value = false;
  const isLatest = () => request === current && props.scope.isCurrent();
  try {
    const { data } = await listWorkOrderOwnerOptions(
      { keyword: keyword.value || undefined, page, pageSize: 50 },
      { signal: current.signal },
    );
    if (!isLatest()) return;
    if (!Array.isArray(data?.items) || !Number.isInteger(data.total)) {
      throw new Error('Invalid work order owner options');
    }
    if (page === 1) {
      options.value = data.items;
    } else {
      const owners = new Map(options.value.map((owner) => [owner.id, owner]));
      for (const owner of data.items) owners.set(owner.id, owner);
      options.value = Array.from(owners.values());
    }
    loadedPage.value = page;
    total.value = data.total;
  } catch (cause) {
    if (!isLatest()) return;
    failed.value = true;
    showWorkOrderReadError(cause, '负责人候选未加载，请刷新后重试。', props.visible);
  } finally {
    if (isLatest()) loading.value = false;
  }
}

function searchOwners(value: string): void {
  const nextKeyword = [...value.trim()].slice(0, 64).join('');
  if (nextKeyword === keyword.value) return;
  keyword.value = nextKeyword;
  options.value = [];
  total.value = 0;
  loadedPage.value = 0;
  void loadOwners(1);
}

watch(selectedOwner, (owner) => {
  if (owner) rememberedOwner.value = owner;
});
watch(
  () => props.visible,
  (visible) => {
    if (!visible) ownerSelect.value?.blur();
  },
);

onMounted(() => void loadOwners(1));
onScopeDispose(() => {
  const current = request;
  request = undefined;
  current?.abort();
});
</script>

<style scoped>
.owner-field {
  width: 100%;
}
.owner-picker {
  display: flex;
  align-items: flex-start;
  gap: 8px;
}
.owner-picker :deep(.el-select) {
  flex: 1;
  min-width: 0;
}
.owner-warning {
  margin: 4px 0 0;
  color: var(--el-color-warning-dark-2);
  font-size: 12px;
  line-height: 1.6;
}
.candidate-empty {
  padding: 12px;
  color: var(--el-text-color-secondary);
  text-align: center;
}
</style>
