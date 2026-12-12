'use client';

import { useEffect, useState } from 'react';

export default function GoogleAccountLink() {
  const [linkEnabled, setLinkEnabled] = useState(false);
  const [unlinkEnabled, setUnlinkEnabled] = useState(false);
  const [linked, setLinked] = useState(false);
  const [mockedProvider, setMockedProvider] = useState(false);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function refresh(signal) {
    try {
      const response = await fetch('/api/auth/google/status', {
        cache: 'no-store', signal,
      });
      const data = response.ok ? await response.json() : null;
      if (!signal?.aborted) {
        setLinkEnabled(data?.linkEnabled === true);
        setUnlinkEnabled(data?.unlinkEnabled === true);
        setLinked(data?.linked === true);
        setMockedProvider(data?.mockedProvider === true);
      }
    } catch {}
  }

  useEffect(() => {
    const controller = new AbortController();
    refresh(controller.signal);
    return () => controller.abort();
  }, []);

  async function link() {
    if (!linkEnabled || linked || busy || !password) return;
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/auth/google/link/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      const data = await response.json();
      setPassword('');
      if (!response.ok || typeof data?.authorizationUrl !== 'string') throw new Error();
      const authorizationUrl = new URL(data.authorizationUrl);
      const mockRedirect = data.mode === 'mock' &&
        authorizationUrl.origin === window.location.origin &&
        authorizationUrl.pathname === '/api/auth/google/mock/authorize';
      const liveRedirect = data.mode === 'live' &&
        authorizationUrl.origin === 'https://accounts.google.com' &&
        authorizationUrl.pathname === '/o/oauth2/v2/auth';
      if (!mockRedirect && !liveRedirect) throw new Error();
      window.location.assign(authorizationUrl.href);
    } catch {
      setError('Could not start linking. Check your password and verified email, then retry.');
      setBusy(false);
    }
  }

  async function unlink() {
    if (!unlinkEnabled || !linked || busy || !password ||
        !window.confirm('Disconnect Google sign-in and sign out all Punchlistings sessions?')) return;
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/auth/google/unlink', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      const data = await response.json();
      setPassword('');
      if (!response.ok || data?.ok !== true) throw new Error();
      for (const key of ['pl_user', 'pl_profile', 'pl_token', 'pl_refresh_token']) {
        localStorage.removeItem(key);
      }
      window.location.replace('/login');
    } catch {
      setError('Could not disconnect. Confirm your current password and retry.');
      setBusy(false);
    }
  }

  if (!linkEnabled && !unlinkEnabled) return null;
  return (
    <section className="my-4 rounded-xl border bg-card p-4 space-y-3" data-testid="google-account-link">
      <div>
        <h3 className="font-semibold">Google sign-in</h3>
        {mockedProvider && <p role="status" className="text-xs font-medium text-muted-foreground">
          {linked
            ? 'SYNTHETIC TEST DATA — linked identity only; no Google account is contacted.'
            : 'SYNTHETIC TEST DATA — no Google account is linked.'}
        </p>}
        <p className="text-sm text-muted-foreground">
          {linked
            ? 'A Google account is linked to your verified email.'
            : 'Link a Google account with the same verified email. Your current password is required.'}
        </p>
      </div>
      <label className="block text-sm font-medium" htmlFor="google-link-password">Current password</label>
      <input
        id="google-link-password"
        className="w-full rounded-md border bg-background px-3 py-2"
        type="password"
        autoComplete="current-password"
        value={password}
        onChange={(event) => setPassword(event.target.value)}
        disabled={busy}
      />
      {linked
        ? unlinkEnabled
          ? <button type="button" className="rounded-md border px-3 py-2 disabled:opacity-50"
              onClick={unlink} disabled={busy || !password}>Disconnect Google</button>
          : <p className="text-sm">Disconnecting Google sign-in is currently unavailable.</p>
        : linkEnabled
          ? <button type="button" className="rounded-md bg-primary px-3 py-2 text-primary-foreground disabled:opacity-50"
              onClick={link} disabled={busy || !password}>Link Google account</button>
          : <p className="text-sm">Google account linking is currently unavailable.</p>}
      <p className="text-xs text-muted-foreground">
        Disconnecting revokes Punchlistings sessions. To remove the Google consent grant, also use your Google Account settings.
      </p>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </section>
  );
}
