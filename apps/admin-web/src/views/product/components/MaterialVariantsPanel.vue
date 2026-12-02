<template>
  <div
    v-loading="loading"
    class="material-variants-panel"
    :aria-busy="loading"
  >
    <div
      v-if="loading"
      class="loading-placeholder"
      role="status"
    >
      正在加载物料版本…
    </div>
    <div v-else-if="errorMessage">
      <el-alert
        title="物料版本未加载"
        :description="errorMessage"
        type="error"
        :closable="false"
        show-icon
      />
      <el-button
        class="retry-button"
        @click="load"
        >重新加载</el-button
      >
    </div>
    <el-table
      v-else-if="ready"
      :data="variants"
      :row-class-name="rowClassName"
      class="nested-table"
      row-key="id"
      empty-text="暂无物料版本"
    >
      <el-table-column
        label="完整编码"
        min-width="215"
      >
        <template #default="{ row }">
          <strong>{{ row.variantCode }}</strong>
          <el-tag
            v-if="matchedVariantId === row.id"
            class="matched-badge"
            size="small"
            >搜索命中</el-tag
          >
        </template>
      </el-table-column>
      <el-table-column
        prop="majorVersion"
        label="大版本"
        width="85"
      />
      <el-table-column
        prop="minorVersion"
        label="小版本"
        width="85"
      />
      <el-table-column
        label="规格书"
        min-width="230"
      >
        <template #default="{ row }">
          <SpecificationFileList
            :files="specificationFilesFor(row)"
            :active="active"
            :can-download="canDownload"
          />
        </template>
      </el-table-column>
      <el-table-column
        label="版本状态"
        width="95"
      >
        <template #default="{ row }">
          <el-tag :type="row.status === 1 ? 'success' : 'info'">{{
            catalogStatusLabel(row.status)
          }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column
        prop="remark"
        label="备注"
        min-width="140"
        show-overflow-tooltip
      >
        <template #default="{ row }">{{ row.remark || '—' }}</template>
      </el-table-column>
      <el-table-column
        v-if="canEditSpecification || canChangeStatus"
        label="操作"
        width="150"
      >
        <template #default="{ row }">
          <el-button
            v-if="canEditSpecification"
            link
            type="primary"
            :disabled="busy"
            @click="$emit('edit-specification', row)"
            >管理规格文件</el-button
          >
          <el-button
            v-if="canChangeStatus"
            link
            :type="row.status === 1 ? 'danger' : 'success'"
            :disabled="busy"
            @click="$emit('change-status', row)"
            >{{ row.status === 1 ? '停用' : '启用' }}</el-button
          >
        </template>
      </el-table-column>
    </el-table>
  </div>
</template>

<script setup lang="ts">
import { ref, shallowRef, watch } from 'vue';
import type { MaterialVariantDto } from '../../../api/generated/api.schemas';
import { listMaterialVariantsByMaterial } from '../../../api/generated/materials';
import { getRequestError } from '../../../api/http';
import { useLatestReadRequest } from '../../../composables/requests/use-latest-read-request';
import { catalogStatusLabel } from '../catalog-presentation';
import { specificationFilesFor } from '../specification-files';
import SpecificationFileList from './SpecificationFileList.vue';

const props = defineProps<{
  materialId: string;
  snapshotRevision: number;
  matchedVariantId: string | null;
  active: boolean;
  busy: boolean;
  canEditSpecification: boolean;
  canChangeStatus: boolean;
  canDownload: boolean;
}>();
defineEmits<{
  'edit-specification': [variant: MaterialVariantDto];
  'change-status': [variant: MaterialVariantDto];
}>();

const variants = shallowRef<MaterialVariantDto[]>([]);
const loading = ref(false);
const ready = ref(false);
const errorMessage = ref('');
const reads = useLatestReadRequest(() => (loading.value = false));

function rowClassName({ row }: { row: MaterialVariantDto }): string {
  return row.id === props.matchedVariantId ? 'matched-variant' : '';
}

async function load(): Promise<void> {
  if (!props.active || !reads.isActive()) return;
  const { materialId, snapshotRevision } = props;
  const { isCurrent, signal } = reads.begin(
    () =>
      props.active &&
      props.materialId === materialId &&
      props.snapshotRevision === snapshotRevision,
  );
  loading.value = true;
  errorMessage.value = '';
  try {
    const { data } = await listMaterialVariantsByMaterial(materialId, { signal });
    if (!isCurrent()) return;
    if (!Array.isArray(data)) throw new Error('Invalid material variants');
    variants.value = data;
    ready.value = true;
  } catch (cause) {
    if (isCurrent()) errorMessage.value = getRequestError(cause).message;
  } finally {
    if (isCurrent()) loading.value = false;
  }
}

watch(
  [() => props.materialId, () => props.snapshotRevision],
  () => {
    ready.value = false;
    errorMessage.value = '';
    void load();
  },
  { immediate: true },
);
watch(
  () => props.active,
  (active) => {
    if (active && !ready.value && !errorMessage.value && !loading.value) void load();
  },
  { flush: 'post' },
);
</script>

<style scoped>
.loading-placeholder {
  min-height: 84px;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--el-text-color-secondary);
}
.retry-button {
  margin-top: 12px;
}
.nested-table {
  border-radius: 6px;
}
.nested-table :deep(.el-table__header th) {
  height: 48px;
  background: var(--el-fill-color-light);
  color: var(--el-text-color-primary);
  font-weight: 600;
}
.nested-table :deep(.matched-variant) {
  --el-table-tr-bg-color: var(--el-color-primary-light-9);
}
.matched-badge {
  margin-left: 8px;
}
</style>
