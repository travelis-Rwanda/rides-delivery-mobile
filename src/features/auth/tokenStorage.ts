import { deleteItemAsync, getItemAsync, setItemAsync } from 'expo-secure-store';

const key = 'rides.auth.session.v1';

export async function readToken(base: string): Promise<string | null> {
  const raw = await getItemAsync(key);
  if (!raw) return null;
  try {
    const stored: { base?: unknown; token?: unknown } | null = JSON.parse(raw);
    return stored?.base === base && typeof stored.token === 'string'
      ? stored.token
      : null;
  } catch {
    return null;
  }
}

export function saveToken(base: string, token: string) {
  return setItemAsync(key, JSON.stringify({ base, token }));
}

export function clearToken() {
  return deleteItemAsync(key);
}
