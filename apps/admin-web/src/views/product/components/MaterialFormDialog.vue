<template>
  <CatalogFormDialog
    :visible="active && !reviewing"
    :title="title"
    width="min(860px, calc(100% - 32px))"
    label-width="104px"
    :submitting="submitting"
    :pending="uploading"
    :notice="notice"
    :can-save="canSave"
    @close="$emit('close')"
    @save="$emit('save')"
    @review="$emit('review')"
  >
    <section
      class="form-section"
      aria-label="基础信息"
    >
      <h3 class="form-section-title">基础信息</h3>
      <InlineHint
        v-if="draft.fields.copiedFrom"
        class="copy-source"
      >
        复制自 <strong>{{ draft.fields.copiedFrom.materialCode }}</strong
        >。请填写新编码，核对规格参数。备注和规格书已留空。
      </InlineHint>
      <div class="form-grid">
        <el-form-item
          label="物料编码"
          :error="errors.materialCode"
          required
        >
          <el-input
            v-model="draft.fields.materialCode"
            v-bind="textLimit(catalogTextLengths.itemCode)"
            :disabled="Boolean(draft.row)"
            placeholder="请输入物料编码"
            @input="$emit('clear-error', 'materialCode')"
          />
        </el-form-item>
        <el-form-item
          label="物料名称"
          :error="errors.materialName"
          required
        >
          <el-input
            v-model="draft.fields.materialName"
            v-bind="textLimit(catalogTextLengths.productName)"
            placeholder="请输入物料名称"
            @input="$emit('clear-error', 'materialName')"
          />
        </el-form-item>
      </div>
      <MaterialPrefixSearch
        v-if="showMaterialPrefixSearch && !draft.row"
        :active="active && !reviewing"
        :code="draft.fields.materialCode"
        :source-code="draft.fields.copiedFrom?.materialCode"
      />
      <div class="form-grid">
        <el-form-item
          label="物料分类"
          :error="errors.categoryId"
          required
        >
          <CatalogCategorySelect
            v-model="draft.fields.categoryId"
            item-kind="material"
            placeholder="请选择物料分类"
            :active="active && !reviewing"
            :known-category="knownCategory"
            enabled-only
            @update:model-value="$emit('clear-error', 'categoryId')"
          />
        </el-form-item>
        <el-form-item
          label="基本单位"
          :error="errors.unit"
          required
        >
          <el-input
            v-model="draft.fields.unit"
            v-bind="textLimit(catalogTextLengths.unit)"
            :disabled="Boolean(draft.row)"
            placeholder="pcs"
            @input="$emit('clear-error', 'unit')"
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
        <el-form-item
          v-if="draft.row"
          label="状态"
        >
          {{ catalogStatusLabel(draft.row.status) }}
        </el-form-item>
      </div>
      <el-form-item
        label="物料备注"
        :error="errors.remark"
      >
        <el-input
          v-model="draft.fields.remark"
          v-bind="textLimit(catalogTextLengths.remark)"
          type="textarea"
          show-word-limit
          :rows="2"
          @input="$emit('clear-error', 'remark')"
        />
      </el-form-item>
      <el-form-item
        label="规格书"
        :error="errors.specificationFiles"
      >
        <SpecificationUpload
          v-model="draft.fields.specificationFiles"
          :active="active && !reviewing"
          :disabled="submitting"
          :can-attach="canAttach"
          :can-upload="canUpload"
          :can-download="canDownload"
          @update:model-value="$emit('clear-error', 'specificationFiles')"
          @uploading="$emit('uploading', $event)"
        />
      </el-form-item>
    </section>
    <ProductSpecifications
      v-model="draft.fields.specValues"
      :error="errors.specValues"
      @update:model-value="$emit('clear-error', 'specValues')"
    />
  </CatalogFormDialog>
</template>

<script setup lang="ts">
import { textLimit } from '../../../text-limit';
import { computed } from 'vue';
import type { MaterialDto } from '../../../api/generated/api.schemas';
import InlineHint from '../../../components/InlineHint.vue';
import CatalogCategorySelect from '../CatalogCategorySelect.vue';
import CatalogFormDialog from '../CatalogFormDialog.vue';
import {
  acquireMethodLabels,
  catalogStatusLabel,
  catalogTextLengths,
} from '../catalog-presentation';
import type { MaterialFields } from '../material-fields';
import type { CatalogFieldErrors } from '../use-catalog-draft';
import ProductSpecifications from '../ProductSpecifications.vue';
import MaterialPrefixSearch from './MaterialPrefixSearch.vue';
import SpecificationUpload from './SpecificationUpload.vue';

const props = defineProps<{
  active: boolean;
  canSave: boolean;
  canAttach: boolean;
  canUpload: boolean;
  canDownload: boolean;
  draft: { row?: MaterialDto; fields: MaterialFields };
  errors: CatalogFieldErrors<MaterialFields>;
  notice?: string;
  reviewing: boolean;
  submitting: boolean;
  uploading: boolean;
}>();
defineEmits<{
  close: [];
  save: [];
  review: [];
  'clear-error': [field: keyof MaterialFields];
  uploading: [pending: boolean];
}>();

// 新增和复制新增暂不显示编码前缀，恢复时一并启用 MaterialPrefixSearch 的查询。
const showMaterialPrefixSearch = false;
const title = computed(() =>
  props.draft.row ? '编辑物料' : props.draft.fields.copiedFrom ? '复制新增物料' : '新增物料',
);
const knownCategory = computed(() => {
  const source = props.draft.row ?? props.draft.fields.copiedFrom;
  if (!source) return;
  const { categoryId, categoryCode, categoryName } = source;
  return { id: categoryId, categoryCode, categoryName };
});
</script>

<style scoped src="../catalog.css"></style>

<style scoped>
.copy-source {
  margin-bottom: 16px;
  overflow-wrap: anywhere;
}
</style>
