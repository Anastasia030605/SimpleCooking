export class ApiRequestError extends Error {
  constructor(message: string, public readonly status: number | null = null) {
    super(message);
    this.name = 'ApiRequestError';
  }
}

/** All authenticated calls share the origin and use the HttpOnly session cookie. */
export async function apiRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      ...options,
      credentials: 'same-origin',
      headers: { Accept: 'application/json', ...(!['GET', 'HEAD'].includes(options.method ?? 'GET') ? { 'Content-Type': 'application/json' } : {}), ...options.headers },
    });
  } catch (error) {
    if (options.signal?.aborted || (error instanceof Error && error.name === 'AbortError')) throw error;
    throw new ApiRequestError('Не удалось связаться с сервером. Попробуйте ещё раз.');
  }
  if (response.status === 204 && response.ok) return undefined as T;
  let body: unknown;
  try { body = await response.json(); } catch {
    throw new ApiRequestError('Сервер вернул некорректный ответ. Попробуйте ещё раз.', response.status);
  }
  if (!response.ok) {
    const message = (body as { error?: { message?: unknown } })?.error?.message;
    throw new ApiRequestError(typeof message === 'string' ? message : 'Не удалось выполнить операцию. Попробуйте ещё раз.', response.status);
  }
  return body as T;
}
