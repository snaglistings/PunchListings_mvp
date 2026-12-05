'use client';

import { useEffect, useState } from 'react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Gift, Copy, Check, Users, Coins, Share2, Ticket, Loader2 } from 'lucide-react';
import { toast } from 'sonner';

/**
 * Refer a pro, earn credits.
 *
 * Drives the credits-based lead-reveal loop without paid acquisition:
 *   • Each referred pro who signs up gives the referrer +10 credits
 *   • The referred pro also gets +20 bonus credits (on top of the 20 monthly grant)
 *
 * Backed by GET /api/credits/referral?proId=<id>.
 */
export default function ReferralCard({ proId }) {
  const [data, setData] = useState(null);
  const [copied, setCopied] = useState(false);
  const [loading, setLoading] = useState(true);
  const [redeemCode, setRedeemCode] = useState('');
  const [redeeming, setRedeeming] = useState(false);

  const refresh = async () => {
    try {
      const res = await fetch('/api/credits/referral?proId=' + proId);
      const j = await res.json();
      if (res.ok) setData(j);
    } catch (_) {}
  };

  useEffect(() => {
    if (!proId) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/credits/referral?proId=' + proId);
        const json = await res.json();
        if (!cancelled && res.ok) setData(json);
      } catch (_) { /* noop */ }
      finally { if (!cancelled) setLoading(false); }
    })();
    return () => { cancelled = true; };
  }, [proId]);

  const redeem = async () => {
    const code = redeemCode.trim().toUpperCase();
    if (!code) { toast.error('Enter a referral code'); return; }
    if (data?.code === code) { toast.error('That is your own code'); return; }
    setRedeeming(true);
    try {
      const res = await fetch('/api/credits/referral', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, newProId: proId }),
      });
      const json = await res.json();
      if (!res.ok) { toast.error(json.error || 'Redeem failed'); return; }
      toast.success(`+${json.refereeBonus} credits applied — referred by ${json.referrer?.name || 'a pro'}`);
      setRedeemCode('');
      await refresh();
      // Refresh wallet/profile in localStorage so dashboard credits update
      try {
        const p = JSON.parse(localStorage.getItem('pl_profile') || 'null');
        if (p && p.id === proId) {
          p.credits = (Number(p.credits) || 0) + Number(json.refereeBonus || 0);
          p.referredBy = json.referrer?.id || true;
          localStorage.setItem('pl_profile', JSON.stringify(p));
        }
      } catch (_) {}
    } finally {
      setRedeeming(false);
    }
  };

  const shareUrl = data
    ? `${typeof window !== 'undefined' ? window.location.origin : ''}/signup?role=pro&ref=${encodeURIComponent(data.code)}`
    : '';

  const copy = async (text, label) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
      toast.success(`${label} copied`);
    } catch (_) {
      toast.error('Copy failed — long-press to copy manually');
    }
  };

  const share = async () => {
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({
          title: 'Join Punchlistings',
          text: `Use my referral code ${data.code} on Punchlistings to get ${data.refereeBonus} free credits.`,
          url: shareUrl,
        });
      } catch (_) { /* user cancelled */ }
    } else {
      copy(shareUrl, 'Referral link');
    }
  };

  return (
    <Card className="p-5 card-soft mt-4" data-testid="referral-card">
      <div className="flex items-start justify-between gap-3 flex-wrap mb-3">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-xl bg-gradient-to-br from-primary/15 to-primary/5 flex items-center justify-center">
            <Gift className="h-5 w-5 text-primary" />
          </div>
          <div>
            <h3 className="font-semibold">Refer a pro, earn credits</h3>
            <p className="text-xs text-muted-foreground">
              {data
                ? `You earn ${data.referrerBonus} credits each time a pro signs up with your code. They get ${data.refereeBonus} free credits too.`
                : 'Earn credits when other pros join Punchlistings with your code.'}
            </p>
          </div>
        </div>
      </div>

      {loading && (
        <div className="space-y-2">
          <div className="h-10 bg-muted/40 rounded-xl animate-pulse" />
          <div className="h-10 bg-muted/40 rounded-xl animate-pulse" />
        </div>
      )}

      {!loading && data && (
        <>
          {/* Stats strip */}
          <div className="grid grid-cols-2 gap-3 mb-3">
            <Card className="p-3 bg-muted/40 border-0" data-testid="referral-stat-count">
              <div className="text-xs text-muted-foreground flex items-center gap-1"><Users className="h-3.5 w-3.5" /> Pros referred</div>
              <div className="text-2xl font-black mt-0.5">{data.referredCount}</div>
            </Card>
            <Card className="p-3 bg-muted/40 border-0" data-testid="referral-stat-credits">
              <div className="text-xs text-muted-foreground flex items-center gap-1"><Coins className="h-3.5 w-3.5" /> Credits earned</div>
              <div className="text-2xl font-black mt-0.5">{data.creditsEarned}</div>
            </Card>
          </div>

          {/* Code */}
          <div className="space-y-2">
            <label className="text-xs text-muted-foreground font-medium">Your referral code</label>
            <div className="flex gap-2">
              <Input
                readOnly
                value={data.code}
                data-testid="referral-code-input"
                className="font-mono font-bold tracking-wider bg-muted/30 text-base"
                onFocus={(e) => e.target.select()}
              />
              <Button
                variant="outline"
                onClick={() => copy(data.code, 'Code')}
                data-testid="referral-copy-code-btn"
                aria-label="Copy code"
              >
                {copied ? <Check className="h-4 w-4 text-green-600" /> : <Copy className="h-4 w-4" />}
              </Button>
            </div>
          </div>

          {/* Share link */}
          <div className="space-y-2 mt-3">
            <label className="text-xs text-muted-foreground font-medium">Shareable link</label>
            <div className="flex gap-2">
              <Input
                readOnly
                value={shareUrl}
                data-testid="referral-share-url-input"
                className="text-xs bg-muted/30"
                onFocus={(e) => e.target.select()}
              />
              <Button onClick={share} className="btn-primary" data-testid="referral-share-btn">
                <Share2 className="h-4 w-4 mr-1.5" />Share
              </Button>
            </div>
          </div>

          {/* Redeem a referral code (only show if pro hasn't redeemed one yet) */}
          {!data.hasRedeemed && (
            <div className="mt-4 pt-3 border-t" data-testid="referral-redeem-box">
              <label className="text-xs text-muted-foreground font-medium flex items-center gap-1">
                <Ticket className="h-3.5 w-3.5" /> Have a referral code? Redeem for {data.refereeBonus} credits
              </label>
              <div className="flex gap-2 mt-1.5">
                <Input
                  value={redeemCode}
                  onChange={e => setRedeemCode(e.target.value.toUpperCase())}
                  placeholder="PRO-XXXXX"
                  className="font-mono tracking-wider uppercase"
                  data-testid="referral-redeem-input"
                  onKeyDown={e => e.key === 'Enter' && !redeeming && redeem()}
                />
                <Button onClick={redeem} disabled={redeeming || !redeemCode.trim()} className="btn-primary" data-testid="referral-redeem-btn">
                  {redeeming ? <Loader2 className="h-4 w-4 animate-spin" /> : <><Ticket className="h-4 w-4 mr-1.5" />Redeem</>}
                </Button>
              </div>
              <p className="text-[11px] text-muted-foreground mt-1">One-time use. Cannot redeem your own code.</p>
            </div>
          )}
          {data.hasRedeemed && (
            <div className="mt-4 pt-3 border-t text-xs text-muted-foreground flex items-center gap-1" data-testid="referral-redeem-done">
              <Check className="h-3.5 w-3.5 text-green-600" /> You already redeemed a referral code.
            </div>
          )}

          {/* History */}
          {data.history && data.history.length > 0 && (
            <div className="mt-4 pt-3 border-t" data-testid="referral-history">
              <div className="text-xs font-medium text-muted-foreground mb-2">Recent referrals</div>
              <div className="space-y-1.5 max-h-44 overflow-y-auto">
                {data.history.map((r) => (
                  <div key={r.proId} className="flex items-center justify-between text-sm">
                    <span className="truncate">{r.name}</span>
                    <div className="flex items-center gap-2 shrink-0">
                      <Badge variant="secondary" className="text-[10px]">+{data.referrerBonus}</Badge>
                      <span className="text-xs text-muted-foreground">{new Date(r.at).toLocaleDateString()}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </Card>
  );
}
