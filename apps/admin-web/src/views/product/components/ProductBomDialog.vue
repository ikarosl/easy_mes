<template>
  <RouteDialog
    :model-value="visible"
    :title="canEdit ? '配置产品物料清单' : '产品物料清单'"
    width="min(860px, calc(100% - 32px))"
    :show-close="!submitting"
    :close-on-press-escape="!submitting"
    :before-close="close"
  >
    <el-alert
      v-if="readError"
      :title="readError"
      type="error"
      show-icon
      :closable="false"
      class="bom-message"
    />
    <SubmissionNotice
      :message="saveError"
      :unconfirmed="unconfirmed"
      :retryable="canEdit && retryable"
      :busy="submitting || loading"
      class="bom-message"
      @retry="retry"
    />
    <div class="bom-header">
      <div class="bom-identity">
        <strong>{{ product.itemCode }}</strong>
        <span>{{ product.productName }}</span>
      </div>
      <div class="bom-actions">
        <el-button
          v-if="readError || needsReload"
          :loading="loading"
          @click="reload"
          >重新加载物料清单</el-button
        >
        <template v-if="canEdit">
          <el-button
            :icon="Refresh"
            :loading="materials.loading.value"
            :disabled="!editable"
            @click="materials.open"
            >刷新物料</el-button
          >
          <el-button
            type="primary"
            :icon="Plus"
            :disabled="!editable || rows.length >= lineMax"
            :title="rows.length >= lineMax ? `最多添加 ${lineMax} 行物料` : undefined"
            @click="addRow"
            >添加已有物料</el-button
          >
        </template>
      </div>
    </div>

    <el-table
      v-loading="loading"
      class="material-table"
      :data="rows"
      row-key="key"
      max-height="56vh"
      :empty-text="readError ? '物料清单未加载' : loaded ? '尚未配置物料清单' : '正在加载'"
    >
      <el-table-column
        label="物料"
        min-width="280"
      >
        <template #default="{ row, $index }">
          <el-form-item
            v-if="canEdit"
            class="bom-field"
            :error="row.materialError"
          >
            <RemoteSearchSelect
              :model-value="row.material?.materialId ?? null"
              :aria-label="`第 ${$index + 1} 行物料`"
              :options="materialOptions"
              :missing-selection-label="row.material ? materialLabel(row.material) : undefined"
              :loading="materials.loading.value"
              :error="materials.failed.value"
              :has-more="materials.hasMore.value"
              :disabled="!editable"
              placeholder="请选择物料"
              empty-text="暂无可选物料"
              paginated
              @update:model-value="selectMaterial(row, $event)"
              @open="materials.open"
              @search="materials.search"
              @refresh="materials.refresh"
              @load-more="materials.loadMore"
            />
          </el-form-item>
          <span v-else>{{ row.material ? materialLabel(row.material) : '—' }}</span>
        </template>
      </el-table-column>
      <el-table-column
        label="单位"
        width="80"
      >
        <template #default="{ row }">
          {{ row.material?.unit ?? '—' }}
        </template>
      </el-table-column>
      <el-table-column
        label="规格参数"
        min-width="200"
      >
        <template #default="{ row }">
          <el-tooltip
            v-if="row.material?.specValues?.rows.length"
            :popper-style="{ maxWidth: '480px', whiteSpace: 'normal', overflowWrap: 'anywhere' }"
            placement="top"
          >
            <template #content>{{ formatSpecSummary(row.material.specValues) }}</template>
            <div class="bom-spec-summary">{{ formatSpecSummary(row.material.specValues) }}</div>
          </el-tooltip>
          <span v-else>—</span>
        </template>
      </el-table-column>
      <el-table-column
        label="单耗"
        width="160"
      >
        <template #default="{ row, $index }">
          <el-form-item
            v-if="canEdit"
            class="bom-field"
            :error="row.quantityError"
          >
            <el-input-number
              :model-value="readQuantity(row.quantity)"
              :min="1"
              :max="quantityMax"
              :step="1"
              :precision="0"
              controls-position="right"
              inputmode="numeric"
              :aria-label="`第 ${$index + 1} 行单耗`"
              :disabled="!editable || row.material?.selectable === false"
              :formatter="() => row.quantity"
              :parser="(input: string) => parseQuantityInput(row, input)"
              @update:model-value="stepQuantity(row, $event)"
            />
          </el-form-item>
          <span v-else>{{ row.quantity }}</span>
        </template>
      </el-table-column>
      <el-table-column
        v-if="canEdit"
        label="操作"
        width="90"
      >
        <template #default="{ $index }">
          <el-button
            link
            type="danger"
            :aria-label="`移除第 ${$index + 1} 行物料`"
            :disabled="!editable"
            @click="rows.splice($index, 1)"
            >移除</el-button
          >
        </template>
      </el-table-column>
    </el-table>

    <template #footer>
      <el-button
        :disabled="submitting"
        @click="close"
        >{{ canEdit ? '取消' : '关闭' }}</el-button
      >
      <el-button
        v-if="canEdit"
        type="primary"
        :loading="submitting"
        :disabled="!editable || !dirty"
        @click="saveBom"
        >保存物料清单</el-button
      >
    </template>
  </RouteDialog>
