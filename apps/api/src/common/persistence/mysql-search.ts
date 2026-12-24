import { productionNumberPrefixes } from '@mes/contracts/production';
import {
  decodeTrackingCardBarcode,
  isCanonicalTrackingCardNo,
} from '@mes/utils/tracking-card-barcode';

function like(value: string) {
  return '%' + value.replace(/[!%_]/g, '!$&') + '%';
}

export function searchText(
  columns: string[],
  term: string | undefined,
  values: (string | number)[],
) {
  if (!term) return '';
  values.push(...columns.map(() => like(term)));
  return ' AND (' + columns.map((column) => column + " LIKE ? ESCAPE '!'").join(' OR ') + ')';
}

function isFullNumber(number: string, prefix: string) {
  return number.startsWith(prefix) && /^\d{8}-[1-9]\d*$/.test(number.slice(prefix.length));
}

export function numberFilter(
  column: string,
  prefix: string,
  term: string | undefined,
  values: (string | number)[],
) {
  if (!term) return '';
  const number = term.toUpperCase();
  if (isFullNumber(number, prefix)) {
    values.push(number);
    return ` AND ${column} = ?`;
  }
  // 输入八位日期时补齐该字段的编号前缀，其他片段仍可从编号中间匹配。
  if (/^\d{8}$/.test(number)) {
    values.push(`${prefix}${number}-%`);
  } else if (number.startsWith(prefix) && /^[\d-]*$/.test(number.slice(prefix.length))) {
    values.push(number + '%');
  } else {
    return searchText([column], term, values);
  }
  return ` AND ${column} LIKE ? ESCAPE '!'`;
}

export function trackingCardFilter(
  column: string,
  term: string | undefined,
  values: (string | number)[],
) {
  if (!term) return '';
  const card =
    decodeTrackingCardBarcode(term.toLowerCase()) ?? term.toUpperCase().replace('-K-', '-k-');
  if (isCanonicalTrackingCardNo(card)) {
    values.push(card);
    return ` AND ${column} = ?`;
  }
  const prefix = productionNumberPrefixes.production_batch;
  // 用完整任务号查卡时，保留卡号分隔符，避免 -1 同时查出 -10 的卡。
  if (isFullNumber(card, prefix)) {
    values.push(card + '-k-%');
    return ` AND ${column} LIKE ? ESCAPE '!'`;
  }
  return numberFilter(column, prefix, term, values);
}
