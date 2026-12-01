export const databaseIdPattern = /^[1-9][0-9]{0,19}$/;
const maxDatabaseId = '18446744073709551615';

export function isDatabaseId(value: unknown): value is string {
  return typeof value === 'string'
    && databaseIdPattern.test(value)
    && (value.length < maxDatabaseId.length || value <= maxDatabaseId);
}
