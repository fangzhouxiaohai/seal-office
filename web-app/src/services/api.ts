// 统一 API 客户端：同源 /api/v1，Bearer 会话注入、超时与错误映射。
const API_BASE = (import.meta.env.VITE_API_BASE || '/api/v1').replace(/\/+$/, '');

let tokenProvider: () => string | null = () => null;
let unauthorizedHandler: (() => void) | null = null;

export function setApiSession(provider: () => string | null, onUnauthorized: (() => void) | null) {
  tokenProvider = provider;
  unauthorizedHandler = onUnauthorized;
}

export function apiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  return API_BASE + (path.startsWith('/') ? path : '/' + path);
}

export class ApiError extends Error {
  status: number;
  code?: string;
  data?: unknown;
  constructor(status: number, message: string, code?: string, data?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

export interface ApiOptions {
  method?: string;
  body?: unknown;
  headers?: Record<string, string>;
  timeoutMs?: number;
  auth?: boolean;
  skipAuthRedirect?: boolean;
  signal?: AbortSignal;
}

async function errorFrom(response: Response): Promise<ApiError> {
  let data: unknown = null;
  let message = '';
  try {
    const text = await response.text();
    if (text) {
      try {
        data = JSON.parse(text) as Record<string, unknown>;
        const parsed = data as Record<string, unknown>;
        if (typeof parsed.error === 'string') message = parsed.error;
        else if (typeof parsed.message === 'string') message = parsed.message;
      } catch {
        message = '';
      }
    }
  } catch {
    /* ignore */
  }
  if (!message) {
    if (response.status === 401) message = '登录已过期，请重新登录';
    else if (response.status === 403) message = '没有权限执行此操作';
    else if (response.status === 404) message = '请求的内容不存在';
    else if (response.status === 413) message = '内容超出大小限制';
    else if (response.status === 429) message = '操作过于频繁，请稍后重试';
    else if (response.status >= 500) message = '服务暂时不可用，请稍后重试';
    else message = '请求失败（' + response.status + '）';
  }
  const code = data && typeof (data as Record<string, unknown>).code === 'string'
    ? ((data as Record<string, unknown>).code as string)
    : undefined;
  return new ApiError(response.status, message, code, data);
}

export async function apiFetch(path: string, options: ApiOptions = {}): Promise<Response> {
  const { method = 'GET', body, headers = {}, timeoutMs = 30000, auth = true, skipAuthRedirect = false, signal } = options;
  const controller = new AbortController();
  let timedOut = false;
  const timer = timeoutMs > 0 ? window.setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs) : null;
  const onAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener('abort', onAbort, { once: true });
  }
  const finalHeaders = new Headers(headers);
  if (auth) {
    const token = tokenProvider();
    if (token) finalHeaders.set('Authorization', 'Bearer ' + token);
  }
  let payload: BodyInit | undefined;
  if (body !== undefined && body !== null) {
    if (typeof body === 'string' || body instanceof Blob || body instanceof FormData || body instanceof URLSearchParams || body instanceof ArrayBuffer) {
      payload = body;
    } else if (ArrayBuffer.isView(body)) {
      payload = body as unknown as BodyInit;
    } else {
      if (!finalHeaders.has('Content-Type')) finalHeaders.set('Content-Type', 'application/json');
      payload = JSON.stringify(body);
    }
  }
  try {
    const response = await fetch(apiUrl(path), { method, headers: finalHeaders, body: payload, signal: controller.signal, cache: 'no-store' });
    if (!response.ok) {
      const error = await errorFrom(response);
      if (response.status === 401 && auth && !skipAuthRedirect) unauthorizedHandler?.();
      throw error;
    }
    return response;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (timedOut) throw new ApiError(408, '请求超时，请检查网络后重试');
    if ((error as { name?: string })?.name === 'AbortError') throw new ApiError(499, '请求已取消');
    throw new ApiError(0, '网络连接失败，请检查网络后重试');
  } finally {
    if (timer !== null) window.clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

export async function apiJson<T>(path: string, options: ApiOptions = {}): Promise<T> {
  const response = await apiFetch(path, options);
  if (response.status === 204) return undefined as T;
  const text = await response.text();
  if (!text) return undefined as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new ApiError(502, '服务返回了无法识别的数据');
  }
}

export async function apiArrayBuffer(path: string, options: ApiOptions = {}): Promise<ArrayBuffer> {
  const response = await apiFetch(path, options);
  return response.arrayBuffer();
}

export async function apiBlob(path: string, options: ApiOptions = {}): Promise<Blob> {
  const response = await apiFetch(path, options);
  return response.blob();
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return '操作失败，请稍后重试';
}
