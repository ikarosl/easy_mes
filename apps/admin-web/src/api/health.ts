export async function fetchApiReadiness(): Promise<boolean> {
  const response = await fetch('/api/health/ready', {
    cache: 'no-store',
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) {
    return false;
  }

  const data: unknown = await response.json();
  return typeof data === 'object' && data !== null && 'status' in data && data.status === 'ok';
}
