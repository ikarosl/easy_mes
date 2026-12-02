import { AuthClientError, type AuthRequestConfig } from '@mes/auth-client';
import { createRequestClient, toRequestError, RequestError } from '@mes/request';
import axios, {
  AxiosHeaders,
  type AxiosRequestConfig,
  type AxiosResponse,
  type RawAxiosHeaders,
} from 'axios';

type ApiRequestConfig = Pick<
  AxiosRequestConfig<unknown>,
  'url' | 'method' | 'params' | 'paramsSerializer' | 'data' | 'responseType'
> & { headers?: RawAxiosHeaders };

interface ApiRequestOptions {
  headers?: RawAxiosHeaders;
  signal?: AbortSignal;
  timeout?: number;
  onUploadProgress?: AxiosRequestConfig['onUploadProgress'];
  skipAuth?: boolean;
  onAuthenticatedSend?: () => void;
}

interface ApiResponse<Data> {
  data: Data;
  status: number;
  headers: AxiosResponse<Data>['headers'];
}

interface RequestErrorDetails {
  status?: number;
  code?: string;
  requestId?: string;
  isIndeterminate?: boolean;
}

export class ApiRequestError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly requestId?: string;
  readonly isIndeterminate: boolean;

  constructor(
    message: string,
    { status = 0, code, requestId, isIndeterminate = false }: RequestErrorDetails = {},
  ) {
    super(message);
    this.name = 'ApiRequestError';
    this.status = status;
    this.code = code;
    this.requestId = requestId;
    this.isIndeterminate = isIndeterminate;
  }
}

export function getRequestError(cause: unknown): ApiRequestError {
  if (cause instanceof ApiRequestError) return cause;
  if (cause instanceof AuthClientError) return new ApiRequestError(cause.message, cause);
  if (!axios.isAxiosError<{ message?: string; code?: string }>(cause)) {
    return new ApiRequestError('请求失败，请稍后重试。', { isIndeterminate: true });
  }

  const failure = toRequestError(cause);
  const status = cause.response?.status ?? 0;
  if (
    failure instanceof RequestError &&
    typeof cause.response?.data?.message === 'string' &&
    typeof cause.response.data.code === 'string'
  ) {
    return new ApiRequestError(failure.message, {
      status,
      code: failure.code,
      requestId: failure.requestId,
      isIndeterminate: status >= 500,
    });
  }

  const message = status ? '请求失败，请稍后重试。' : '连接中断或超时，请检查网络。';
  return new ApiRequestError(message, {
    status,
    code: cause.code,
    isIndeterminate: status === 0 || status >= 500,
  });
}

export const http = createRequestClient({ timeoutMs: 10_000, maxConcurrentReads: 4 });
http.defaults.withCredentials = true;
// 下载请求收到的 JSON 错误也是 Blob，先解码才能按原错误码处理鉴权和提示。
http.interceptors.response.use(undefined, async (cause: unknown) => {
  if (axios.isAxiosError(cause)) {
    const response = cause.response;
    const body: unknown = response?.data;
    if (response && body instanceof Blob && /^application\/(?:[\w.-]+\+)?json\b/i.test(body.type)) {
      try {
        response.data = JSON.parse(await body.text());
      } catch {
        // 接入代理有时会返回非 JSON 的错误正文，继续按 HTTP 状态处理。
      }
    }
  }
  throw cause;
});

export async function apiRequest<Data>(
  config: ApiRequestConfig,
  options?: ApiRequestOptions,
): Promise<ApiResponse<Data>> {
  const request: AuthRequestConfig = {
    ...config,
    headers: new AxiosHeaders(config.headers).set(options?.headers),
    timeout: options?.timeout,
    signal: options?.signal,
    onUploadProgress: options?.onUploadProgress,
    skipAuth: options?.skipAuth,
    onAuthenticatedSend: options?.onAuthenticatedSend,
  };
  try {
    const { data, status, headers } = await http.request<Data>(request);
    return { data, status, headers };
  } catch (cause) {
    throw getRequestError(cause);
  }
}
