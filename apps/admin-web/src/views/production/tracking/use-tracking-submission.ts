import {
  type SubmissionScope,
  useIdempotentSubmission,
} from '../../../composables/requests/use-idempotent-submission';

export { useSubmissionErrorNotice as useTrackingErrorNotice } from '../../../composables/requests/use-idempotent-submission';

export function useTrackingSubmission<T>(
  scope: SubmissionScope,
  confirmData?: (data: T) => boolean,
  errorPresentation?: 'global' | 'transport',
) {
  return useIdempotentSubmission(
    scope,
    confirmData,
    errorPresentation,
    (error) =>
      error.status === 409 &&
      (error.code === 'CONCURRENT_MODIFICATION' ||
        error.code === 'PRODUCTION_TRACKING_INVALID_STATE' ||
        error.code === 'PRODUCTION_TRAY_BINDING_CHANGED'),
  );
}
