'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import Header from '@/components/Header';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import {PolicyChecks} from '@/components/PolicyGate';
import {readAuthResponse} from '@/lib/auth-response.mjs';
import { Shield, Briefcase, User, Lock, Gift, Eye, EyeOff } from 'lucide-react';

const TITLES = {
  client: { title: 'Welcome back', sub: 'Sign in to manage your projects', up: 'Sign up as a client', icon: User, dest: '/client/dashboard' },
  pro: { title: 'Pro sign in', sub: 'Manage leads, quotes & invoices', up: 'Join as a pro', icon: Briefcase, dest: '/pro/dashboard' },
  admin: { title: 'Admin access', sub: 'Site administration', up: null, icon: Shield, dest: '/admin/dashboard' }
};

export default function AuthForm({ mode = 'login', role = 'client' }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const meta = TITLES[role];
  const Icon = meta.icon;
  const [form, setForm] = useState({ name: '', email: '', password: '', phone: '', zip: '', businessName: '', referralCode: '' });
  const [policies,setPolicies]=useState([]),[agreements,setAgreements]=useState({}),[policyError,setPolicyError]=useState('');
  async function loadPolicies(){try{const r=await fetch('/api/legal',{cache:'no-store'}),d=await r.json();if(!r.ok||!Array.isArray(d.policies)||d.policies.length!==3)throw Error();setPolicies(d.policies);setAgreements({});setPolicyError('');}catch{setPolicies([]);setPolicyError('Policies unavailable. Retry before signing up.');}}
  useEffect(()=>{if(mode==='signup')loadPolicies();},[mode]);
  const allAccepted=policies.length===3&&policies.every(p=>agreements[p.slug]===p.version);
  const [loading, setLoading] = useState(false);
  const [googleEnabled,setGoogleEnabled]=useState(false);
  const [googleBusy,setGoogleBusy]=useState(false);
  useEffect(()=>{
    setGoogleEnabled(false);
    if(!['login','signup'].includes(mode)||!['client','pro'].includes(role))return;
    const controller=new AbortController();
    fetch('/api/auth/google/status',{cache:'no-store',signal:controller.signal})
      .then(r=>r.ok?r.json():null).then(d=>{if(!controller.signal.aborted)setGoogleEnabled(mode==='login'?d?.loginEnabled===true:d?.signupEnabled===true);}).catch(()=>{});
    return ()=>controller.abort();
  },[mode,role]);
  async function googleLogin(){
    if(!googleEnabled||googleBusy||(mode==='signup'&&!allAccepted))return;
    setGoogleBusy(true);
    try{
      const path=mode==='signup'?'/api/auth/google/signup/start':'/api/auth/google/start';
      const body=mode==='signup'?{role,agreements,name:form.name,phone:form.phone,businessName:role==='pro'?form.businessName:'',zip:form.zip,referralCode:role==='pro'?form.referralCode:''}:{role};
      const r=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
      const d=await r.json();
      if(mode==='signup'&&r.status===409)await loadPolicies();
      if(!r.ok||typeof d.authorizationUrl!=='string')throw Error();
      const u=new URL(d.authorizationUrl);
      if(u.origin!=='https://accounts.google.com'||u.pathname!=='/o/oauth2/v2/auth')throw Error();
      window.location.assign(u.href);
    }catch{toast.error('Google sign-in unavailable. Use email and password.');setGoogleBusy(false);}
  }
  const [mounted, setMounted] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  useEffect(() => setMounted(true), []);
  // Pre-fill referral code from ?ref=PRO-XXXX
  useEffect(() => {
    const ref = searchParams?.get('ref');
    if (ref && mode === 'signup' && role === 'pro') {
      setForm((f) => ({ ...f, referralCode: ref.toUpperCase() }));
    }
  }, [searchParams, mode, role]);

  const submit = async () => {
    if (!form.email || !form.password) { toast.error('Email & password required'); return; }
    if(mode==='signup'&&!allAccepted){toast.error('Accept all three current policies');return;}
    setLoading(true);
    try {
      const path = mode === 'login' ? '/api/auth/login' : '/api/auth/signup';
      const body = mode === 'login' ? { email: form.email, password: form.password, role } : { ...form, role, agreements };
      const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      if(mode==='signup'&&res.status===409)await loadPolicies();
      const data = await readAuthResponse(res);
      localStorage.setItem('pl_user', JSON.stringify(data.user));
      if (data.profile) localStorage.setItem('pl_profile', JSON.stringify(data.profile));
      else localStorage.removeItem('pl_profile');
      // Tokens are already stored as httpOnly cookies by the auth route.
      // Same-origin requests send cookies automatically, so no localStorage copy needed.
      toast.success(mode === 'login' ? 'Signed in' : 'Account created');
      if (mode === 'signup' && role === 'pro' && data.profile?.referredBy) {
        toast.success('+20 bonus credits from your referral!');
      }
      const redirectTarget = searchParams?.get('redirect');
      const safeRedirect = redirectTarget?.startsWith('/') && !redirectTarget.startsWith('//')
        ? redirectTarget
        : null;
      router.push(safeRedirect || meta.dest);
    } catch (e) { toast.error(e.message); } finally { setLoading(false); }
  };

  const otherMode = mode === 'login' ? 'signup' : 'login';
  const baseRoute = role === 'pro' ? '/pro' : role === 'admin' ? '/admin' : '';
  const redirectTarget = searchParams?.get('redirect');
  const safeRedirect = redirectTarget?.startsWith('/') && !redirectTarget.startsWith('//')
    ? redirectTarget
    : null;
  const modeSwitchHref = `${baseRoute}/${otherMode}${safeRedirect ? `?redirect=${encodeURIComponent(safeRedirect)}` : ''}`;

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-2">
      {/* Left panel — brand */}
      <div className="hidden lg:flex flex-col relative overflow-hidden bg-[#0d25c7]">
        <img
          src="/images/blue-collar-workers.jpg"
          alt=""
          className="absolute inset-0 w-full h-full object-cover opacity-30"
        />
        <div className="absolute inset-0 bg-gradient-to-br from-[#040833]/80 via-[#0d25c7]/60 to-[#5cb4e8]/40" />
        <div className="relative flex flex-col justify-between h-full p-10">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-xl flex items-center justify-center bg-white/15 backdrop-blur-sm">
              <Shield className="h-5 w-5 text-white" />
            </div>
            <span className="font-bold text-white text-lg font-outfit">Punchlistings</span>
          </div>
          <div className="space-y-6">
            <div>
              <h2 className="text-4xl font-black text-white leading-tight font-outfit mb-3">
                {role === 'pro' ? 'Grow your business\nwith verified leads.' : 'Hire trusted local\npros in minutes.'}
              </h2>
              <p className="text-white/70 text-base leading-relaxed">
                {role === 'pro'
                  ? 'Join 2,400+ verified pros. Get matched with clients in your area — no cold calls, no chasing.'
                  : 'Free quotes from top-rated professionals. Verified reviews. No hidden fees, ever.'}
              </p>
            </div>
            <div className="grid grid-cols-2 gap-4">
              {(role === 'pro'
                ? [['2,400+', 'Verified pros'], ['58K+', 'Jobs completed'], ['4.9★', 'Avg. rating'], ['Free', 'To join']]
                : [['Free', 'For homeowners'], ['4.9★', 'Avg. rating'], ['2 hrs', 'Avg. response'], ['58K+', 'Jobs done']]
              ).map(([val, label]) => (
                <div key={label} className="bg-white/10 backdrop-blur-sm rounded-xl p-4 border border-white/10">
                  <div className="text-2xl font-black text-white font-outfit">{val}</div>
                  <div className="text-xs text-white/60 font-medium mt-0.5">{label}</div>
                </div>
              ))}
            </div>
          </div>
          <div className="text-xs text-white/40">© {new Date().getFullYear()} Punchlistings</div>
        </div>
      </div>

      {/* Right panel — form */}
      <div className="flex flex-col min-h-screen bg-background">
        <div className="flex items-center gap-2 px-6 py-4 border-b lg:border-none">
          <div className="h-8 w-8 rounded-lg flex items-center justify-center bg-primary">
            <Icon className="h-4 w-4 text-white" />
          </div>
          <span className="font-bold text-primary text-base font-outfit lg:hidden">Punchlistings</span>
        </div>

        <div className="flex-1 flex items-center justify-center px-6 py-10">
          <div className="w-full max-w-md space-y-6">
            <div>
              <h1 className="text-2xl font-black tracking-tight font-outfit">
                {mode === 'login' ? meta.title : meta.up}
              </h1>
              <p className="text-sm text-muted-foreground mt-1">{meta.sub}</p>
            </div>

            <form onSubmit={(e) => { e.preventDefault(); submit(); }} className="space-y-4" data-testid={`auth-form-${role}-${mode}`}>
              {mode === 'signup' && (
                <div>
                  <Label className="text-sm font-semibold">Full name</Label>
                  <Input data-testid="auth-name-input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Your name" className="mt-1.5" />
                </div>
              )}
              {mode === 'signup' && role === 'client' && (<div><Label htmlFor="auth-phone">Phone number (optional)</Label><Input id="auth-phone" type="tel" autoComplete="tel" value={form.phone} onChange={e=>setForm({...form,phone:e.target.value})} placeholder="+1 404 555 0123"/><p className="text-xs text-muted-foreground mt-1">Verify your email and phone from your dashboard after signing up.</p></div>)}
              {mode === 'signup' && role === 'pro' && (
                <>
                  <div>
                    <Label className="text-sm font-semibold">Business name</Label>
                    <Input data-testid="auth-business-input" value={form.businessName} onChange={(e) => setForm({ ...form, businessName: e.target.value })} placeholder="e.g. Atlas Plumbing Co." className="mt-1.5" />
                  </div>
                  <div>
                    <Label className="text-sm font-semibold">Service ZIP</Label>
                    <Input data-testid="auth-zip-input" value={form.zip} onChange={(e) => setForm({ ...form, zip: e.target.value })} placeholder="30309" maxLength={5} className="mt-1.5" />
                  </div>
                  <div>
                    <Label className="text-sm font-semibold flex items-center gap-1.5">
                      <Gift className="h-3.5 w-3.5 text-primary" />
                      Referral code <span className="text-xs text-muted-foreground font-normal">(optional — +20 free credits)</span>
                    </Label>
                    <Input
                      data-testid="auth-referral-input"
                      value={form.referralCode}
                      onChange={(e) => setForm({ ...form, referralCode: e.target.value.toUpperCase() })}
                      placeholder="PRO-XXXXX"
                      maxLength={12}
                      className={`mt-1.5 ${form.referralCode ? 'border-primary/50' : ''}`}
                    />
                  </div>
                </>
              )}
              <div>
                <Label htmlFor="auth-email" className="text-sm font-semibold">Email</Label>
                <Input id="auth-email" data-testid="auth-email-input" type="email" autoComplete="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="you@email.com" className="mt-1.5" />
              </div>
              <div>
                <Label htmlFor="auth-password" className="text-sm font-semibold">Password</Label>
                <div className="relative mt-1.5">
                  <Input
                    id="auth-password"
                    data-testid="auth-password-input"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                    value={form.password}
                    onChange={(e) => setForm({ ...form, password: e.target.value })}
                    placeholder="••••••••"
                    className="pr-10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((s) => !s)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    data-testid="auth-password-toggle"
                    tabIndex={-1}
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>
              {mode === 'login' && (
                <div className="text-right">
                  <Link href="/forgot-password" className="text-xs text-muted-foreground hover:text-primary" data-testid="forgot-password-link">
                    Forgot password?
                  </Link>
                </div>
              )}
              {mode==='signup'&&<div className="space-y-2">{policyError&&<p role="alert">{policyError} <button type="button" className="underline" onClick={loadPolicies}>Retry</button></p>}<PolicyChecks policies={policies} agreements={agreements} onChange={setAgreements} disabled={loading}/></div>}
              <Button type="submit" disabled={loading||(mode==='signup'&&!allAccepted)} className="w-full btn-primary h-11 font-semibold text-base" data-testid="auth-submit-btn">
                <Lock className="h-4 w-4 mr-2" />{loading ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account'}
              </Button>
            </form>

            {role !== 'admin' && (
              <div className="space-y-2" data-testid="google-signin-option">
                <Button type="button" variant="outline" disabled={!googleEnabled||googleBusy||loading||(mode==='signup'&&!allAccepted)} onClick={googleLogin} className="w-full h-11" aria-describedby="google-signin-hold">
                  {mode === 'signup' ? 'Sign up with Google' : 'Sign in with Google'}
                </Button>
                <p id="google-signin-hold" className="text-xs text-muted-foreground text-center">{googleEnabled ? (mode==='login'?'Use a previously linked Google account.':'Accept all current policies before registering with Google.') : 'Google account access is not yet available. Continue with email and password.'}</p>
              </div>
            )}

            {meta.up && (
              <p className="text-center text-sm text-muted-foreground">
                {mode === 'login' ? "Don't have an account?" : 'Already have an account?'}{' '}
                <Link href={modeSwitchHref} className="text-primary font-semibold hover:underline">
                  {mode === 'login' ? (role === 'pro' ? 'Join as a pro' : 'Sign up') : 'Sign in'}
                </Link>
              </p>
            )}

            {role === 'client' && (
              <p className="text-center text-xs text-muted-foreground">
                Pro?{' '}<Link href="/pro/login" className="text-primary hover:underline font-medium">Pro sign in</Link>
                {' '}·{' '}
                Admin?{' '}<Link href="/admin/login" className="text-primary hover:underline font-medium">Admin sign in</Link>
              </p>
            )}

            <details className="group">
              <summary className="text-xs text-muted-foreground cursor-pointer hover:text-foreground transition-colors flex items-center gap-1">
                <span className="group-open:rotate-90 transition-transform inline-block">›</span>
                Demo accounts
              </summary>
              <div className="mt-2 rounded-xl border bg-muted/40 p-3 text-xs space-y-1">
                {mounted ? (
                  <>
                    <div>Client (<Link href="/login" className="text-primary">client login</Link>): <code>client@example.com / client123</code></div>
                    <div>Pro (<Link href="/pro/login" className="text-primary">pro login</Link>): <code>pro1@example.com / pro123</code></div>
                    <div>Admin (<Link href="/admin/login" className="text-primary">admin login</Link>): <code>admin@punchlistings.com / admin123</code></div>
                  </>
                ) : (
                  <>
                    <div>Client: <code>client[at]example.com / client123</code></div>
                    <div>Pro: <code>pro1[at]example.com / pro123</code></div>
                    <div>Admin: <code>admin[at]punchlistings.com / admin123</code></div>
                  </>
                )}
              </div>
            </details>
          </div>
        </div>
      </div>
    </div>
  );
}
