/**
 * RestoFlow Typed API Client with Tenant/Auth Headers & Seamless Standalone Fallback.
 * Works both live against FastAPI (http://localhost:8000/api/v1) and offline/standalone with fallbackData.
 */

export const API_BASE_URL: string =
  process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000/api/v1';

const TOKEN_STORAGE_KEY = 'restoflow_access_token';
const REFRESH_STORAGE_KEY = 'restoflow_refresh_token';
const TENANT_STORAGE_KEY = 'restoflow_tenant_slug';
const BRANCH_STORAGE_KEY = 'restoflow_branch_id';
const USER_STORAGE_KEY = 'restoflow_user';

export interface StoredAuthUser {
  id: string;
  fullName: string;
  email?: string;
  role: string;
  tenantId?: string;
  tenantSlug?: string;
  tenantNameAr?: string;
  branchId?: string;
}

export class ApiError extends Error {
  status: number;
  detail: unknown;

  constructor(message: string, status: number, detail?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.detail = detail;
  }
}

export function getStoredSession(): {
  accessToken: string | null;
  tenantSlug: string;
  branchId: string | null;
  user: StoredAuthUser | null;
} {
  if (typeof window === 'undefined') {
    return {
      accessToken: null,
      tenantSlug: process.env.NEXT_PUBLIC_DEFAULT_TENANT_SLUG || 'demo-grill',
      branchId: null,
      user: null,
    };
  }
  try {
    const accessToken = window.localStorage.getItem(TOKEN_STORAGE_KEY);
    const tenantSlug =
      window.localStorage.getItem(TENANT_STORAGE_KEY) ||
      process.env.NEXT_PUBLIC_DEFAULT_TENANT_SLUG ||
      'demo-grill';
    const branchId = window.localStorage.getItem(BRANCH_STORAGE_KEY);
    const rawUser = window.localStorage.getItem(USER_STORAGE_KEY);
    const user = rawUser ? (JSON.parse(rawUser) as StoredAuthUser) : null;
    return { accessToken, tenantSlug, branchId, user };
  } catch {
    return {
      accessToken: null,
      tenantSlug: 'demo-grill',
      branchId: null,
      user: null,
    };
  }
}

export function saveStoredSession(session: {
  accessToken?: string;
  refreshToken?: string;
  tenantSlug?: string;
  branchId?: string;
  user?: StoredAuthUser;
}): void {
  if (typeof window === 'undefined') return;
  try {
    if (session.accessToken) {
      window.localStorage.setItem(TOKEN_STORAGE_KEY, session.accessToken);
    }
    if (session.refreshToken) {
      window.localStorage.setItem(REFRESH_STORAGE_KEY, session.refreshToken);
    }
    if (session.tenantSlug) {
      window.localStorage.setItem(TENANT_STORAGE_KEY, session.tenantSlug);
    }
    if (session.branchId) {
      window.localStorage.setItem(BRANCH_STORAGE_KEY, session.branchId);
    }
    if (session.user) {
      window.localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(session.user));
    }
  } catch {
    // Ignore storage write errors.
  }
}

export function clearStoredSession(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(TOKEN_STORAGE_KEY);
    window.localStorage.removeItem(REFRESH_STORAGE_KEY);
    window.localStorage.removeItem(USER_STORAGE_KEY);
  } catch {
    // Ignore storage errors.
  }
}

function buildUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) {
    return path;
  }
  const cleanBase = API_BASE_URL.replace(/\/+$/, '');
  let normalizedPath = path.startsWith('/') ? path : `/${path}`;
  // Prevent accidental /api/v1/api/v1 duplication when callers pass '/api/v1/...'
  if (cleanBase.endsWith('/api/v1') && normalizedPath.startsWith('/api/v1/')) {
    normalizedPath = normalizedPath.slice('/api/v1'.length);
  } else if (cleanBase.endsWith('/api/v1') && normalizedPath === '/api/v1') {
    normalizedPath = '';
  }
  return `${cleanBase}${normalizedPath}`;
}

export type ApiRequestOptions<T> = RequestInit & {
  fallbackData?: T;
  timeoutMs?: number;
  tenantSlug?: string;
  branchId?: string;
};

export async function apiRequest<T>(
  path: string,
  options?: ApiRequestOptions<T>
): Promise<T> {
  const opts = (options ?? {}) as ApiRequestOptions<T>;
  const { fallbackData, timeoutMs = 4000, tenantSlug, branchId, headers: initHeaders, ...fetchInit } = opts;
  const hasFallback = options !== undefined && 'fallbackData' in options && fallbackData !== undefined;

  const session = getStoredSession();
  const headers = new Headers(initHeaders ?? {});

  if (!headers.has('Accept')) {
    headers.set('Accept', 'application/json');
  }
  if (
    fetchInit.body &&
    typeof FormData !== 'undefined' &&
    !(fetchInit.body instanceof FormData) &&
    !headers.has('Content-Type')
  ) {
    headers.set('Content-Type', 'application/json');
  }
  if (session.accessToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${session.accessToken}`);
  }
  if (!headers.has('X-Tenant-Slug')) {
    headers.set('X-Tenant-Slug', tenantSlug || session.tenantSlug || 'demo-grill');
  }
  if (!session.accessToken && !headers.has('X-Demo-Mode')) {
    headers.set('X-Demo-Mode', 'true');
  }
  const effectiveBranch = branchId || session.branchId;
  if (effectiveBranch && !headers.has('X-Branch-Id')) {
    headers.set('X-Branch-Id', effectiveBranch);
  }

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer =
    controller && timeoutMs > 0 ? setTimeout(() => controller.abort(), timeoutMs) : null;

  try {
    const response = await fetch(buildUrl(path), {
      ...fetchInit,
      headers,
      signal: fetchInit.signal ?? controller?.signal,
    });

    if (timer) clearTimeout(timer);

    if (!response.ok) {
      if (hasFallback) {
        return fallbackData as T;
      }
      let detail: unknown = null;
      let message = `API request failed (${response.status})`;
      try {
        const errBody = await response.json();
        detail = errBody;
        if (typeof errBody?.detail === 'string') {
          message = errBody.detail;
        } else if (typeof errBody?.message === 'string') {
          message = errBody.message;
        }
      } catch {
        // Non-JSON error body
      }
      throw new ApiError(message, response.status, detail);
    }

    if (response.status === 204) {
      return (fallbackData ?? ({} as T)) as T;
    }

    const data = (await response.json()) as T;
    return data;
  } catch (err) {
    if (timer) clearTimeout(timer);
    if (hasFallback) {
      return fallbackData as T;
    }
    if (err instanceof ApiError) {
      throw err;
    }
    throw new ApiError(
      err instanceof Error ? err.message : 'Network error connecting to RestoFlow API',
      0
    );
  }
}
