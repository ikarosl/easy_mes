import { ElMessage } from 'element-plus';
import { computed, onScopeDispose, reactive, ref, shallowRef, watch } from 'vue';
import type { MaterialListItemDto, MaterialVariantDto } from '../../api/generated/api.schemas';
import {
  createMaterialVariant,
  setMaterialVariantSpecification,
  setMaterialVariantStatus,
} from '../../api/generated/material-variants';
import {
  createMaterial,
  listMaterials,
  setMaterialStatus,
  updateMaterial,
} from '../../api/generated/materials';
import { ApiRequestError, getRequestError } from '../../api/http';
import { useLatestReadRequest } from '../../composables/requests/use-latest-read-request';
import { useAuthStore } from '../../stores/auth';
import { useTabsStore } from '../../stores/tabs';
import { RouteMessageBox } from '../../utils/route-message-box';
import { catalogStatusLabel, catalogTextLengths, checkCatalogText } from './catalog-presentation';
import {
  makeMaterialFields,
  materialVariantCode,
  readMaterialVersion,
  versionFieldError,
  type MaterialDraft,
  type MaterialField,
  type MaterialFieldErrors,
  type MaterialTarget,
} from './material-fields';
import { changedSpecificationFileIds } from './specification-files';
import type { CatalogWriteOptions } from './use-catalog-draft';
import { canShowCatalogError, type CatalogPageScope } from './use-catalog-list';

type SaveNotice = { kind: 'conflict' | 'unconfirmed'; message: string };

