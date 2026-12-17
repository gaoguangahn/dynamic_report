/** 集中处理请求、超时和统一错误；页面不拼接后端地址或解析底层网络异常。 */
export class ApiError extends Error {
  constructor(message: string, public code: string, public requestId?: string) { super(message); }
}

export async function request<T>(path: string, options: { body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  const timeout = AbortSignal.timeout(15000);
  const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
  let response: Response;
  try {
    response = await fetch('/api/v2' + path, {
      method: options.body === undefined ? 'GET' : 'POST', cache: 'no-store', signal,
      headers: options.body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });
  } catch (error) {
    if (options.signal?.aborted) throw error;
    throw new ApiError(timeout.aborted ? '请求超时，请稍后重试。' : '暂时无法连接报告服务，请确认后端已启动。', 'NETWORK_ERROR');
  }
  const value = await response.json().catch(() => null);
  if (!response.ok) {
    const error = value?.error;
    throw new ApiError(error?.message || '报告服务暂时不可用，请稍后重试。', error?.code || `HTTP_${response.status}`, error?.request_id);
  }
  if (value === null) throw new ApiError('报告服务返回了无法识别的数据。', 'INVALID_RESPONSE');
  return value as T;
}
