import { BusinessRuleError, type BusinessErrorKind } from '../../../common/business-rule-error.js';

export type AttachmentErrorCode =
  | 'NOT_FOUND'
  | 'CONCURRENT_MODIFICATION'
  | 'ATTACHMENT_REFERENCED'
  | 'ATTACHMENT_NOT_AVAILABLE'
  | 'INVALID_ATTACHMENT_REFERENCE'
  | 'IMMUTABLE_ATTACHMENT_REFERENCE'
  | 'INVALID_ATTACHMENT_STATE'
  | 'INVALID_ATTACHMENT_INPUT'
  | 'ATTACHMENT_TOO_LARGE'
  | 'UNSUPPORTED_ATTACHMENT_TYPE'
  | 'ATTACHMENT_CLEANUP_IN_PROGRESS'
  | 'STORAGE_UNAVAILABLE'
  | 'VERSIONED_BUCKET_UNSUPPORTED';

const errorKinds: Record<AttachmentErrorCode, BusinessErrorKind> = {
  NOT_FOUND: 'not-found',
  CONCURRENT_MODIFICATION: 'conflict',
  ATTACHMENT_REFERENCED: 'conflict',
  ATTACHMENT_NOT_AVAILABLE: 'conflict',
  INVALID_ATTACHMENT_REFERENCE: 'invalid-input',
  IMMUTABLE_ATTACHMENT_REFERENCE: 'invalid-input',
  INVALID_ATTACHMENT_STATE: 'conflict',
  INVALID_ATTACHMENT_INPUT: 'invalid-input',
  ATTACHMENT_TOO_LARGE: 'payload-too-large',
  UNSUPPORTED_ATTACHMENT_TYPE: 'unsupported-media-type',
  ATTACHMENT_CLEANUP_IN_PROGRESS: 'conflict',
  STORAGE_UNAVAILABLE: 'bad-gateway',
  VERSIONED_BUCKET_UNSUPPORTED: 'invalid-input',
};

export class AttachmentError extends BusinessRuleError {
  constructor(
    readonly code: AttachmentErrorCode,
    message: string,
  ) {
    super(errorKinds[code], code, message);
  }
}
