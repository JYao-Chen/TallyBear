export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}
export async function api<T = any>(
  path: string,
  method = 'GET',
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  let r: Response;
  try {
    r = await fetch('/api/' + path, {
      method,
      signal,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (e) {
    if (signal?.aborted) throw e;
    // 浏览器只给出 “Failed to fetch”，换成用户能看懂的提示
    throw new Error('网络连接失败，请重试。');
  }
  const data = await r.json().catch(() => {
    throw new ApiError(r.status === 401 ? '请重新登录' : '服务器未返回可用数据，请重试', r.status);
  });
  if (!r.ok) throw new ApiError(data.error || '请求失败', r.status);
  return data;
}
