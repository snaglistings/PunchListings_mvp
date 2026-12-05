'use client';

import { useState, Suspense } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import Header from '@/components/Header';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import { Lock, CheckCircle2, KeyRound } from 'lucide-react';

function ResetPasswordInner() {
  const router = useRouter();
  const params = useSearchParams();
  const token = params.get('token') || '';
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);

  const submit = async () => {
    if (!token) { toast.error('Reset link is missing the token'); return; }
    if (pw.length < 8) { toast.error('Use at least 8 characters'); return; }
    if (pw !== pw2) { toast.error('Passwords do not match'); return; }
    setLoading(true);
    try {
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, newPassword: pw }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed');
      // Clear any stale session tokens since tokenVersion has bumped
      try {
        localStorage.removeItem('pl_user');
        localStorage.removeItem('pl_profile');
        localStorage.removeItem('pl_token');
        localStorage.removeItem('pl_refresh_token');
      } catch { /* localStorage may be unavailable (private mode); non-fatal */ }
      setDone(true);
      setTimeout(() => router.push('/login'), 2000);
    } catch (e) {
      toast.error(e.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Card className="w-full max-w-md p-6 md:p-8 card-soft" data-testid="reset-password-card">
      <div className="flex items-center gap-3 mb-5">
        <div className="h-10 w-10 rounded-xl flex items-center justify-center bg-secondary">
          <KeyRound className="h-5 w-5 text-primary" />
        </div>
        <div>
          <h1 className="text-xl font-bold">Set a new password</h1>
          <p className="text-xs text-muted-foreground">Choose something strong &mdash; at least 8 characters.</p>
        </div>
      </div>

      {done ? (
        <div className="space-y-4 text-center" data-testid="reset-success">
          <CheckCircle2 className="h-12 w-12 mx-auto text-primary" />
          <div>
            <div className="font-semibold">Password updated</div>
            <p className="text-sm text-muted-foreground">All other sessions have been signed out. Redirecting to sign-in…</p>
          </div>
          <Link href="/login"><Button className="w-full btn-primary">Go to sign in</Button></Link>
        </div>
      ) : !token ? (
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">
            This page needs a valid reset link. If you reached it from your email, try clicking the link again.
            Otherwise, request a fresh link.
          </p>
          <Link href="/forgot-password"><Button className="w-full btn-primary">Request a new link</Button></Link>
        </div>
      ) : (
        <div className="space-y-3">
          <div>
            <Label>New password</Label>
            <Input type="password" value={pw} onChange={(e) => setPw(e.target.value)}
              placeholder="••••••••" data-testid="new-password-input" />
          </div>
          <div>
            <Label>Confirm new password</Label>
            <Input type="password" value={pw2} onChange={(e) => setPw2(e.target.value)}
              placeholder="••••••••" data-testid="confirm-password-input" />
          </div>
          <Button onClick={submit} disabled={loading} className="w-full btn-primary" data-testid="reset-submit-btn">
            <Lock className="h-4 w-4 mr-2" />
            {loading ? 'Updating…' : 'Update password'}
          </Button>
        </div>
      )}
    </Card>
  );
}

export default function ResetPasswordPage() {
  return (
    <div className="min-h-screen flex flex-col">
      <Header />
      <div className="flex-1 flex items-center justify-center px-4 py-12">
        <Suspense fallback={<div className="text-sm text-muted-foreground">Loading…</div>}>
          <ResetPasswordInner />
        </Suspense>
      </div>
    </div>
  );
}
