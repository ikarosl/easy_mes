import { useEventListener, useManualRefHistory } from '@vueuse/core';
import { ElMessage } from 'element-plus';
import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue';
import { useAuthStore } from '../../stores/auth';
import { useTabsStore } from '../../stores/tabs';
import { RouteMessageBox } from '../../utils/route-message-box';
import { inSequence, readBoard, snapshot, type Board, type BoardStep } from './route-board';

export interface BoardContext {
  title: string;
  active: boolean;
  routeId: string | null;
  taskId?: string;
  steps: BoardStep[];
}

interface LocalBoard {
  title: string;
  content: string;
}

function readLocal(key: string): LocalBoard | undefined {
  const text = localStorage.getItem(key);
  if (!text) return;
  const data: unknown = JSON.parse(text);
  if (
    typeof data !== 'object' ||
    !data ||
    !('title' in data) ||
    typeof data.title !== 'string' ||
    !('content' in data) ||
    typeof data.content !== 'string'
  )
    throw new Error('不能读取画板草稿。');
  return { title: data.title, content: data.content };
}

export function useBoardStorage(context: Pick<BoardContext, 'routeId' | 'taskId'>) {
  const user = useAuthStore().user?.id;
  const prefix = 'easy-mes.route-board.' + user + '.';
  const templatePrefix = prefix + 'route.';
  const templateKey = templatePrefix + context.routeId;
  // 更换技术准备中的路线时，各自保留已保存的任务草稿。
  const key = context.taskId
    ? prefix + 'task.' + context.taskId + '.' + (context.routeId ?? 'none')
    : templateKey;

  // 预览和编辑共用同一读取顺序，优先显示本任务在当前路线下保存的草稿。
  function read() {
    const draft = readLocal(key);
    if (draft) return { board: readBoard(draft.content), own: true };
    if (context.taskId && context.routeId) {
      const template = readLocal(templateKey);
      if (template) return { board: readBoard(template.content), own: false };
    }
  }
  return { user, key, templatePrefix, read };
}

export function useBoardDraft(context: BoardContext, close: () => void) {
  const { user, key, templatePrefix, read } = useBoardStorage(context);
  const templates = shallowRef<{ key: string; title: string }[]>([]);
  const hasDraft = ref(false);
  const initial = inSequence(context.steps);
  const nodes = shallowRef(initial.nodes);
  const edges = shallowRef(initial.edges);
  const board = computed<Board>(() => ({ nodes: nodes.value, edges: edges.value }));
  function replace(next: Board) {
    nodes.value = next.nodes;
    edges.value = next.edges;
  }
  const content = computed({
    get: () => snapshot(board.value),
    set: (text: string) => replace(readBoard(text)),
  });

  function refreshTemplates() {
    try {
      const items = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (!k?.startsWith(templatePrefix) || k === key) continue;
        const item = readLocal(k);
        if (item) items.push({ key: k, title: item.title });
      }
      templates.value = items;
    } catch {
      ElMessage.warning('未能读取全部本地模板。');
    }
  }

  try {
    const draft = read();
    if (draft) {
      replace(draft.board);
      hasDraft.value = draft.own;
    }
  } catch {
    ElMessage.warning('本地画板未加载，已显示原工序。');
  }
  const baseline = ref(content.value);
  const dirty = computed(() => baseline.value !== content.value);
  const history = useManualRefHistory(content, { capacity: 40 });
  const dragging = ref(false);
  watch([content, dragging], ([text, moving]) => {
    if (!moving && text !== history.last.value.snapshot) history.commit();
  });

  function save() {
    if (!context.active || !user) return;
    try {
      localStorage.setItem(key, JSON.stringify({ title: context.title, content: content.value }));
      baseline.value = content.value;
      hasDraft.value = true;
      ElMessage.success(
        context.taskId
          ? '已保存本任务的本地草稿。'
          : '通用模板已保存在当前浏览器，可在技术准备的任务画板中带入。',
      );
    } catch {
      ElMessage.error('浏览器无法保存画板，当前编辑已保留。');
    }
  }

  function loadTemplate(id: string) {
    try {
      const template = readLocal(id);
      if (!template) throw new Error('模板已移除。');
      content.value = template.content;
    } catch {
      ElMessage.warning('本地模板未加载，请重新选择。');
    }
  }

  async function removeDraft() {
    try {
      await RouteMessageBox.confirm(
        '将删除「' +
          context.title +
          '」当前的本地画板草稿并关闭画板。未保存的修改也会丢失，删除后不能恢复。',
        '删除本地草稿',
        {
          type: 'warning',
          confirmButtonText: '删除草稿',
          cancelButtonText: '取消',
        },
      );
    } catch {
      return;
    }
    if (!context.active) return;
    try {
      localStorage.removeItem(key);
      close();
    } catch {
      ElMessage.error('浏览器未能删除草稿。');
    }
  }

  async function requestClose() {
    if (dirty.value) {
      try {
        await RouteMessageBox.confirm(
          '放弃「' + context.title + '」画板上未保存的修改？',
          '关闭画板',
          {
            type: 'warning',
            confirmButtonText: '放弃修改',
            cancelButtonText: '继续编辑',
          },
        );
      } catch {
        return;
      }
    }
    if (context.active) close();
  }

  const route = context.taskId ? 'production-tasks' : 'product-process-routes';
  onScopeDispose(useTabsStore().registerCloseGuard(route, () => (dirty.value ? 'dirty' : 'clean')));
  useEventListener(window, 'beforeunload', (event) => {
    if (dirty.value) {
      event.preventDefault();
      event.returnValue = '';
    }
  });
  return {
    nodes,
    edges,
    board,
    initial,
    replace,
    dragging,
    history,
    dirty,
    hasDraft,
    templates,
    refreshTemplates,
    save,
    requestClose,
    loadTemplate,
    removeDraft,
  };
}
