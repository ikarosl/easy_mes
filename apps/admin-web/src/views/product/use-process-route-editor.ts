import { ElMessage } from 'element-plus';
import { computed, ref, shallowRef, watch } from 'vue';
import type {
  ProcessRouteListItemDto,
  ProcessRouteStepDto,
  SavedProcessRouteDto,
} from '../../api/generated/api.schemas';
import {
  createProcessRoute,
  listProcessRouteSteps,
  replaceProcessRouteSteps,
  updateProcessRoute,
} from '../../api/generated/process-routes';
import { ApiRequestError } from '../../api/http';
import { useLatestReadRequest } from '../../composables/requests/use-latest-read-request';
import { useAuthStore } from '../../stores/auth';
import { checkCatalogText } from './catalog-presentation';
import {
  maxRouteSteps,
  routeLabel,
  routeStepFields,
  routeTextLengths,
  type RouteStepFields,
} from './process-route-fields';
import { useCatalogDraft } from './use-catalog-draft';
import type { CatalogPageScope } from './use-catalog-list';

interface RouteFields {
  routeCode: string;
  routeName: string;
  remark: string;
  steps: RouteStepFields[] | null;
}

type RouteEditorRow = ProcessRouteListItemDto & { savedSteps?: ProcessRouteStepDto[] };

export function useProcessRouteEditor(
  scope: CatalogPageScope,
  refreshList: () => Promise<void>,
  operationPending: () => boolean,
) {
  const auth = useAuthStore();
  const canManageSteps = computed(() => auth.hasPermission('product:routes:manage-steps'));
  const pageActive = computed(() => scope.active.value && scope.isCurrent());
  const canUseTemplate = computed(() => scope.canCreate.value && canManageSteps.value);
  const stepsTarget = shallowRef<{ row: ProcessRouteListItemDto; asTemplate: boolean }>();
  const loadingSteps = ref(false);
  const stepsFailed = ref(false);
  const reads = useLatestReadRequest(() => (loadingSteps.value = false));

  const editor = useCatalogDraft<RouteEditorRow, RouteFields, SavedProcessRouteDto>(scope, {
    label: '工艺路线',
    recordLabel: routeLabel,
    canWrite(row) {
      if (!row) return scope.canCreate.value;
      return (
        row.status === 'draft' && (row.savedSteps ? canManageSteps.value : scope.canUpdate.value)
      );
    },
    operationPending,
    makeFields(row) {
      return {
        routeCode: row?.routeCode ?? '',
        routeName: row?.routeName ?? '',
        remark: row?.remark ?? '',
        steps: row?.savedSteps?.map(routeStepFields) ?? null,
      };
    },
    validate(fields, row) {
      const errors: Partial<Record<keyof RouteFields, string>> = {};
      if (fields.steps) {
        if (!fields.steps.length) errors.steps = '请至少添加一道工序。';
        else if (fields.steps.length > maxRouteSteps)
          errors.steps = `最多配置 ${maxRouteSteps} 道工序。`;
        else {
          const missing = fields.steps.findIndex((step) => !step.processStepId);
          if (missing >= 0) errors.steps = `请选择第 ${missing + 1} 道步骤的工序。`;
        }
        if (row) return errors;
      }
      const code = checkCatalogText(fields.routeCode, '路线编号', routeTextLengths.code);
      const name = checkCatalogText(fields.routeName, '路线名称', routeTextLengths.name);
      if (code) errors.routeCode = code;
      if (name) errors.routeName = name;
      return errors;
    },
    fieldFailure(error) {
      if (error.code === 'PROCESS_ROUTE_CODE_TAKEN') {
        return { routeCode: '此路线编号已使用，请输入其他编号。' };
      }
      if (error.code === 'PROCESS_STEP_NOT_AVAILABLE' || error.code === 'ROUTE_SOP_INVALID') {
        return { steps: error.message };
      }
    },
    async save(fields, row, options) {
      const items = fields.steps?.map((step, index) => ({
        processStepId: step.processStepId!,
        stepOrder: index + 1,
        sopFileId: step.sopFileId,
        status: step.status,
        remark: step.remark.trim() || null,
      }));
      if (items && row) {
        const { data } = await replaceProcessRouteSteps(
          row.id,
          { version: row.version, items },
          options,
        );
        if (
          !Number.isInteger(data?.version) ||
          data.version <= row.version ||
          !Array.isArray(data.items)
        ) {
          throw new ApiRequestError('工序顺序保存结果待确认。', { isIndeterminate: true });
        }
        return { data: { ...row, version: data.version } };
      }
      const payload = {
        routeCode: fields.routeCode.trim(),
        routeName: fields.routeName.trim(),
        remark: fields.remark.trim() || null,
      };
      return row
        ? updateProcessRoute(row.id, { ...payload, version: row.version }, options)
        : createProcessRoute({ ...payload, items }, options);
    },
    refreshList,
  });

  function loadStepsFor(row: ProcessRouteListItemDto, asTemplate = false): void {
    if (
      !pageActive.value ||
      stepsTarget.value ||
      editor.draft.value ||
      editor.busy.value ||
      (asTemplate
        ? !canUseTemplate.value || !row.stepCount
        : row.status !== 'draft' || !canManageSteps.value)
    )
      return;
    stepsTarget.value = { row, asTemplate };
    void requestSteps();
  }

  function closeStepsRead(): void {
    stepsTarget.value = undefined;
    reads.invalidate();
    stepsFailed.value = false;
  }

  async function requestSteps(): Promise<void> {
    const target = stepsTarget.value;
    if (!target || !pageActive.value || !reads.isActive() || loadingSteps.value) return;
    const { row, asTemplate } = target;
    const { isCurrent, signal } = reads.begin(
      () => pageActive.value && stepsTarget.value === target,
    );
    loadingSteps.value = true;
    stepsFailed.value = false;
    try {
      const { data } = await listProcessRouteSteps(row.id, { signal });
      if (!isCurrent()) return;
      if (!Number.isInteger(data?.version) || !Array.isArray(data.items)) {
        throw new Error('Invalid process route steps');
      }
      closeStepsRead();
      if (data.version !== row.version) {
        ElMessage.warning('路线资料已更新，请核对列表后重试。');
        void refreshList();
        return;
      }
      const savedSteps = [...data.items].sort((a, b) => a.stepOrder - b.stepOrder);
      if (asTemplate) {
        editor.openDraft(undefined, {
          routeCode: '',
          routeName: row.routeName,
          remark: row.remark ?? '',
          steps: savedSteps.map(routeStepFields),
        });
      } else {
        editor.openDraft({ ...row, savedSteps });
      }
    } catch {
      if (isCurrent()) stepsFailed.value = true;
    } finally {
      if (isCurrent()) loadingSteps.value = false;
    }
  }

  watch(pageActive, (active) => {
    if (!active) reads.invalidate();
    else if (!stepsFailed.value) void requestSteps();
  });

  return {
    ...editor,
    canManageSteps,
    canUseTemplate,
    stepsTarget,
    loadingSteps,
    stepsFailed,
    loadStepsFor,
    closeStepsRead,
    requestSteps,
  };
}
