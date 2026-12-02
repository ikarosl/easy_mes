export interface ProductSpecColumn {
  key: string;
  label: string;
}

export interface ProductSpecValues {
  columns: ProductSpecColumn[];
  rows: Record<string, string>[];
}

export const productSpecColumnKey = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;
const reservedColumnKeys = new Set(['constructor', 'prototype', '__proto__']);
export const productSpecLimits = {
  columns: 20,
  rows: 200,
  columnLabel: 100,
  cell: 1000,
};

/** 列名称去除首尾空白，单元格保留输入的文本。 */
export function normalizeProductSpecValues(value: unknown): ProductSpecValues {
  if (
    !isRecord(value) ||
    Object.keys(value).some((key) => key !== 'columns' && key !== 'rows') ||
    !Array.isArray(value.columns) ||
    !Array.isArray(value.rows)
  ) {
    throw new Error('规格参数必须包含列定义和行数据');
  }
  if (value.columns.length > productSpecLimits.columns) {
    throw new Error(`规格参数最多支持 ${productSpecLimits.columns} 列`);
  }
  if (value.rows.length > productSpecLimits.rows) {
    throw new Error(`规格参数最多支持 ${productSpecLimits.rows} 行`);
  }
  if (value.columns.length === 0 && value.rows.length !== 0) {
    throw new Error('没有列定义的规格参数不能包含行数据');
  }

  const keys = new Set<string>();
  const columns = Array.from(value.columns, (column: unknown): ProductSpecColumn => {
    if (
      !isRecord(column) ||
      Object.keys(column).some((key) => key !== 'key' && key !== 'label') ||
      typeof column.key !== 'string' ||
      !productSpecColumnKey.test(column.key) ||
      reservedColumnKeys.has(column.key)
    ) {
      throw new Error(
        '规格列标识须以英文字母开头，使用字母、数字或下划线，最多 64 个字符且不能使用保留名称',
      );
    }
    if (keys.has(column.key)) throw new Error(`规格列标识“${column.key}”重复`);
    if (typeof column.label !== 'string') throw new Error('规格列名称必须是文本');
    const label = column.label.trim();
    if (!label || [...label].length > productSpecLimits.columnLabel) {
      throw new Error(`规格列名称必填且不能超过 ${productSpecLimits.columnLabel} 个字符`);
    }
    keys.add(column.key);
    return { key: column.key, label };
  });

  const rows = Array.from(value.rows, (row: unknown, index): Record<string, string> => {
    if (!isRecord(row)) throw new Error(`规格参数第 ${index + 1} 行必须是对象`);
    if (Object.keys(row).some((key) => !keys.has(key))) {
      throw new Error(`规格参数第 ${index + 1} 行包含未定义的列`);
    }

    const cells: Record<string, string> = {};
    for (const column of columns) {
      const cell = Object.hasOwn(row, column.key) ? row[column.key] : '';
      if (typeof cell !== 'string') {
        throw new Error(`规格参数第 ${index + 1} 行的“${column.label}”必须是文本`);
      }
      if ([...cell].length > productSpecLimits.cell) {
        throw new Error(
          `规格参数第 ${index + 1} 行的“${column.label}”不能超过 ${productSpecLimits.cell} 个字符`,
        );
      }
      cells[column.key] = cell;
    }
    return cells;
  });

  return { columns, rows };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}
