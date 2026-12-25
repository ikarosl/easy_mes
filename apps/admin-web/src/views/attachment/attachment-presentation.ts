import type { ListAttachmentsParams } from '../../api/generated/api.schemas';
import type {
  ListAttachmentReferencesResult,
  ListAttachmentsResult,
} from '../../api/generated/attachments';

export type AttachmentListItem = ListAttachmentsResult['data']['items'][number];
export type AttachmentReferenceItem = ListAttachmentReferencesResult['data']['items'][number];

export const fileTypeLabels = {
  sop: '工序 SOP',
  specification: '规格书',
} satisfies Record<AttachmentListItem['fileType'], string>;

export const lifecycleLabels = {
  active: '正常',
  trashed: '已移入回收站',
  processing: '清理中',
  failed: '清理失败',
  completed: '已清理',
} satisfies Record<AttachmentListItem['lifecycle'], string>;

export const referenceStateLabels = {
  referenced: '有引用',
  unreferenced: '无引用',
} satisfies Record<NonNullable<ListAttachmentsParams['referenceState']>, string>;

export const ownerTypeLabels: Readonly<Record<string, string>> = {
  product_process_step: '工序',
  product_route_step: '路线步骤',
  product: '产品',
  material: '物料',
  production_task_step: '任务工序',
  production_batch_step: '生产任务步骤',
};

export const referenceSlotLabels: Readonly<Record<string, string>> = {
  default_sop: '默认 SOP',
  sop: 'SOP',
  specification: '规格书',
  actual_sop: '实际 SOP',
};

export function cleanupErrorLabel(code: string): string {
  if (code === 'STORAGE_UNAVAILABLE') return '对象存储暂时不可用，请稍后重试';
  if (code === 'VERSIONED_BUCKET_UNSUPPORTED') return '存储桶启用了版本控制，当前清理不支持此配置';
  return '文件内容清理失败，请刷新后核对当前状态';
}
