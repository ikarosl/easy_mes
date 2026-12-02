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
      <template v-if="baseEditable">
        <div class="form-grid">
          <el-form-item
            label="基础编码"
            :error="errors.materialCode"
            required
          >
            <el-input
              v-model="draft.fields.materialCode"
              :disabled="draft.target.kind === 'edit'"
              :maxlength="catalogTextLengths.itemCode"
              placeholder="例如 m721.022.312"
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
              :maxlength="catalogTextLengths.productName"
              placeholder="请输入物料名称"
              @input="$emit('clear-error', 'materialName')"
            />
          </el-form-item>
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
              :disabled="draft.target.kind === 'edit'"
              :maxlength="catalogTextLengths.unit"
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
            v-if="draft.target.kind === 'edit'"
            label="状态"
          >
            {{ catalogStatusLabel(draft.target.material.status) }}
          </el-form-item>
        </div>
        <InlineHint
          v-if="existingMaterial"
          class="existing-material"
        >
          已有物料
          <strong>{{ existingMaterial.materialCode }} / {{ existingMaterial.materialName }}</strong
          >。
          <el-button
            v-if="existingMaterial.status === 1"
            link
            type="primary"
            :disabled="submitting || uploading"
            @click="$emit('select-existing')"
            >给此物料新增版本</el-button
          >
          <span v-else>请先启用此物料，再新增版本。</span>
        </InlineHint>
        <el-form-item
          label="物料备注"
          :error="errors.remark"
        >
          <el-input
            v-model="draft.fields.remark"
            type="textarea"
            :rows="2"
            :maxlength="catalogTextLengths.remark"
            @input="$emit('clear-error', 'remark')"
          />
        </el-form-item>
      </template>
      <el-descriptions
        v-else-if="material"
        border
        :column="2"
        :label-width="100"
      >
        <el-descriptions-item label="基础编码">{{ material.materialCode }}</el-descriptions-item>
        <el-descriptions-item label="物料名称">{{ material.materialName }}</el-descriptions-item>
        <el-descriptions-item label="物料分类">{{ material.categoryName }}</el-descriptions-item>
        <el-descriptions-item label="基本单位">{{ material.unit }}</el-descriptions-item>
        <el-descriptions-item label="获取方式">{{
          acquireMethodLabels[material.acquireMethod]
        }}</el-descriptions-item>
        <el-descriptions-item label="状态">{{
          catalogStatusLabel(material.status)
        }}</el-descriptions-item>
        <el-descriptions-item
          label="物料备注"
          :span="2"
          >{{ material.remark || '—' }}</el-descriptions-item
        >
      </el-descriptions>
    </section>
    <section
      v-if="draft.target.kind !== 'edit'"
      class="form-section"
      aria-label="版本资料"
    >
      <h3 class="form-section-title">版本资料</h3>
      <div
        v-if="draft.target.kind !== 'edit-specification'"
        class="form-grid"
      >
        <MaterialVersionFields
          v-model:major-version="draft.fields.majorVersion"
          v-model:minor-version="draft.fields.minorVersion"
          :major-error="errors.majorVersion"
          :minor-error="errors.minorVersion"
          @update:major-version="$emit('clear-error', 'majorVersion')"
          @update:minor-version="$emit('clear-error', 'minorVersion')"
        />
      </div>
      <el-form-item
        label="完整编码"
        :error="errors.variantCode"
      >
        <strong class="variant-code">{{ code || '填写基础编码和大小版本后生成' }}</strong>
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
      <el-form-item
        v-if="draft.target.kind !== 'edit-specification'"
        label="版本备注"
        :error="errors.variantRemark"
      >
        <el-input
          v-model="draft.fields.variantRemark"
          type="textarea"
          :rows="2"
          :maxlength="materialVariantRemarkMaxLength"
          @input="$emit('clear-error', 'variantRemark')"
        />
      </el-form-item>
    </section>
  </CatalogFormDialog>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { MaterialListItemDto } from '../../../api/generated/api.schemas';
import InlineHint from '../../../components/InlineHint.vue';
import CatalogCategorySelect from '../CatalogCategorySelect.vue';
import CatalogFormDialog from '../CatalogFormDialog.vue';
import {
  acquireMethodLabels,
  catalogStatusLabel,
  catalogTextLengths,
} from '../catalog-presentation';
import {
  materialVariantCode,
  materialVariantRemarkMaxLength,
  type MaterialDraft,
  type MaterialField,
  type MaterialFieldErrors,
} from '../material-fields';
import MaterialVersionFields from './MaterialVersionFields.vue';
import SpecificationUpload from './SpecificationUpload.vue';

const props = defineProps<{
  active: boolean;
  canSave: boolean;
  canAttach: boolean;
  canUpload: boolean;
  canDownload: boolean;
  draft: MaterialDraft;
  errors: MaterialFieldErrors;
  existingMaterial?: MaterialListItemDto;
  notice?: string;
  reviewing: boolean;
  submitting: boolean;
  uploading: boolean;
}>();
defineEmits<{
  close: [];
  save: [];
  review: [];
  'select-existing': [];
  'clear-error': [field: MaterialField];
  uploading: [pending: boolean];
}>();

const titles = {
  create: '新增物料',
  edit: '编辑物料',
  'add-version': '新增物料版本',
  'edit-specification': '管理规格文件',
};
const title = computed(() => titles[props.draft.target.kind]);
const material = computed(() =>
  props.draft.target.kind === 'create' ? undefined : props.draft.target.material,
);
const baseEditable = computed(
  () => props.draft.target.kind === 'create' || props.draft.target.kind === 'edit',
);
const knownCategory = computed(() => {
  if (!material.value) return;
  const { categoryId, categoryCode, categoryName } = material.value;
  return { id: categoryId, categoryCode, categoryName };
});
const code = computed(() => materialVariantCode(props.draft));
</script>

<style scoped src="../catalog.css"></style>

<style scoped>
.existing-material {
  margin-bottom: 16px;
}
.variant-code {
  overflow-wrap: anywhere;
}
</style>
