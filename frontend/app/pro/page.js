'use client';

import Link from 'next/link';
import { useState, useEffect } from 'react';
import Header from '@/components/Header';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { ArrowRight, Briefcase, TrendingUp, Star, Shield, Coins, Users } from 'lucide-react';

export default function ProLanding() {
  const [stats, setStats] = useState({ pros: 0, leads: 0 });
  useEffect(() => { fetch('/api/stats').then((r) => r.json()).then(setStats); }, []);
  return (
    <div className="min-h-screen">
      <Header variant="pro" />
      <section className="relative overflow-hidden">
        <div className="absolute inset-0 brand-grad opacity-95" />
        <div className="relative container mx-auto px-4 py-16 md:py-24 text-white">
          <Badge className="bg-white/20 text-white border-white/30 mb-3">For service pros</Badge>
          <h1 className="text-4xl md:text-5xl font-bold mb-3 max-w-2xl">Grow your business with Punchlistings.</h1>
          <p className="text-lg text-white/90 max-w-2xl mb-6">High-intent local leads, free quotes/invoicing tools, and Home Pro Score boosts. Get 20 lead credits/month, included.</p>
          <div className="flex gap-3">
            <Link href="/pro/signup"><Button size="lg" className="bg-white text-foreground hover:bg-white/90">Join as a pro <ArrowRight className="ml-2 h-4 w-4" /></Button></Link>
            <Link href="/pro/login"><Button size="lg" variant="outline" className="text-white border-white/40 bg-transparent hover:bg-white/10">Sign in</Button></Link>
          </div>
        </div>
      </section>
      <section className="container mx-auto px-4 py-12">
        <div className="grid md:grid-cols-4 gap-4">
          {[
            { i: TrendingUp, t: `${stats.leads || 0}+`, s: 'Leads in your area' },
            { i: Users, t: `${stats.pros || 0}`, s: 'Pros on platform' },
            { i: Star, t: '4.7\u2605', s: 'Avg pro rating' },
            { i: Coins, t: '20/mo', s: 'Free lead credits' }
          ].map((c) => (
            <Card key={c.t} className="p-5 card-soft">
              <c.i className="h-5 w-5 mb-2 text-primary" />
              <div className="text-2xl font-bold">{c.t}</div>
              <div className="text-xs text-muted-foreground">{c.s}</div>
            </Card>
          ))}
        </div>
      </section>
      <section className="container mx-auto px-4 py-8">
        <h2 className="text-2xl font-bold mb-4">Tools built for pros</h2>
        <div className="grid md:grid-cols-3 gap-4">
          {[
            { i: Briefcase, t: 'Lead inbox', d: 'See real-time, filtered local leads. Reveal contact for 5 credits.' },
            { i: Shield, t: 'Quote → Invoice', d: 'Build estimates with line items, markup, and tax. Convert to invoice in one click.' },
            { i: Star, t: 'Home Pro Score', d: 'Get matched first when you’re fast, verified, and well-reviewed.' }
          ].map((c) => (
            <Card key={c.t} className="p-5 card-soft">
              <c.i className="h-5 w-5 mb-2 text-primary" />
              <div className="font-semibold">{c.t}</div>
              <div className="text-sm text-muted-foreground mt-1">{c.d}</div>
            </Card>
          ))}
        </div>
      </section>
    </div>
  );
}
