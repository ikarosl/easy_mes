<template>
  <div class="catalog-page">
    <section
      class="query-panel"
      aria-label="产品筛选"
    >
      <el-form
        class="query-form"
        inline
        :model="query"
        @submit.prevent="search"
      >
        <el-form-item label="关键字">
          <el-input
            v-model="query.keyword"
            class="product-keyword"
            maxlength="255"
            placeholder="名称或产品编码"
            clearable
          />
        </el-form-item>
        <el-form-item label="分类">
          <CatalogCategorySelect
            v-model="query.categoryId"
            placeholder="全部"
            :active="active"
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
      aria-label="产品列表"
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
            新增产品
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
        :empty-text="listFailed ? '产品列表未加载' : loading ? '正在加载' : '暂无产品'"
        class="data-table"
        row-key="id"
      >
        <el-table-column
          label="产品"
          min-width="200"
        >
          <template #default="{ row }">
            <div class="product-identity">
              <strong>{{ row.productName }}</strong>
              <span class="product-code">{{ row.itemCode }}</span>
            </div>
          </template>
        </el-table-column>
        <el-table-column
          label="规格摘要"
          min-width="180"
        >
          <template #default="{ row }">
            <el-tooltip
              :content="specSummaries.get(row.id)"
              :disabled="!row.specValues.rows.length"
              :show-after="300"
              :popper-style="{ maxWidth: '480px', whiteSpace: 'normal', overflowWrap: 'anywhere' }"
              placement="top"
            >
              <div class="product-spec-summary">{{ specSummaries.get(row.id) }}</div>
            </el-tooltip>
          </template>
        </el-table-column>
        <el-table-column
          prop="categoryName"
          label="分类"
          min-width="120"
          show-overflow-tooltip
        />
        <el-table-column
          prop="unit"
          label="单位"
          min-width="80"
          show-overflow-tooltip
        />
        <el-table-column
          label="状态"
          min-width="80"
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
          label="操作"
          :width="actionColumnWidth"
          fixed="right"
        >
          <template #default="{ row }">
            <div class="catalog-row-actions">
              <el-button
                link
                type="primary"
                @click="detail = row"
                >详情</el-button
              >
              <el-button
                v-if="canUpdate"
                link
                type="primary"
                :disabled="busy || Boolean(draft)"
                @click="openDraft(row)"
              >
                编辑
              </el-button>
              <el-button
                link
                type="primary"
                :disabled="busy || Boolean(draft)"
                @click="bomProduct = row"
              >
                物料清单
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
        :current-page="currentPage"
        :page-size="pageSize"
        :disabled="loading"
        :total="total"
        @update:page-size="changePageSize"
        @page-change="changePage"
      />
    </section>

    <CatalogFormDialog
      v-if="draft"
      :visible="active && !reviewingList"
      :title="draft.row ? '编辑产品' : '新增产品'"
      width="min(860px, calc(100% - 32px))"
      label-width="104px"
      :submitting="submitting"
      :pending="uploadingSpecifications"
      :notice="saveNotice?.message"
      :can-save="canSave"
      @close="closeDraft"
      @save="saveDraft"
      @review="reviewList"
    >
      <section
        class="form-section"
        aria-label="基础信息"
      >
        <h3 class="form-section-title">基础信息</h3>
        <div class="form-grid">
          <el-form-item
            label="产品编码"
            :error="fieldErrors.itemCode"
            required
          >
            <el-input
              v-model="draft.fields.itemCode"
              :maxlength="catalogTextLengths.itemCode"
              :disabled="Boolean(draft.row)"
              placeholder="请输入产品编码"
              @input="clearFieldError('itemCode')"
            />
          </el-form-item>
          <el-form-item
            label="产品名称"
            :error="fieldErrors.productName"
            required
          >
            <el-input
              v-model="draft.fields.productName"
              :maxlength="catalogTextLengths.productName"
              placeholder="请输入产品名称"
              @input="clearFieldError('productName')"
            />
          </el-form-item>
          <el-form-item
            label="分类"
            :error="fieldErrors.categoryId"
            required
          >
            <CatalogCategorySelect
              v-model="draft.fields.categoryId"
              placeholder="请选择分类"
              :active="active && !reviewingList"
              :known-category="draftCategory"
              enabled-only
              @update:model-value="clearFieldError('categoryId')"
            />
          </el-form-item>
          <el-form-item
            label="单位"
            :error="fieldErrors.unit"
            required
          >
            <el-input
              v-model="draft.fields.unit"
              :maxlength="catalogTextLengths.unit"
              :disabled="Boolean(draft.row)"
              placeholder="pcs"
              @input="clearFieldError('unit')"
            />
          </el-form-item>
          <el-form-item
            label="获取方式"
            required
          >
            <el-select v-model="draft.fields.acquireMethod">
              <el-option
                v-for="(label, value) in acquireMethodLabels"
                :key="value"
                :label="label"
                :value="value"
              />
            </el-select>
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
        </div>
      </section>

      <el-form-item
        label="规格书"
        :error="fieldErrors.specificationFiles"
      >
        <SpecificationUpload
          v-model="draft.fields.specificationFiles"
          :active="active && !reviewingList && scope.isCurrent()"
          :disabled="submitting"
          :can-attach="canAttachSpecifications"
          :can-upload="canUploadSpecifications"
          :can-download="canDownloadSpecifications"
          @update:model-value="clearFieldError('specificationFiles')"
          @uploading="uploadingSpecifications = $event"
        />
      </el-form-item>

      <section
        class="form-section"
        aria-label="规格参数"
      >
        <h3 class="form-section-title">规格参数</h3>
        <ProductSpecifications
          v-model="draft.fields.specValues"
          :disabled="submitting"
          @update:model-value="clearFieldError('specValues')"
        />
        <p
          v-if="fieldErrors.specValues"
          class="spec-error"
          role="alert"
        >
          {{ fieldErrors.specValues }}
        </p>
      </section>

      <h3 class="form-section-title">备注说明</h3>
      <el-form-item
        label="备注"
        :error="fieldErrors.remark"
      >
        <el-input
          v-model="draft.fields.remark"
          type="textarea"
          :rows="3"
          :maxlength="catalogTextLengths.remark"
          placeholder="可填写产品说明"
          @input="clearFieldError('remark')"
        />
      </el-form-item>
    </CatalogFormDialog>

    <ProductBomDialog
      v-if="bomProduct"
      :key="bomProduct.id"
      :product="bomProduct"
      :visible="active"
      :current="scope.isCurrent"
      :can-edit="canUpdate"
      @close="bomProduct = undefined"
      @saved="onBomSaved"
    />

    <RouteDialog
      v-if="detail"
      :model-value="active"
      title="产品详情"
      width="min(860px, calc(100% - 32px))"
      :before-close="closeDetail"
    >
      <el-descriptions
        :column="2"
        class="product-summary"
        :label-width="100"
        border
      >
        <el-descriptions-item label="产品编码">{{ detail.itemCode }}</el-descriptions-item>
        <el-descriptions-item label="产品名称">{{ detail.productName }}</el-descriptions-item>
        <el-descriptions-item label="对象类型">产品</el-descriptions-item>
        <el-descriptions-item label="产品分类">{{ detail.categoryName }}</el-descriptions-item>
        <el-descriptions-item label="获取方式">{{
          acquireMethodLabels[detail.acquireMethod]
        }}</el-descriptions-item>
        <el-descriptions-item label="单位">{{ detail.unit }}</el-descriptions-item>
        <el-descriptions-item
          label="状态"
          :span="2"
          >{{ catalogStatusLabel(detail.status) }}</el-descriptions-item
        >
        <el-descriptions-item
          label="规格书"
          :span="2"
        >
          <SpecificationFileList
            :files="detailSpecificationFiles"
            :active="active && scope.isCurrent()"
            :can-download="canDownloadSpecifications"
          />
        </el-descriptions-item>
        <el-descriptions-item
          label="备注"
          :span="2"
          >{{ detail.remark || '—' }}</el-descriptions-item
        >
      </el-descriptions>
      <section
        class="detail-specs"
        aria-label="规格参数"
      >
        <h3 class="form-section-title">规格参数</h3>
        <ProductSpecifications
          :model-value="detail.specValues"
          readonly
        />
      </section>
    </RouteDialog>
  </div>
