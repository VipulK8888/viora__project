export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

let currentCsrfToken = '';
let onReauthRequiredHandler: (() => Promise<boolean>) | null = null;

export function setCsrfToken(token: string) {
  currentCsrfToken = token || '';
}

export function getCsrfToken(): string {
  return currentCsrfToken;
}

export function registerReauthHandler(handler: (() => Promise<boolean>) | null) {
  onReauthRequiredHandler = handler;
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit & { skipReauthRetry?: boolean } = {},
): Promise<T> {
  const url = path.startsWith('/api') ? path : `/api/v1${path}`;
  const method = (options.method || 'GET').toUpperCase();
  const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;

  const headers = new Headers(options.headers || {});
  if (!isFormData && !headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method) && currentCsrfToken) {
    headers.set('X-CSRF-Token', currentCsrfToken);
  }

  const response = await fetch(url, {
    ...options,
    method,
    headers,
    credentials: 'include',
  });

  if (response.status === 428 && !options.skipReauthRetry && onReauthRequiredHandler) {
    const reauthed = await onReauthRequiredHandler();
    if (reauthed) {
      return apiRequest<T>(path, { ...options, skipReauthRetry: true });
    }
  }

  const contentType = response.headers.get('content-type') || '';
  if (!response.ok) {
    if (contentType.includes('application/json')) {
      const payload = (await response.json()) as {
        error?: { code?: string; message?: string; details?: unknown };
      };
      throw new ApiError(
        response.status,
        payload.error?.code || 'REQUEST_FAILED',
        payload.error?.message || `Request failed (${response.status})`,
        payload.error?.details,
      );
    }
    throw new ApiError(response.status, 'REQUEST_FAILED', `Request failed (${response.status})`);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  if (contentType.includes('application/json')) {
    return (await response.json()) as T;
  }

  return (await response.text()) as unknown as T;
}

export const api = {
  get: <T>(path: string) => apiRequest<T>(path, { method: 'GET' }),
  post: <T>(path: string, body?: unknown, extraHeaders?: Record<string, string>) =>
    apiRequest<T>(path, {
      method: 'POST',
      body: body instanceof FormData ? body : JSON.stringify(body ?? {}),
      headers: extraHeaders,
    }),
  put: <T>(path: string, body?: unknown) =>
    apiRequest<T>(path, {
      method: 'PUT',
      body: body instanceof FormData ? body : JSON.stringify(body ?? {}),
    }),
  patch: <T>(path: string, body?: unknown) =>
    apiRequest<T>(path, {
      method: 'PATCH',
      body: JSON.stringify(body ?? {}),
    }),
  delete: <T>(path: string) => apiRequest<T>(path, { method: 'DELETE' }),
};
