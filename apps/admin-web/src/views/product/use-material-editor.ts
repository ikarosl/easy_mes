import { SPECIFICATION_FILE_MAX_COUNT } from '@mes/utils';
import { computed, ref } from 'vue';
import type { MaterialDto } from '../../api/generated/api.schemas';
import { createMaterial, setMaterialStatus, updateMaterial } from '../../api/generated/materials';
import { useAuthStore } from '../../stores/auth';
import { catalogTextLengths, checkCatalogText } from './catalog-presentation';
import { makeMaterialFields, type MaterialFields } from './material-fields';
import { changedSpecificationFileIds } from './specification-files';
import { useCatalogActions } from './use-catalog-actions';
import type { CatalogFieldErrors } from './use-catalog-draft';
import type { CatalogPageScope } from './use-catalog-list';

export function useMaterialEditor(scope: CatalogPageScope, refreshList: () => Promise<void>) {
  const auth = useAuthStore();
  const canAttach = computed(() => auth.hasPermission('product:files:attach'));
  const canUpload = computed(() => canAttach.value && auth.hasPermission('product:files:upload'));
  const canDownload = computed(() => auth.hasPermission('product:files:download'));
  const uploading = ref(false);
  const editor = useCatalogActions<MaterialDto, MaterialFields>(scope, {
    label: '物料',
    draftPending: () => uploading.value,
    disableDescription: '停用后，新建采购单时无法选择此物料。可重新启用。',
    recordLabel: (row) => `物料「${row.materialCode}」`,
    makeFields: makeMaterialFields,
    validate(fields, row) {
      const errors: CatalogFieldErrors<MaterialFields> = {};
      const nameError = checkCatalogText(
        fields.materialName,
        '物料名称',
        catalogTextLengths.productName,
      );
      if (nameError) errors.materialName = nameError;
      if (!fields.categoryId) errors.categoryId = '请选择启用的物料分类。';
      if (!row) {
        const codeError = checkCatalogText(
          fields.materialCode,
          '物料编码',
          catalogTextLengths.itemCode,
        );
        const unitError = checkCatalogText(fields.unit, '基本单位', catalogTextLengths.unit);
        if (codeError) errors.materialCode = codeError;
        if (unitError) errors.unit = unitError;
      }
      if (fields.specValues.columns.some((column) => !column.label.trim())) {
        errors.specValues = '请填写规格参数表的每一列名称。';
      }
      if (fields.specificationFiles.length > SPECIFICATION_FILE_MAX_COUNT) {
        errors.specificationFiles = `最多关联 ${SPECIFICATION_FILE_MAX_COUNT} 份规格书。`;
      } else if (
        !canAttach.value &&
        changedSpecificationFileIds(fields.specificationFiles, row?.specificationFileIds)
      ) {
        errors.specificationFiles = '当前账号没有变更规格书关联的权限。';
      }
      return errors;
    },
    fieldFailure(error) {
      if (error.code === 'MATERIAL_CODE_TAKEN') return { materialCode: error.message };
      if (error.code?.endsWith('_CATEGORY_INVALID')) return { categoryId: error.message };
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
        materialName: fields.materialName.trim(),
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
        ? updateMaterial(row.id, { ...payload, version: row.version }, options)
        : createMaterial(
            { ...payload, materialCode: fields.materialCode.trim(), unit: fields.unit.trim() },
            options,
          );
    },
    setStatus: setMaterialStatus,
    refreshList,
  });

  return { ...editor, uploading, canAttach, canUpload, canDownload };
}
