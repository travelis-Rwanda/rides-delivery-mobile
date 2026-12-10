export type Account = {
  id: string;
  username: string;
  email: string;
  role: 'customer' | 'driver' | 'admin';
};

export type Session = { account: Account; token: string };

export class AuthApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export function authApiBase(value: string | undefined, allowHttp: boolean) {
  if (!value?.trim()) return null;
  try {
    const url = new URL(value.trim());
    const validProtocol =
      url.protocol === 'https:' ||
      (url.protocol === 'http:' &&
        (allowHttp ||
          ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)));
    if (
      !validProtocol ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    )
      return null;
    const path = url.pathname.replace(/\/+$/, '');
    return `${url.origin}${path.endsWith('/api') ? path : `${path}/api`}`;
  } catch {
    return null;
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readAccount(value: unknown): Account {
  if (
    !isObject(value) ||
    typeof value.id !== 'string' ||
    typeof value.username !== 'string' ||
    typeof value.email !== 'string' ||
    (value.role !== 'customer' &&
      value.role !== 'driver' &&
      value.role !== 'admin')
  ) {
    throw new Error('The sign-in service returned an unexpected response.');
  }
  const { id, username, email, role } = value;
  return { id, username, email, role };
}

async function request(
  base: string,
  path: `/${string}`,
  init: RequestInit,
  signal?: AbortSignal,
) {
  const controller = new AbortController();
  const cancel = () => controller.abort();
  if (signal?.aborted) cancel();
  signal?.addEventListener('abort', cancel, { once: true });
  const timeout = setTimeout(cancel, 10_000);
  try {
    const response = await fetch(`${base}${path}`, {
      ...init,
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'error',
      signal: controller.signal,
    });
    if (!response.ok) {
      const message =
        path === '/auth/login' && response.status === 401
          ? 'Check your email, username, or phone number and password.'
          : path === '/auth/login' && response.status === 403
            ? 'This account is unavailable.'
            : response.status === 429
              ? 'Too many attempts. Wait a moment and try again.'
              : 'The sign-in service is unavailable. Try again.';
      throw new AuthApiError(response.status, message);
    }
    try {
      return (await response.json()) as unknown;
    } catch {
      throw new Error('The delivery service returned an unexpected response.');
    }
  } catch (error) {
    if (error instanceof TypeError || controller.signal.aborted)
      throw new Error(
        'Could not reach the sign-in service. Check your connection and try again.',
      );
    throw error;
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', cancel);
  }
}

function readAuthResponse(body: unknown) {
  if (!isObject(body) || body.success !== true || !isObject(body.data))
    throw new Error('The sign-in service returned an unexpected response.');
  return body.data;
}

export async function signInWithPassword(
  base: string,
  login: string,
  password: string,
): Promise<Session> {
  const body = await request(base, '/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ login: login.trim(), password }),
  });
  const data = readAuthResponse(body);
  if (typeof data.token !== 'string' || !data.token.trim())
    throw new Error('The sign-in service returned an unexpected response.');
  return { account: readAccount(data.user), token: data.token };
}

export async function getAccount(
  base: string,
  token: string,
  signal?: AbortSignal,
) {
  return readAccount(
    readAuthResponse(await getAuthenticated(base, token, '/auth/me', signal)),
  );
}

export function getAuthenticated(
  base: string,
  token: string,
  path: `/${string}`,
  signal?: AbortSignal,
) {
  return request(
    base,
    path,
    { headers: { Authorization: `Bearer ${token}` } },
    signal,
  );
}

export function isExpiredSession(error: unknown) {
  return error instanceof AuthApiError && [401, 403].includes(error.status);
}
