import { taskPermissions } from '@mes/contracts/production';
import { useAuthStore } from '../../../stores/auth';
import type { ProductionTaskItem } from './task-requests';
import { canEditTaskPlan, canOpenTaskEditor, type TaskCommand } from './task-presentation';

export type TaskFormMode = 'market' | 'assign' | 'technical';
export function useTaskAccess() {
  const auth = useAuthStore();
  const supervisor = () => auth.hasPermission(taskPermissions.assign);
  function canPrepare(task: ProductionTaskItem) {
    return Boolean(
      task.ownerId &&
      (supervisor() ||
        (auth.hasPermission(taskPermissions.prepare) && task.ownerId === auth.user?.id)),
    );
  }
  function canEdit(task: ProductionTaskItem, mode: TaskFormMode) {
    if (!canOpenTaskEditor(task)) return false;
    if (mode === 'market')
      return canEditTaskPlan(task) && auth.hasPermission(taskPermissions.create);
    if (mode === 'assign') return task.status !== 'completed' && supervisor();
    return canPrepare(task) && (task.status === 'draft' || !task.workOrderId);
  }
  function canRun(task: ProductionTaskItem, command?: TaskCommand) {
    if (!command) return false;
    if (command === 'release')
      return (
        task.status === 'draft' &&
        canPrepare(task) &&
        !!task.productId &&
        (task.taskType === 'research' || !!task.routeId)
      );
    if (command === 'cancel' && task.status === 'draft')
      return auth.hasPermission(taskPermissions.create);
    return auth.hasPermission(taskPermissions.transition);
  }
  function canConfigureSteps(task: ProductionTaskItem) {
    return (
      canPrepare(task) &&
      task.taskType === 'mass_production' &&
      (task.status === 'pending' || task.status === 'doing')
    );
  }
  const canAttachSop = () => auth.hasPermission('product:files:attach');
  const canUploadSop = () => canAttachSop() && auth.hasPermission('product:files:upload');
  const canDownloadSop = () => auth.hasPermission('product:files:download');
  return {
    canEdit,
    canPrepare,
    canRun,
    canConfigureSteps,
    canAttachSop,
    canUploadSop,
    canDownloadSop,
  };
}
