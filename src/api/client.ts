/* ── API Client — Base fetch wrapper ── */

const BASE_URL = import.meta.env.VITE_API_URL || '';

interface FetchOptions extends RequestInit {
  params?: Record<string, string>;
  skipAuthRedirect?: boolean;
}

// In-memory session token (never persisted to localStorage/sessionStorage;
// HttpOnly cookie maintains session across reloads)
let inMemoryToken: string | null = null;
let onUnauthorizedCallback: (() => void) | null = null;

export function setAuthToken(token: string | null) {
  inMemoryToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryToken;
}

export function setUnauthorizedHandler(handler: (() => void) | null) {
  onUnauthorizedCallback = handler;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function request<T>(endpoint: string, options: FetchOptions = {}): Promise<T> {
  const { params, skipAuthRedirect, ...fetchOptions } = options;

  let url = `${BASE_URL}${endpoint}`;
  if (params) {
    const searchParams = new URLSearchParams(params);
    const query = searchParams.toString();
    if (query) {
      url += `?${query}`;
    }
  }

  const headers: Record<string, string> = {
    'X-Requested-With': 'XMLHttpRequest',
    ...((fetchOptions.headers as Record<string, string>) || {}),
  };

  // Only set Content-Type for JSON bodies (not FormData)
  if (fetchOptions.body && !(fetchOptions.body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
  }

  // Attach in-memory Bearer token if available (cookie is also sent via credentials: 'include')
  if (inMemoryToken && !headers['Authorization']) {
    headers['Authorization'] = `Bearer ${inMemoryToken}`;
  }

  const response = await fetch(url, {
    ...fetchOptions,
    credentials: 'include',
    headers,
  });

  if (!response.ok) {
    if (
      response.status === 401 &&
      !skipAuthRedirect &&
      !endpoint.startsWith('/api/auth/login') &&
      !endpoint.startsWith('/api/auth/register') &&
      !endpoint.startsWith('/api/auth/me')
    ) {
      onUnauthorizedCallback?.();
    }
    const errorBody = await response.json().catch(() => ({}));
    throw new ApiError(errorBody.error || `Request failed: ${response.status}`, response.status);
  }

  return response.json();
}

export const api = {
  get: <T>(endpoint: string, params?: Record<string, string>, options?: FetchOptions) =>
    request<T>(endpoint, { ...options, method: 'GET', params }),

  post: <T>(endpoint: string, body?: unknown, options?: FetchOptions) =>
    request<T>(endpoint, {
      ...options,
      method: 'POST',
      body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
    }),

  put: <T>(endpoint: string, body: unknown, options?: FetchOptions) =>
    request<T>(endpoint, {
      ...options,
      method: 'PUT',
      body: JSON.stringify(body),
    }),

  delete: <T>(endpoint: string, options?: FetchOptions) =>
    request<T>(endpoint, { ...options, method: 'DELETE' }),

  upload: <T>(endpoint: string, formData: FormData, options?: FetchOptions) =>
    request<T>(endpoint, {
      ...options,
      method: 'POST',
      body: formData,
    }),
};
