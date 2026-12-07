'use client';

import { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import Header from '@/components/Header';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Checkbox } from '@/components/ui/checkbox';
import { Progress } from '@/components/ui/progress';
import { toast } from 'sonner';
import PhotoUpload from '@/components/PhotoUpload';
import {
  Wand2, ArrowRight, ArrowLeft, Loader2, CheckCircle2, Star,
  MapPin, Zap, Flame, Clock, DollarSign, Send, Sparkles,
  Phone, Mail, User, X
} from 'lucide-react';

const BUDGETS  = ['$0-$200', '$200-$500', '$500-$1,500', '$1,500-$5,000', '$5,000+'];
const TIMINGS  = ['ASAP', 'This week', 'This month', 'Flexible'];

const TIMING_ICON = { ASAP: Flame, 'This week': Zap, 'This month': Clock, Flexible: Clock };
const BUDGET_ICON = DollarSign;

const SERVICE_LABELS = {
  plumbing: 'Plumbing', electrical: 'Electrical', hvac: 'HVAC', roofing: 'Roofing',
  lawn: 'Lawn & Landscaping', painting: 'Painting', cleaning: 'House Cleaning',
  handyman: 'Handyman', kitchen: 'Kitchen Remodel', bathroom: 'Bathroom Remodel',
  pest: 'Pest Control', flooring: 'Flooring',
};

const STEPS = ['describe', 'classify', 'contact', 'done'];
const STEP_LABELS = ['Describe', 'Review', 'Contact', 'Done'];

