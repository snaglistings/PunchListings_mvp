'use client';

import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { ArrowDown, ArrowUp, Minus } from 'lucide-react';

// Theme-friendly chart palette: pulls from CSS variables but provides solid hex fallbacks
// so Recharts svg children always have a visible color even before theme load.
export const CHART_COLORS = ['#2563eb', '#f59e0b', '#10b981', '#a855f7', '#ef4444', '#06b6d4', '#ec4899', '#84cc16', '#f97316', '#6366f1'];

export function RangePicker({ value, onChange, options = [7, 30, 90] }) {
  return (
    <div className="inline-flex items-center gap-1 p-1 rounded-xl border bg-card" data-testid="analytics-range-picker">
      {options.map((d) => (
        <Button
          key={d}
          size="sm"
          variant={value === d ? 'default' : 'ghost'}
          className={value === d ? 'btn-primary h-8 px-3' : 'h-8 px-3'}
          onClick={() => onChange(d)}
          data-testid={`range-${d}d`}
        >
          {d}d
        </Button>
      ))}
    </div>
  );
}

export function DeltaPill({ value }) {
  if (value === 0 || value === undefined || value === null) {
    return <span className="inline-flex items-center text-xs text-muted-foreground"><Minus className="h-3 w-3 mr-0.5" />0%</span>;
  }
  const positive = value > 0;
  const cls = positive ? 'text-emerald-600 bg-emerald-50' : 'text-rose-600 bg-rose-50';
  return (
    <span className={`inline-flex items-center text-[11px] font-semibold px-1.5 py-0.5 rounded-full ${cls}`}>
      {positive ? <ArrowUp className="h-3 w-3 mr-0.5" /> : <ArrowDown className="h-3 w-3 mr-0.5" />}
      {Math.abs(value)}%
    </span>
  );
}

export function KpiCard({ label, value, delta, icon: Icon, sub, accent = 'hsl(var(--primary))', href, onClick }) {
  const inner = (
    <Card className={`p-4 card-soft ${href || onClick ? 'cursor-pointer hover:ring-1 hover:ring-primary/30 transition-all' : ''}`}>
      <div className="flex items-center justify-between mb-1">
        {Icon && <Icon className="h-4 w-4" style={{ color: accent }} />}
        {delta !== undefined && <DeltaPill value={delta} />}
      </div>
      <div className="text-2xl font-bold tracking-tight">{value}</div>
      <div className="text-xs text-muted-foreground">{label}</div>
      {sub && <div className="text-[10px] text-muted-foreground mt-1">{sub}</div>}
    </Card>
  );
  if (href) return <a href={href} className="block no-underline">{inner}</a>;
  if (onClick) return <button type="button" className="block w-full text-left" onClick={onClick}>{inner}</button>;
  return inner;
}

export function FunnelView({ stages = [] }) {
  const max = Math.max(1, ...stages.map((s) => s.count || 0));
  return (
    <div className="space-y-2" data-testid="analytics-funnel">
      {stages.map((s, i) => {
        const pct = Math.round(((s.count || 0) / max) * 100);
        const color = CHART_COLORS[i % CHART_COLORS.length];
        const prev = i > 0 ? stages[i - 1].count || 0 : null;
        const drop = prev && prev > 0 ? Math.round(((prev - (s.count || 0)) / prev) * 100) : null;
        return (
          <div key={s.stage}>
            <div className="flex items-center justify-between text-sm mb-1">
              <span className="font-medium">{s.stage}</span>
              <span className="flex items-center gap-2">
                {drop !== null && drop > 0 && <Badge variant="outline" className="text-[10px] text-rose-600 border-rose-200">−{drop}% drop</Badge>}
                <span className="font-semibold tabular-nums">{s.count || 0}</span>
              </span>
            </div>
            <div className="h-3 rounded-full bg-muted overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-500"
                style={{ width: `${pct}%`, background: color }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}
