'use client';

import { useState, useEffect, useRef } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Badge } from '@/components/ui/badge';
import { toast } from 'sonner';
import {
  Send, Wand2, X, Check, MessageSquare, SkipForward,
  Star, ArrowRight, Loader2, Trophy, MapPin, ExternalLink
} from 'lucide-react';
import { useOfflineDraft } from '@/lib/offline-drafts';

const BUDGETS  = ['Still planning', '$0-$200', '$200-$500', '$500-$1,500', '$1,500-$5,000', '$5,000+'];
const TIMINGS  = ['ASAP', 'This week', 'This month', 'Flexible'];

const EMPTY_FORM = (svc = '', zip = '') => ({
  name: '', email: '', phone: '', zip, address: '',
  serviceId: svc, details: '', budget: '$200-$500', timing: 'Flexible', consent: false,
});

const AiBadge = () => (
  <Badge className="text-[10px] h-4 px-1.5 font-semibold shrink-0 bg-secondary text-primary">
    <Wand2 className="h-2.5 w-2.5 mr-0.5 inline" />AI
  </Badge>
);

/* ── Follow-up question card ───────────────────────────────────────────── */
function FollowUpCard({ followUp, onAnswer, onSkip }) {
  const [selected, setSelected] = useState(null);
  const [collapsing, setCollapsing] = useState(false);

  const choose = (opt) => {
    if (selected) return;
    setSelected(opt);
    setTimeout(() => { setCollapsing(true); setTimeout(() => onAnswer(opt), 350); }, 700);
  };
  const skip = () => { setCollapsing(true); setTimeout(onSkip, 300); };

  return (
    <div data-testid="follow-up-card"
      className={`col-span-2 rounded-xl border overflow-hidden transition-all duration-300 ${collapsing ? 'opacity-0 max-h-0 py-0' : 'opacity-100 max-h-60'}`}
      style={{ borderColor: 'hsl(var(--primary)/0.25)', background: 'hsl(var(--secondary)/0.25)' }}>
      <div className="px-4 pt-3 pb-3">
        <div className="flex items-center gap-2 mb-2.5">
          <span className="flex items-center justify-center h-6 w-6 rounded-full shrink-0 bg-secondary">
            <MessageSquare className="h-3 w-3 text-primary" />
          </span>
          <span className="text-[11px] font-bold uppercase tracking-widest text-primary">Quick question</span>
          <button onClick={skip} className="ml-auto flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground transition-colors" data-testid="follow-up-skip">
            <SkipForward className="h-3 w-3" />Skip
          </button>
        </div>
        <p className="text-sm font-semibold text-foreground mb-3 leading-snug" data-testid="follow-up-question">{followUp.question}</p>
        <div className="flex flex-wrap gap-2">
          {followUp.options.map((opt) => {
            const isChosen = selected === opt;
            return (
              <button key={opt} onClick={() => choose(opt)} data-testid="follow-up-option" disabled={!!selected}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border transition-all duration-200
                  ${isChosen ? 'border-transparent text-white scale-[1.04] shadow-md' : selected ? 'opacity-40 cursor-not-allowed border-border text-muted-foreground' : 'border-border text-foreground hover:border-primary hover:text-primary hover:bg-primary/5 cursor-pointer'}`}
                style={isChosen ? { background: 'hsl(var(--primary))' } : {}}>
                {isChosen && <Check className="h-3 w-3 shrink-0" />}{opt}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/* ── Score badge ───────────────────────────────────────────────────────── */
function ScorePill({ score }) {
  const [bg, color] = score >= 80 ? ['#dcfce7', '#16a34a'] : score >= 60 ? ['hsl(var(--secondary))', 'hsl(var(--primary))'] : ['#fef3c7', '#d97706'];
  return (
    <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-bold" style={{ background: bg, color }}>
      <Trophy className="h-3 w-3" />{score}
    </span>
  );
}

/* ── Matched pro card ──────────────────────────────────────────────────── */
function MatchedProCard({ pro, idx, onViewProfile, selected, onToggleSelected }) {
  return (
    <div
      data-testid={`matched-pro-card-${pro.id}`}
      className={`flex items-center gap-3 p-2.5 rounded-xl border bg-card card-soft stagger-item transition-all ${selected ? 'ring-2 ring-primary/60 bg-primary/5' : ''}`}
      style={{ animationDelay: `${idx * 80}ms` }}
    >
      {onToggleSelected && (
        <label className="shrink-0 flex items-center cursor-pointer" data-testid={`match-select-${pro.id}`}>
          <Checkbox
            checked={selected}
            onCheckedChange={() => onToggleSelected(pro.id)}
            aria-label={`Select ${pro.businessName}`}
          />
        </label>
      )}
      <img src={pro.avatarUrl} alt="" className="h-10 w-10 rounded-lg object-cover shrink-0 ring-2 ring-border" />
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="font-bold text-sm truncate font-outfit">{pro.businessName}</span>
          <ScorePill score={pro.homeProScore || 0} />
        </div>
        <div className="flex items-center gap-2 mt-0.5 flex-wrap">
          <span className="flex items-center gap-0.5 text-xs text-muted-foreground">
            <Star className="h-3 w-3 fill-yellow-400 text-yellow-400" />
            <span className="font-medium">{pro.rating?.toFixed(1)}</span>
            <span className="opacity-60">({pro.reviewsCount})</span>
          </span>
          {pro.distanceMiles !== undefined && (
            <span className="flex items-center gap-0.5 text-xs text-muted-foreground">
              <MapPin className="h-3 w-3" />{pro.distanceMiles} mi
            </span>
          )}
          {(pro.badges || []).slice(0, 1).map(b => (
            <Badge key={b} variant="secondary" className="text-[10px] h-4">{b}</Badge>
          ))}
        </div>
      </div>
      <Button size="sm" variant="outline" onClick={() => onViewProfile(pro.id)}
        className="shrink-0 text-xs h-7 gap-1 font-semibold hover:border-primary hover:text-primary transition-colors"
        data-testid={`view-profile-btn-${pro.id}`}>
        Profile <ExternalLink className="h-3 w-3" />
      </Button>
    </div>
  );
}

/* ── Matching animation screen ─────────────────────────────────────────── */
function MatchingScreen() {
  const [dot, setDot] = useState(0);
  useEffect(() => { const t = setInterval(() => setDot(d => (d + 1) % 4), 400); return () => clearInterval(t); }, []);
  return (
    <div className="py-8 flex flex-col items-center gap-4" data-testid="matching-screen">
      <div className="relative">
        <div className="h-16 w-16 rounded-2xl flex items-center justify-center bg-secondary">
          <Wand2 className="h-8 w-8 animate-pulse text-primary" />
        </div>
        <div className="absolute -bottom-1 -right-1 h-5 w-5 rounded-full bg-primary flex items-center justify-center">
          <Loader2 className="h-3 w-3 text-white animate-spin" />
        </div>
      </div>
      <div className="text-center">
        <p className="font-bold text-base font-outfit">Finding your best matches{'.'.repeat(dot)}</p>
        <p className="text-sm text-muted-foreground mt-1">Matching pros by score, distance &amp; availability</p>
      </div>
      <div className="flex gap-1.5">
        {[0,1,2].map(i => (
          <div key={i} className="h-1.5 w-1.5 rounded-full transition-all duration-300"
            style={{ background: dot === i ? 'hsl(var(--primary))' : 'hsl(var(--muted-foreground)/0.3)' }} />
        ))}
      </div>
    </div>
  );
}

/* ── Match results screen ──────────────────────────────────────────────── */
function MatchResultsScreen({ matched, zip, onContinue, onViewProfile, onNotifySelected }) {
  // Default-select all (existing behaviour preserved if the parent doesn't
  // wire onNotifySelected — checkboxes stay informational).
  const [selected, setSelected] = useState(() => new Set(matched.map((p) => p.id)));
  const toggle = (id) => setSelected((s) => {
    const next = new Set(s);
    next.has(id) ? next.delete(id) : next.add(id);
    return next;
  });
  const allSelected = selected.size === matched.length && matched.length > 0;

  return (
    <div className="space-y-2.5 py-1" data-testid="match-results-screen">
      <div className="text-center pb-0.5">
        <div className="inline-flex items-center gap-1.5 bg-green-50 text-green-700 dark:bg-green-900/30 dark:text-green-400 text-xs font-bold px-3 py-1 rounded-full mb-2">
          <Check className="h-3 w-3" />Request sent successfully
        </div>
        <h3 className="font-black text-lg leading-tight font-outfit">
          Your top {matched.length} match{matched.length !== 1 ? 'es' : ''} near {zip}
        </h3>
        <p className="text-xs text-muted-foreground mt-0.5">
          Uncheck any pro you don't want to be contacted by.
        </p>
      </div>

      <div className="flex items-center justify-between text-xs px-1">
        <button
          type="button"
          onClick={() => setSelected(allSelected ? new Set() : new Set(matched.map((p) => p.id)))}
          className="text-primary font-semibold hover:underline"
          data-testid="match-select-all-toggle"
        >
          {allSelected ? 'Deselect all' : 'Select all'}
        </button>
        <span className="text-muted-foreground" data-testid="match-selected-count">
          {selected.size} of {matched.length} selected
        </span>
      </div>

      <div className="space-y-2">
        {matched.map((pro, idx) => (
          <MatchedProCard
            key={pro.id}
            pro={pro}
            idx={idx}
            onViewProfile={onViewProfile}
            selected={selected.has(pro.id)}
            onToggleSelected={toggle}
          />
        ))}
      </div>

      <div className="pt-2 flex flex-col items-center gap-1.5">
        <Button
          onClick={() => onNotifySelected ? onNotifySelected(Array.from(selected)) : onContinue()}
          disabled={selected.size === 0}
          className="btn-primary w-full"
          data-testid="matches-notify-btn"
        >
          {onNotifySelected ? `Notify ${selected.size} pro${selected.size === 1 ? '' : 's'}` : 'Got it'}
          <ArrowRight className="h-4 w-4 ml-1.5" />
        </Button>
        <p className="text-[11px] text-muted-foreground">You'll also receive updates via email</p>
      </div>
    </div>
  );
}

/* ── Done screen ───────────────────────────────────────────────────────── */
function DoneScreen({ onClose }) {
  return (
    <div className="py-6 text-center space-y-2" data-testid="done-screen">
      <div className="h-14 w-14 rounded-full flex items-center justify-center mx-auto mb-1 bg-secondary">
        <svg className="h-7 w-7" style={{ color: '#16a34a' }} fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
        </svg>
      </div>
      <p className="font-semibold text-lg">All done!</p>
      <p className="text-muted-foreground text-sm">Check your email for pro responses. Most reply within 2 hours.</p>
    </div>
  );
}

/* ── Main modal ─────────────────────────────────────────────────────────── */
export default function ServiceRequestModal({ open, onOpenChange, services = [], defaultService, defaultZip, aiPrefill, currentUser, currentProfile }) {
  const [form, setForm]       = useState(EMPTY_FORM(defaultService, defaultZip));
  const [loading, setLoading] = useState(false);
  const [step, setStep]       = useState('form');   // 'form' | 'matching' | 'matches' | 'done'
  const [aiFilled, setAiFilled] = useState([]);
  const [followUp, setFollowUp] = useState(null);
  const [matched, setMatched] = useState([]);
  const detailsRef = useRef(null);

  // Offline draft autosave/restore — persists across reloads & network drops.
  // Cleared on successful submit (or when "Skip" is chosen on follow-up).
  const draft = useOfflineDraft(
    'service-request',
    form,
    setForm,
    {
      // Only restore when modal is open AND form is freshly empty (not when the
      // parent passes aiPrefill — those values should win).
      restoreOnMount: open && !aiPrefill,
      isEmpty: (v) => !v.name && !v.email && !v.phone && !v.details,
    },
  );

  // Sync when modal opens / AI prefill changes
  useEffect(() => {
    if (!open) return;
    const base = EMPTY_FORM(defaultService, defaultZip);
    const filled = [];
    // If a client is logged in, prefill identity so the lead is linked to
    // their account AND they don't need to retype name/email/phone.
    if (currentUser?.role === 'client') {
      if (currentUser.name)  { base.name  = currentUser.name;  filled.push('name'); }
      if (currentUser.email) { base.email = currentUser.email; filled.push('email'); }
      const phone = currentProfile?.phone || currentUser.phone;
      if (phone) { base.phone = phone; filled.push('phone'); }
      const zip = currentProfile?.zip || currentUser.zip;
      if (zip && !defaultZip) { base.zip = zip; filled.push('zip'); }
    }
    if (aiPrefill) {
      if (aiPrefill.serviceId) { base.serviceId = aiPrefill.serviceId; filled.push('serviceId'); }
      if (aiPrefill.budget)    { base.budget    = aiPrefill.budget;    filled.push('budget'); }
      if (aiPrefill.timing)    { base.timing    = aiPrefill.timing;    filled.push('timing'); }
      if (aiPrefill.details)   { base.details   = aiPrefill.details;   filled.push('details'); }
    }
    setForm(base);
    setAiFilled(filled);
    setFollowUp(aiPrefill?.followUp || null);
    setStep('form');
    setMatched([]);
  }, [open, defaultService, defaultZip, aiPrefill, currentUser, currentProfile]);

  const update = (k, v) => {
    setForm(f => ({ ...f, [k]: v }));
    setAiFilled(prev => prev.filter(f => f !== k));
  };

  const handleFollowUpAnswer = (answer) => {
    setFollowUp(null);
    setForm(f => {
      const sep = f.details.trim() ? '\n\nAdditional info: ' : '';
      return { ...f, details: f.details + sep + answer };
    });
    setAiFilled(prev => [...new Set([...prev, 'details'])]);
    setTimeout(() => detailsRef.current?.focus(), 50);
  };

  const submit = async () => {
    if (!form.name || !form.email || !form.phone || !form.zip || !form.serviceId) {
      toast.error('Please complete the required fields'); return;
    }
    if (!form.consent) { toast.error('Please agree to be contacted'); return; }
    setLoading(true);
    // Show matching animation immediately — don't wait for API
    setStep('matching');
    try {
      const svc = services.find(s => s.id === form.serviceId);
      // Submit lead + fetch top pros in parallel
      const [leadRes, prosRes] = await Promise.all([
        fetch('/api/leads', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...form,
            serviceSlug: svc?.slug,
            // Link lead to the logged-in client so it surfaces in their Requests tab
            clientId: currentUser?.role === 'client' ? currentUser.id : undefined,
          }),
        }),
        fetch(`/api/pros?zip=${encodeURIComponent(form.zip)}&service=${encodeURIComponent(svc?.slug || '')}&radius=25`)
          .then(r => r.json()).catch(() => ({ pros: [] })),
      ]);
      const leadData = await leadRes.json();
      if (!leadRes.ok) throw new Error(leadData.error || 'failed');

      // Sort by homeProScore desc, take top 3
      const top = (prosRes.pros || [])
        .sort((a, b) => (b.homeProScore || 0) - (a.homeProScore || 0))
        .slice(0, 3);

      setMatched(top);
      // Ensure animation shows for at least 1s before results
      setTimeout(() => setStep(top.length ? 'matches' : 'done'), 900);
      // Successful submit — wipe the draft so we don't restore stale data later
      draft.clear();
    } catch (e) {
      toast.error(e.message);
      setStep('form');
    } finally {
      setLoading(false);
    }
  };

  const close = () => { setStep('form'); onOpenChange(false); };
  const isAI = (f) => aiFilled.includes(f);
  const fieldCls = (f) => `transition-all duration-300 ${isAI(f) ? 'ring-2 ring-primary/40 rounded-md bg-primary/5' : ''}`;

  const viewProfile = (proId) => window.open(`/pro/${proId}`, '_blank');

  // Dialog title per step
  const titles = { form: 'Get free quotes', matching: 'Submitting…', matches: 'Matched!', done: "You're all set!" };
  const descs  = { form: 'Tell us about your project. It takes 60 seconds.', matching: '', matches: '', done: 'Verified local pros will respond within hours.' };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle data-testid="modal-title">{titles[step]}</DialogTitle>
          {descs[step] && <DialogDescription>{descs[step]}</DialogDescription>}
        </DialogHeader>

        {/* ── STEP: matching ── */}
        {step === 'matching' && <MatchingScreen />}

        {/* ── STEP: matches ── */}
        {step === 'matches' && (
          <MatchResultsScreen
            matched={matched}
            zip={form.zip}
            onContinue={() => setStep('done')}
            onViewProfile={viewProfile}
          />
        )}

        {/* ── STEP: done ── */}
        {step === 'done' && <DoneScreen onClose={close} />}

        {/* ── STEP: form ── */}
        {step === 'form' && (
          <>
            {/* AI pre-fill banner — only shown when an aiPrefill payload was used */}
            {aiPrefill && aiFilled.some((f) => ['serviceId', 'budget', 'timing', 'details'].includes(f)) && (
              <div className="flex items-center gap-2 px-3 py-2 rounded-lg border text-sm animate-in fade-in slide-in-from-top-1 duration-300"
                style={{ background: 'hsl(var(--secondary)/0.3)', borderColor: 'hsl(var(--primary)/0.2)' }}
                data-testid="ai-prefill-banner">
                <span className="flex items-center justify-center h-6 w-6 rounded-full shrink-0 bg-secondary">
                  <Wand2 className="h-3.5 w-3.5 text-primary" />
                </span>
                <div className="flex-1 min-w-0">
                  <span className="font-semibold text-primary">AI pre-filled</span>
                  <span className="text-muted-foreground ml-1.5">
                    {aiFilled
                      .filter((f) => ['serviceId', 'budget', 'timing', 'details'].includes(f))
                      .map(f => ({ serviceId: 'service', budget: 'budget', timing: 'timing', details: 'details' }[f]))
                      .join(', ')} — review and edit as needed
                  </span>
                </div>
                <button onClick={() => setAiFilled([])} className="text-muted-foreground hover:text-foreground shrink-0 transition-colors">
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3 py-1">
              <div className="col-span-1">
                <Label>Full name *</Label>
                <Input data-testid="modal-name" value={form.name} onChange={e => update('name', e.target.value)} placeholder="Jane Doe" />
              </div>
              <div className="col-span-1">
                <Label>Phone *</Label>
                <Input data-testid="modal-phone" value={form.phone} onChange={e => update('phone', e.target.value)} placeholder="404-555-0100" />
              </div>
              <div className="col-span-2">
                <Label>Email *</Label>
                <Input data-testid="modal-email" type="email" value={form.email} onChange={e => update('email', e.target.value)} placeholder="jane@example.com" />
              </div>
              <div className="col-span-1">
                <Label>ZIP *</Label>
                <Input data-testid="modal-zip" value={form.zip} onChange={e => update('zip', e.target.value)} placeholder="30309" maxLength={5} />
              </div>
              <div className="col-span-1">
                <Label>Address</Label>
                <Input data-testid="modal-address" value={form.address} onChange={e => update('address', e.target.value)} placeholder="123 Peachtree St" />
              </div>

              <div className={`col-span-2 ${fieldCls('serviceId')}`}>
                <Label className="flex items-center gap-1.5">Service *{isAI('serviceId') && <AiBadge />}</Label>
                <Select value={form.serviceId} onValueChange={v => update('serviceId', v)}>
                  <SelectTrigger data-testid="modal-service-select"><SelectValue placeholder="Choose a service" /></SelectTrigger>
                  <SelectContent>{services.map(s => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent>
                </Select>
              </div>

              <div className={`col-span-1 ${fieldCls('budget')}`}>
                <Label className="flex items-center gap-1.5">Budget{isAI('budget') && <AiBadge />}</Label>
                <Select value={form.budget} onValueChange={v => update('budget', v)}>
                  <SelectTrigger data-testid="modal-budget-select"><SelectValue /></SelectTrigger>
                  <SelectContent>{BUDGETS.map(b => <SelectItem key={b} value={b}>{b}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div className={`col-span-1 ${fieldCls('timing')}`}>
                <Label className="flex items-center gap-1.5">When needed{isAI('timing') && <AiBadge />}</Label>
                <Select value={form.timing} onValueChange={v => update('timing', v)}>
                  <SelectTrigger data-testid="modal-timing-select"><SelectValue /></SelectTrigger>
                  <SelectContent>{TIMINGS.map(t => <SelectItem key={t} value={t}>{t}</SelectItem>)}</SelectContent>
                </Select>
              </div>

              {followUp && (
                <FollowUpCard followUp={followUp} onAnswer={handleFollowUpAnswer} onSkip={() => setFollowUp(null)} />
              )}

              <div className={`col-span-2 ${fieldCls('details')}`}>
                <Label className="flex items-center gap-1.5">Project details{isAI('details') && <AiBadge />}</Label>
                <Textarea ref={detailsRef} data-testid="modal-details" rows={3} value={form.details}
                  onChange={e => update('details', e.target.value)} placeholder="Briefly describe what you need…" />
              </div>

              <label className="col-span-2 flex items-start gap-2 text-xs text-muted-foreground">
                <Checkbox data-testid="modal-consent" checked={form.consent} onCheckedChange={v => update('consent', !!v)} />
                <span>I agree to be contacted by matched pros via phone, SMS, or email about my project.</span>
              </label>
            </div>

            <DialogFooter>
              <Button data-testid="modal-submit-btn" onClick={submit} disabled={loading} className="btn-primary">
                {loading ? <><Loader2 className="h-4 w-4 mr-2 animate-spin" />Finding matches…</> : <><Send className="h-4 w-4 mr-2" />Send request</>}
              </Button>
            </DialogFooter>
          </>
        )}

        {/* Footer for non-form steps */}
        {step === 'done' && (
          <DialogFooter>
            <Button data-testid="modal-done-btn" onClick={close} className="btn-primary">Done</Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}
