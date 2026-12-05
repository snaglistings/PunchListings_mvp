'use client';

/**
 * Gamification strip + auto-match sparkline.
 *
 * Tiny additive UI for the Pro Leads tab:
 *   • Streak: consecutive days the pro had any credit transaction (caps at 30)
 *   • Achievements: pre-defined unlocks ("first-quote", "first-paid-invoice",
 *     "10-leads-unlocked", "50-leads-unlocked", "first-referral")
 *   • Auto-match sparkline: 14-day spark line of auto-matched lead count vs
 *     manual unlocks. Uses a tiny inline SVG (no extra deps, ~1 kB).
 *
 * Backing data: re-uses analytics + credits_transactions already fetched by
 * the Pro dashboard — no new endpoints.
 *
 * Props:
 *   pro            — pro_profiles document
 *   transactions   — credits_transactions[] (ordered DESC by createdAt is fine)
 *   leads          — leads[] visible to this pro (from /api/leads)
 *   referredCount  — optional (from ReferralCard)
 *   compact        — bool, if true hides the achievements row
 */

import { useMemo } from 'react';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Flame, Trophy, Zap, Sparkles, BadgeCheck } from 'lucide-react';

const ACHIEVEMENTS = [
  { id: 'first-unlock',  label: 'First unlock',       icon: Zap,         test: (s) => s.unlocks    >= 1   },
  { id: 'ten-unlocks',   label: '10 unlocks',         icon: BadgeCheck,  test: (s) => s.unlocks    >= 10  },
  { id: 'fifty-unlocks', label: '50 unlocks',         icon: Trophy,      test: (s) => s.unlocks    >= 50  },
  { id: 'first-paid',    label: 'First paid invoice', icon: Sparkles,    test: (s) => s.paid       >= 1   },
  { id: 'first-referral',label: 'First referral',     icon: BadgeCheck,  test: (s) => s.referrals  >= 1   },
];

/**
 * Pure SVG sparkline (no library). 14 days, two series stacked as a tiny chart.
 *
 *   • Filled area = auto-matched leads (primary colour)
 *   • Line       = manual unlocks (muted)
 */
function MiniSparkline({ series, width = 120, height = 32 }) {
  const max = Math.max(1, ...series.flatMap((s) => s.values));
  const xStep = width / Math.max(1, series[0].values.length - 1);

  const toPath = (values, kind) => {
    const pts = values.map((v, i) => [i * xStep, height - (v / max) * height]);
    if (kind === 'area') {
      const d = pts.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
      return `${d} L${width},${height} L0,${height} Z`;
    }
    return pts.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  };

  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      {series.map((s, i) => s.kind === 'area' ? (
        <path key={`${s.color || 'area'}-${i}`} d={toPath(s.values, 'area')} fill={s.color} opacity={s.opacity ?? 0.25} />
      ) : (
        <path key={`${s.color || 'line'}-${i}`} d={toPath(s.values, 'line')} stroke={s.color} strokeWidth={1.5} fill="none" />
      ))}
    </svg>
  );
}

export default function GamificationStrip({ pro, transactions = [], leads = [], referredCount = 0, compact = false }) {
  const stats = useMemo(() => {
    const reveals = transactions.filter((t) => t.type === 'reveal');
    const unlocks = reveals.length;

    // Day-key set for streak calc
    const daySet = new Set(transactions.map((t) => new Date(t.createdAt).toDateString()));
    let streak = 0;
    for (let i = 0; i < 60; i++) {
      const d = new Date(); d.setDate(d.getDate() - i);
      if (daySet.has(d.toDateString())) streak++; else break;
    }

    // Auto-match vs manual unlocks — last 14 days
    const days = 14;
    const auto = new Array(days).fill(0);
    const manual = new Array(days).fill(0);
    const today = new Date(); today.setHours(0, 0, 0, 0);
    leads.forEach((l) => {
      if (!l.createdAt) return;
      const d = new Date(l.createdAt); d.setHours(0, 0, 0, 0);
      const idx = days - 1 - Math.round((today - d) / 86400000);
      if (idx < 0 || idx >= days) return;
      if (l.autoMatched) auto[idx] += 1;
    });
    reveals.forEach((t) => {
      if (!t.createdAt) return;
      const d = new Date(t.createdAt); d.setHours(0, 0, 0, 0);
      const idx = days - 1 - Math.round((today - d) / 86400000);
      if (idx >= 0 && idx < days) manual[idx] += 1;
    });

    // Paid invoice count via tx (best-effort: pros track via type === 'payment' if present)
    const paid = transactions.filter((t) => t.type === 'invoice_paid' || t.type === 'payment').length;

    return {
      unlocks,
      paid,
      streak: Math.min(streak, 30),
      auto, manual,
      referrals: referredCount,
    };
  }, [transactions, leads, referredCount]);

  const unlockedAchievements = useMemo(
    () => ACHIEVEMENTS.filter((a) => a.test(stats)),
    [stats],
  );

  return (
    <Card className="p-3 card-soft" data-testid="gamification-strip">
      <div className="flex items-center gap-3 flex-wrap">
        {/* Streak */}
        <div className="flex items-center gap-2 pr-3 border-r" data-testid="gam-streak">
          <div className="h-9 w-9 rounded-xl flex items-center justify-center bg-amber-500/10">
            <Flame className="h-5 w-5 text-amber-500" />
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-wider text-muted-foreground">Day streak</div>
            <div className="font-black text-lg leading-tight" data-testid="gam-streak-value">{stats.streak}</div>
          </div>
        </div>

        {/* Auto-match sparkline */}
        <div className="flex items-center gap-2 pr-3 border-r" data-testid="gam-sparkline">
          <div>
            <div className="text-[10px] uppercase tracking-wider text-muted-foreground flex items-center gap-1">
              Auto-match · 14d
            </div>
            <MiniSparkline
              series={[
                { values: stats.auto,   kind: 'area', color: 'hsl(var(--primary))', opacity: 0.3 },
                { values: stats.manual, kind: 'line', color: 'hsl(var(--muted-foreground))' },
              ]}
            />
          </div>
          <div className="text-right">
            <div className="text-[10px] text-muted-foreground">auto</div>
            <div className="font-bold text-primary leading-tight">{stats.auto.reduce((a, b) => a + b, 0)}</div>
            <div className="text-[10px] text-muted-foreground">manual</div>
            <div className="font-medium text-xs leading-tight">{stats.manual.reduce((a, b) => a + b, 0)}</div>
          </div>
        </div>

        {/* Achievements */}
        {!compact && (
          <div className="flex flex-wrap gap-1.5 flex-1 min-w-0" data-testid="gam-achievements">
            {ACHIEVEMENTS.map((a) => {
              const unlocked = unlockedAchievements.includes(a);
              const Icon = a.icon;
              return (
                <Badge
                  key={a.id}
                  variant={unlocked ? 'default' : 'outline'}
                  className={`gap-1 ${unlocked ? '' : 'opacity-40'}`}
                  data-testid={`gam-ach-${a.id}`}
                  title={unlocked ? `Unlocked: ${a.label}` : `Locked — ${a.label}`}
                >
                  <Icon className="h-3 w-3" />
                  <span className="text-[10px]">{a.label}</span>
                </Badge>
              );
            })}
          </div>
        )}
      </div>
    </Card>
  );
}
