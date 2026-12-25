import {
  trackingCardNumberMaxLength,
  trackingItemMarkCodeMaxLength,
} from '@mes/contracts/production';
import { textLength } from '@mes/contracts/text';
import { ElMessage } from 'element-plus';

// 扫码枪也可能逐字输入。按完整内容检查，避免截短后误查其他追踪卡。
export function isScanTooLong(code: string): boolean {
  if (textLength(code.trim()) <= trackingCardNumberMaxLength) return false;
  ElMessage.warning({
    message: `扫码内容最多 ${trackingCardNumberMaxLength} 个字符，请核对后重新扫描或输入。`,
    grouping: true,
  });
  return true;
}

export function isMarkQueryTooLong(code: string): boolean {
  if (textLength(code.trim()) <= trackingItemMarkCodeMaxLength) return false;
  ElMessage.warning({
    message: `单件刻码最多 ${trackingItemMarkCodeMaxLength} 位，请核对后重新查询。`,
    grouping: true,
  });
  return true;
}
