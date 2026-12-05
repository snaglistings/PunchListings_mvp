'use client';
/**
 * /pro/wallet — consolidated credits page: Stripe purchase + coupon + referral + history
 */
import { useState, useEffect, useCallback, useRef } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Header from '@/components/Header';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Separator } from '@/components/ui/separator';
import { toast } from 'sonner';
import {
  CreditCard, History, Loader2, CheckCircle2, XCircle, Zap, TrendingUp,
  ShoppingBag, Gift, ChevronRight, Tag, Copy, Users, Check, Star,
  ExternalLink, AlertCircle, Sparkles,
} from 'lucide-react';

const TXN_ICONS = {
  purchase: ShoppingBag, admin_grant: Gift, admin_deduct: TrendingUp,
  reveal: CreditCard, refund: CheckCircle2, auto_reveal: Zap,
  auto_recharge: Zap, referral_bonus: Gift, promo: Sparkles, boost: Zap,
};
const TXN_COLOR = {
  purchase: 'text-green-600', admin_grant: 'text-blue-600', refund: 'text-green-500',
  reveal: 'text-amber-600', auto_reveal: 'text-purple-600', auto_recharge: 'text-teal-600',
  admin_deduct: 'text-red-500', referral_bonus: 'text-indigo-600', promo: 'text-emerald-600',
  boost: 'text-orange-500',
};

