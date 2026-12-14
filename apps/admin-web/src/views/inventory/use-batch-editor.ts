import { computed, nextTick, onScopeDispose, watch, type Ref } from 'vue';
import { useRoute } from 'vue-router';
import type { InventoryBatchDto } from '../../api/generated/api.schemas';
import { useIdempotentSubmission } from '../../composables/requests/use-idempotent-submission';
import { useAuthStore } from '../../stores/auth';
import { useTabsStore } from '../../stores/tabs';

export interface BatchEditorProps {
  batch: InventoryBatchDto;
  enabled: boolean;
  reload: () => Promise<InventoryBatchDto | undefined>;
}

export function useBatchEditor(
  props: BatchEditorProps,
  editing: Ref<InventoryBatchDto | undefined>,
  changed: Ref<boolean>,
  canEdit: Ref<boolean>,
) {
  const auth = useAuthStore();
  const generation = auth.sessionGeneration;
  let disposed = false;
  const submission = useIdempotentSubmission<{ id: string }>(
    {
      isCurrent: () => !disposed && auth.sessionGeneration === generation && canEdit.value,
      isActive: () => props.enabled,
    },
    (result) => result.id === props.batch.id,
    'transport',
  );
  const locked = computed(
    () => submission.submitting.value || submission.conflict.value || submission.unconfirmed.value,
  );
  const closeStatus = () =>
    submission.submitting.value
      ? 'saving'
      : changed.value || submission.unconfirmed.value
        ? 'dirty'
        : 'clean';
  const route = useRoute();
  if (typeof route.name === 'string')
    onScopeDispose(useTabsStore().registerCloseGuard(route.name, closeStatus));
  function warn(event: BeforeUnloadEvent) {
    event.preventDefault();
    event.returnValue = '';
  }
  watch(closeStatus, (state) => {
    if (state === 'clean') window.removeEventListener('beforeunload', warn);
    else window.addEventListener('beforeunload', warn);
  });
  onScopeDispose(() => {
    disposed = true;
    window.removeEventListener('beforeunload', warn);
  });
  async function discard(): Promise<boolean> {
    if (!editing.value) return true;
    if (!(await submission.confirmDiscard(changed.value))) return false;
    editing.value = undefined;
    submission.reset();
    return true;
  }
  async function refreshConflict() {
    const latest = await props.reload();
    if (!latest || !editing.value || disposed) return;
    await nextTick();
    editing.value = canEdit.value ? latest : undefined;
    submission.reset();
  }
  return { submission, locked, discard, refreshConflict };
}
