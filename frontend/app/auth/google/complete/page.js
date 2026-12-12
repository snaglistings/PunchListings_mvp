'use client';

import { useEffect, useState } from 'react';

function safeDestination(value, fallback) {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//') ||
      /[\\\r\n]/.test(value)) return fallback;
  try {
    const url = new URL(value, 'https://punchlistings.invalid');
    return url.origin === 'https://punchlistings.invalid'
      ? `${url.pathname}${url.search}${url.hash}` : fallback;
  } catch {
    return fallback;
  }
}

export default function GoogleComplete() {
  const [failed, setFailed] = useState(false);
  const [role, setRole] = useState('client');
  useEffect(() => {
    const controller = new AbortController();
    const searchParams = new URLSearchParams(window.location.search);
    const requestedRole = searchParams.get('role');
    setRole(requestedRole === 'pro' ? 'pro' : 'client');
    const fallback = requestedRole === 'pro' ? '/pro/dashboard' : '/client/dashboard';
    const destination = safeDestination(searchParams.get('next'), fallback);
    for (const key of ['pl_user', 'pl_profile', 'pl_token', 'pl_refresh_token']) {
      localStorage.removeItem(key);
    }
    fetch('/api/auth/me', { cache: 'no-store', signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const data = await response.json();
        const user = data?.user;
        const profile = data?.profile;
        if (!['client', 'pro'].includes(user?.role) || typeof user.id !== 'string' ||
            !profile || profile.userId !== user.id || user.role !== requestedRole) throw new Error();
        if (controller.signal.aborted) return;
        localStorage.setItem('pl_user', JSON.stringify(user));
        localStorage.setItem('pl_profile', JSON.stringify(profile));
        window.location.replace(destination);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, []);
  return (
    <main className="mx-auto flex min-h-screen max-w-lg flex-col items-center justify-center gap-4 p-8 text-center">
      <p role="status">{failed ? 'Google sign-in could not be completed.' : 'Completing Google sign-in…'}</p>
      {failed && <a className="text-primary underline" href={role === 'pro' ? '/pro/login' : '/login'}>Return to sign in</a>}
    </main>
  );
}
