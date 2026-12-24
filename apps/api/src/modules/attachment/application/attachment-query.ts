import type {
  AttachmentLifecycle,
  AttachmentReferenceState,
  TechnicalFileStorageProvider,
  TechnicalFileType,
} from '../domain/attachment.js';

export const attachmentPageDefaults = { page: 1, pageSize: 10 };
export const attachmentPageSizeMax = 100;
export { defaultKeywordLimit as attachmentKeywordMaxLength } from '@mes/contracts/text';

export interface PageQuery {
  page?: number;
  pageSize?: number;
}

export interface PageResult<T> extends Required<PageQuery> {
  items: T[];
  total: number;
}

export interface FileListQuery extends PageQuery {
  fileName?: string;
  versionNo?: string;
  fileType?: TechnicalFileType;
}

export interface AttachmentQuery extends FileListQuery {
  referenceState?: AttachmentReferenceState;
  lifecycle?: AttachmentLifecycle;
}

export interface TechnicalFileQuery extends FileListQuery {
  status?: number;
  storageProvider?: TechnicalFileStorageProvider;
}