export function useMaterialEditor(
  scope: CatalogPageScope,
  refreshList: (expandedMaterialId?: string) => Promise<void>,
) {
  const auth = useAuthStore();
  const canAddVariant = computed(() => auth.hasPermission('product:material-variants:create'));
  const canCreateMaterial = computed(() => scope.canCreate.value && canAddVariant.value);
  const canChangeVariantStatus = computed(() =>
    auth.hasPermission('product:material-variants:change-status'),
  );
  const canAttach = computed(() => auth.hasPermission('product:files:attach'));
  const canUpload = computed(() => canAttach.value && auth.hasPermission('product:files:upload'));
  const canDownload = computed(() => auth.hasPermission('product:files:download'));
  const canEditSpecification = computed(() => scope.canUpdate.value && canAttach.value);
  const draft = shallowRef<MaterialDraft>();
  const fieldErrors = ref<MaterialFieldErrors>({});
  const submitting = ref(false);
  const uploading = ref(false);
  const changingStatus = ref(false);
  const busy = computed(() => submitting.value || uploading.value || changingStatus.value);
  const saveNotice = ref<SaveNotice>();
  const reviewingList = ref(false);
  const reviewed = ref(false);
  const existingMaterial = shallowRef<MaterialListItemDto>();
  let confirmingDiscard = false;
  const currentPage = () => scope.active.value && scope.isCurrent();
  const reads = useLatestReadRequest(() => {});

  const signature = (value: Pick<MaterialDraft, 'target' | 'fields'>) =>
    JSON.stringify({ kind: value.target.kind, fields: value.fields });
  const dirty = computed(() =>
    draft.value
      ? saveNotice.value?.kind === 'unconfirmed' || signature(draft.value) !== draft.value.baseline
      : false,
  );
  const canSave = computed(() => {
    const editing = draft.value;
    if (!editing || existingMaterial.value || !allowed(editing.target)) return false;
    if (saveNotice.value && !(saveNotice.value.kind === 'unconfirmed' && reviewed.value)) {
      return false;
    }
    return (
      editing.target.kind !== 'edit-specification' ||
      changedSpecificationFileIds(
        editing.fields.specificationFiles,
        editing.target.variant.specificationFileIds,
      ) !== undefined
    );
  });

  const unregister = useTabsStore().registerCloseGuard(scope.routeName, () => {
    if (busy.value) return 'saving';
    return dirty.value ? 'dirty' : 'clean';
  });
  function warnBeforeUnload(event: BeforeUnloadEvent): void {
    event.preventDefault();
    event.returnValue = '';
  }
  watch(
    () => busy.value || dirty.value,
    (warn) => {
      if (warn) window.addEventListener('beforeunload', warnBeforeUnload);
      else window.removeEventListener('beforeunload', warnBeforeUnload);
    },
  );
  onScopeDispose(() => {
    unregister();
    window.removeEventListener('beforeunload', warnBeforeUnload);
  });

  function allowed(target: MaterialTarget): boolean {
    switch (target.kind) {
      case 'create':
        return canCreateMaterial.value;
      case 'edit':
        return scope.canUpdate.value;
      case 'add-version':
        return canAddVariant.value && target.material.status === 1;
      case 'edit-specification':
        return canEditSpecification.value;
    }
  }

  function openDraft(target: MaterialTarget): void {
    if (!currentPage() || draft.value || busy.value || !allowed(target)) return;
    const fields = reactive(makeMaterialFields(target));
    draft.value = { target, fields, baseline: signature({ target, fields }) };
  }

  function discardDraft(): void {
    draft.value = undefined;
    existingMaterial.value = undefined;
    fieldErrors.value = {};
    saveNotice.value = undefined;
    reviewingList.value = false;
    reviewed.value = false;
  }

  async function closeDraft(): Promise<void> {
    if (!draft.value || !currentPage() || busy.value || confirmingDiscard) return;
    if (dirty.value) {
      confirmingDiscard = true;
      try {
        await RouteMessageBox.confirm('确定放弃当前草稿吗？', '放弃物料草稿', {
          type: 'warning',
          confirmButtonText: '放弃草稿',
          cancelButtonText: '保留草稿',
        });
      } catch {
        return;
      } finally {
        confirmingDiscard = false;
      }
    }
    if (currentPage()) discardDraft();
  }

  function clearFieldError(field: MaterialField): void {
    delete fieldErrors.value[field];
    if (field === 'materialCode' || field === 'majorVersion' || field === 'minorVersion')
      delete fieldErrors.value.variantCode;
  }

  function reviewList(): void {
    if (busy.value) return;
    reviewingList.value = true;
    void refreshList();
  }

  function returnToDraft(): void {
    reviewed.value = true;
    reviewingList.value = false;
  }

  function currentCode(): string {
    return draft.value?.target.kind === 'create' ? draft.value.fields.materialCode.trim() : '';
  }

  async function findExistingMaterial(code: string): Promise<void> {
    if (!code || !currentPage() || !reads.isActive()) return;
    const { isCurrent, signal } = reads.begin(() => currentPage() && currentCode() === code);
    try {
      const { data } = await listMaterials(
        { materialCode: code, pageSize: 1 },
        { signal, skipErrorHandling: true },
      );
      if (isCurrent()) existingMaterial.value = data.items[0];
    } catch {
      // 提交仍由服务端检查编码。编码冲突后可继续核对输入并重试查询。
    }
  }

  watch([currentCode, currentPage], ([code, active], _previous, onCleanup) => {
    reads.invalidate();
    if (!active) return;
    existingMaterial.value = undefined;
    if (!code) return;
    const timer = window.setTimeout(() => void findExistingMaterial(code), 250);
    onCleanup(() => window.clearTimeout(timer));
  });

  function selectExistingMaterial(): void {
    const editing = draft.value;
    const material = existingMaterial.value;
    if (!editing || editing.target.kind !== 'create' || !material || !currentPage() || busy.value) {
      return;
    }
    const target = { kind: 'add-version', material } as const;
    if (!allowed(target)) return;
    if (editing.fields.majorVersion === '0' && editing.fields.minorVersion === '0') {
      editing.fields.majorVersion = '';
      editing.fields.minorVersion = '';
    }
    fieldErrors.value = {};
    saveNotice.value = undefined;
    reviewed.value = false;
    existingMaterial.value = undefined;
    draft.value = { ...editing, target };
  }

  function validate(editing: MaterialDraft): MaterialFieldErrors {
    const { fields, target } = editing;
    const errors: MaterialFieldErrors = {};
    if (target.kind === 'create' || target.kind === 'edit') {
      const nameError = checkCatalogText(
        fields.materialName,
        '物料名称',
        catalogTextLengths.productName,
      );
      if (nameError) errors.materialName = nameError;
      if (!fields.categoryId) errors.categoryId = '请选择启用的物料分类。';
      if (target.kind === 'create') {
        const codeError = checkCatalogText(
          fields.materialCode,
          '物料编码',
          catalogTextLengths.itemCode,
        );
        const unitError = checkCatalogText(fields.unit, '基本单位', catalogTextLengths.unit);
        if (codeError) errors.materialCode = codeError;
        if (unitError) errors.unit = unitError;
      }
    }
    if (target.kind === 'create' || target.kind === 'add-version') {
      const { majorVersion, minorVersion } = readMaterialVersion(editing);
      if ([...materialVariantCode(editing)].length > catalogTextLengths.itemCode)
        errors.variantCode = `完整编码含大小版本号和连字符，最多 ${catalogTextLengths.itemCode} 个字符。`;
      if (majorVersion === undefined)
        errors.majorVersion = versionFieldError(fields.majorVersion, '大版本');
      if (minorVersion === undefined)
        errors.minorVersion = versionFieldError(fields.minorVersion, '小版本');
    }
    const before =
      target.kind === 'edit-specification' ? target.variant.specificationFileIds : undefined;
    if (!canAttach.value && changedSpecificationFileIds(fields.specificationFiles, before)) {
      errors.specificationFiles = '当前账号没有变更规格书关联的权限。';
    }
    return errors;
  }

  async function writeDraft(
    editing: MaterialDraft,
    options: CatalogWriteOptions,
  ): Promise<{
    message: string;
    expandedMaterialId?: string;
  }> {
    const { fields, target } = editing;
    const materialFields = {
      materialName: fields.materialName.trim(),
      categoryId: fields.categoryId,
      acquireMethod: fields.acquireMethod,
      remark: fields.remark.trim() || null,
    };
    if (target.kind === 'edit') {
      const { material } = target;
      const { data } = await updateMaterial(
        material.id,
        { ...materialFields, version: material.version },
        options,
      );
      if (data?.id !== material.id)
        throw new ApiRequestError('保存结果待确认。', { isIndeterminate: true });
      return { message: `物料「${material.materialCode}」已保存。` };
    }

    if (target.kind === 'edit-specification') {
      const { material, variant } = target;
      const specificationFileIds = changedSpecificationFileIds(
        fields.specificationFiles,
        variant.specificationFileIds,
      );
      const { data } = await setMaterialVariantSpecification(
        variant.id,
        { version: variant.version, specificationFileIds },
        options,
      );
      if (data?.id !== variant.id)
        throw new ApiRequestError('保存结果待确认。', { isIndeterminate: true });
      return {
        message: `「${variant.variantCode}」的规格书已保存。`,
        expandedMaterialId: material.id,
      };
    }

    const { majorVersion, minorVersion } = readMaterialVersion(editing);
    const code = materialVariantCode(editing);
    if (majorVersion === undefined || minorVersion === undefined) {
      throw new ApiRequestError('请核对版本号。');
    }
    const versionFields = {
      majorVersion,
      minorVersion,
      specificationFileIds: changedSpecificationFileIds(fields.specificationFiles),
      remark: fields.variantRemark.trim() || null,
    };
    if (target.kind === 'add-version') {
      const { data } = await createMaterialVariant(
        { ...versionFields, materialId: target.material.id },
        options,
      );
      if (data?.variantCode !== code)
        throw new ApiRequestError('保存结果待确认。', { isIndeterminate: true });
      return { message: `物料版本「${code}」已新增。`, expandedMaterialId: target.material.id };
    }
    const { data } = await createMaterial(
      {
        ...materialFields,
        materialCode: fields.materialCode.trim(),
        unit: fields.unit.trim(),
        firstVariant: versionFields,
      },
      options,
    );
    if (!data?.material?.id || data.variant?.variantCode !== code) {
      throw new ApiRequestError('保存结果待确认。', { isIndeterminate: true });
    }
    return { message: `物料及首个版本「${code}」已新增。`, expandedMaterialId: data.material.id };
  }

  async function saveDraft(): Promise<void> {
    const editing = draft.value;
    if (
      !editing ||
      !currentPage() ||
      busy.value ||
      confirmingDiscard ||
      !canSave.value ||
      !allowed(editing.target)
    ) {
      return;
    }
    fieldErrors.value = validate(editing);
    if (Object.keys(fieldErrors.value).length) return;

    submitting.value = true;
    saveNotice.value = undefined;
    reviewed.value = false;
    let sent = false;
    try {
      const { message, expandedMaterialId } = await writeDraft(editing, {
        onAuthenticatedSend: () => (sent = true),
        skipErrorHandling: true,
      });
      if (!scope.isCurrent()) return;
      discardDraft();
      if (scope.active.value) ElMessage.success(message);
      void refreshList(expandedMaterialId);
    } catch (cause) {
      if (!scope.isCurrent()) return;
      const error = getRequestError(cause);
      if (error.code === 'MATERIAL_CODE_TAKEN') {
        fieldErrors.value = { materialCode: error.message };
        void findExistingMaterial(currentCode());
      } else if (error.code === 'MATERIAL_VARIANT_CODE_TAKEN') {
        fieldErrors.value = { variantCode: error.message };
      } else if (error.code?.endsWith('_CATEGORY_INVALID')) {
        fieldErrors.value = { categoryId: error.message };
      } else if (
        error.code?.startsWith('ATTACHMENT_') ||
        ((error.code === 'VALIDATION_ERROR' || error.code === 'FORBIDDEN') &&
          /规格书|specificationFileIds/.test(error.message))
      ) {
        fieldErrors.value = { specificationFiles: error.message };
      } else if (error.code === 'CONCURRENT_MODIFICATION') {
        saveNotice.value = {
          kind: 'conflict',
          message: '物料资料已更新。当前输入已保留，请核对列表后重新编辑。',
        };
      } else if (sent && (error.isIndeterminate || error.status === 408)) {
        const message = '保存结果待确认。请按物料编码或完整版本编码核对列表，再决定是否重新保存。';
        saveNotice.value = { kind: 'unconfirmed', message };
        if (scope.active.value) ElMessage.warning({ message, grouping: true });
      } else if (scope.active.value && canShowCatalogError(error)) {
        ElMessage.error({ message: error.message, grouping: true });
      }
    } finally {
      submitting.value = false;
    }
  }

  async function toggleStatus(row: MaterialListItemDto | MaterialVariantDto): Promise<void> {
    if (!currentPage() || busy.value || draft.value) return;
    const isVariant = 'variantCode' in row;
    if (!(isVariant ? canChangeVariantStatus.value : scope.canChangeStatus.value)) return;
    const status = row.status === 1 ? 0 : 1;
    const verb = catalogStatusLabel(status);
    const label = isVariant ? `版本「${row.variantCode}」` : `物料「${row.materialCode}」`;
    const impact = status === 0 && !isVariant ? '停用后须重新启用才能新增版本。' : '';
    changingStatus.value = true;
    let sent = false;
    try {
      try {
        await RouteMessageBox.confirm(`确定${verb}${label}吗？${impact}`, `${verb}资料`, {
          type: status === 0 ? 'warning' : 'info',
          confirmButtonText: verb,
        });
      } catch {
        return;
      }
      if (!currentPage()) return;
      const updateStatus = isVariant ? setMaterialVariantStatus : setMaterialStatus;
      const { data } = await updateStatus(
        row.id,
        { status, version: row.version },
        {
          onAuthenticatedSend: () => (sent = true),
          skipErrorHandling: true,
        },
      );
      if (!scope.isCurrent()) return;
      if (data?.id !== row.id || data.status !== status) {
        throw new ApiRequestError(`${verb}结果待确认。`, { isIndeterminate: true });
      }
      if (scope.active.value) ElMessage.success(`${label}已${verb}。`);
      void refreshList();
    } catch (cause) {
      if (!scope.isCurrent()) return;
      const error = getRequestError(cause);
      if (error.code === 'CONCURRENT_MODIFICATION') {
        if (scope.active.value) ElMessage.warning(`${label}的资料已更新，请核对最新状态。`);
        void refreshList();
      } else if (sent && (error.isIndeterminate || error.status === 408)) {
        if (scope.active.value) ElMessage.warning(`${verb}结果待确认，请刷新列表核对${label}。`);
      } else if (scope.active.value && canShowCatalogError(error)) {
        ElMessage.error({ message: error.message, grouping: true });
      }
    } finally {
      changingStatus.value = false;
    }
  }

  return {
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
  };
}
