import { healthReady } from './generated/health';

export async function fetchApiReadiness(): Promise<boolean> {
  const { status, data } = await healthReady({
    headers: { 'Cache-Control': 'no-cache, no-store' },
    timeout: 5000,
    skipErrorHandling: true,
  });
  return status >= 200 && status < 300 && data?.status === 'ok';
}
