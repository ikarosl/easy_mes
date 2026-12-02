import { createHash } from 'node:crypto';

/** 对象键排序，数组保序，区分缺失字段和显式 null。 */
export function requestFingerprint(request: object): string {
  return createHash('sha256')
    .update(JSON.stringify(normalize(request, new Set())))
    .digest('hex');
}

function normalize(value: unknown, seen: Set<object>): unknown {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value !== 'object' || seen.has(value)) {
    throw new TypeError('请求指纹只接受无循环引用的 JSON 值。');
  }

  seen.add(value);
  try {
    if (Array.isArray(value)) return Array.from(value, (item) => normalize(item, seen));
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) {
      throw new TypeError('参与请求指纹计算的对象必须为普通对象。');
    }
    const fields = value as Record<string, unknown>;
    const entries = Object.keys(fields)
      .sort()
      .flatMap((key) => {
        const item = fields[key];
        return item === undefined ? [] : [[key, normalize(item, seen)]];
      });
    return Object.fromEntries(entries);
  } finally {
    seen.delete(value);
  }
}
