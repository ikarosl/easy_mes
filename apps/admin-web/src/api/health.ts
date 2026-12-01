import { healthReady } from './generated/health';

export async function fetchApiReadiness(): Promise<boolean> {
  const { status, data } = await healthReady({
    cache: 'no-store',
    signal: AbortSignal.timeout(5000),
  });
  return status >= 200 && status < 300 && data?.status === 'ok';
}
