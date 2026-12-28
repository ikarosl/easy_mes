<template>
  <div class="catalog-page">
    <section
      class="query-panel"
      aria-label="分类筛选"
    >
      <el-form
        class="query-form"
        inline
        :model="query"
        @submit.prevent="search"
      >
        <el-form-item label="分类编码">
          <el-input
            v-model="query.categoryCode"
            v-bind="textLimit(catalogTextLengths.categoryCodeQuery)"
            placeholder="请输入分类编码"
            clearable
          />
        </el-form-item>
        <el-form-item label="分类名称">
          <el-input
            v-model="query.categoryName"
            v-bind="textLimit(catalogTextLengths.categoryNameQuery)"
            placeholder="请输入分类名称"
            clearable
          />
        </el-form-item>
        <el-form-item label="状态">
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
      aria-label="分类列表"
      :aria-busy="loading"
    >
      <TableToolbar>
        <template #actions>
          <el-button
            v-if="reviewingList"
            type="primary"
            @click="returnToDraft"
            >继续编辑</el-button
          >
          <el-button
            v-else-if="canCreate"
            type="primary"
            :icon="Plus"
            :disabled="busy || Boolean(draft)"
            @click="openDraft()"
          >
            新增分类
          </el-button>
        </template>
        <template #tools>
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
        :empty-text="listFailed ? '分类列表未加载' : loading ? '正在加载' : '暂无分类'"
        class="data-table"
        row-key="id"
      >
        <el-table-column
          prop="categoryCode"
          label="分类编码"
          min-width="140"
          show-overflow-tooltip
        />
        <el-table-column
          prop="categoryName"
          label="分类名称"
          min-width="160"
          show-overflow-tooltip
        />
        <el-table-column
          label="对象类型"
          width="120"
        >
          <template #default="{ row }">{{ itemKindLabels[row.itemKind as CategoryKind] }}</template>
        </el-table-column>
        <el-table-column
          label="状态"
          width="100"
        >
          <template #default="{ row }">
            <el-tag
              :type="row.status === 1 ? 'success' : 'info'"
              effect="light"
            >
              {{ catalogStatusLabel(row.status) }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column
          label="更新时间"
          min-width="180"
        >
          <template #default="{ row }">{{ catalogDateTime(row.updatedAt) }}</template>
        </el-table-column>
        <el-table-column
          label="操作"
          :width="actionColumnWidth"
          fixed="right"
        >
          <template #default="{ row }">
            <div class="catalog-row-actions">
              <el-button
                link
                type="primary"
                :disabled="Boolean(loadingCategoryId)"
                @click="detail = row"
                >查看</el-button
              >
              <el-button
                v-if="canUpdate"
                link
                type="primary"
                :loading="loadingCategoryId === row.id"
                :disabled="busy || Boolean(draft)"
                @click="editCategory(row.id)"
              >
                编辑
              </el-button>
              <el-button
                v-if="canChangeStatus"
                link
                :type="row.status === 1 ? 'danger' : 'success'"
                :loading="changingStatusId === row.id"
                :disabled="busy || Boolean(draft)"
                @click="toggleStatus(row)"
              >
                {{ row.status === 1 ? '停用' : '启用' }}
              </el-button>
            </div>
          </template>
        </el-table-column>
      </el-table>

      <PaginationFooter
        :total="total"
        :current-page="currentPage"
        :page-size="pageSize"
        :disabled="loading"
        @update:page-size="changePageSize"
        @page-change="changePage"
      />
    </section>

    <CatalogFormDialog
      v-if="draft"
      :visible="active && !reviewingList"
      :title="draft.row ? '编辑分类' : '新增分类'"
      width="min(560px, calc(100% - 32px))"
      label-width="96px"
      :submitting="submitting"
      :notice="saveNotice?.message"
      :can-save="canSave"
      @close="closeDraft"
      @save="saveDraft"
      @review="reviewList"
    >
      <el-form-item
        label="对象类型"
        :error="fieldErrors.itemKind"
        required
      >
        <div>
          <el-radio-group
            v-model="draft.fields.itemKind"
            :disabled="Boolean(draft.row && kindBlockedReason)"
            @change="clearFieldError('itemKind')"
          >
            <el-radio
              v-for="(label, value) in itemKindLabels"
              :key="value"
              :value="value"
              >{{ label }}</el-radio
            >
          </el-radio-group>
          <InlineHint v-if="draft.row && kindBlockedReason">{{ kindBlockedReason }}</InlineHint>
        </div>
      </el-form-item>
      <el-form-item
        label="分类编码"
        :error="fieldErrors.categoryCode"
        required
      >
        <el-input
          v-model="draft.fields.categoryCode"
          v-bind="textLimit(catalogTextLengths.categoryCode)"
          placeholder="请输入分类编码"
          @input="clearFieldError('categoryCode')"
        />
      </el-form-item>
      <el-form-item
        label="分类名称"
        :error="fieldErrors.categoryName"
        required
      >
        <el-input
          v-model="draft.fields.categoryName"
          v-bind="textLimit(catalogTextLengths.categoryName)"
          placeholder="请输入分类名称"
          @input="clearFieldError('categoryName')"
        />
      </el-form-item>
      <el-form-item label="状态">
        <span v-if="draft.row">{{ catalogStatusLabel(draft.row.status) }}</span>
        <el-switch
          v-else
          v-model="draft.fields.enabled"
          active-text="启用"
          inactive-text="停用"
        />
      </el-form-item>
      <el-form-item
        label="备注"
        :error="fieldErrors.remark"
      >
        <el-input
          v-model="draft.fields.remark"
          v-bind="textLimit(catalogTextLengths.remark)"
          type="textarea"
          show-word-limit
          :rows="3"
          placeholder="可填写分类说明"
          @input="clearFieldError('remark')"
        />
      </el-form-item>
    </CatalogFormDialog>

    <RouteDialog
      v-if="detail"
      :model-value="active"
      title="分类详情"
      width="min(560px, calc(100% - 32px))"
      :before-close="closeDetail"
    >
      <el-descriptions
        :column="2"
        class="category-summary"
        border
      >
        <el-descriptions-item label="分类编码">{{ detail.categoryCode }}</el-descriptions-item>
        <el-descriptions-item label="分类名称">{{ detail.categoryName }}</el-descriptions-item>
        <el-descriptions-item label="对象类型">{{
          itemKindLabels[detail.itemKind]
        }}</el-descriptions-item>
        <el-descriptions-item label="状态">{{
          catalogStatusLabel(detail.status)
        }}</el-descriptions-item>
        <el-descriptions-item
          label="更新时间"
          :span="2"
          >{{ catalogDateTime(detail.updatedAt) }}</el-descriptions-item
        >
        <el-descriptions-item
          label="备注"
          :span="2"
          >{{ detail.remark || '—' }}</el-descriptions-item
        >
      </el-descriptions>
    </RouteDialog>
  </div>
</template>

<script setup lang="ts">
import { textLimit } from '../../text-limit';
import { Plus, Refresh } from '@element-plus/icons-vue';
import { ElMessage } from 'element-plus';
import { computed, reactive, shallowRef } from 'vue';
import type {
  ListProductCategoriesParams,
  ProductCategoryDto,
  SavedProductCategoryDto,
} from '../../api/generated/api.schemas';
import {
  createProductCategory,
  getProductCategory,
  listProductCategories,
  setProductCategoryStatus,
  updateProductCategory,
} from '../../api/generated/product-categories';
import { getRequestError } from '../../api/http';
import InlineHint from '../../components/InlineHint.vue';
import PaginationFooter from '../../components/PaginationFooter.vue';
import RouteDialog from '../../components/RouteDialog.vue';
import TableToolbar from '../../components/TableToolbar.vue';
import { useLatestReadRequest } from '../../composables/requests/use-latest-read-request';
import CatalogFormDialog from './CatalogFormDialog.vue';
import {
  catalogDateTime,
  catalogStatusLabel,
  catalogTextLengths,
  checkCatalogText,
} from './catalog-presentation';
import { useCatalogActions } from './use-catalog-actions';
import { canShowCatalogError, useCatalogList, useCatalogPageScope } from './use-catalog-list';

defineOptions({ name: 'ProductCategoriesPage' });

type CategoryKind = ProductCategoryDto['itemKind'];
const itemKindLabels: Record<CategoryKind, string> = { finished_product: '产品', material: '物料' };

interface CategoryFields {
  categoryCode: string;
  categoryName: string;
  itemKind: CategoryKind | undefined;
  enabled: boolean;
  remark: string;
}

const scope = useCatalogPageScope('product-categories', 'product:categories');
const { active, canCreate, canUpdate, canChangeStatus } = scope;
const actionColumnWidth = computed(
  () => 72 + (canUpdate.value ? 48 : 0) + (canChangeStatus.value ? 48 : 0),
);
const query = reactive<{ categoryCode: string; categoryName: string; status: '' | 0 | 1 }>({
  categoryCode: '',
  categoryName: '',
  status: '',
});
const detail = shallowRef<ProductCategoryDto>();
const loadingCategoryId = shallowRef<string>();
const editReads = useLatestReadRequest(() => (loadingCategoryId.value = undefined));
const kindBlockedReason = shallowRef<string | null>(null);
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
} = useCatalogList<ProductCategoryDto, ListProductCategoriesParams>(
  scope,
  '分类',
  () => ({
    categoryCode: query.categoryCode.trim() || undefined,
    categoryName: query.categoryName.trim() || undefined,
    status: query.status === '' ? undefined : query.status,
  }),
  listProductCategories,
);

