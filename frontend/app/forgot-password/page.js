'use client';

import { useState } from 'react';
import Link from 'next/link';
import Header from '@/components/Header';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import { Mail, KeyRound } from 'lucide-react';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [loading, setLoading] = useState(false);

  const submit = async () => {
    if (!email) { toast.error('Enter your email'); return; }
    setLoading(true);
    try {
      await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      setSent(true);
    } catch (e) {
      toast.error('Something went wrong. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col">
      <Header />
      <div className="flex-1 flex items-center justify-center px-4 py-12">
        <Card className="w-full max-w-md p-6 md:p-8 card-soft" data-testid="forgot-password-card">
          <div className="flex items-center gap-3 mb-5">
            <div className="h-10 w-10 rounded-xl flex items-center justify-center bg-secondary">
              <KeyRound className="h-5 w-5 text-primary" />
            </div>
            <div>
              <h1 className="text-xl font-bold">Reset your password</h1>
              <p className="text-xs text-muted-foreground">We&apos;ll email you a link to set a new one.</p>
            </div>
          </div>

          {sent ? (
            <div className="space-y-4" data-testid="forgot-password-sent">
              <div className="rounded-xl border bg-muted/40 p-4 text-sm">
                <div className="font-semibold mb-1 flex items-center gap-2">
                  <Mail className="h-4 w-4 text-primary" />
                  Check your inbox
                </div>
                <p className="text-muted-foreground">
                  If an account with <span className="font-medium text-foreground">{email}</span> exists,
                  we&apos;ve sent a password-reset link. It expires in 1 hour.
                </p>
              </div>
              <Link href="/login" className="block">
                <Button variant="outline" className="w-full">Back to sign in</Button>
              </Link>
            </div>
          ) : (
            <div className="space-y-3">
              <div>
                <Label>Email address</Label>
                <Input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@email.com"
                  data-testid="forgot-email-input"
                />
              </div>
              <Button
                onClick={submit}
                disabled={loading}
                className="w-full btn-primary"
                data-testid="forgot-submit-btn"
              >
                <Mail className="h-4 w-4 mr-2" />
                {loading ? 'Sending…' : 'Send reset link'}
              </Button>
              <div className="text-center text-sm text-muted-foreground pt-2">
                Remembered it? <Link href="/login" className="text-primary font-medium">Sign in</Link>
              </div>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
