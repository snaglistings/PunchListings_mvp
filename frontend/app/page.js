'use client';

import { useEffect, useState, useMemo, useRef } from 'react';
import { useRouter } from 'next/navigation';
import Header from '@/components/Header';
import LandingHeroBackground from '@/components/CinematicMediaBackground';
import MapView from '@/components/MapView';
import ServiceRequestModal from '@/components/ServiceRequestModal';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Progress } from '@/components/ui/progress';
import { Search, MapPin, Star, Shield, Clock, Heart, ArrowRight, Wrench, Sparkles, Locate, CheckCircle, Users, TrendingUp, Quote, Wand2, X, CornerDownLeft, Loader2 } from 'lucide-react';
import { resolveServiceIcon } from '@/lib/service-icons';
import { toast } from 'sonner';
import {readServiceCatalog} from '@/lib/service-catalog.mjs';

const STATIC_SERVICES = [
  { id: 'plumbing', slug: 'plumbing', name: 'Plumbing', icon: 'Wrench', desc: 'Leaks, installs, drains' },
  { id: 'electrical', slug: 'electrical', name: 'Electrical', icon: 'Zap', desc: 'Wiring, fixtures, panels' },
  { id: 'hvac', slug: 'hvac', name: 'HVAC', icon: 'Wind', desc: 'AC, heating, ducts' },
  { id: 'roofing', slug: 'roofing', name: 'Roofing', icon: 'Home', desc: 'Repair, replace, inspect' },
  { id: 'lawn', slug: 'lawn', name: 'Lawn & Landscaping', icon: 'Trees', desc: 'Mowing, design, sod' },
  { id: 'painting', slug: 'painting', name: 'Painting', icon: 'PaintBucket', desc: 'Interior & exterior' },
  { id: 'cleaning', slug: 'cleaning', name: 'House Cleaning', icon: 'Sparkles', desc: 'Deep, weekly, move-out' },
  { id: 'handyman', slug: 'handyman', name: 'Handyman', icon: 'Hammer', desc: 'Small jobs & repairs' },
  { id: 'kitchen', slug: 'kitchen', name: 'Kitchen Remodel', icon: 'ChefHat', desc: 'Cabinets, counters' },
  { id: 'bathroom', slug: 'bathroom', name: 'Bathroom Remodel', icon: 'Bath', desc: 'Tile, fixtures, vanities' },
  { id: 'pest', slug: 'pest', name: 'Pest Control', icon: 'Bug', desc: 'Inspection & treatment' },
  { id: 'flooring', slug: 'flooring', name: 'Flooring', icon: 'Square', desc: 'Hardwood, tile, LVP' }
];

const TRUST_STATS = [
  { value: '2,400+', label: 'Vetted pros', icon: Shield },
  { value: '58K+', label: 'Jobs completed', icon: CheckCircle },
  { value: '4.9 ★', label: 'Avg. rating', icon: Star },
  { value: 'Free', label: 'Always free for clients', icon: Heart },
];

const TESTIMONIALS = [
  { name: 'Marcus W.', service: 'HVAC Repair', text: 'Found a certified HVAC tech within 2 hours. Showed up on time, diagnosed the issue fast, and had my AC running again the same afternoon.', rating: 5, city: 'Austin, TX', avatar: 'https://i.pravatar.cc/80?img=11' },
  { name: 'Diana R.', service: 'Kitchen Remodel', text: 'Got 4 quotes in under 24 hours. The pro we hired was professional, stuck to the timeline, and the finished kitchen looks incredible.', rating: 5, city: 'Denver, CO', avatar: 'https://i.pravatar.cc/80?img=32' },
  { name: 'James T.', service: 'Plumbing', text: 'The Home Pro Score™ really works. Our plumber scored a 94 and was the most professional tradesperson we have ever hired.', rating: 5, city: 'Charlotte, NC', avatar: 'https://i.pravatar.cc/80?img=57' },
];

