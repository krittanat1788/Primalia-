const API_BASE = '/api';

export function getStoredToken(): string | null {
  return localStorage.getItem('wildveil_token');
}

export function setStoredToken(token: string | null) {
  if (token) localStorage.setItem('wildveil_token', token);
  else localStorage.removeItem('wildveil_token');
}

export async function apiRequest<T = any>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string>),
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return data as T;
}
