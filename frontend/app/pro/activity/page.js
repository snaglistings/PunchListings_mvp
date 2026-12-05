'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Header from '@/components/Header';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ArrowLeft, Eye, CheckCircle, Receipt, FileText, ShoppingBag, Zap, Gift, Flame, Circle, MinusCircle } from 'lucide-react';

const ICON_MAP = { Eye, CheckCircle, Receipt, FileText, ShoppingBag, Zap, Gift, Flame, Circle, MinusCircle };
const COLOR_CLS = {
  green:  'bg-green-100 text-green-700 dark:bg-green-950/40 dark:text-green-400',
  teal:   'bg-teal-100 text-teal-700 dark:bg-teal-950/40 dark:text-teal-400',
  amber:  'bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400',
  purple: 'bg-purple-100 text-purple-700 dark:bg-purple-950/40 dark:text-purple-400',
  orange: 'bg-orange-100 text-orange-700 dark:bg-orange-950/40 dark:text-orange-400',
  indigo: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-400',
  blue:   'bg-blue-100 text-blue-700 dark:bg-blue-950/40 dark:text-blue-400',
  violet: 'bg-violet-100 text-violet-700 dark:bg-violet-950/40 dark:text-violet-400',
  red:    'bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-400',
  gray:   'bg-muted text-muted-foreground',
};

export default function ProActivityPage() {
  const router = useRouter();
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const p = JSON.parse(localStorage.getItem('pl_profile') || 'null');
    const u = JSON.parse(localStorage.getItem('pl_user') || 'null');
    if (!u || u.role !== 'pro' || !p?.id) { router.push('/pro/login'); return; }
    fetch('/api/pro/activity?proId=' + p.id)
      .then(r => r.json())
      .then(d => setEvents(Array.isArray(d) ? d : []))
      .finally(() => setLoading(false));
  }, []); // eslint-disable-line

  return (
    <div className="min-h-screen">
      <Header />
      <div className="container mx-auto px-4 py-6 max-w-3xl">
        <div className="flex items-center gap-2 mb-5">
          <Button variant="ghost" size="sm" onClick={() => router.push('/pro/dashboard')} data-testid="back-btn">
            <ArrowLeft className="h-4 w-4 mr-1" />Dashboard
          </Button>
        </div>
        <h1 className="text-2xl font-bold mb-1">Activity</h1>
        <p className="text-sm text-muted-foreground mb-6">Your recent actions — leads, credits, invoices, estimates</p>

        {loading && <div className="text-center py-12 text-sm text-muted-foreground">Loading…</div>}
        {!loading && events.length === 0 && (
          <Card className="p-12 text-center">
            <Circle className="h-10 w-10 mx-auto mb-3 text-muted-foreground opacity-30" />
            <p className="font-medium">No activity yet</p>
            <p className="text-sm text-muted-foreground mt-1">Activity appears after you reveal leads, send invoices, or purchase credits.</p>
          </Card>
        )}

        <div className="space-y-2" data-testid="activity-list">
          {events.map(ev => {
            const Icon = ICON_MAP[ev.icon] || Circle;
            const cls = COLOR_CLS[ev.color] || COLOR_CLS.gray;
            return (
              <Card key={ev.id} className="p-3 card-soft flex items-start gap-3" data-testid={`activity-${ev.id}`}>
                <div className={`p-2 rounded-full shrink-0 mt-0.5 ${cls}`}>
                  <Icon className="h-4 w-4" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="font-medium text-sm">{ev.label}</span>
                    <span className="text-xs text-muted-foreground shrink-0">
                      {ev.createdAt ? new Date(ev.createdAt).toLocaleString() : ''}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground mt-0.5">{ev.detail}</p>
                  {ev.meta?.note && <p className="text-xs text-muted-foreground italic">{ev.meta.note}</p>}
                  <div className="flex flex-wrap gap-1 mt-1">
                    {ev.meta?.leadId && <Badge variant="outline" className="text-[10px]">Lead #{ev.meta.leadId.slice(0,8)}</Badge>}
                    {ev.meta?.couponCode && <Badge variant="outline" className="text-[10px]">{ev.meta.couponCode}</Badge>}
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      </div>
    </div>
  );
}
