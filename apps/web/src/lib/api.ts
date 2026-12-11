import { env } from '@/env';
import { getSupabaseClient } from '@/lib/supabase';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, status: number, code = 'API_ERROR') {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

export async function getAccessToken(): Promise<string | null> {
  const supabase = getSupabaseClient();
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

export async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = await getAccessToken();
  const headers = new Headers(init.headers);
  if (!headers.has('Content-Type') && init.body && !(init.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const url = `${env.apiBaseUrl}${path}`;
  let response: Response;
  try {
    response = await fetch(url, { ...init, headers });
  } catch {
    throw new ApiError('Network error: unable to reach TeamVault API.', 0, 'NETWORK_ERROR');
  }

  const contentType = response.headers.get('content-type') || '';
  const payload = contentType.includes('application/json')
    ? await response.json().catch(() => null)
    : null;

  if (!response.ok) {
    const message =
      (payload && typeof payload.message === 'string' && payload.message) ||
      `Request failed (${response.status})`;
    const code =
      (payload && typeof payload.code === 'string' && payload.code) || 'REQUEST_FAILED';
    throw new ApiError(message, response.status, code);
  }

  if (!contentType.includes('application/json') || payload === null) {
    throw new ApiError(
      !env.apiBaseUrl
        ? 'Backend API URL is not configured (VITE_API_BASE_URL). Sign in on http://localhost:5173 locally, or deploy apps/api and set VITE_API_BASE_URL in Vercel.'
        : 'TeamVault API returned a non-JSON response. Verify VITE_API_BASE_URL points to your running TeamVault API.',
      response.status || 502,
      'API_UNREACHABLE',
    );
  }

  return payload as T;
}
