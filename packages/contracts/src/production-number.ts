export const productionNumberPrefixes = {
  work_order: 'GD',
  production_batch: 'SC',
} as const;

export type ProductionNumberKind = keyof typeof productionNumberPrefixes;
export const maxProductionSequence = 18446744073709551615n;
export const productionNumberMaxLength = 31;

export function parseProductionNumber(kind: ProductionNumberKind, value: string, today: string) {
  const prefix = productionNumberPrefixes[kind];
  const label = kind === 'work_order' ? '工单号' : '任务号';
  if (!value) return { error: '请填写' + label + '或重新生成。' };
  if (!value.startsWith(prefix)) return { error: label + '必须以 ' + prefix + ' 开头。' };
  const match = /^(\d{4})(\d{2})(\d{2})-([1-9]\d{0,19})$/.exec(value.slice(prefix.length));
  if (!match) return { error: '格式示例 ' + prefix + '20250516-8，序号从 1 开始，不补零。' };
  const date = `${match[1]}-${match[2]}-${match[3]}`;
  const instant = new Date(date + 'T00:00:00Z');
  if (
    date < '1000-01-01' ||
    !Number.isFinite(instant.getTime()) ||
    instant.toISOString().slice(0, 10) !== date
  ) {
    return { error: label + '中的日期无效。' };
  }
  if (date > today) return { error: label + '中的日期不能晚于今天。' };
  const sequence = match[4]!;
  if (BigInt(sequence) > maxProductionSequence) return { error: '序号超出范围。' };
  return { date, sequence };
}
