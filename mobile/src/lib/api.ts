import { storage } from './storage';

/* Every call goes through the Lowballer API on Vercel — the app holds no
   AI or payment keys. Signed-in requests carry the session as a Bearer
   token (the server's getCurrentUser() accepts it alongside the cookie). */

export const API_URL = (process.env.EXPO_PUBLIC_API_URL || 'https://lowballer.org').replace(/\/$/, '');
const SESSION_KEY = 'lb_session';

let session: string | null | undefined; // undefined = not loaded yet

export async function getSession(): Promise<string | null> {
  if (session === undefined) session = await storage.get(SESSION_KEY);
  return session;
}

export async function setSession(value: string | null): Promise<void> {
  session = value;
  if (value) await storage.set(SESSION_KEY, value);
  else await storage.remove(SESSION_KEY);
}

export class ApiError extends Error {
  status: number;
  code: string | undefined;
  data: Record<string, unknown>;
  constructor(status: number, message: string, code?: string, data: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

function fallbackMessage(status: number): string {
  if (status === 429) return 'Too many requests — try again in a bit.';
  if (status >= 500) return 'Lowballer is having trouble right now. Try again in a minute.';
  return 'Something went wrong. Try again.';
}

export async function api<T>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const token = await getSession();
  let res: Response;
  try {
    res = await fetch(API_URL + path, {
      method: opts.method ?? (opts.body !== undefined ? 'POST' : 'GET'),
      headers: {
        'content-type': 'application/json',
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
  } catch {
    throw new ApiError(0, "Couldn't reach Lowballer — check your connection.");
  }
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const detail = typeof data.detail === 'string' ? data.detail : fallbackMessage(res.status);
    throw new ApiError(res.status, detail, typeof data.error === 'string' ? data.error : undefined, data);
  }
  return data as T;
}
