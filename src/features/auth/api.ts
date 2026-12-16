export type Account = {
  id: string;
  username: string;
  email: string;
  role: 'customer' | 'driver' | 'admin';
};

export type Session = { account: Account; token: string };

export const genders = [
  'male',
  'female',
  'other',
  'prefer_not_to_say',
] as const;
export const categories = ['Parcel', 'Restaurant', 'Shop', 'Cargo'] as const;
export type Gender = (typeof genders)[number];
export type Category = (typeof categories)[number];
export type AccountProfile = Account & {
  phoneNumber: string;
  address: string | null;
  gender: Gender | null;
  categoryPreferences: Category[];
  isAvailable: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
};
export type ProfileChanges = Pick<
  AccountProfile,
  | 'username'
  | 'email'
  | 'phoneNumber'
  | 'address'
  | 'gender'
  | 'categoryPreferences'
>;

export class AuthApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code?: string,
  ) {
    super(message);
  }
}

function readProfile(value: unknown): AccountProfile {
  const account = readAccount(value);
  if (
    !isObject(value) ||
    typeof value.phoneNumber !== 'string' ||
    (value.address !== null && typeof value.address !== 'string') ||
    (value.gender !== null && !genders.includes(value.gender as Gender)) ||
    !Array.isArray(value.categoryPreferences) ||
    !value.categoryPreferences.every((category) =>
      categories.includes(category),
    ) ||
    typeof value.isAvailable !== 'boolean' ||
    typeof value.isActive !== 'boolean' ||
    typeof value.createdAt !== 'string' ||
    !Number.isFinite(Date.parse(value.createdAt)) ||
    typeof value.updatedAt !== 'string' ||
    !Number.isFinite(Date.parse(value.updatedAt))
  ) {
    throw new Error('The profile service returned an unexpected response.');
  }
  return {
    ...account,
    phoneNumber: value.phoneNumber,
    address: value.address,
    gender: value.gender as Gender | null,
    categoryPreferences: value.categoryPreferences,
    isAvailable: value.isAvailable,
    isActive: value.isActive,
    createdAt: value.createdAt,
    updatedAt: value.updatedAt,
  };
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
  photo = false,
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
      const failure: unknown = await response.json().catch(() => null);
      const code =
        isObject(failure) &&
        isObject(failure.error) &&
        typeof failure.error.code === 'string'
          ? failure.error.code
          : undefined;
      const profileMessages: Record<string, string> = {
        EMAIL_EXISTS: 'This email address is already in use.',
        USERNAME_EXISTS: 'This username is already in use.',
        PHONE_EXISTS: 'This phone number is already in use.',
        INVALID_PASSWORD: 'The current password is incorrect.',
      };
      const message =
        path === '/auth/login' && response.status === 401
          ? 'Check your email, username, or phone number and password.'
          : path === '/auth/login' && response.status === 403
            ? 'This account is unavailable.'
            : response.status === 429
              ? 'Too many attempts. Wait a moment and try again.'
              : !path.startsWith('/auth/') &&
                  [400, 403, 404, 409, 422].includes(response.status) &&
                  isObject(failure) &&
                  isObject(failure.error) &&
                  typeof failure.error.message === 'string'
                ? failure.error.message.slice(0, 300)
                : path.startsWith('/auth/')
                  ? 'The account service is unavailable. Try again.'
                  : 'The delivery service is unavailable. Try again.';
      throw new AuthApiError(
        response.status,
        profileMessages[code ?? ''] ?? message,
        code,
      );
    }
    if (photo) {
      const mime = response.headers
        .get('content-type')
        ?.split(';')[0]
        .trim()
        .toLowerCase();
      if (
        !mime ||
        ![
          'image/jpeg',
          'image/png',
          'image/webp',
          'image/heic',
          'image/heif',
        ].includes(mime)
      )
        throw new Error('The proof photo is not a supported image.');
      const limit = 8 * 1024 * 1024;
      if (Number(response.headers.get('content-length')) > limit)
        throw new Error('The proof photo is too large to display.');
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (!bytes.length || bytes.length > limit)
        throw new Error('The proof photo could not be displayed.');
      const parts: string[] = [];
      // Full chunks are a multiple of three, so padding only appears at the end.
      for (let offset = 0; offset < bytes.length; offset += 12288)
        parts.push(
          btoa(String.fromCharCode(...bytes.subarray(offset, offset + 12288))),
        );
      return `data:${mime};base64,${parts.join('')}`;
    }
    try {
      return (await response.json()) as unknown;
    } catch {
      throw new Error('The delivery service returned an unexpected response.');
    }
  } catch (error) {
    if (error instanceof TypeError || controller.signal.aborted)
      throw new Error(
        path.startsWith('/auth/')
          ? 'Could not reach the sign-in service. Check your connection and try again.'
          : 'Could not reach the delivery service. Check your connection and try again.',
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
  return readProfile(
    readAuthResponse(await getAuthenticated(base, token, '/auth/me', signal)),
  );
}

export async function updateAccount(
  base: string,
  token: string,
  changes: ProfileChanges,
  previous: AccountProfile,
) {
  const { username, email, phoneNumber, address, gender, categoryPreferences } =
    changes;
  const data = readAuthResponse(
    await request(base, '/auth/profile', {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        username,
        email,
        phoneNumber,
        address,
        gender,
        categoryPreferences,
      }),
    }),
  );
  return readProfile({ ...previous, ...data });
}

export async function changeAccountPassword(
  base: string,
  token: string,
  currentPassword: string,
  newPassword: string,
) {
  const result = await request(base, '/auth/change-password', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ currentPassword, newPassword }),
  });
  if (!isObject(result) || result.success !== true)
    throw new Error('The password service returned an unexpected response.');
}

export async function toggleAccountAvailability(base: string, token: string) {
  const data = readAuthResponse(
    await request(base, '/auth/toggle-availability', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    }),
  );
  if (typeof data.isAvailable !== 'boolean')
    throw new Error('The profile service returned an unexpected response.');
  return data.isAvailable;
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

export function postAuthenticated(
  base: string,
  token: string,
  path: `/${string}`,
  body?: unknown,
) {
  const multipart = typeof FormData !== 'undefined' && body instanceof FormData;
  return request(base, path, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      ...(multipart ? {} : { 'Content-Type': 'application/json' }),
    },
    ...(body === undefined
      ? {}
      : { body: multipart ? (body as FormData) : JSON.stringify(body) }),
  });
}

export function isExpiredSession(error: unknown) {
  return error instanceof AuthApiError && [401, 403].includes(error.status);
}

export async function getProofPhotoAuthenticated(
  base: string,
  token: string,
  requestId: string,
  signal?: AbortSignal,
) {
  const result = await request(
    base,
    `/trips/${encodeURIComponent(requestId)}/proof-photo`,
    { headers: { Authorization: `Bearer ${token}` } },
    signal,
    true,
  );
  if (typeof result !== 'string')
    throw new Error('The proof photo could not be displayed.');
  return result;
}
