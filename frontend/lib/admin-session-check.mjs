const ADMIN_ROLES = new Set(['admin', 'subAdmin', 'moderator']);

export const ADMIN_SESSION_TIMEOUT_MS = 10_000;

export async function checkAdminSession(
  fetcher = globalThis.fetch,
  timeoutMs = ADMIN_SESSION_TIMEOUT_MS,
) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetcher('/api/auth/me', {
      cache: 'no-store',
      signal: controller.signal,
    });
    if (response.status === 401 || response.status === 403) {
      return { kind: 'unauthenticated' };
    }
    if (!response.ok) return { kind: 'unavailable' };

    const body = await response.json();
    if (!body?.user || !ADMIN_ROLES.has(body.user.role)) {
      return { kind: 'unauthenticated' };
    }
    return { kind: 'authenticated', user: body.user };
  } catch {
    return { kind: 'unavailable' };
  } finally {
    clearTimeout(timer);
  }
}