const {
  draft,
  fieldErrors,
  saveNotice,
  reviewingList,
  canSave,
  submitting,
  busy,
  changingStatusId,
  openDraft,
  closeDraft,
  clearFieldError,
  saveDraft,
  reviewList,
  returnToDraft,
  toggleStatus,
} = useCatalogActions<ProductCategoryDto, CategoryFields, SavedProductCategoryDto>(scope, {
  label: '分类',
  draftPending: () => loadingCategoryId.value !== undefined,
  disableDescription:
    '停用后，新增或编辑资料时无法选择此分类。若为产品分类，直接归入它的产品也会从工单选项中移除。可重新启用。',
  recordLabel: (row) => `分类「${row.categoryName}（${row.categoryCode}）」`,
  makeFields(row) {
    return {
      categoryCode: row?.categoryCode ?? '',
      categoryName: row?.categoryName ?? '',
      itemKind: row?.itemKind,
      enabled: row ? row.status === 1 : true,
      remark: row?.remark ?? '',
    };
  },
  validate(fields) {
    const errors: Partial<Record<keyof CategoryFields, string>> = {};
    if (!fields.itemKind) errors.itemKind = '请选择对象类型。';
    const codeError = checkCatalogText(
      fields.categoryCode,
      '分类编码',
      catalogTextLengths.categoryCode,
    );
    const nameError = checkCatalogText(
      fields.categoryName,
      '分类名称',
      catalogTextLengths.categoryName,
    );
    if (codeError) errors.categoryCode = codeError;
    if (nameError) errors.categoryName = nameError;
    return errors;
  },
  fieldFailure(error) {
    if (error.code === 'PRODUCT_CATEGORY_CODE_TAKEN')
      return { categoryCode: '此分类编码已使用，请输入其他编码。' };
    if (error.code === 'PRODUCT_CATEGORY_KIND_IN_USE' && draft.value?.row) {
      draft.value.fields.itemKind = draft.value.row.itemKind;
      kindBlockedReason.value = error.message;
      return { itemKind: '分类未保存。已恢复原对象类型，请核对后重新保存。' };
    }
  },
  save(fields, row, options) {
    const payload = {
      itemKind: fields.itemKind!,
      categoryCode: fields.categoryCode.trim(),
      categoryName: fields.categoryName.trim(),
      remark: fields.remark.trim() || null,
    };
    return row
      ? updateProductCategory(row.id, { ...payload, version: row.version }, options)
      : createProductCategory({ ...payload, status: fields.enabled ? 1 : 0 }, options);
  },
  setStatus: setProductCategoryStatus,
  refreshList: loadPage,
});

async function editCategory(id: string): Promise<void> {
  if (busy.value || draft.value || !canUpdate.value) return;
  const { signal, isCurrent } = editReads.begin(scope.isCurrent);
  loadingCategoryId.value = id;
  try {
    const { data } = await getProductCategory(id, { signal, skipErrorHandling: true });
    if (!isCurrent()) return;
    if (data?.id !== id) throw new Error('Invalid category');
    kindBlockedReason.value = data.itemKindChangeBlockedReason;
    editReads.invalidate();
    openDraft(data);
  } catch (cause) {
    if (!isCurrent()) return;
    editReads.invalidate();
    const error = getRequestError(cause);
    if (error.status === 403) scope.rejectViewPermission();
    else if (canShowCatalogError(error)) ElMessage.error('分类详情未加载，请重新点击编辑。');
  }
}

function resetQuery(): void {
  query.categoryCode = '';
  query.categoryName = '';
  query.status = '';
  search();
}

function closeDetail(): void {
  detail.value = undefined;
}
</script>

<style scoped src="./catalog.css"></style>
