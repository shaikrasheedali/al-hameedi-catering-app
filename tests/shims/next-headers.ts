/**
 * Vitest shim for `next/headers` so route handlers and server helpers can be
 * invoked outside a running Next.js request scope.
 */

type CookieJar = Map<string, string>;

const globalStore = globalThis as typeof globalThis & { __alHameediTestCookies?: CookieJar };

function jar(): CookieJar {
  if (!globalStore.__alHameediTestCookies) globalStore.__alHameediTestCookies = new Map();
  return globalStore.__alHameediTestCookies;
}

export async function cookies() {
  const map = jar();
  return {
    get(name: string) {
      return map.has(name) ? { name, value: map.get(name) as string } : undefined;
    },
    getAll() {
      return [...map.entries()].map(([name, value]) => ({ name, value }));
    },
    has(name: string) {
      return map.has(name);
    },
    set(name: string, value: string) {
      map.set(name, value);
    },
    delete(name: string) {
      map.delete(name);
    },
  };
}

export async function headers() {
  return new Headers();
}

export async function draftMode() {
  return { isEnabled: false };
}

export function setTestCookie(name: string, value: string): void {
  jar().set(name, value);
}

export function clearTestCookies(): void {
  jar().clear();
}