</template>

<script setup lang="ts">
import { Plus, Refresh } from '@element-plus/icons-vue';
import { SPECIFICATION_FILE_MAX_COUNT } from '@mes/utils';
import { ElMessage } from 'element-plus';
import { computed, reactive, ref, shallowRef } from 'vue';
import type {
  ListProductsParams,
  ProductDto,
  ProductSpecValuesDto,
} from '../../api/generated/api.schemas';
import {
  createProduct,
  listProducts,
  setProductStatus,
  updateProduct,
} from '../../api/generated/products';
import PaginationFooter from '../../components/PaginationFooter.vue';
import RouteDialog from '../../components/RouteDialog.vue';
import TableToolbar from '../../components/TableToolbar.vue';
import type { TechnicalFile } from '../../composables/use-technical-file-actions';
import { useAuthStore } from '../../stores/auth';
import CatalogCategorySelect from './CatalogCategorySelect.vue';
import CatalogFormDialog from './CatalogFormDialog.vue';
import ProductSpecifications from './ProductSpecifications.vue';
import ProductBomDialog from './components/ProductBomDialog.vue';
import SpecificationFileList from './components/SpecificationFileList.vue';
import SpecificationUpload from './components/SpecificationUpload.vue';
import {
  acquireMethodLabels,
  catalogStatusLabel,
  catalogTextLengths,
  checkCatalogText,
  formatSpecSummary,
} from './catalog-presentation';
import { changedSpecificationFileIds, specificationFilesFor } from './specification-files';
import { useCatalogActions } from './use-catalog-actions';
import { useCatalogList, useCatalogPageScope } from './use-catalog-list';

