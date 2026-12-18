import { defineStore } from 'pinia';
import { parseProductionQuantity } from '../production-quantity';
import { trackingIdPattern } from './tracking-requests';
import { isWorkbenchPersonKey, type WorkbenchPersonKey } from './use-workbench-recent-operators';

interface WorkbenchSetup {
  taskId: string | null;
  stepId: string;
  leader: (WorkbenchPersonKey & { name?: string }) | null;
  trayMode: boolean;
  createQuantity: string;
  createBaseline: string;
}

function emptySetup(): WorkbenchSetup {
  return {
    taskId: null,
    stepId: '',
    leader: null,
    trayMode: false,
    createQuantity: '1',
    createBaseline: '1',
  };
}

function storageKey(userId: string): string {
  return `easy-mes:workbench:operations:${userId}`;
}

export function clearWorkbenchSetup(userId: string): void {
  try {
    localStorage.removeItem(storageKey(userId));
  } catch {
    // 浏览器禁用存储时仍可关闭工作台或退出登录。
  }
}

function isId(value: unknown): value is string {
  return typeof value === 'string' && trackingIdPattern.test(value);
}

function readSetup(userId: string): WorkbenchSetup {
  const setup = emptySetup();
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(storageKey(userId)) ?? 'null');
    if (!saved || typeof saved !== 'object') return setup;
    if ('leader' in saved && isWorkbenchPersonKey(saved.leader)) {
      // 重新查到启用的组长后才能带入姓名、接收扫码。
      setup.leader = { id: saved.leader.id, code: saved.leader.code };
    }
    // 隐藏扫烤盘期间只扫追踪卡，避免恢复后无法切回扫卡。
    // setup.trayMode = 'trayMode' in saved && saved.trayMode === true;
    if (!('taskId' in saved) || !isId(saved.taskId)) return setup;
    setup.taskId = saved.taskId;
    if (!('stepId' in saved) || !isId(saved.stepId)) return setup;
    setup.stepId = saved.stepId;
    if ('createQuantity' in saved && typeof saved.createQuantity === 'string') {
      setup.createQuantity =
        parseProductionQuantity(saved.createQuantity) === null ? '' : saved.createQuantity;
    }
    if (
      'createBaseline' in saved &&
      typeof saved.createBaseline === 'string' &&
      parseProductionQuantity(saved.createBaseline) !== null
    )
      setup.createBaseline = saved.createBaseline;
  } catch {
    // 本机记录损坏或不可读时，仍可手动选择。
  }
  return setup;
}

export const useWorkbenchSetupStore = defineStore('workbench-operations', {
  state: emptySetup,
  actions: {
    restore(userId: string): void {
      this.$state = readSetup(userId);
    },
    save(userId: string): boolean {
      const { taskId, stepId, leader, trayMode, createQuantity, createBaseline } = this;
      if (!taskId && !leader && !trayMode) {
        clearWorkbenchSetup(userId);
        return true;
      }
      try {
        localStorage.setItem(
          storageKey(userId),
          JSON.stringify({
            taskId,
            stepId,
            leader: leader && { id: leader.id, code: leader.code },
            trayMode,
            createQuantity,
            createBaseline,
          }),
        );
        return true;
      } catch {
        // 无法保存时不要在下次打开时带出上一次的选择。
        clearWorkbenchSetup(userId);
        return false;
      }
    },
  },
});
