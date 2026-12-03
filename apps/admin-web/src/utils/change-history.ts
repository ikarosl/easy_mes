import { formatBeijingDateTime, normalizeDateOnly } from '@mes/utils';

export interface ChangeHistoryField {
  label: string;
  before?: string;
  after?: string;
}

export interface ChangeHistoryDescription {
  title: string;
  fields?: ChangeHistoryField[];
  reason?: string;
}

export interface ChangeHistoryEntry extends ChangeHistoryDescription {
  id: string;
  actor: string;
  createdAt: string;
  time: string;
  raw?: { before: string; after: string };
}

export interface ChangeHistoryState {
  entries: ChangeHistoryEntry[];
  hasMore: boolean;
  loading?: 'latest' | 'earlier';
  failure?: 'latest' | 'earlier';
}

interface HistoryRecordMeta {
  id: string;
  actorId: string;
  actorName: string | null;
  createdAt: string;
}

interface HistoryRecord extends HistoryRecordMeta {
  action: string;
  beforeData: string | null;
  afterData: string;
}

type DescribeChange = (
  action: string,
  before: unknown,
  after: unknown,
) => ChangeHistoryDescription | null;

export function changeHistoryEntryMeta(
  row: HistoryRecordMeta,
): Pick<ChangeHistoryEntry, 'id' | 'actor' | 'createdAt' | 'time'> {
  return {
    id: row.id,
    actor: row.actorName || (row.actorId === '0' ? '系统' : `用户 ID ${row.actorId}`),
    createdAt: row.createdAt,
    time: formatBeijingDateTime(row.createdAt),
  };
}

export function presentChangeHistoryEntry(
  row: HistoryRecord,
  describe?: DescribeChange,
): ChangeHistoryEntry {
  const entry = changeHistoryEntryMeta(row);
  if (describe) {
    try {
      const before: unknown = row.beforeData === null ? null : JSON.parse(row.beforeData);
      const after: unknown = JSON.parse(row.afterData);
      const description = describe(row.action, before, after);
      if (description) return { ...entry, ...description };
    } catch (error) {
      // 无法解析的 JSON 或日期保留原始文本，避免丢失历史值。
      if (!(error instanceof SyntaxError || error instanceof RangeError)) throw error;
    }
  }
  return {
    ...entry,
    title: row.action,
    raw: { before: row.beforeData ?? 'null', after: row.afterData },
  };
}

type Snapshot = Record<string, unknown>;
type Formatter = (value: unknown) => string | undefined;
interface Field {
  format: Formatter;
  label?: string;
  nullable?: boolean;
  display?: (value: string, snapshot: Snapshot) => string;
}
type Schema = Record<string, Field>;

export const text: Formatter = (value) => (typeof value === 'string' ? value : undefined);
export const id: Formatter = (value) =>
  typeof value === 'string' && /^[1-9]\d*$/.test(value) ? value : undefined;
export const positiveInteger: Formatter = (value) =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? String(value) : undefined;
export const date: Formatter = (value) =>
  typeof value === 'string' ? normalizeDateOnly(value) : undefined;
export const time: Formatter = (value) =>
  typeof value === 'string' ? formatBeijingDateTime(value) : undefined;
export function lookup(labels: Readonly<Record<string, string>>, key: unknown): string | undefined {
  return typeof key === 'string' && Object.hasOwn(labels, key) ? labels[key] : undefined;
}
export const named =
  (labels: Readonly<Record<string, string>>): Formatter =>
  (value) =>
    lookup(labels, value);
export const field = (format: Formatter, label?: string): Field => ({ format, label });
export const nullable = (format: Formatter, label?: string, display?: Field['display']): Field => ({
  format,
  label,
  nullable: true,
  display,
});

export function matches(value: unknown, schema: Schema): value is Snapshot {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const record = value as Snapshot;
  if (Object.keys(record).length !== Object.keys(schema).length) return false;
  return Object.entries(schema).every(
    ([key, spec]) =>
      Object.hasOwn(record, key) &&
      ((record[key] === null && spec.nullable) || spec.format(record[key]) !== undefined),
  );
}

function displayValue(snapshot: Snapshot, key: string, spec: Field): string {
  if (snapshot[key] === null) return '未填写';
  const value = spec.format(snapshot[key]);
  if (value === undefined) return '未填写';
  return spec.display ? spec.display(value, snapshot) : value;
}

export function changes(
  title: string,
  schema: Schema,
  before: Snapshot | null,
  after: Snapshot,
): ChangeHistoryDescription {
  const fields: ChangeHistoryField[] = [];
  for (const [key, spec] of Object.entries(schema)) {
    if (!spec.label || before?.[key] === after[key]) continue;
    if (before === null && after[key] === null) continue;
    fields.push({
      label: spec.label,
      before: before && Object.hasOwn(before, key) ? displayValue(before, key, spec) : undefined,
      after: displayValue(after, key, spec),
    });
  }
  return { title, fields };
}