defineOptions({ name: 'ProductsPage' });

interface ProductFields {
  itemCode: string;
  productName: string;
  categoryId: string;
  unit: string;
  acquireMethod: ProductDto['acquireMethod'];
  specValues: ProductSpecValuesDto;
  specificationFiles: TechnicalFile[];
  enabled: boolean;
  remark: string;
}

const scope = useCatalogPageScope('product-products', 'product:products');
const { active, canCreate, canUpdate, canChangeStatus } = scope;
const auth = useAuthStore();
const canAttachSpecifications = computed(() => auth.hasPermission('product:files:attach'));
const canUploadSpecifications = computed(
  () => canAttachSpecifications.value && auth.hasPermission('product:files:upload'),
);
const canDownloadSpecifications = computed(() => auth.hasPermission('product:files:download'));
const uploadingSpecifications = ref(false);
const actionColumnWidth = computed(
  () => 150 + (canUpdate.value ? 48 : 0) + (canChangeStatus.value ? 48 : 0),
);
const query = reactive<{ keyword: string; categoryId: string; status: '' | 0 | 1 }>({
  keyword: '',
  categoryId: '',
  status: '',
});
const detail = shallowRef<ProductDto>();
const bomProduct = shallowRef<ProductDto>();
const detailSpecificationFiles = computed(() => specificationFilesFor(detail.value));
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
} = useCatalogList<ProductDto, ListProductsParams>(
  scope,
  '产品',
  () => ({
    keyword: query.keyword.trim() || undefined,
    categoryId: query.categoryId || undefined,
    status: query.status === '' ? undefined : query.status,
  }),
  listProducts,
);
const specSummaries = computed(
  () => new Map(items.value.map((row) => [row.id, formatSpecSummary(row.specValues)])),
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
} = useCatalogActions<ProductDto, ProductFields>(scope, {
  label: '产品',
  draftPending: () => uploadingSpecifications.value,
  disableDescription: '停用后，新建工单时无法选择此产品，使用它的草稿也无法下达。可重新启用。',
  recordLabel: (row) => `产品「${row.productName}（${row.itemCode}）」`,
  makeFields(row) {
    return {
      itemCode: row?.itemCode ?? '',
      productName: row?.productName ?? '',
      categoryId: row?.categoryId ?? '',
      unit: row?.unit ?? 'pcs',
      acquireMethod: row?.acquireMethod ?? 'self_made',
      specValues: row?.specValues ?? { columns: [], rows: [] },
      specificationFiles: specificationFilesFor(row),
      enabled: row ? row.status === 1 : true,
      remark: row?.remark ?? '',
    };
  },
  validate(fields, row) {
    const errors: Partial<Record<keyof ProductFields, string>> = {};
    const codeError = checkCatalogText(fields.itemCode, '产品编码', catalogTextLengths.itemCode);
    const nameError = checkCatalogText(
      fields.productName,
      '产品名称',
      catalogTextLengths.productName,
    );
    const unitError = checkCatalogText(fields.unit, '单位', catalogTextLengths.unit);
    if (codeError) errors.itemCode = codeError;
    if (nameError) errors.productName = nameError;
    if (unitError) errors.unit = unitError;
    if (!fields.categoryId) errors.categoryId = '请选择启用的产品分类。';
    if (fields.specValues.columns.some((column) => !column.label.trim())) {
      errors.specValues = '请填写规格参数表的每一列名称。';
    }
    if (fields.specificationFiles.length > SPECIFICATION_FILE_MAX_COUNT) {
      errors.specificationFiles = `最多关联 ${SPECIFICATION_FILE_MAX_COUNT} 份规格书。`;
    } else if (
      !canAttachSpecifications.value &&
      changedSpecificationFileIds(fields.specificationFiles, row?.specificationFileIds)
    ) {
      errors.specificationFiles = '当前账号没有变更规格书关联的权限。';
    }
    return errors;
  },
  fieldFailure(error) {
    if (error.code === 'PRODUCT_CODE_TAKEN')
      return { itemCode: '此产品编码已使用，请输入其他编码。' };
    if (error.code === 'PRODUCT_CATEGORY_INVALID') return { categoryId: error.message };
    if (
      error.code?.startsWith('ATTACHMENT_') ||
      ((error.code === 'VALIDATION_ERROR' || error.code === 'FORBIDDEN') &&
        /规格书|specificationFileIds/.test(error.message))
    ) {
      return { specificationFiles: error.message };
    }
    if (error.code === 'VALIDATION_ERROR' && error.message.includes('规格')) {
      return { specValues: error.message };
    }
  },
  save(fields, row, options) {
    const payload = {
      productName: fields.productName.trim(),
      categoryId: fields.categoryId,
      acquireMethod: fields.acquireMethod,
      specValues: {
        columns: fields.specValues.columns.map((column) => ({
          ...column,
          label: column.label.trim(),
        })),
        rows: fields.specValues.rows,
      },
      specificationFileIds: changedSpecificationFileIds(
        fields.specificationFiles,
        row?.specificationFileIds,
      ),
      remark: fields.remark.trim() || null,
    };
    return row
      ? updateProduct(row.id, { ...payload, version: row.version }, options)
      : createProduct(
          {
            ...payload,
            itemCode: fields.itemCode.trim(),
            unit: fields.unit.trim(),
            status: fields.enabled ? 1 : 0,
          },
          options,
        );
  },
  setStatus: setProductStatus,
  refreshList: loadPage,
});

const draftCategory = computed(() => {
  const row = draft.value?.row;
  if (row)
    return { id: row.categoryId, categoryCode: row.categoryCode, categoryName: row.categoryName };
});

function resetQuery(): void {
  query.keyword = '';
  query.categoryId = '';
  query.status = '';
  search();
}

function closeDetail(): void {
  detail.value = undefined;
}

function onBomSaved(): void {
  bomProduct.value = undefined;
  if (active.value) ElMessage.success('物料清单已保存。');
  void loadPage();
}
</script>

<style scoped src="./catalog.css"></style>
