'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Header from '@/components/Header';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { ArrowLeft, Star, Shield, Clock, CheckCircle2, TrendingUp, AlertCircle, Info } from 'lucide-react';

const PILLARS = [
  {
    key: 'rating',
    label: 'Rating',
    max: 40,
    icon: Star,
    description: 'Based on your average star rating across all reviews.',
    tips: [
      'Ask every client for a review after job completion.',
      'Respond professionally to any negative reviews.',
      'Consistently delivering quality work drives ratings up.',
    ],
    score: (pro) => Math.round(((pro.rating || 0) / 5) * 40),
  },
  {
    key: 'verification',
    label: 'Verification',
    max: 20,
    icon: Shield,
    description: 'Phone verification (15 pts) + email verification (5 pts).',
    tips: [
      'Verify your phone number in Account settings (+15 pts).',
      'Confirm your email address to earn the remaining 5 pts.',
    ],
    score: (pro) => (pro.verifiedPhone ? 15 : 0) + (pro.verifiedEmail ? 5 : 0),
  },
  {
    key: 'completeness',
    label: 'Profile Completeness',
    max: 20,
    icon: CheckCircle2,
    description: 'How complete your public profile is (bio, avatar, services, etc.).',
    tips: [
      'Upload a professional avatar photo.',
      'Write a detailed bio (100+ words).',
      'Add at least 4 portfolio images.',
      'Set your hourly rate and service area.',
    ],
    score: (pro) => Math.round(((pro.completeness || 0) / 100) * 20),
  },
  {
    key: 'response',
    label: 'Response Speed',
    max: 20,
    icon: Clock,
    description: 'How quickly you typically respond to new leads and messages.',
    tips: [
      'Enable push notifications so you never miss a lead.',
      'Aim to respond within 2 hours for maximum points.',
      'Set realistic response times in your profile so clients know what to expect.',
    ],
    score: (pro) => {
      const h = pro.responseHours || 24;
      return h <= 2 ? 20 : h <= 4 ? 15 : h <= 8 ? 10 : 5;
    },
  },
];

export default function ProScorePage() {
  const router = useRouter();
  const [profile, setProfile] = useState(() => {
    // Initialize immediately from localStorage to avoid flash of 0
    try { return JSON.parse(localStorage.getItem('pl_profile') || 'null'); } catch { return null; }
  });

  useEffect(() => {
    const p = JSON.parse(localStorage.getItem('pl_profile') || 'null');
    const u = JSON.parse(localStorage.getItem('pl_user') || 'null');
    if (!u || u.role !== 'pro' || !p?.id) { router.push('/pro/login'); return; }
    // Fetch fresh profile
    fetch('/api/pros/' + p.id).then(r => r.json()).then(d => setProfile(d)).catch(() => setProfile(p));
  }, []); // eslint-disable-line

  if (!profile) return (
    <div className="min-h-screen"><Header />
      <div className="container mx-auto px-4 py-16 max-w-2xl">
        <div className="grid gap-4">{[1,2,3,4].map(i => <Card key={i} className="p-6 animate-pulse"><div className="h-4 bg-muted rounded mb-3 w-1/2"/><div className="h-8 bg-muted rounded"/></Card>)}</div>
      </div>
    </div>
  );

  const score = profile.homeProScore || 0;
  const scoreColor = score >= 80 ? 'text-green-600' : score >= 60 ? 'text-primary' : 'text-amber-600';
  const pillars = PILLARS.map(p => ({ ...p, earned: p.score(profile) }));
  const missing = pillars.filter(p => p.earned < p.max);

  return (
    <div className="min-h-screen">
      <Header />
      <div className="container mx-auto px-4 py-6 max-w-2xl">
        <div className="flex items-center gap-2 mb-5">
          <Button variant="ghost" size="sm" onClick={() => router.push('/pro/dashboard')} data-testid="back-btn">
            <ArrowLeft className="h-4 w-4 mr-1" />Dashboard
          </Button>
        </div>

        <Card className="p-6 card-soft mb-6 text-center">
          <div className={`text-6xl font-black mb-2 ${scoreColor}`} data-testid="score-value">{score}</div>
          <div className="text-sm text-muted-foreground mb-3">out of 100</div>
          <Progress value={score} className="h-3 mb-3" />
          <Badge className={score >= 80 ? 'bg-green-100 text-green-700 border-green-200' : score >= 60 ? 'bg-blue-100 text-blue-700 border-blue-200' : 'bg-amber-100 text-amber-700 border-amber-200'}>
            {score >= 80 ? 'Excellent' : score >= 60 ? 'Good' : 'Needs improvement'}
          </Badge>
          <p className="text-xs text-muted-foreground mt-3">
            Home Pro Score™ determines your ranking in search results. Higher scores get more leads.
          </p>
        </Card>

        <h2 className="font-semibold mb-3 flex items-center gap-2"><TrendingUp className="h-4 w-4 text-primary" />Score breakdown</h2>
        <div className="space-y-3 mb-6">
          {pillars.map(p => {
            const Icon = p.icon;
            const pct = Math.round((p.earned / p.max) * 100);
            const full = p.earned >= p.max;
            return (
              <Card key={p.key} className="p-4 card-soft" data-testid={`pillar-${p.key}`}>
                <div className="flex items-center gap-3 mb-2">
                  <div className={`p-2 rounded-full ${full ? 'bg-green-100 text-green-600' : 'bg-muted text-muted-foreground'}`}>
                    <Icon className="h-4 w-4" />
                  </div>
                  <div className="flex-1">
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-sm">{p.label}</span>
                      <span className={`font-bold text-sm ${full ? 'text-green-600' : ''}`}>{p.earned}<span className="text-muted-foreground font-normal text-xs">/{p.max}</span></span>
                    </div>
                    <Progress value={pct} className="h-1.5 mt-1" />
                  </div>
                </div>
                <p className="text-xs text-muted-foreground">{p.description}</p>
              </Card>
            );
          })}
        </div>

        {missing.length > 0 && (
          <>
            <h2 className="font-semibold mb-3 flex items-center gap-2"><AlertCircle className="h-4 w-4 text-amber-500" />How to improve your score</h2>
            <div className="space-y-3">
              {missing.map(p => (
                <Card key={p.key} className="p-4 card-soft border-amber-200/50 bg-amber-50/30 dark:bg-amber-950/10">
                  <div className="font-medium text-sm mb-2 flex items-center gap-1.5">
                    <Info className="h-3.5 w-3.5 text-amber-500" />{p.label} — can gain {p.max - p.earned} more pts
                  </div>
                  <ul className="space-y-1">
                    {p.tips.map((tip, i) => (
                      <li key={i} className="text-xs text-muted-foreground flex items-start gap-1.5">
                        <span className="text-primary mt-0.5">•</span>{tip}
                      </li>
                    ))}
                  </ul>
                </Card>
              ))}
            </div>
          </>
        )}

        {score >= 80 && (
          <Card className="p-4 card-soft mt-4 border-green-200/50 bg-green-50/30 dark:bg-green-950/10">
            <div className="flex items-center gap-2 text-green-700 dark:text-green-400 font-semibold text-sm">
              <CheckCircle2 className="h-4 w-4" />Excellent score — you rank at the top of search results.
            </div>
            <p className="text-xs text-muted-foreground mt-1">Keep collecting reviews and maintaining fast response times to stay at the top.</p>
          </Card>
        )}
      </div>
    </div>
  );
}
