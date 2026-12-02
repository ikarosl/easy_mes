<template>
  <div class="catalog-page">
    <section
      class="query-panel"
      aria-label="物料筛选"
    >
      <el-form
        class="query-form"
        inline
        :model="query"
        @submit.prevent="runSearch"
      >
        <el-form-item label="关键字">
          <el-input
            v-model="query.keyword"
            class="product-keyword"
            maxlength="255"
            placeholder="名称、基础编码或完整编码"
            clearable
          />
        </el-form-item>
        <el-form-item label="分类">
          <CatalogCategorySelect
            v-model="query.categoryId"
            item-kind="material"
            placeholder="全部"
            :active="active"
          />
        </el-form-item>
        <el-form-item label="物料状态">
          <el-select
            v-model="query.status"
            placeholder="全部"
            :value-on-clear="''"
            clearable
          >
            <el-option
              label="启用"
              :value="1"
            />
            <el-option
              label="停用"
              :value="0"
            />
          </el-select>
        </el-form-item>
        <el-form-item class="query-actions">
          <el-button
            type="primary"
            native-type="submit"
            >查询</el-button
          >
          <el-button @click="resetQuery">重置</el-button>
        </el-form-item>
      </el-form>
    </section>

    <section
      class="table-panel"
      aria-label="物料列表"
      :aria-busy="loading"
    >
      <TableToolbar :total="total">
        <template #actions>
          <el-button
            v-if="reviewingList"
            type="primary"
            @click="returnToDraft"
            >继续编辑</el-button
          >
          <el-button
            v-else-if="canCreateMaterial"
            type="primary"
            :icon="Plus"
            :disabled="busy || Boolean(draft)"
            @click="openDraft({ kind: 'create' })"
            >新增物料</el-button
          >
        </template>
        <template #tools>
          <el-button
            text
            :disabled="loading || !expandedIds.length"
            @click="expandedIds = []"
          >
            收起全部
          </el-button>
          <el-button
            text
            :disabled="loading || !items.length"
            @click="expandAll"
          >
            展开所有
          </el-button>
          <el-tooltip
            content="刷新列表"
            placement="top"
          >
            <el-button
              :icon="Refresh"
              text
              circle
              aria-label="刷新列表"
              :loading="loading"
              @click="loadPage"
            />
          </el-tooltip>
        </template>
      </TableToolbar>
      <el-table
        v-loading="loading"
        :data="items"
        row-key="id"
        :expand-row-keys="expandedIds"
        class="data-table"
        :empty-text="listFailed ? '物料列表未加载' : loading ? '正在加载' : '暂无物料'"
        @expand-change="changeExpanded"
      >
        <el-table-column
          type="expand"
          width="48"
        >
          <template #default="{ row }">
            <div
              v-if="expandedIds.includes(row.id)"
              class="expanded-panel"
            >
              <MaterialVariantsPanel
                :key="row.id"
                :material-id="row.id"
                :matched-variant-id="row.matchedVariantId"
                :snapshot-revision="snapshotRevision"
                :active="active && scope.isCurrent()"
                :busy="busy || Boolean(draft)"
                :can-edit-specification="canEditSpecification"
                :can-change-status="canChangeVariantStatus"
                :can-download="canDownload"
                @edit-specification="
                  openDraft({ kind: 'edit-specification', material: row, variant: $event })
                "
                @change-status="toggleStatus"
              />
            </div>
          </template>
        </el-table-column>
        <el-table-column
          label="基础物料"
          min-width="230"
        >
          <template #default="{ row }">
            <div class="product-identity">
              <strong>{{ row.materialCode }}</strong>
              <span>{{ row.materialName }}</span>
            </div>
          </template>
        </el-table-column>
        <el-table-column
          prop="categoryName"
          label="分类"
          min-width="125"
          show-overflow-tooltip
        />
        <el-table-column
          prop="unit"
          label="单位"
          width="90"
          show-overflow-tooltip
        />
        <el-table-column
          prop="variantCount"
          label="版本数"
          width="90"
        />
        <el-table-column
          label="物料状态"
          width="100"
        >
          <template #default="{ row }">
            <el-tag :type="row.status === 1 ? 'success' : 'info'">
              {{ catalogStatusLabel(row.status) }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column
          v-if="canUpdate || canAddVariant || canChangeStatus"
          label="操作"
          :width="actionColumnWidth"
          fixed="right"
        >
          <template #default="{ row }">
            <div class="catalog-row-actions">
              <el-button
                v-if="canUpdate"
                link
                type="primary"
                :disabled="busy || Boolean(draft)"
                @click="openDraft({ kind: 'edit', material: row })"
                >编辑</el-button
              >
              <el-tooltip
                v-if="canAddVariant"
                content="请先启用此物料，再新增版本"
                :disabled="row.status === 1"
              >
                <span>
                  <el-button
                    link
                    type="primary"
                    :disabled="row.status !== 1 || busy || Boolean(draft)"
                    @click="openDraft({ kind: 'add-version', material: row })"
                    >新增版本</el-button
                  >
                </span>
              </el-tooltip>
              <el-button
                v-if="canChangeStatus"
                link
                :type="row.status === 1 ? 'danger' : 'success'"
                :disabled="busy || Boolean(draft)"
                @click="toggleStatus(row)"
                >{{ row.status === 1 ? '停用' : '启用' }}</el-button
              >
            </div>
          </template>
        </el-table-column>
      </el-table>
      <PaginationFooter
        :current-page="currentPage"
        :page-size="pageSize"
        :total="total"
        :disabled="loading"
        total-suffix="种物料"
        @page-change="goToPage"
        @update:page-size="setPageSize"
      />
    </section>

    <MaterialFormDialog
      v-if="draft"
      :active="active && scope.isCurrent()"
      :draft="draft"
      :errors="fieldErrors"
      :existing-material="existingMaterial"
      :notice="saveNotice?.message"
      :reviewing="reviewingList"
      :can-save="canSave"
      :submitting="submitting"
      :uploading="uploading"
      :can-attach="canAttach"
      :can-upload="canUpload"
      :can-download="canDownload"
      @close="closeDraft"
      @review="reviewList"
      @save="saveDraft"
      @clear-error="clearFieldError"
      @select-existing="selectExistingMaterial"
      @uploading="uploading = $event"
    />
  </div>
</template>

<script setup lang="ts">
import { Plus, Refresh } from '@element-plus/icons-vue';
import { computed, reactive, ref, watch } from 'vue';
import type { ListMaterialsParams, MaterialListItemDto } from '../../api/generated/api.schemas';
import { listMaterials } from '../../api/generated/materials';
import PaginationFooter from '../../components/PaginationFooter.vue';
import TableToolbar from '../../components/TableToolbar.vue';
import CatalogCategorySelect from './CatalogCategorySelect.vue';
import { catalogStatusLabel } from './catalog-presentation';
import MaterialFormDialog from './components/MaterialFormDialog.vue';
import MaterialVariantsPanel from './components/MaterialVariantsPanel.vue';
import { useCatalogList, useCatalogPageScope } from './use-catalog-list';
import { useMaterialEditor } from './use-material-editor';

defineOptions({ name: 'MaterialsPage' });

const scope = useCatalogPageScope('product-products', 'product:materials');
const { active, canUpdate, canChangeStatus } = scope;
const query = reactive<{ keyword: string; categoryId: string; status: '' | 0 | 1 }>({
  keyword: '',
  categoryId: '',
  status: '',
});
const {
  items,
  total,
  currentPage,
  pageSize,
  loading,
  listFailed,
  loadPage,
  search,
  changePage,
  changePageSize,
} = useCatalogList<MaterialListItemDto, ListMaterialsParams>(
  scope,
  '物料',
  () => ({
    keyword: query.keyword.trim() || undefined,
    categoryId: query.categoryId || undefined,
    status: query.status === '' ? undefined : query.status,
  }),
  listMaterials,
);
const expandedIds = ref<string[]>([]);
const snapshotRevision = ref(0);
let expandOnNextPage = true;
let expandAfterSave: string | undefined;
watch(items, (materials) => {
  if (loading.value || listFailed.value) return;
  const rowIds = materials.map(({ id }) => id);
  if (expandOnNextPage) {
    const matched = materials
      .filter(({ matchedVariantId }) => matchedVariantId)
      .map(({ id }) => id);
    expandedIds.value = matched.length ? matched : rowIds.slice(0, 1);
    expandOnNextPage = false;
  } else {
    expandedIds.value = expandedIds.value.filter((id) => rowIds.includes(id));
  }
  if (
    expandAfterSave &&
    rowIds.includes(expandAfterSave) &&
    !expandedIds.value.includes(expandAfterSave)
  ) {
    expandedIds.value = [...expandedIds.value, expandAfterSave];
  }
  expandAfterSave = undefined;
  snapshotRevision.value++;
});

const {
  draft,
  fieldErrors,
  saveNotice,
  reviewingList,
  existingMaterial,
  canSave,
  submitting,
  uploading,
  busy,
  canCreateMaterial,
  canAddVariant,
  canChangeVariantStatus,
  canEditSpecification,
  canAttach,
  canUpload,
  canDownload,
  openDraft,
  closeDraft,
  clearFieldError,
  selectExistingMaterial,
  saveDraft,
  reviewList,
  returnToDraft,
  toggleStatus,
} = useMaterialEditor(scope, (materialId) => {
  if (materialId) expandAfterSave = materialId;
  return loadPage();
});
const actionColumnWidth = computed(
  () =>
    38 +
    (canUpdate.value ? 40 : 0) +
    (canAddVariant.value ? 64 : 0) +
    (canChangeStatus.value ? 40 : 0),
);

function runSearch(): void {
  prepareNavigation();
  search();
}

function resetQuery(): void {
  Object.assign(query, { keyword: '', categoryId: '', status: '' });
  runSearch();
}

function prepareNavigation(): void {
  expandOnNextPage = true;
  expandedIds.value = [];
}

function goToPage(value: number): void {
  if (value === currentPage.value) return;
  prepareNavigation();
  changePage(value);
}

function setPageSize(value: number): void {
  if (value === pageSize.value) return;
  prepareNavigation();
  changePageSize(value);
}

function changeExpanded(_row: MaterialListItemDto, rows: MaterialListItemDto[]): void {
  expandedIds.value = rows.map(({ id }) => id);
}

function expandAll(): void {
  expandedIds.value = items.value.map(({ id }) => id);
}
</script>

<style scoped src="./catalog.css"></style>

<style scoped>
.expanded-panel {
  padding: 12px 16px 12px 40px;
}
</style>