</template>

<script setup lang="ts">
import { Plus, Refresh } from '@element-plus/icons-vue';
import { ElMessage } from 'element-plus';
import { computed, ref } from 'vue';
import type { ProductDto } from '../../../api/generated/api.schemas';
import {
  getProductBom,
  listBomMaterialOptions,
  updateProductBom,
} from '../../../api/generated/products';
import { ApiRequestError, getRequestError } from '../../../api/http';
import RemoteSearchSelect from '../../../components/RemoteSearchSelect.vue';
import RouteDialog from '../../../components/RouteDialog.vue';
import SubmissionNotice from '../../../components/requests/SubmissionNotice.vue';
import { useBomDialog } from '../../../composables/use-bom-dialog';
import { usePagedSearchOptions } from '../../../composables/use-paged-search-options';
import { formatSpecSummary } from '../catalog-presentation';
import { canShowCatalogError } from '../use-catalog-list';

const props = defineProps<{
  product: ProductDto;
  visible: boolean;
  canEdit: boolean;
  current: () => boolean;
}>();
const emit = defineEmits<{ close: []; saved: [] }>();

type ProductBom = Awaited<ReturnType<typeof getProductBom>>['data'];
type MaterialOption = Awaited<ReturnType<typeof listBomMaterialOptions>>['data']['items'][number];
type SelectedMaterial = MaterialOption & { selectable?: boolean };

interface BomRow {
  key: number;
  material: SelectedMaterial | null;
  quantity: string;
  materialError?: string;
  quantityError?: string;
}

const quantityMax = 99_999_999;
const lineMax = 200;
const rows = ref<BomRow[]>([]);
const version = ref<number>();
const baseline = ref('');
let nextKey = 0;
const fingerprint = () =>
  JSON.stringify(
    rows.value.map((row) => [row.material?.materialId, readQuantity(row.quantity) ?? row.quantity]),
  );
const dirty = computed(() => version.value !== undefined && fingerprint() !== baseline.value);
const current = () => props.visible && props.current();

const {
  loading,
  loaded,
  readError,
  saveError,
  needsReload,
  unconfirmed,
  retryable,
  submitting,
  editable,
  reload,
  close,
  save,
  retry,
} = useBomDialog<ProductBom, ProductBom>({
  label: '物料清单',
  routeName: 'product-products',
  visible: () => props.visible,
  current: props.current,
  dirty: () => dirty.value,
  async read(signal) {
    const { data } = await getProductBom(props.product.id, { signal, skipErrorHandling: true });
    if (!matchesBom(data)) throw new ApiRequestError('物料清单响应不完整。');
    return data;
  },
  apply(bom) {
    rows.value = bom.lines.map((line) => ({
      key: nextKey++,
      material: line,
      quantity: String(line.quantityPerUnit),
    }));
    version.value = bom.version;
    baseline.value = fingerprint();
  },
  close: () => emit('close'),
  resultMatches: matchesBom,
  saved: () => emit('saved'),
});

