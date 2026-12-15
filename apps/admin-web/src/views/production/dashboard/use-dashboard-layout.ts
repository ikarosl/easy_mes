import { computed, ref } from 'vue';
import { ElMessage } from 'element-plus';
import { useAuthStore } from '../../../stores/auth';

const allModules = ['schedule', 'flow', 'output', 'abnormalities'] as const;
type Module = (typeof allModules)[number];
export const moduleLabels = {
  schedule: '工单 / 任务排期',
  flow: '工序流转',
  output: '产出数量对比',
  abnormalities: '异常原因排行',
} satisfies Record<Module, string>;

export function useDashboardLayout(canTrack: boolean) {
  const auth = useAuthStore();
  const modules = allModules.filter((key) => canTrack || key === 'schedule' || key === 'output');
  const order = ref<Module[]>([...modules]);
  const visible = ref<Module[]>([...modules]);
  const visibleModules = computed(() =>
    order.value.filter((module) => visible.value.includes(module)),
  );
  const storageKey = `easy-mes.dashboard.${canTrack ? 'tracking' : 'tasks'}.${auth.user?.id ?? 'anonymous'}`;
  const settingsOpen = ref(false);
  const settingsOrder = ref<Module[]>([]);
  const settingsVisible = ref<Module[]>([]);
  function isModules(value: unknown): value is Module[] {
    return (
      Array.isArray(value) &&
      value.every((item) => modules.some((module) => module === item)) &&
      new Set(value).size === value.length
    );
  }
  function restoreSettings(): void {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(storageKey) ?? 'null');
      if (
        typeof saved === 'object' &&
        saved !== null &&
        'order' in saved &&
        'visible' in saved &&
        isModules(saved.order) &&
        saved.order.length === modules.length &&
        isModules(saved.visible) &&
        saved.visible.length
      ) {
        order.value = saved.order;
        visible.value = saved.visible;
      }
    } catch {
      // 无法读取个人布局时显示默认模块。
    }
  }
  restoreSettings();
  function openSettings(): void {
    settingsOrder.value = [...order.value];
    settingsVisible.value = [...visible.value];
    settingsOpen.value = true;
  }
  function move(index: number, delta: number): void {
    const items = [...settingsOrder.value];
    const [item] = items.splice(index, 1);
    if (item) items.splice(index + delta, 0, item);
    settingsOrder.value = items;
  }
  function setModuleVisible(module: Module, checked: boolean): void {
    settingsVisible.value = checked
      ? [...new Set([...settingsVisible.value, module])]
      : settingsVisible.value.filter((item) => item !== module);
  }
  function saveSettings(): void {
    order.value = [...settingsOrder.value];
    visible.value = [...settingsVisible.value];
    settingsOpen.value = false;
    try {
      localStorage.setItem(
        storageKey,
        JSON.stringify({ order: order.value, visible: visible.value }),
      );
      ElMessage.success('看板布局已保存');
    } catch {
      ElMessage.warning('浏览器无法保存布局，本次调整仅在当前页面生效。');
    }
  }

  return {
    modules,
    visibleModules,
    visible,
    settingsOpen,
    settingsOrder,
    settingsVisible,
    openSettings,
    setModuleVisible,
    move,
    saveSettings,
  };
}
