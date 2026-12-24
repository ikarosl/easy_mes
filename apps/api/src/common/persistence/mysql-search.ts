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

export function numberFilter(
  column: string,
  prefix: string,
  term: string | undefined,
  values: (string | number)[],
) {
  if (!term) return '';
  const number = term.toUpperCase();
  if (number.startsWith(prefix) && /^\d{8}-[1-9]\d*$/.test(number.slice(prefix.length))) {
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