export default function PostJobPage() {
  const router = useRouter();
  const textareaRef = useRef(null);

  const [step, setStep]         = useState('describe');
  const [description, setDesc]  = useState('');
  const [aiResult, setAiResult] = useState(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [services, setServices] = useState([]);
  const [selectedSvcId, setSelectedSvcId] = useState('');
  const [skillIds, setSkillIds] = useState([]);
  const [skills, setSkills] = useState([]);
  const [loadedSkillTrade, setLoadedSkillTrade] = useState('');
  const skillsReady = !!selectedSvcId && loadedSkillTrade === selectedSvcId;
  const [aiConsent, setAiConsent] = useState(false);
  const [budget, setBudget]     = useState('');
  const [timing, setTiming]     = useState('Flexible');
  const [details, setDetails]   = useState('');
  const [form, setForm]         = useState({ name: '', email: '', phone: '', zip: '', address: '', consent: false });
  const [submitting, setSubmitting] = useState(false);
  const [matched, setMatched]   = useState([]);
  const [progress, setProgress] = useState(0);
  const [photos, setPhotos]     = useState([]);

  useEffect(() => {
    fetch('/api/services').then(r => r.json()).then(d => setServices(Array.isArray(d) ? d : []));
    try {
      const u = JSON.parse(localStorage.getItem('pl_user') || 'null');
      if (u?.role === 'client') {
        setForm(f => ({ ...f, name: u.name || '', email: u.email || '' }));
      }
    } catch {}
    textareaRef.current?.focus();
  }, []);

  useEffect(() => {
    const idx = STEPS.indexOf(step);
    setProgress(Math.round(((idx + 1) / STEPS.length) * 100));
  }, [step]);

  useEffect(() => {
    const controller = new AbortController();
    setSkills([]); setLoadedSkillTrade('');
    if (!selectedSvcId) return () => controller.abort();
    fetch('/api/skills?serviceId='+encodeURIComponent(selectedSvcId), {signal:controller.signal})
      .then(r => {if(!r.ok) throw Error('Skills unavailable'); return r.json();})
      .then(rows => {if(controller.signal.aborted || !Array.isArray(rows)) return; setSkills(rows); setLoadedSkillTrade(selectedSvcId); setSkillIds(prev=>prev.filter(id=>rows.some(s=>s.id===id)));})
      .catch(()=>{});
    return () => controller.abort();
  },[selectedSvcId]);

  const manual = () => {
    setAiResult({details:description,followUp:null,_manual:true});
    setSelectedSvcId(''); setSkillIds([]); setDetails(description); setStep('classify');
  };
  const classify = async () => {
    if (!description.trim() || aiLoading || !aiConsent) return;
    setAiLoading(true);
    try {
      const res=await fetch('/api/classify-job',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({description,consent:true})});
      const data=await res.json();
      if(!res.ok || !data.ok) throw Error(data.error || 'Classification unavailable');
      const list=services.length?services:await fetch('/api/services').then(r=>r.json());
      const svc=Array.isArray(list)&&list.find(s=>s.id===data.tradeId);
      if(!svc) throw Error('Select a trade manually');
      setServices(list); setAiResult({...data,details:description}); setSelectedSvcId(svc.id); setSkillIds(data.requiredSkillIds||[]);
      setTiming(data.timing||'Flexible'); setDetails(description); setStep('classify');
    } catch(e){toast.error(e.message||'AI unavailable');manual();}
    finally{setAiLoading(false);}
  };

  const submitLead = async () => {
    if (!form.name || !form.email || !form.phone || !form.zip || !selectedSvcId || !skillsReady) {
      toast.error('Please fill in all required fields'); return;
    }
    if (!form.consent) { toast.error('Please agree to be contacted'); return; }
    setSubmitting(true);
    try {
      const svc = services.find(s => s.id === selectedSvcId);
      const [leadRes, prosRes] = await Promise.all([
        fetch('/api/leads', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...form,
            serviceId: selectedSvcId,
            tradeId: selectedSvcId,
            requiredSkillIds: skillIds,
            serviceSlug: svc?.slug,
            details,
            budget,
            timing,
            photos,
          }),
        }),
        fetch(`/api/pros?zip=${encodeURIComponent(form.zip)}&service=${encodeURIComponent(svc?.slug || '')}&radius=25`)
          .then(r => r.json()).catch(() => ({ pros: [] })),
      ]);
      const leadData = await leadRes.json();
      if (!leadRes.ok) throw new Error(leadData.error || 'Submission failed');
      const top = (prosRes.pros || []).sort((a, b) => (b.homeProScore || 0) - (a.homeProScore || 0)).slice(0, 3);
      setMatched(top);
      setStep('done');
    } catch (e) {
      toast.error(e.message);
    } finally {
      setSubmitting(false);
    }
  };

  const upd = (k, v) => setForm(f => ({ ...f, [k]: v }));

  return (
    <div className="min-h-screen bg-slate-50">
      <Header />

      {/* Progress bar */}
      <div className="sticky top-0 z-40 bg-white/95 backdrop-blur border-b shadow-sm">
        <div className="container mx-auto px-4 py-3 flex items-center gap-4 max-w-3xl">
          <span className="text-xs font-semibold text-muted-foreground uppercase tracking-widest w-24 shrink-0">
            Step {STEPS.indexOf(step) + 1} of {STEPS.length}
          </span>
          <Progress value={progress} className="flex-1 h-1.5" data-testid="wizard-progress" />
          <div className="flex gap-1 shrink-0">
            {STEPS.map((s, i) => (
              <span key={s} className={`text-[10px] font-semibold px-2 py-0.5 rounded-full transition-colors ${s === step ? 'bg-primary text-primary-foreground' : STEPS.indexOf(step) > i ? 'bg-primary/20 text-primary' : 'text-muted-foreground'}`}>
                {STEP_LABELS[i]}
              </span>
            ))}
          </div>
        </div>
      </div>

      <div className="container mx-auto px-4 py-10 max-w-3xl">

        {/* STEP 1: DESCRIBE */}
        {step === 'describe' && (
          <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-400">
            <div className="text-center space-y-2">
              <div className="inline-flex items-center justify-center h-14 w-14 rounded-2xl bg-primary/10 mb-2">
                <Wand2 className="h-7 w-7 text-primary" />
              </div>
              <h1 className="text-3xl font-black tracking-tight font-outfit">What's going on?</h1>
              <p className="text-muted-foreground">Describe your issue in plain English — our AI will classify it and find the right pros.</p>
            </div>

            <Card className="p-6 bg-white border border-slate-200 shadow-sm rounded-xl space-y-4">
              <div>
                <Label className="text-sm font-semibold mb-2 block">Describe your problem or job *</Label>
                <Textarea
                  ref={textareaRef}
                  data-testid="job-description-input"
                  placeholder="e.g. My bathroom sink has been draining slowly for a week and now it's completely clogged. I tried drain cleaner but it didn't help. Need someone to take a look ASAP."
                  rows={5}
                  value={description}
                  onChange={e => setDesc(e.target.value)}
                  onKeyDown={e => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') classify(); }}
                  className="resize-none text-base"
                />
                <p className="text-xs text-muted-foreground mt-1.5">Press Ctrl+Enter to classify &middot; The more detail, the better the match</p>
              </div>

              <label className="flex items-center gap-2 text-sm"><Checkbox checked={aiConsent} onCheckedChange={v=>setAiConsent(v===true)} data-testid="groq-consent"/> Send a job description to Groq for suggestions. Do not include names, addresses, contact details, passwords or other private information.</label>
              <div className="flex items-center gap-2 pt-1">
                <Button
                  data-testid="classify-btn"
                  onClick={classify}
                  disabled={aiLoading || !description.trim() || !aiConsent}
                  className="btn-primary flex-1 h-11 text-base font-semibold"
                >
                  {aiLoading
                    ? <><Loader2 className="h-4 w-4 mr-2 animate-spin" />Classifying with AI…</>
                    : <><Wand2 className="h-4 w-4 mr-2" />Classify with AI <ArrowRight className="h-4 w-4 ml-1" /></>
                  }
                </Button>
                <Button variant="outline" onClick={manual} disabled={aiLoading || !description.trim()} data-testid="manual-classify-btn">Enter manually</Button>
              </div>
            </Card>

            <div className="flex flex-wrap gap-2 justify-center">
              {['My kitchen sink is leaking under the cabinet', 'AC stopped working, house is too hot', 'Need lawn mowed and edged weekly'].map(eg => (
                <button key={eg} onClick={() => setDesc(eg)} data-testid="example-prompt"
                  className="text-xs px-3 py-1.5 rounded-full border border-dashed border-primary/40 text-primary/70 hover:border-primary hover:text-primary transition-colors">
                  {eg}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* STEP 2: AI CLASSIFY RESULT */}
        {step === 'classify' && aiResult && (
          <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-400">
            <div className="text-center space-y-1">
              <div className={`inline-flex items-center justify-center h-14 w-14 rounded-2xl mb-2 ${aiResult._manual ? 'bg-muted' : 'bg-green-50 dark:bg-green-900/20'}`}>
                {aiResult._manual
                  ? <Wand2 className="h-7 w-7 text-muted-foreground" />
                  : <CheckCircle2 className="h-7 w-7 text-green-600" />}
              </div>
              <h1 className="text-3xl font-black tracking-tight font-outfit">
                {aiResult._manual ? 'Job Details' : 'AI Review'}
              </h1>
              <p className="text-muted-foreground">
                {aiResult._manual
                  ? 'Fill in the details below and continue to find pros.'
                  : 'Review and adjust the classification before submitting'}
              </p>
            </div>

            {/* AI summary card — only shown when AI actually ran */}
            {!aiResult._manual && (
            <Card className="p-5 bg-primary/5 border border-primary/20 rounded-xl space-y-3" data-testid="ai-result-card">
              <div className="flex items-center gap-2 mb-1">
                <Wand2 className="h-4 w-4 text-primary" />
                <span className="text-xs font-bold uppercase tracking-widest text-primary">AI Classification</span>
              </div>
              <p className="text-sm leading-relaxed text-foreground">{aiResult.details}</p>

              {aiResult.followUp && (
                <div className="rounded-xl border border-primary/20 bg-background/60 p-3 space-y-2">
                  <p className="text-xs font-semibold text-primary">Quick question: {aiResult.followUp.question}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {(aiResult.followUp.options || []).map(opt => (
                      <button key={opt} onClick={() => setDetails(d => d + '\n\nAdditional: ' + opt)}
                        className="text-xs px-2.5 py-1 rounded-full border border-primary/30 text-primary hover:bg-primary/10 transition-colors" data-testid="followup-option">
                        {opt}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </Card>
            )}

            {/* Editable fields */}
            <Card className="p-5 card-soft space-y-4">
              <div>
                <Label className="font-semibold mb-1.5 block">Trade</Label>
                <Select value={selectedSvcId} onValueChange={v=>{setSelectedSvcId(v);setSkillIds([]);}}>
                  <SelectTrigger data-testid="classify-service-select">
                    <SelectValue placeholder="Select a service" />
                  </SelectTrigger>
                  <SelectContent>
                    {services.map(s => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>

              {selectedSvcId && <div><Label className="font-semibold mb-1.5 block">Required skills (review and confirm)</Label>{!skillsReady ? <p className="text-sm text-muted-foreground">Skills unavailable or loading.</p> : skills.map(s=><label key={s.id} className="flex items-center gap-2 text-sm py-1"><Checkbox data-testid={'job-skill-'+s.id} checked={skillIds.includes(s.id)} onCheckedChange={v=>setSkillIds(prev=>v===true?[...new Set([...prev,s.id])]:prev.filter(id=>id!==s.id))}/>{s.name}</label>)}</div>}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label className="font-semibold mb-1.5 block">Your budget (optional)</Label>
                  <Select value={budget} onValueChange={setBudget}>
                    <SelectTrigger data-testid="classify-budget-select"><SelectValue /></SelectTrigger>
                    <SelectContent>{BUDGETS.map(b => <SelectItem key={b} value={b}>{b}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <div>
                  <Label className="font-semibold mb-1.5 block">When needed</Label>
                  <Select value={timing} onValueChange={setTiming}>
                    <SelectTrigger data-testid="classify-timing-select"><SelectValue /></SelectTrigger>
                    <SelectContent>{TIMINGS.map(t => <SelectItem key={t} value={t}>{t}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
              </div>

              <div>
                <Label className="font-semibold mb-1.5 block">Job details</Label>
                <Textarea value={details} onChange={e => setDetails(e.target.value)} rows={3} data-testid="classify-details-input" />
              </div>
            </Card>

            <div className="flex gap-3">
              <Button variant="outline" onClick={() => setStep('describe')} className="flex-1" data-testid="back-to-describe-btn">
                <ArrowLeft className="h-4 w-4 mr-1.5" />Back
              </Button>
              <Button onClick={() => setStep('contact')} disabled={!selectedSvcId || !skillsReady} className="btn-primary flex-1 h-11 font-semibold" data-testid="next-to-contact-btn">
                Continue <ArrowRight className="h-4 w-4 ml-1.5" />
              </Button>
            </div>
          </div>
        )}

        {/* STEP 3: CONTACT INFO */}
        {step === 'contact' && (
          <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-400">
            <div className="text-center space-y-1">
              <div className="inline-flex items-center justify-center h-14 w-14 rounded-2xl bg-primary/10 mb-2">
                <User className="h-7 w-7 text-primary" />
              </div>
              <h1 className="text-3xl font-black tracking-tight font-outfit">Your contact info</h1>
              <p className="text-muted-foreground">Pros will reach out through these details — free, no spam.</p>
            </div>

            <Card className="p-6 bg-white border border-slate-200 shadow-sm rounded-xl space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="col-span-2 sm:col-span-1">
                  <Label>Full name *</Label>
                  <Input data-testid="contact-name" value={form.name} onChange={e => upd('name', e.target.value)} placeholder="Jane Doe" />
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <Label>Phone *</Label>
                  <Input data-testid="contact-phone" value={form.phone} onChange={e => upd('phone', e.target.value)} placeholder="404-555-0100" type="tel" />
                </div>
                <div className="col-span-2">
                  <Label>Email *</Label>
                  <Input data-testid="contact-email" type="email" value={form.email} onChange={e => upd('email', e.target.value)} placeholder="jane@example.com" />
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <Label>ZIP code *</Label>
                  <Input data-testid="contact-zip" value={form.zip} onChange={e => upd('zip', e.target.value)} placeholder="30309" maxLength={5} />
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <Label>Address (optional)</Label>
                  <Input data-testid="contact-address" value={form.address} onChange={e => upd('address', e.target.value)} placeholder="123 Main St" />
                </div>
              </div>

              {/* Photo upload */}
              <div className="pt-1">
                <Label className="font-semibold mb-2 block">Photos of the problem <span className="text-xs font-normal text-muted-foreground">(optional)</span></Label>
                <PhotoUpload value={photos} onChange={setPhotos} />
              </div>

              <label className="flex items-start gap-2.5 text-sm text-muted-foreground cursor-pointer">
                <Checkbox data-testid="contact-consent" checked={form.consent} onCheckedChange={v => upd('consent', !!v)} className="mt-0.5" />                <span>I agree to be contacted by matched pros via phone, SMS, or email about my project.</span>
              </label>
            </Card>

            {/* Summary chip */}
            <div className="flex flex-wrap gap-2 text-xs">
              {services.find(s => s.id === selectedSvcId) && (
                <Badge variant="secondary" className="gap-1"><Sparkles className="h-3 w-3" />{services.find(s => s.id === selectedSvcId)?.name}</Badge>
              )}
              {budget && <Badge variant="outline" className="gap-1"><DollarSign className="h-3 w-3" />{budget}</Badge>}
              {timing && <Badge variant="outline" className="gap-1">{timing}</Badge>}
            </div>

            <div className="flex gap-3">
              <Button variant="outline" onClick={() => setStep('classify')} className="flex-1" data-testid="back-to-classify-btn">
                <ArrowLeft className="h-4 w-4 mr-1.5" />Back
              </Button>
              <Button onClick={submitLead} disabled={submitting} className="btn-primary flex-1 h-11 font-semibold" data-testid="submit-job-btn">
                {submitting
                  ? <><Loader2 className="h-4 w-4 mr-2 animate-spin" />Submitting…</>
                  : <><Send className="h-4 w-4 mr-2" />Submit request</>
                }
              </Button>
            </div>
          </div>
        )}

        {/* STEP 4: DONE */}
        {step === 'done' && (
          <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-400">
            <div className="text-center space-y-2">
              <div className="inline-flex items-center justify-center h-14 w-14 rounded-full bg-green-100 dark:bg-green-900/30 mb-2">
                <CheckCircle2 className="h-8 w-8 text-green-600" />
              </div>
              <h1 className="text-3xl font-black tracking-tight font-outfit">Request sent!</h1>
              <p className="text-muted-foreground">Matched pros have been notified by in-app notification and email. Expect replies within 2 hours.</p>
            </div>

            {matched.length > 0 && (
              <div className="space-y-3" data-testid="matched-pros-list">
                <div className="text-sm font-semibold text-muted-foreground uppercase tracking-widest text-center">Top matches near {form.zip}</div>
                {matched.map((pro, i) => (
                  <Card key={pro.id} className="p-4 card-soft flex items-center gap-3" data-testid={`matched-pro-${pro.id}`}
                    style={{ animationDelay: `${i * 80}ms` }}>
                    <img src={pro.avatarUrl} alt="" className="h-12 w-12 rounded-xl object-cover ring-2 ring-border shrink-0" />
                    <div className="flex-1 min-w-0">
                      <div className="font-bold truncate font-outfit">{pro.businessName}</div>
                      <div className="flex items-center gap-2 text-xs text-muted-foreground mt-0.5">
                        <Star className="h-3 w-3 fill-yellow-400 text-yellow-400" />
                        <span>{pro.rating?.toFixed(1)}</span>
                        <span>({pro.reviewsCount} reviews)</span>
                        {pro.distanceMiles !== undefined && <><MapPin className="h-3 w-3" />{pro.distanceMiles} mi</>}
                      </div>
                    </div>
                    <Button size="sm" variant="outline" onClick={() => router.push('/pro/' + pro.id)} className="text-xs shrink-0" data-testid={`view-pro-${pro.id}`}>
                      View
                    </Button>
                  </Card>
                ))}
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-3">
              <Button onClick={() => router.push('/')} variant="outline" className="flex-1" data-testid="back-home-btn">Back to home</Button>
              <Button onClick={() => { setStep('describe'); setDesc(''); setAiResult(null); setMatched([]); setForm({ name: '', email: '', phone: '', zip: '', address: '', consent: false }); }}
                className="btn-primary flex-1" data-testid="post-another-btn">
                Post another job
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