const materials = usePagedSearchOptions<MaterialOption & { id: string }>({
  active: () => current() && props.canEdit,
  keywordLimit: 255,
  async fetchPage(query, signal) {
    const { data } = await listBomMaterialOptions(query, { signal, skipErrorHandling: true });
    return {
      items: data.items.map((material) => ({ ...material, id: material.materialId })),
      total: data.total,
    };
  },
  onError(cause) {
    if (current() && canShowCatalogError(getRequestError(cause))) {
      ElMessage.error({ message: '物料候选未加载，请重试。', grouping: true });
    }
  },
});
const materialOptions = computed(() =>
  materials.items.value.map((material) => ({
    value: material.materialId,
    label: materialLabel(material),
  })),
);

function matchesBom(bom: ProductBom): boolean {
  return (
    bom?.productId === props.product.id && Number.isInteger(bom.version) && Array.isArray(bom.lines)
  );
}

function materialLabel(material: SelectedMaterial): string {
  const label = `${material.materialCode} / ${material.materialName}`;
  return material.selectable === false ? `${label}（当前不可选）` : label;
}

function addRow(): void {
  rows.value.push({ key: nextKey++, material: null, quantity: '1' });
}

function selectMaterial(row: BomRow, materialId: string | null): void {
  if (materialId === null) row.material = null;
  else {
    const selected = materials.items.value.find((material) => material.materialId === materialId);
    if (selected) row.material = selected;
  }
  row.materialError = undefined;
}

function readQuantity(raw: string): number | null {
  const text = raw.trim();
  const quantity = Number(text);
  return /^\d+$/u.test(text) && quantity >= 1 && quantity <= quantityMax ? quantity : null;
}

function parseQuantityInput(row: BomRow, text: string): string {
  row.quantity = text;
  row.quantityError = undefined;
  return readQuantity(text) === null ? '' : text;
}

function stepQuantity(row: BomRow, quantity: number | null | undefined): void {
  if (quantity != null && quantity !== readQuantity(row.quantity)) {
    row.quantity = String(quantity);
    row.quantityError = undefined;
  }
}

async function saveBom(): Promise<void> {
  if (!props.canEdit || !editable.value || !dirty.value || version.value === undefined) return;
  const materialIds = new Set<string>();
  const lines = [];
  for (const row of rows.value) {
    const materialId = row.material?.materialId;
    const quantityPerUnit = readQuantity(row.quantity);
    row.materialError = !materialId
      ? '请选择物料。'
      : row.material?.selectable === false
        ? '物料或直属分类已停用，请启用、更换或移除。'
        : materialIds.has(materialId)
          ? '同一物料只能添加一次。'
          : undefined;
    row.quantityError =
      quantityPerUnit === null
        ? `请输入 1 至 ${quantityMax.toLocaleString('zh-CN')} 的整数。`
        : undefined;
    if (materialId) materialIds.add(materialId);
    if (materialId && !row.materialError && quantityPerUnit !== null) {
      lines.push({ materialId, quantityPerUnit });
    }
  }
  if (lines.length !== rows.value.length) return;
  const payload = { version: version.value, lines };
  await save((options) => updateProductBom(props.product.id, payload, options));
}
</script>

<style scoped>
.bom-header,
.bom-identity,
.bom-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}
.bom-header {
  justify-content: space-between;
  margin-bottom: 12px;
}
.bom-message {
  margin-bottom: 12px;
}
.bom-identity span {
  color: var(--el-text-color-regular);
}
.bom-actions :deep(.el-button + .el-button) {
  margin-left: 0;
}
.material-table :deep(.el-input-number) {
  width: 100%;
}
.bom-spec-summary {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.bom-field {
  margin: 0;
}
.bom-field :deep(.el-form-item__error) {
  position: static;
}
</style>
