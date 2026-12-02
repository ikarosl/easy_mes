export const ALL_PERMISSIONS = '*';

export function permissionMatches(
  granted: ReadonlySet<string> | readonly string[],
  required?: string | readonly string[],
): boolean {
  if (required === undefined) return true;
  const hasPermission =
    'has' in granted
      ? (code: string) => granted.has(code)
      : (code: string) => granted.includes(code);
  const hasAllPermissions = hasPermission(ALL_PERMISSIONS);
  return typeof required === 'string'
    ? hasAllPermissions || hasPermission(required)
    : required.some((code) => hasAllPermissions || hasPermission(code));
}
