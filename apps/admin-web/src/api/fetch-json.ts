export async function fetchJson<ResponseEnvelope>(
  url: string,
  options: RequestInit,
): Promise<ResponseEnvelope> {
  const response = await fetch(url, options);
  const body = await response.text();
  let data: unknown = body || undefined;

  if (body) {
    try {
      data = JSON.parse(body);
    } catch (error) {
      if (response.ok) throw error;
    }
  }

  return { data, status: response.status, headers: response.headers } as ResponseEnvelope;
}
