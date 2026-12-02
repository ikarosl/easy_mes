import { computed, onScopeDispose, shallowReactive, watch, type ComputedRef } from 'vue';
import { checkProductionTrackingItemMarkAvailability } from '../../../api/generated/production-tracking';
import {
  invalidTrackingItemMarkCode,
  isValidTrackingItemMarkCode,
  normalizeTrackingItemMarkCode,
} from './tracking-item-mark-code';
import type { TrackingCardItem, TrackingItemMark } from './tracking-requests';

export interface WorkspaceMarkDraft {
  original: TrackingItemMark;
  input: string;
  transfer?: TrackingCardItem;
}

type Check = 'checking' | 'available' | 'occupied' | 'failed';
export interface MarkFieldFeedback {
  state: 'invalid' | 'failed' | 'checking' | 'valid';
  message: string;
}

export function useWorkspaceMarkValidation(
  drafts: ComputedRef<WorkspaceMarkDraft[]>,
  enabled: () => boolean,
  invalidDraft: (draft: WorkspaceMarkDraft) => string,
) {
  const checks = shallowReactive(new Map<string, Check>());
  const cancel = new Map<string, () => void>();
  const codes = computed(
    () =>
      new Set(
        drafts.value
          .filter(({ transfer }) => !transfer)
          .map(({ input }) => normalizeTrackingItemMarkCode(input))
          .filter(isValidTrackingItemMarkCode),
      ),
  );

  function check(code: string, delay = 0): void {
    if (!enabled() || !codes.value.has(code)) return;
    cancel.get(code)?.();
    checks.set(code, 'checking');
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const { data } = await checkProductionTrackingItemMarkAvailability(
          { markCodes: [code] },
          { signal: controller.signal, skipErrorHandling: true },
        );
        if (controller.signal.aborted || !enabled()) return;
        const result = data.items.find(({ markCode }) => markCode === code);
        checks.set(code, !result ? 'failed' : result.available ? 'available' : 'occupied');
      } catch {
        if (!controller.signal.aborted && enabled()) checks.set(code, 'failed');
      } finally {
        if (!controller.signal.aborted) cancel.delete(code);
      }
    }, delay);
    cancel.set(code, () => {
      clearTimeout(timer);
      controller.abort();
    });
  }

  function clear(): void {
    for (const stop of cancel.values()) stop();
    cancel.clear();
    checks.clear();
  }
  function refresh(): void {
    clear();
    for (const code of codes.value) check(code, 300);
  }
  watch(
    [codes, enabled],
    ([current, active]) => {
      if (!active) return clear();
      for (const code of checks.keys()) {
        if (!current.has(code)) {
          cancel.get(code)?.();
          cancel.delete(code);
          checks.delete(code);
        }
      }
      for (const code of current) if (!checks.has(code)) check(code, 300);
    },
    { immediate: true },
  );
  onScopeDispose(clear);

  const fields = computed(() => {
    const targets = new Map<string, number>();
    const sources = new Map<string, TrackingItemMark>();
    for (const { original, input } of drafts.value) {
      sources.set(original.markCode, original);
      const target = normalizeTrackingItemMarkCode(input);
      if (target) targets.set(target, (targets.get(target) ?? 0) + 1);
    }
    const result = new Map<string, MarkFieldFeedback>();
    for (const draft of drafts.value) {
      const { original, input, transfer } = draft;
      const code = normalizeTrackingItemMarkCode(input);
      const remote = checks.get(code);
      const source = sources.get(code);
      const stale = invalidDraft(draft);
      let field: MarkFieldFeedback;
      if (stale) field = { state: 'invalid', message: stale };
      else if (!code)
        field = original.canClear
          ? { state: 'valid', message: '保存后释放原码' }
          : { state: 'invalid', message: '此件必须保留编码' };
      else if (!isValidTrackingItemMarkCode(code))
        field = { state: 'invalid', message: invalidTrackingItemMarkCode };
      else if ((targets.get(code) ?? 0) > 1)
        field = { state: 'invalid', message: '本次提交中该刻码重复' };
      else if (transfer) continue;
      else if (!original.canClear && (targets.has(original.markCode) || source))
        field = { state: 'invalid', message: '此件只能改为未占用的编码' };
      else if (source && !source.canClear)
        field = { state: 'invalid', message: '原绑定不能参与换码' };
      else if (remote === 'failed') field = { state: 'failed', message: '查重失败' };
      else if (!remote || remote === 'checking')
        field = { state: 'checking', message: '正在查重…' };
      else if (remote === 'occupied' && !source)
        field = { state: 'invalid', message: '编码已被占用，请更换' };
      else if (source)
        field =
          remote === 'occupied'
            ? { state: 'valid', message: '随本次更改换码' }
            : { state: 'invalid', message: '原码占用已变化，请刷新核对' };
      else field = { state: 'valid', message: '编码可用' };
      result.set(original.id, field);
    }
    return result;
  });
  const issues = computed(
    () =>
      [...fields.value.values()].filter(({ state }) => state === 'invalid' || state === 'failed')
        .length,
  );
  const checking = computed(() =>
    [...fields.value.values()].some(({ state }) => state === 'checking'),
  );
  return {
    fields,
    issues,
    checking,
    refresh,
    retry: (input: string) => check(normalizeTrackingItemMarkCode(input)),
  };
}
