import { taskPermissions as rights, type TaskAction } from '@mes/contracts/production';
import { permissionMatches } from '@mes/utils';
import { BusinessRuleError } from '../../../../common/business-rule-error.js';
import { technicalFilePermissions } from '../../../product/public-permissions.js';
import { releasedMarketFields, type TaskRecord, type UpdateTaskInput } from './production-task.js';

type Actor = { userId: string; permissions: readonly string[] };
export type TaskVisibility =
  | { scope: 'all' }
  | { scope: 'released' }
  | { scope: 'assigned'; userId: string };

export function taskVisibility(actor: Actor): TaskVisibility {
  if (permissionMatches(actor.permissions, [rights.create, rights.assign])) return { scope: 'all' };
  if (permissionMatches(actor.permissions, rights.prepare))
    return { scope: 'assigned', userId: actor.userId };
  return { scope: 'released' };
}

export function requireTaskAccess(task: Pick<TaskRecord, 'ownerId' | 'releasedAt'>, actor: Actor) {
  const visibility = taskVisibility(actor);
  if (
    (visibility.scope === 'assigned' && task.ownerId !== visibility.userId) ||
    (visibility.scope === 'released' && !task.releasedAt)
  )
    throw new BusinessRuleError(
      'not-found',
      'PRODUCTION_TASK_NOT_FOUND',
      '生产任务不存在或无权查看',
    );
}

function canPrepare(actor: Actor, task: TaskRecord) {
  return (
    permissionMatches(actor.permissions, rights.assign) ||
    (task.ownerId === actor.userId && permissionMatches(actor.permissions, rights.prepare))
  );
}

function requireAllowed(allowed: boolean, message: string) {
  if (!allowed) throw new BusinessRuleError('forbidden', 'TASK_ACCESS_DENIED', message);
}

export function authorizeTaskEdit(actor: Actor, task: TaskRecord, input: UpdateTaskInput) {
  requireTaskAccess(task, actor);
  if (
    !Object.entries(input).some(
      ([key, value]) =>
        key !== 'version' &&
        key !== 'materialDispositions' &&
        key !== 'reason' &&
        value !== undefined,
    )
  )
    throw new BusinessRuleError('invalid-input', 'VALIDATION_ERROR', '请选择要修改的任务资料');
  if (input.ownerId !== undefined) {
    requireAllowed(
      permissionMatches(actor.permissions, rights.assign),
      '仅技术部主管可分派技术负责人',
    );
    if (
      Object.entries(input).some(
        ([key, value]) => value !== undefined && key !== 'version' && key !== 'ownerId',
      )
    )
      throw new BusinessRuleError('invalid-input', 'VALIDATION_ERROR', '请单独保存技术负责人');
  }
  const preparingSteps =
    input.routeStepIds !== undefined ||
    input.orderedRouteStepIds !== undefined ||
    input.stepSops !== undefined;
  if (
    preparingSteps ||
    input.productId !== undefined ||
    input.routeId !== undefined ||
    input.materialDispositions !== undefined
  ) {
    requireAllowed(canPrepare(actor, task), '仅技术部主管和本任务的技术负责人可修改技术资料');
    if (input.stepSops !== undefined) {
      requireAllowed(
        permissionMatches(actor.permissions, technicalFilePermissions.attach),
        '没有关联或移除任务工序 SOP 的权限',
      );
      if (task.status !== 'draft') {
        throw new BusinessRuleError(
          'conflict',
          'PRODUCTION_TASK_INVALID_STATE',
          '下达后不能更改任务工序的 SOP。',
        );
      }
    }
    if (preparingSteps && task.status !== 'draft')
      throw new BusinessRuleError(
        'conflict',
        'PRODUCTION_TASK_INVALID_STATE',
        '仅草稿可在技术准备中保存工序。待开工或执行中的批量任务请在任务详情调整。',
      );
    if (!task.ownerId)
      throw new BusinessRuleError(
        'conflict',
        'PRODUCTION_TASK_INVALID_STATE',
        '请先分派技术负责人',
      );
  }
  if (input.workOrderId !== undefined)
    requireAllowed(permissionMatches(actor.permissions, rights.update), '没有调整工单归属的权限');
  const draftFields = ['taskNo', 'productModel', 'taskType'] as const;
  const editingDraftFields = draftFields.some((key) => input[key] !== undefined);
  if (editingDraftFields || releasedMarketFields.some((key) => input[key] !== undefined)) {
    requireAllowed(permissionMatches(actor.permissions, rights.create), '没有修改市场资料的权限');
    if (task.status === 'completed' || task.status === 'cancelled')
      throw new BusinessRuleError(
        'conflict',
        'PRODUCTION_TASK_INVALID_STATE',
        '已结束或已取消的任务不能修改市场资料',
      );
    if (task.status !== 'draft' && editingDraftFields)
      throw new BusinessRuleError(
        'conflict',
        'PRODUCTION_TASK_INVALID_STATE',
        '下达后不能修改任务号、产品型号和任务类型',
      );
  }
}

export function authorizeTaskAction(actor: Actor, task: TaskRecord, action: TaskAction) {
  requireTaskAccess(task, actor);
  if (action.type === 'release' || action.type === 'configure-steps') {
    requireAllowed(canPrepare(actor, task), '仅技术部主管和本任务的技术负责人可下达或调整工序');
  } else if (action.type === 'cancel' && task.status === 'draft') {
    requireAllowed(
      permissionMatches(actor.permissions, rights.create),
      '只有市场部可取消未下达的任务',
    );
  } else
    requireAllowed(
      permissionMatches(actor.permissions, rights.transition),
      '没有办理生产状态的权限',
    );
}