export default function HomePage() {
  const router = useRouter();
  const [services, setServices] = useState(STATIC_SERVICES);
  const [catalogError,setCatalogError]=useState(false);
  const [catalogRetry,setCatalogRetry]=useState(0);
  const [zip, setZip] = useState('');
  const [serviceId, setServiceId] = useState('');
  const [radius, setRadius] = useState(15);
  const [zipSuggest, setZipSuggest] = useState([]);
  const [results, setResults] = useState(null);
  const [loading, setLoading] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [showSearchSection, setShowSearchSection] = useState(false);
  const [featuredPros, setFeaturedPros] = useState([]);
  const [spotlight, setSpotlight] = useState([]);  // weekly Pro Spotlight
  const [coords, setCoords] = useState(null);
  const [user, setUser] = useState(null);
  // AI describe mode
  const [aiMode, setAiMode] = useState(false);
  const [aiDesc, setAiDesc] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiMatch, setAiMatch] = useState(null); // { name, slug } of matched service
  const [aiPrefill, setAiPrefill] = useState(null); // full enrichment data for modal
  const aiInputRef = useRef(null);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const z = params.get('zip'); const s = params.get('service'); const r = params.get('radius');
      if (z) setZip(z);
      if (s) setServiceId(s);
      if (r) setRadius(parseInt(r) || 15);
      if (z || s) setShowSearchSection(true);
    }
  }, []);

  useEffect(() => {
    const controller=new AbortController();
    fetch('/api/services',{signal:controller.signal,cache:'no-store'}).then(readServiceCatalog).then(rows=>{if(!controller.signal.aborted){setServices(rows);setCatalogError(false);}}).catch(e=>{if(!controller.signal.aborted){setCatalogError(true);console.warn('[service catalog]',e.message);}});
    return ()=>controller.abort();
  },[catalogRetry]);

  useEffect(()=>{
    try { setUser(JSON.parse(localStorage.getItem('pl_user') || 'null')); } catch {}
    // Load featured pros
    fetch('/api/pros?radius=100').then(r => r.json()).then(d => {
      setFeaturedPros(Array.isArray(d.pros)?d.pros.slice(0,3):[]);
    }).catch(() => {});
    // Weekly spotlight
    fetch('/api/pro/spotlight').then(r => r.json()).then(d => setSpotlight(Array.isArray(d.spotlight)?d.spotlight:[])).catch(() => {});
  }, []);

  useEffect(() => {
    if (!showSearchSection) return;
    const params = new URLSearchParams();
    if (serviceId) {
      const s = services.find(x => x.id === serviceId);
      if (s) params.set('service', s.slug);
    }
    if (zip) params.set('zip', zip);
    if (coords) { params.set('lat', coords.lat); params.set('lng', coords.lng); }
    params.set('radius', radius);
    setLoading(true);
    fetch('/api/pros?' + params.toString()).then(r => r.json()).then(d => { setResults(d); setLoading(false); }).catch(() => setLoading(false));
  }, [serviceId, zip, radius, services, showSearchSection, coords]);

  // Focus AI input when mode opens
  useEffect(() => {
    if (aiMode && aiInputRef.current) {
      setTimeout(() => aiInputRef.current?.focus(), 80);
    }
  }, [aiMode]);

  const classifyJob = async () => {
    if (!aiDesc.trim() || aiLoading) return;
    if (!window.confirm('Send this non-identifying job description to Groq for trade suggestions? Remove names, addresses, contact details and secrets first.')) return;
    setAiLoading(true);
    setAiMatch(null);
    try {
      const res = await fetch('/api/classify-job', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ description: aiDesc, consent: true })
      });
      const data = await res.json();
      if (!res.ok || data.error) throw new Error(data.error || 'Classification failed');
      // Find matching service by slug
      const matched = services.find(s => s.id === data.tradeId);
      if (matched) {
        setServiceId(matched.id);
        setAiMatch(matched);
        // Store full enrichment data for the modal
        setAiPrefill({
          serviceId: matched.id,
          budget: '',
          timing: data.timing,
          details: aiDesc,
          followUp: data.followUp || null,
        });
        setAiMode(false);
        toast.success(`Matched: ${matched.name}`, { description: 'Review the suggested trade before continuing.' });
      } else {
        toast.error('Could not match a service industry. Try selecting manually.');
      }
    } catch (e) {
      toast.error(e.message || 'AI classification failed');
    } finally {
      setAiLoading(false);
    }
  };

  const onSearch = () => {
    if (!zip && !coords) { toast.error('Enter a ZIP or use your location'); return; }
    setShowSearchSection(true);
    setTimeout(() => document.getElementById('results')?.scrollIntoView({ behavior: 'smooth' }), 50);
  };

  const onZipChange = async (v) => {
    setZip(v);
    if (v.length >= 2) {
      const r = await fetch('/api/zips/suggest?q=' + encodeURIComponent(v));
      if (r.ok) {const rows=await r.json();setZipSuggest(Array.isArray(rows)?rows:[]);}
    } else setZipSuggest([]);
  };

  const useMyLocation = () => {
    if (!navigator.geolocation) { toast.error('Geolocation not supported'); return; }
    navigator.geolocation.getCurrentPosition(
      pos => { setCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude }); setShowSearchSection(true); toast.success('Centered on your location'); },
      () => toast.error('Could not get your location'));
  };

  const pickService = s => { setServiceId(s.id); setShowSearchSection(true); setTimeout(() => document.getElementById('results')?.scrollIntoView({ behavior: 'smooth' }), 50); };

  const center = useMemo(() => results?.center || null, [results]);
  const pros = useMemo(() => Array.isArray(results?.pros)?results.pros:[], [results]);

  return (
    <div className="min-h-screen">
      <Header />

      {/* HERO */}
      <section className="relative overflow-hidden min-h-[560px] flex items-center">
        <LandingHeroBackground />
        <div className="absolute inset-0 bg-gradient-to-b from-transparent via-transparent to-[#040833]/60" />
        <div className="relative container mx-auto px-4 py-20 md:py-28 text-white">
          <div className="max-w-3xl">
            <Badge className="bg-white/15 text-white border-white/25 mb-5 backdrop-blur-sm text-xs uppercase tracking-widest font-semibold" data-testid="hero-badge">Nationwide &middot; Trusted local pros</Badge>
            <h1 className="text-5xl md:text-7xl font-black leading-[1.05] mb-4 tracking-tight font-outfit">
              Hire trusted<br />
              <span className="text-[#5cb4e8]">local pros.</span>
            </h1>
            <p className="text-lg md:text-xl text-white/80 mb-10 max-w-xl leading-relaxed">From quick fixes to full remodels — verified, top-rated home service pros ready to help in your neighborhood.</p>

            {/* Search card */}
            <div className="space-y-2" data-testid="hero-search-card">
              {catalogError&&<div role="status" className="bg-background text-foreground rounded-lg p-3 text-sm">Live service catalog unavailable. Showing available fallback categories. <button type="button" className="underline font-semibold" onClick={()=>setCatalogRetry(n=>n+1)}>Retry</button></div>}
              {/* AI describe row — slides in above when active */}
              {aiMode && (
                <div className="hero-input-group items-center gap-2 animate-in fade-in slide-in-from-top-2 duration-200">
                  <Wand2 className="h-4 w-4 shrink-0 ml-2 text-primary" />
                  <input
                    ref={aiInputRef}
                    value={aiDesc}
                    onChange={e => setAiDesc(e.target.value)}
                    
                    placeholder="Describe your problem… e.g. my AC stopped working, basement flooded, need kitchen tiles replaced"
                    className="flex-1 bg-transparent border-0 outline-none text-foreground text-sm placeholder:text-muted-foreground px-2 py-2 min-w-0"
                    data-testid="ai-describe-input"
                  />
                  <Button
                    onClick={classifyJob}
                    disabled={aiLoading || !aiDesc.trim()}
                    className="btn-primary rounded-xl px-4 h-9 text-sm font-semibold shrink-0"
                    data-testid="ai-classify-btn"
                  >
                    {aiLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <><CornerDownLeft className="h-3.5 w-3.5 mr-1.5" />Send to Groq</>}
                  </Button>
                  <Button variant="ghost" size="icon" onClick={() => { setAiMode(false); setAiDesc(''); }} className="shrink-0 h-9 w-9 text-muted-foreground hover:text-foreground">
                    <X className="h-4 w-4" />
                  </Button>
                </div>
              )}

              {/* Main search row */}
              <div className="hero-input-group">
                <div className="relative md:w-[220px] shrink-0">
                  <Select value={serviceId} onValueChange={v => { setServiceId(v); setAiMatch(null); }}>
                    <SelectTrigger className="text-foreground bg-transparent border-0 focus:ring-0 font-medium w-full" data-testid="hero-service-select">
                      <SelectValue placeholder="What do you need?" />
                    </SelectTrigger>
                    <SelectContent>{services.map(s => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent>
                  </Select>
                  {/* AI match flash badge */}
                  {aiMatch && serviceId === aiMatch.id && (
                    <span className="absolute -top-2 -right-2 bg-primary text-primary-foreground text-[9px] font-bold px-1.5 py-0.5 rounded-full flex items-center gap-0.5 animate-in fade-in zoom-in duration-300">
                      <Wand2 className="h-2.5 w-2.5" /> AI
                    </span>
                  )}
                </div>
                <div className="w-px bg-border hidden md:block self-stretch my-1" />
                <div className="relative flex-1">
                  <MapPin className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <Input value={zip} onChange={e => onZipChange(e.target.value)} placeholder="Enter ZIP code (e.g. 30309)" className="pl-9 text-foreground bg-transparent border-0 focus-visible:ring-0" maxLength={5} data-testid="hero-zip-input" />
                  {zipSuggest.length > 0 && (
                    <Card className="absolute z-50 mt-1 w-full max-h-60 overflow-auto shadow-xl border">
                      {zipSuggest.map(z => (
                        <button key={z.zip} onClick={() => { setZip(z.zip); setZipSuggest([]); }} className="w-full text-left px-3 py-2 hover:bg-muted text-sm flex justify-between transition-colors">
                          <span className="font-medium">{z.zip}</span><span className="text-muted-foreground">{z.city}</span>
                        </button>
                      ))}
                    </Card>
                  )}
                </div>
                <div className="w-px bg-border hidden md:block self-stretch my-1" />
                <Button variant="ghost" onClick={useMyLocation} className="text-foreground gap-1 hover:bg-muted/50 shrink-0" data-testid="hero-location-btn"><Locate className="h-4 w-4" /><span className="hidden sm:inline">My location</span></Button>
                <Button onClick={onSearch} className="btn-primary rounded-xl px-6 font-semibold shrink-0" data-testid="hero-find-pros-btn"><Search className="h-4 w-4 mr-2" />Find Pros</Button>
              </div>

              {/* Quick CTA for job posting */}
              {!aiMode && (
                <div className="flex justify-start pl-1 gap-4">
                  <button
                    onClick={() => setAiMode(true)}
                    className="flex items-center gap-1.5 text-white/70 hover:text-white text-xs font-medium transition-colors group"
                    data-testid="ai-describe-toggle"
                  >
                    <span className="flex items-center justify-center h-5 w-5 rounded-full bg-white/20 group-hover:bg-white/30 transition-colors">
                      <Wand2 className="h-3 w-3" />
                    </span>
                    Describe your job in plain English &rarr;
                  </button>
                  <button
                    onClick={() => router.push('/jobs/new')}
                    className="flex items-center gap-1.5 text-white/60 hover:text-white text-xs font-medium transition-colors"
                    data-testid="post-job-link"
                  >
                    Post a full job request &rarr;
                  </button>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-5 mt-7 text-sm text-white/80">
              {[{icon: Shield, label:'Verified pros'},{icon: Star, label:'Real reviews'},{icon: Clock, label:'Fast quotes'},{icon: Heart, label:'Free to use'}].map(({icon: Icon, label}) => (
                <span key={label} className="flex items-center gap-1.5 font-medium"><Icon className="h-4 w-4" />{label}</span>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* TRUST STATS STRIP */}
      <section className="border-b bg-slate-50" data-testid="trust-stats">
        <div className="container mx-auto px-4 py-7">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-6">
            {TRUST_STATS.map((s) => (
              <div key={s.label} className="flex items-center gap-3 group">
                <div className="h-11 w-11 rounded-xl flex items-center justify-center shrink-0 transition-transform group-hover:scale-110 bg-primary/10">
                  <s.icon className="h-5 w-5 text-primary" />
                </div>
                <div>
                  <div className="font-black text-xl leading-tight font-outfit text-slate-900">{s.value}</div>
                  <div className="text-xs text-slate-500 font-medium">{s.label}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* INDUSTRIES */}
      <section className="container mx-auto px-4 py-14" data-testid="service-industries">
        <div className="flex items-end justify-between mb-8">
          <div>
            <div className="section-label">Services</div>
            <h2 className="text-3xl md:text-4xl font-black tracking-tight font-outfit">Popular services</h2>
            <p className="text-sm text-muted-foreground mt-1.5">Click any service to find pros near you</p>
          </div>
          <button onClick={() => router.push('/jobs/new')} className="text-sm font-semibold text-primary hover:underline hidden md:block transition-colors">Post a job request &rarr;</button>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
          {services.map((s, idx) => {
            const Icon = resolveServiceIcon(s.icon);
            const palettes = [
              'bg-blue-50 text-blue-600 border-blue-100',
              'bg-amber-50 text-amber-600 border-amber-100',
              'bg-emerald-50 text-emerald-600 border-emerald-100',
              'bg-violet-50 text-violet-600 border-violet-100',
              'bg-rose-50 text-rose-600 border-rose-100',
              'bg-sky-50 text-sky-600 border-sky-100',
              'bg-teal-50 text-teal-600 border-teal-100',
              'bg-orange-50 text-orange-600 border-orange-100',
              'bg-pink-50 text-pink-600 border-pink-100',
              'bg-indigo-50 text-indigo-600 border-indigo-100',
              'bg-cyan-50 text-cyan-600 border-cyan-100',
              'bg-lime-50 text-lime-600 border-lime-100',
            ];
            const pal = palettes[idx % palettes.length];
            const [bgCol] = pal.split(' ');
            return (
              <button key={s.id} onClick={() => pickService(s)} data-testid={`service-card-${s.slug || s.id}`}
                className="group relative bg-white border border-slate-200 hover:border-primary/40 rounded-xl p-5 text-left transition-all duration-200 hover:-translate-y-1 hover:shadow-lg focus-visible:ring-2 focus-visible:ring-primary">
                <div className={`h-11 w-11 rounded-xl flex items-center justify-center mb-3 transition-transform group-hover:scale-110 ${pal}`}>
                  <Icon className="h-5 w-5" />
                </div>
                <div className="font-semibold text-sm leading-tight text-slate-900">{s.name}</div>
                <div className="text-xs text-slate-500 mt-1 leading-snug">{s.desc}</div>
              </button>
            );
          })}
        </div>
        <div className="mt-5 text-center md:hidden">
          <button onClick={() => router.push('/jobs/new')} className="text-sm font-semibold text-primary hover:underline">Post a job request &rarr;</button>
        </div>
      </section>

      {/* RESULTS */}
      {showSearchSection && (
        <section id="results" className="container mx-auto px-4 py-10" data-testid="search-results">
          <div className="flex flex-wrap items-center gap-3 justify-between mb-5">
            <div>
              <h3 className="text-2xl font-black tracking-tight font-outfit">
                {loading ? 'Searching…' : `${pros.length} pros found`}
                {zip && <span className="text-muted-foreground font-normal text-lg ml-2">near {zip}</span>}
              </h3>
              <p className="text-sm text-muted-foreground mt-0.5">Sorted by Home Pro Score™ &mdash; Click a card to view profile.</p>
            </div>
            <div className="flex gap-2 items-center">
              <Select value={String(radius)} onValueChange={v => setRadius(parseInt(v))}>
                <SelectTrigger className="w-[120px]" data-testid="radius-select"><SelectValue /></SelectTrigger>
                <SelectContent>{[5, 10, 15, 20, 30].map(r => <SelectItem key={r} value={String(r)}>{r} mi</SelectItem>)}</SelectContent>
              </Select>
            <Button data-testid="request-quote-btn"
              onClick={() => router.push('/jobs/new')}
              className="btn-primary">
              Request a quote
            </Button>
            </div>
          </div>
          <div className="grid lg:grid-cols-5 gap-5">
            <div className="lg:col-span-2 space-y-3 max-h-[640px] overflow-auto pr-1 scrollbar-thin">
              {pros.length === 0 && !loading && (
                <Card className="p-8 text-center card-soft">
                  <Users className="h-10 w-10 mx-auto mb-3 text-muted-foreground opacity-40" />
                  <p className="font-semibold">No pros found in this area</p>
                  <p className="text-sm text-muted-foreground mt-1">Try a larger radius or different ZIP code.</p>
                  <Button className="mt-4 btn-primary" onClick={() => setModalOpen(true)}>Request a custom quote</Button>
                </Card>
              )}
              {loading && [1,2,3].map(i => (
                <Card key={i} className="p-4 animate-pulse card-soft">
                  <div className="flex gap-3">
                    <div className="h-14 w-14 rounded-xl bg-muted" />
                    <div className="flex-1 space-y-2">
                      <div className="h-4 bg-muted rounded w-3/4" />
                      <div className="h-3 bg-muted rounded w-1/2" />
                      <div className="h-3 bg-muted rounded w-full" />
                    </div>
                  </div>
                </Card>
              ))}
              {!loading && pros.map((p, idx) => <ProCard key={p.id} pro={p} onRequest={() => setModalOpen(true)} user={user} router={router} idx={idx} spotlight={spotlight} />)}
            </div>
            <div className="lg:col-span-3">
              <MapView center={center} pros={pros} radius={radius} height={640} />
            </div>
          </div>
        </section>
      )}

      {/* FEATURED PROS */}
      {!showSearchSection && featuredPros.length > 0 && (
        <section className="py-16 bg-[hsl(var(--secondary)/0.1)]" data-testid="featured-pros">
          <div className="container mx-auto px-4">
            <div className="flex items-end justify-between mb-8">
              <div>
                <div className="section-label">Top Rated</div>
                <h2 className="text-3xl md:text-4xl font-black tracking-tight font-outfit">Top-rated local pros</h2>
                <p className="text-sm text-muted-foreground mt-1.5">Highest Home Pro Score™ in your area</p>
              </div>
              <Button variant="outline" onClick={() => setShowSearchSection(true)} className="hidden md:flex gap-2 font-semibold">
                View all pros <ArrowRight className="h-4 w-4" />
              </Button>
            </div>
            <div className="grid md:grid-cols-3 gap-5">
              {featuredPros.map((p, idx) => <ProCard key={p.id} pro={p} onRequest={() => setModalOpen(true)} user={user} router={router} featured idx={idx} spotlight={spotlight} />)}
            </div>
          </div>
        </section>
      )}

      {/* HOW IT WORKS */}
      <section id="how" className="py-20 bg-background" data-testid="how-it-works">
        <div className="container mx-auto px-4">
          <div className="text-center mb-12">
            <div className="section-label mx-auto w-fit">How It Works</div>
            <h2 className="text-3xl md:text-4xl font-black tracking-tight mt-1 font-outfit">How Punchlistings works</h2>
            <p className="text-muted-foreground mt-2 max-w-md mx-auto">Hire the best pro for your job in 3 easy steps</p>
          </div>
          <div className="grid md:grid-cols-3 gap-6 relative">
            {[
              { n: '01', t: 'Tell us about your project', d: 'Pick a service, share your ZIP, and a few details about the job. Takes under a minute.', icon: Search },
              { n: '02', t: 'Get matched with top pros', d: 'Our Home Pro Score™ ranks verified, available, top-rated locals by fit and reliability.', icon: TrendingUp },
              { n: '03', t: 'Hire with confidence', d: 'Compare quotes, message pros, and schedule the job — all in one place. No surprises.', icon: CheckCircle }
            ].map((s) => (
              <Card key={s.n} className="p-7 card-soft relative overflow-hidden">
                <div className="absolute top-3 right-4 text-7xl font-black opacity-[0.04] select-none font-outfit">{s.n}</div>
                <div className="h-12 w-12 rounded-2xl flex items-center justify-center mb-5 bg-secondary">
                  <s.icon className="h-6 w-6 text-primary" />
                </div>
                <div className="font-bold text-lg mb-2 font-outfit">{s.t}</div>
                <div className="text-sm text-muted-foreground leading-relaxed">{s.d}</div>
              </Card>
            ))}
          </div>
        </div>
      </section>

      {/* TESTIMONIALS */}
      <section className="py-16 bg-[hsl(var(--secondary)/0.12)]" data-testid="testimonials">
        <div className="container mx-auto px-4">
          <div className="text-center mb-10">
            <div className="section-label mx-auto w-fit">Reviews</div>
            <h2 className="text-3xl md:text-4xl font-black tracking-tight mt-1 font-outfit">What homeowners say</h2>
            <div className="flex justify-center items-center gap-1 mt-3">
              {[1,2,3,4,5].map(i => <Star key={i} className="h-5 w-5 fill-yellow-400 text-yellow-400" />)}
              <span className="ml-2 text-sm text-muted-foreground font-medium">4.9 average from 3,200+ reviews</span>
            </div>
          </div>
          <div className="grid md:grid-cols-3 gap-5">
            {TESTIMONIALS.map((t) => (
              <Card key={t.name} className="p-6 card-soft" data-testid={`testimonial-${t.name}`}>
                <Quote className="h-6 w-6 mb-3 text-[hsl(var(--primary)/0.25)]" />
                <p className="text-sm leading-relaxed mb-5 text-muted-foreground">{t.text}</p>
                <div className="flex items-center gap-3 border-t pt-4">
                  <img src={t.avatar} alt="" className="h-10 w-10 rounded-full object-cover ring-2 ring-primary/20" />
                  <div>
                    <div className="font-semibold text-sm">{t.name}</div>
                    <div className="text-xs text-muted-foreground">{t.service} &middot; {t.city}</div>
                  </div>
                  <div className="ml-auto flex gap-0.5">
                    {[1,2,3,4,5].map(s => <Star key={s} className="h-3 w-3 fill-yellow-400 text-yellow-400 text-primary" />)}
                  </div>
                </div>
              </Card>
            ))}
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="py-20 brand-grad text-white" data-testid="cta-section">
        <div className="container mx-auto px-4 text-center">
          <div className="section-label text-white/60 w-fit mx-auto mb-2">Get Started</div>
          <h2 className="text-4xl md:text-5xl font-black mb-4 tracking-tight font-outfit">Ready to get started?</h2>
          <p className="text-white/80 mb-8 max-w-lg mx-auto text-lg">Free quotes from verified local pros, in minutes. No commitment, no hidden fees.</p>
          <div className="flex justify-center gap-3 flex-wrap">
          <Button onClick={() => router.push('/jobs/new')} className="bg-white text-primary font-bold px-6 h-11 rounded-xl shadow-lg hover:bg-white/90 transition-all" data-testid="cta-request-btn">Request a quote <ArrowRight className="ml-2 h-4 w-4" /></Button>
            <Button variant="outline" onClick={() => router.push('/pro')} className="text-white border-white/40 bg-transparent hover:bg-white/10 h-11 rounded-xl font-semibold" data-testid="cta-join-pro-btn">Join as a pro</Button>
            <Button variant="outline" onClick={() => router.push('/forum')} className="text-white border-white/40 bg-transparent hover:bg-white/10 h-11 rounded-xl font-semibold">Community forum</Button>
          </div>
        </div>
      </section>

      {/* FOOTER */}
      <footer className="border-t bg-muted/20 py-12">
        <div className="container mx-auto px-4">
          <div className="grid md:grid-cols-4 gap-8 mb-8">
            <div>
              <div className="flex items-center gap-2 font-bold text-lg mb-3">
                <div className="h-8 w-8 rounded-lg flex items-center justify-center brand-grad">
                  <Wrench className="h-4 w-4 text-white" />
                </div>
                <span className="text-primary">Punchlistings</span>
              </div>
              <p className="text-sm text-muted-foreground">America's trusted service marketplace. Hire local. Hire trusted.</p>
            </div>
            <div>
              <div className="font-semibold mb-3 text-sm">Services</div>
              <div className="space-y-2 text-sm text-muted-foreground">
                {['Plumbing', 'Electrical', 'HVAC', 'Roofing', 'Cleaning'].map(s => (
                  <div key={s} className="hover:text-foreground cursor-pointer transition-colors" onClick={() => { pickService(STATIC_SERVICES.find(x => x.name === s) || STATIC_SERVICES[0]); }}>{s}</div>
                ))}
              </div>
            </div>
            <div>
              <div className="font-semibold mb-3 text-sm">For Pros</div>
              <div className="space-y-2 text-sm text-muted-foreground">
                {[{ label: 'Join as a Pro', href: '/pro' }, { label: 'Pro Dashboard', href: '/pro/login' }, { label: 'Buy Credits', href: '/pro/wallet' }, { label: 'Community Forum', href: '/forum' }].map(l => (
                  <div key={l.label} className="hover:text-foreground cursor-pointer transition-colors" onClick={() => router.push(l.href)}>{l.label}</div>
                ))}
              </div>
            </div>
            <div>
              <div className="font-semibold mb-3 text-sm">Company</div>
              <div className="space-y-2 text-sm text-muted-foreground">
                {[{ label: 'How It Works', href: '/#how' }, { label: 'Forum', href: '/forum' }, { label: 'Sign Up', href: '/signup' }, { label: 'Sign In', href: '/login' }].map(l => (
                  <div key={l.label} className="hover:text-foreground cursor-pointer transition-colors" onClick={() => router.push(l.href)}>{l.label}</div>
                ))}
              </div>
            </div>
          </div>
          <div className="border-t pt-6 flex flex-col md:flex-row items-center justify-between gap-2 text-xs text-muted-foreground">
            <span>© {new Date().getFullYear()} Punchlistings &middot; Nationwide</span>
            <span>Hire local. Hire trusted. &middot; All rights reserved.</span>
          </div>
        </div>
      </footer>

      <ServiceRequestModal open={modalOpen} onOpenChange={setModalOpen} services={services} defaultService={serviceId} defaultZip={zip} aiPrefill={aiPrefill} currentUser={user} />
    </div>
  );
}

function ProCard({ pro, onRequest, user, router, featured, idx = 0, spotlight = [] }) {
  const score = pro.homeProScore || 0;
  const scoreClass = score >= 80 ? 'score-badge-green' : score >= 60 ? 'score-badge-blue' : 'score-badge-amber';
  const scoreColor = score >= 80 ? '#16a34a' : score >= 60 ? 'hsl(var(--primary))' : '#d97706';
  const spotlightEntry = spotlight.find(s => s.proId === pro.id);
  return (
    <Card
      className={`card-soft p-4 cursor-pointer stagger-item`}
      style={{ animationDelay: `${idx * 60}ms` }}
      onClick={() => router.push('/pro/' + pro.id)}
      data-testid={`pro-card-${pro.id}`}
    >
      {spotlightEntry && (
        <div className="flex items-center gap-1 text-[10px] font-semibold text-orange-600 dark:text-orange-400 mb-2">
          <Sparkles className="h-3 w-3" />Pro Spotlight &middot; {spotlightEntry.serviceName}
        </div>
      )}
      <div className="flex gap-3">
        <div className="relative shrink-0">
          <img src={pro.avatarUrl} alt="" className="h-14 w-14 rounded-xl object-cover ring-2 ring-border" />
          {score >= 80 && (
            <div className="absolute -top-1.5 -right-1.5 h-5 w-5 rounded-full flex items-center justify-center shadow-sm" style={{ background: '#16a34a' }}>
              <CheckCircle className="h-3 w-3 text-white" />
            </div>
          )}
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="font-bold truncate font-outfit">{pro.businessName}</div>
              <div className="text-xs text-muted-foreground truncate">{pro.ownerName} &middot; {pro.zip}</div>
            </div>
            <div className="text-right shrink-0">
              <div className="flex items-center gap-1 text-sm font-semibold"><Star className="h-3.5 w-3.5 fill-yellow-400 text-yellow-400" />{pro.rating?.toFixed?.(1) || '—'}</div>
              <div className="text-[10px] text-muted-foreground">{pro.reviewsCount} reviews</div>
            </div>
          </div>
          <div className="flex flex-wrap gap-1 mt-2">
            {pro.industry && (
              <Badge
                variant="outline"
                className="text-[10px] border-primary/40 text-primary bg-primary/5"
                data-testid={`pro-card-industry-${pro.id}`}
              >
                {pro.industry.name}
              </Badge>
            )}
            {(pro.badges || []).slice(0, 1).map(b => <Badge key={b} variant="secondary" className="text-[10px]">{b}</Badge>)}
            {pro.distanceMiles !== undefined && <Badge variant="outline" className="text-[10px]">{pro.distanceMiles} mi</Badge>}
            <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${scoreClass}`}>
              <span style={{ color: scoreColor }}>{score}</span>
              <span className="opacity-70">score</span>
            </span>
          </div>
          {Array.isArray(pro.skills) && pro.skills.length > 0 && (
            <div className="flex flex-wrap gap-1 mt-1.5" data-testid={`pro-card-skills-${pro.id}`}>
              {pro.skills.slice(0, 3).map(s => (
                <Badge key={s.id} variant="secondary" className="text-[10px] font-normal">
                  {s.name}
                </Badge>
              ))}
              {pro.skills.length > 3 && (
                <span className="text-[10px] text-muted-foreground self-center">
                  +{pro.skills.length - 3} more
                </span>
              )}
            </div>
          )}
          <p className="text-xs text-muted-foreground mt-2 line-clamp-2 leading-relaxed">{pro.bio}</p>
          <div className="flex gap-2 mt-3">
            <Button size="sm" onClick={e => { e.stopPropagation(); onRequest(); }} className="btn-primary text-xs h-8" data-testid={`pro-card-quote-btn-${pro.id}`}>Get quote</Button>
            <Button size="sm" variant="outline" className="text-xs h-8" onClick={e => { e.stopPropagation(); router.push('/pro/' + pro.id); }}>Profile</Button>
          </div>
        </div>
      </div>
    </Card>
  );
}
