// Keep the bearer token in memory for the lifetime of the page.
let stored: { base: string; token: string } | null = null;

export async function readToken(base: string) {
  return stored?.base === base ? stored.token : null;
}

export async function saveToken(base: string, token: string) {
  stored = { base, token };
}

export async function clearToken() {
  stored = null;
}
