import { computed } from 'vue';
import {
  useIdempotentSubmission,
  type SubmissionScope,
} from '../../../composables/requests/use-idempotent-submission';
import { lastTrackingChange } from '../tracking/tracking-requests';
import { publishOutputChange } from './output-changes';

const invalidState = 'PRODUCTION_OUTPUT_INVALID_STATE';

export function useOutputSubmission<T>(scope: SubmissionScope, confirmData: (data: T) => boolean) {
  const submission = useIdempotentSubmission(
    scope,
    confirmData,
    'transport',
    (error) =>
      error.status === 409 &&
      (error.code === 'CONCURRENT_MODIFICATION' || error.code === invalidState),
  );
  const changed = computed(
    () => submission.conflict.value || submission.rejectionCode.value === invalidState,
  );
  return { ...submission, changed };
}

export function refreshOutputAndTracking(taskId: string, cardId?: string): void {
  lastTrackingChange.value = { taskId, cardId };
  publishOutputChange(taskId);
}
