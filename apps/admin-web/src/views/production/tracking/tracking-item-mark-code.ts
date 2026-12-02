import { trackingItemMarkCodeMaxLength } from '@mes/contracts/production';
import type { TrackingItemMarkChangeDto } from '../../../api/generated/api.schemas';
import type { TrackingCardItem } from './tracking-requests';

const codePattern = new RegExp(`^[1-9][0-9]{0,${trackingItemMarkCodeMaxLength - 1}}$`, 'u');
export const invalidTrackingItemMarkCode = `单件刻码须为 ${trackingItemMarkCodeMaxLength} 位以内的正整数。`;

export function normalizeTrackingItemMarkCode(value: string): string {
  const input = value.trim();
  return /^\d+$/u.test(input) && input.length <= trackingItemMarkCodeMaxLength
    ? input.replace(/^0+(?=\d)/u, '')
    : input;
}

export function isValidTrackingItemMarkCode(code: string): boolean {
  return codePattern.test(code);
}

export function nextTrackingItemMarkCode(code: string): string {
  if (!isValidTrackingItemMarkCode(code)) return '';
  const next = (BigInt(code) + 1n).toString();
  return isValidTrackingItemMarkCode(next) ? next : '';
}

export function newTrackingMarkChange(
  card: Pick<TrackingCardItem, 'id' | 'version'>,
  markCode: string,
): TrackingItemMarkChangeDto {
  return {
    cardId: card.id,
    cardVersion: card.version,
    markId: null,
    previousMarkCode: null,
    version: null,
    markCode,
  };
}