export default function WalletPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [user, setUser]       = useState(null);
  const [profile, setProfile] = useState(null);
  const [txns, setTxns]       = useState([]);
  const [packages, setPackages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [purchasing, setPurchasing] = useState(null);
  const [polling, setPolling] = useState(false);
  const pollRef = useRef(null);

  // Coupon state
  const [couponInput, setCouponInput]     = useState('');
  const [couponData, setCouponData]       = useState(null);   // { valid, percentOff, amountOff, code }
  const [couponError, setCouponError]     = useState('');
  const [validating, setValidating]       = useState(false);
  const pendingCoupon = useRef('');        // kept across polling cycle

  // Referral state
  const [referral, setReferral] = useState(null);

  const sessionId = searchParams?.get('session_id');
  const cancelled = searchParams?.get('cancelled');

  const loadData = useCallback(async (u) => {
    if (!u) return;
    const cached = JSON.parse(localStorage.getItem('pl_profile') || 'null');
    const lookupId = cached?.id || u.id;
    const proRes = await fetch(`/api/pros/${lookupId}`).then(r => r.json());
    const pro = proRes?.profile || proRes;
    if (pro?.id) {
      setProfile(pro);
      localStorage.setItem('pl_profile', JSON.stringify(pro));
      // Parallel: txns + referral
      const [txnRes, refRes] = await Promise.all([
        fetch(`/api/credits/history?proId=${pro.id}`).then(r => r.json()),
        fetch(`/api/credits/referral?proId=${pro.id}`).then(r => r.json()).catch(() => null),
      ]);
      setTxns(Array.isArray(txnRes) ? txnRes : []);
      if (refRes?.code) setReferral(refRes);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    fetch('/api/credits/packages').then(r => r.json()).then(d => {
      if (d?.packages) setPackages(d.packages);
    }).catch(() => {});
  }, []);

  useEffect(() => {
    const u = JSON.parse(localStorage.getItem('pl_user') || 'null');
    if (!u || u.role !== 'pro') { router.push('/pro/login'); return; }
    setUser(u);
    loadData(u);
  }, [loadData, router]);

  useEffect(() => {
    if (cancelled) { toast.error('Payment cancelled'); router.replace('/pro/wallet'); }
    if (sessionId && user) startPolling(sessionId);
  }, [sessionId, cancelled, user]); // eslint-disable-line

  const startPolling = async (sid) => {
    setPolling(true);
    toast.info('Checking payment status…');
    let attempts = 0;
    const MAX = 10;
    const poll = async () => {
      try {
        const res  = await fetch(`/api/credits/checkout/status/${sid}`);
        const data = await res.json();
        if (data.paymentStatus === 'paid') {
          clearTimeout(pollRef.current);
          setPolling(false);
          // Apply coupon bonus if one was staged
          const staged = pendingCoupon.current || sessionStorage.getItem('pl_staged_coupon');
          if (staged && data.transaction?.proId) {
            const cr = await fetch('/api/credits/coupon-apply', {
              method: 'POST', headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ proId: data.transaction.proId, couponCode: staged, sessionId: sid }),
            }).then(r => r.json()).catch(() => null);
            if (cr?.bonus > 0) toast.success(`+${cr.bonus} bonus credits from promo ${staged}!`);
            sessionStorage.removeItem('pl_staged_coupon');
            pendingCoupon.current = '';
            setCouponData(null); setCouponInput('');
          }
          toast.success(`Payment confirmed! ${data.transaction?.credits || ''} credits added.`);
          const u = JSON.parse(localStorage.getItem('pl_user') || 'null');
          if (u) await loadData(u);
          router.replace('/pro/wallet');
        } else if (data.status === 'payment_failed' || data.status === 'expired') {
          clearTimeout(pollRef.current);
          setPolling(false);
          toast.error(data.status === 'payment_failed' ? 'Payment failed. No credits were added.' : 'Payment session expired.');
          router.replace('/pro/wallet');
        } else if (attempts < MAX) {
          attempts++;
          pollRef.current = setTimeout(poll, 2500);
        } else {
          setPolling(false);
          toast.warning('Payment check timed out. Refresh to see your balance.');
          router.replace('/pro/wallet');
        }
      } catch { setPolling(false); }
    };
    await poll();
  };

  const validateCoupon = async () => {
    const code = couponInput.trim().toUpperCase();
    if (!code) return;
    setValidating(true);
    setCouponError('');
    setCouponData(null);
    try {
      const res  = await fetch(`/api/admin/coupons?code=${encodeURIComponent(code)}&validate=1`);
      const data = await res.json();
      if (!data.valid) { setCouponError(data.error || 'Invalid code'); return; }
      setCouponData({ ...data, code });
      toast.success(`Promo code applied: ${data.percentOff ? data.percentOff + '% bonus credits' : `+${Math.round(data.amountOff / 1.5)} bonus credits`}`);
    } catch { setCouponError('Could not validate code'); }
    finally { setValidating(false); }
  };

  const removeCoupon = () => { setCouponData(null); setCouponInput(''); setCouponError(''); };

  const buy = async (pkg) => {
    if (!profile?.id) { toast.error('Profile not loaded'); return; }
    setPurchasing(pkg.id);
    // Stage coupon so polling cycle can apply it
    if (couponData?.code) {
      pendingCoupon.current = couponData.code;
      sessionStorage.setItem('pl_staged_coupon', couponData.code);
    }
    try {
      const res = await fetch('/api/credits/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          packageId: pkg.id, proId: profile.id, originUrl: window.location.origin,
          couponCode: couponData?.code || '',
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.url) { toast.error(data.error || 'Failed to create checkout'); return; }
      window.location.href = data.url;
    } catch { toast.error('Network error'); }
    finally { setPurchasing(null); }
  };

  const copyCode = (code) => { navigator.clipboard?.writeText(code); toast.success('Copied!'); };

  const stats = {
    totalPurchased: txns.filter(t => ['purchase','admin_grant','referral_bonus','promo','auto_recharge'].includes(t.type)).reduce((s,t) => s+(t.amount||0), 0),
    totalSpent:     txns.filter(t => ['reveal','auto_reveal','boost'].includes(t.type)).reduce((s,t) => s+Math.abs(t.amount||0), 0),
    totalBonus:     txns.filter(t => ['referral_bonus','promo'].includes(t.type)).reduce((s,t) => s+(t.amount||0), 0),
    totalRefunded:  txns.filter(t => t.type==='refund').reduce((s,t) => s+(t.amount||0), 0),
  };

  // Per-package coupon preview
  const couponPreview = (pkg) => {
    if (!couponData) return null;
    let bonus = 0;
    if (couponData.percentOff > 0) bonus = Math.round((couponData.percentOff / 100) * pkg.credits);
    else if (couponData.amountOff > 0) bonus = Math.round(couponData.amountOff / 1.5);
    return bonus > 0 ? `+${bonus} bonus credits` : null;
  };

  if (loading) return (
    <div className="min-h-screen"><Header />
      <div className="p-10 text-center"><Loader2 className="h-6 w-6 animate-spin mx-auto" /></div>
    </div>
  );

  return (
    <div className="min-h-screen">
      <Header />
      <div className="container mx-auto px-4 py-8 max-w-4xl">
        {/* Header */}
        <div className="flex items-center justify-between mb-6">
          <div>
            <h1 className="text-2xl font-bold">Wallet</h1>
            <p className="text-sm text-muted-foreground">Credits, purchases, promos &amp; referrals</p>
          </div>
          {polling && <Badge variant="outline" className="gap-1.5 text-xs">
            <Loader2 className="h-3 w-3 animate-spin" />Checking payment…
          </Badge>}
        </div>

        {/* Balance strip */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-7">
          {[
            { label: 'Current balance', value: profile?.credits ?? 0, icon: CreditCard, highlight: true },
            { label: 'Total purchased', value: stats.totalPurchased, icon: ShoppingBag },
            { label: 'Total spent',     value: stats.totalSpent,     icon: TrendingUp },
            { label: 'Bonuses earned',  value: stats.totalBonus,     icon: Gift },
          ].map(s => (
            <Card key={s.label} className={`p-4 card-soft ${s.highlight ? 'border-primary/30 bg-primary/5' : ''}`}
              data-testid={`wallet-stat-${s.label.replace(/\s+/g, '-').toLowerCase()}`}>
              <s.icon className={`h-4 w-4 mb-1 ${s.highlight ? 'text-primary' : 'text-muted-foreground'}`} />
              <div className={`text-2xl font-bold ${s.highlight ? 'text-primary' : ''}`}>{s.value}</div>
              <div className="text-xs text-muted-foreground">{s.label}</div>
            </Card>
          ))}
        </div>

        {/* Coupon / Promo code */}
        <Card className="p-4 card-soft mb-6" data-testid="coupon-section">
          <div className="flex items-center gap-2 mb-3">
            <Tag className="h-4 w-4 text-primary" />
            <span className="font-semibold text-sm">Promo code</span>
            <span className="text-xs text-muted-foreground">— enter before buying to get bonus credits</span>
          </div>
          {couponData ? (
            <div className="flex items-center gap-3 p-3 bg-emerald-50 dark:bg-emerald-950/30 rounded-xl border border-emerald-200/60">
              <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" />
              <div className="flex-1">
                <div className="font-semibold text-emerald-700 dark:text-emerald-400">{couponData.code}</div>
                <div className="text-xs text-emerald-600 dark:text-emerald-500">
                  {couponData.percentOff > 0 ? `${couponData.percentOff}% bonus credits on every package` : `+${Math.round(couponData.amountOff/1.5)} bonus credits on every package`}
                </div>
              </div>
              <Button size="sm" variant="ghost" className="text-xs h-7 text-muted-foreground" onClick={removeCoupon} data-testid="remove-coupon-btn">
                <XCircle className="h-3.5 w-3.5 mr-1" />Remove
              </Button>
            </div>
          ) : (
            <div className="flex gap-2">
              <Input
                className="flex-1 uppercase tracking-widest placeholder:normal-case placeholder:tracking-normal"
                placeholder="e.g. SAVE20"
                value={couponInput}
                onChange={e => { setCouponInput(e.target.value.toUpperCase()); setCouponError(''); }}
                onKeyDown={e => e.key === 'Enter' && validateCoupon()}
                data-testid="coupon-input"
              />
              <Button variant="outline" onClick={validateCoupon} disabled={!couponInput.trim() || validating} data-testid="apply-coupon-btn">
                {validating ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Apply'}
              </Button>
            </div>
          )}
          {couponError && (
            <div className="flex items-center gap-1.5 mt-2 text-xs text-red-500" data-testid="coupon-error">
              <AlertCircle className="h-3.5 w-3.5" />{couponError}
            </div>
          )}
        </Card>

        {/* Credit packages */}
        <h2 className="text-lg font-semibold mb-3">Buy credits</h2>
        <div className="grid sm:grid-cols-2 md:grid-cols-4 gap-3 mb-8">
          {packages.map(pkg => {
            const preview = couponPreview(pkg);
            return (
              <Card key={pkg.id} className={`p-4 card-soft hover:shadow-md transition-shadow relative ${preview ? 'border-emerald-300/60 bg-emerald-50/30 dark:bg-emerald-950/10' : ''}`}
                data-testid={`pkg-${pkg.id}`}>
                {preview && (
                  <Badge className="absolute -top-2.5 left-1/2 -translate-x-1/2 bg-emerald-500 text-white text-[10px]">
                    <Sparkles className="h-2.5 w-2.5 mr-0.5" />{preview}
                  </Badge>
                )}
                <div className="font-bold text-2xl text-primary mb-0.5">{pkg.credits}<span className="text-sm font-normal text-muted-foreground ml-1">cr</span></div>
                <div className="text-xs text-muted-foreground mb-0.5 font-medium">{pkg.label}</div>
                <div className="text-base font-semibold mb-3">${pkg.amount?.toFixed(2)}</div>
                <Button size="sm" className="btn-primary w-full" onClick={() => buy(pkg)} disabled={!!purchasing} data-testid={`buy-${pkg.id}-btn`}>
                  {purchasing === pkg.id
                    ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    : <><CreditCard className="h-3.5 w-3.5 mr-1.5" />Buy{couponData ? ' + promo' : ''}</>
                  }
                </Button>
              </Card>
            );
          })}
          {packages.length === 0 && <div className="col-span-4 text-center py-8 text-muted-foreground text-sm"><Loader2 className="h-4 w-4 animate-spin inline mr-2" />Loading packages…</div>}
        </div>

        {/* Referral section */}
        {referral && (
          <>
            <Separator className="mb-6" />
            <div className="mb-6" data-testid="referral-section">
              <div className="flex items-center gap-2 mb-3">
                <Users className="h-4 w-4 text-primary" />
                <h2 className="text-lg font-semibold">Refer a Pro</h2>
                <Badge variant="secondary" className="text-xs">+{referral.referrerBonus} credits per referral</Badge>
              </div>
              <div className="grid sm:grid-cols-2 gap-4">
                {/* Code card */}
                <Card className="p-4 card-soft">
                  <div className="text-xs text-muted-foreground mb-1">Your referral code</div>
                  <div className="flex items-center gap-2">
                    <span className="text-xl font-black tracking-widest text-primary" data-testid="referral-code">{referral.code}</span>
                    <Button size="icon" variant="ghost" className="h-7 w-7 shrink-0" onClick={() => copyCode(referral.code)} data-testid="copy-referral-code">
                      <Copy className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                  <div className="mt-2 flex items-center gap-1.5">
                    <Button size="sm" variant="outline" className="text-xs h-7 gap-1"
                      onClick={() => copyCode(window.location.origin + referral.shareUrl)} data-testid="copy-referral-link">
                      <ExternalLink className="h-3 w-3" />Copy link
                    </Button>
                  </div>
                  <p className="text-xs text-muted-foreground mt-2">
                    You earn <strong>+{referral.referrerBonus} credits</strong> when a new Pro signs up.<br />
                    They get <strong>+{referral.refereeBonus} credits</strong> to start with.
                  </p>
                </Card>
                {/* Stats card */}
                <Card className="p-4 card-soft">
                  <div className="text-xs text-muted-foreground mb-3">Your referral stats</div>
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-sm">Pros referred</span>
                      <span className="font-bold text-primary" data-testid="referral-count">{referral.referredCount}</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-sm">Credits earned</span>
                      <span className="font-bold text-green-600" data-testid="referral-credits">+{referral.creditsEarned}</span>
                    </div>
                    {referral.referredCount === 0 && (
                      <p className="text-xs text-muted-foreground pt-2">
                        Share your code with other service pros to start earning.
                      </p>
                    )}
                  </div>
                  {referral.history?.length > 0 && (
                    <div className="mt-3 space-y-1 border-t pt-3" data-testid="referral-history">
                      {referral.history.slice(0, 4).map((h, i) => (
                        <div key={i} className="flex items-center justify-between text-xs">
                          <span className="text-muted-foreground truncate">{h.name}</span>
                          <span className="text-green-600 font-medium shrink-0 ml-2">+{referral.referrerBonus} cr</span>
                        </div>
                      ))}
                    </div>
                  )}
                </Card>
              </div>
            </div>
          </>
        )}

        {/* Transaction history */}
        <Separator className="mb-6" />
        <div className="flex items-center gap-2 mb-3">
          <History className="h-4 w-4 text-muted-foreground" />
          <h2 className="text-lg font-semibold">Transaction history</h2>
          <Badge variant="secondary">{txns.length}</Badge>
        </div>
        <Card className="card-soft divide-y" data-testid="wallet-txn-list">
          {txns.length === 0 && <div className="p-8 text-center text-sm text-muted-foreground">No transactions yet</div>}
          {txns.map(t => {
            const Icon = TXN_ICONS[t.type] || CreditCard;
            return (
              <div key={t.id} className="flex items-center gap-3 px-4 py-3" data-testid={`txn-${t.id}`}>
                <div className={`p-2 rounded-full bg-muted/50 ${TXN_COLOR[t.type] || ''}`}>
                  <Icon className="h-3.5 w-3.5" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium capitalize">{t.type?.replace(/_/g, ' ')}</div>
                  <div className="text-xs text-muted-foreground truncate">
                    {t.note || t.reason || ''}
                    {t.couponCode && <span className="ml-1 font-medium text-emerald-600">· {t.couponCode}</span>}
                    {t.leadId && ` · Lead #${t.leadId.slice(0,8)}`}
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className={`font-semibold text-sm ${t.amount > 0 ? 'text-green-600' : 'text-red-500'}`}>
                    {t.amount > 0 ? '+' : ''}{t.amount}
                  </div>
                  {t.cost > 0 && <div className="text-xs text-muted-foreground">${t.cost}</div>}
                  <div className="text-xs text-muted-foreground">{t.createdAt ? new Date(t.createdAt).toLocaleDateString() : ''}</div>
                </div>
              </div>
            );
          })}
        </Card>
      </div>
    </div>
  );
}
