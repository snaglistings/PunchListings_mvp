'use client';

/**
 * SendDocDialog — three-way delivery (Email · SMS · Link) for invoices & estimates.
 * Backend: POST /api/invoices/[id]/send  or  /api/quotes/[id]/send.
 */
import { useState, useEffect } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Mail, Phone, Link as LinkIcon, Copy, Send, Loader2, Check } from 'lucide-react';
import { toast } from 'sonner';

export default function SendDocDialog({ open, onClose, doc, kind, profile, onSent }) {
  const [channel, setChannel] = useState('dashboard');
  const [emailTo, setEmailTo] = useState('');
  const [smsTo, setSmsTo] = useState('');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [shareUrl, setShareUrl] = useState('');
  const [sending, setSending] = useState(false);
  const [copied, setCopied] = useState(false);

  const isInvoice = kind === 'invoice';
  const Label_  = isInvoice ? 'Invoice' : 'Estimate';
  const idShort = doc?.id ? String(doc.id).slice(0, 8).toUpperCase() : '';

  // Initialise form whenever the dialog opens or the doc/kind/business name changes.
  // Setters from useState are stable and intentionally excluded; ESLint can't
  // know that the strings we reference (Label_, idShort) are pure derivations
  // of `kind` + `doc?.id`, so we list those underlying inputs explicitly.
  useEffect(() => {
    if (!open || !doc) return;
    setChannel('dashboard');
    setEmailTo(doc.clientEmail || '');
    setSmsTo(doc.clientPhone || '');
    setSubject(`${Label_} #${idShort} from ${profile?.businessName || 'Punchlistings'}`);
    setMessage('');
    setCopied(false);
    if (typeof window !== 'undefined') {
      setShareUrl(`${window.location.origin}/share/${isInvoice ? 'invoice' : 'estimate'}/${doc.id}`);
    } else {
      setShareUrl('');
    }
  }, [open, doc?.id, doc?.clientEmail, doc?.clientPhone, kind, profile?.businessName, Label_, idShort, isInvoice, doc]);

  const send = async () => {
    if (!doc) return;
    if (channel === 'email' && !emailTo.trim()) { toast.error('Enter a recipient email'); return; }
    if (channel === 'sms'   && !smsTo.trim())   { toast.error('Enter a recipient phone number'); return; }

    setSending(true);
    try {
      const url = channel==='dashboard'?'/api/pro/documents/deliver':`/api/${isInvoice ? 'invoices' : 'quotes'}/${doc.id}/send`;
      const body = {
        channel,
        to: channel === 'email' ? emailTo.trim() : channel === 'sms' ? smsTo.trim() : '',
        subject: channel === 'email' ? subject.trim() : undefined,
        message: message.trim() || undefined,
        actorRole: 'pro',
        actorId: profile?.id,
      };
      const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(channel==='dashboard'?{kind:isInvoice?'invoices':'quotes',id:doc.id,recipientEmail:emailTo.trim()}:body) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.ok !== true) { toast.error(data.error || 'Failed to send'); return; }
      if (data?.result?.status === 'error') { toast.error('The email provider rejected the message — check the recipient address and try again.'); return; }

      if (channel === 'dashboard') {
        toast.success('Delivered to homeowner dashboard');
        if(!data.notified)toast.warning('Document delivered; notification could not be confirmed.');
      } else if (channel === 'link') {
        toast.success('Share link ready');
      } else if (data?.result?.mock) {
        toast.success(`${channel === 'email' ? 'Email' : 'SMS'} sent (mock — provider not configured)`);
      } else {
        toast.success(channel === 'email' ? 'Email accepted by provider' : 'SMS submitted to provider');
      }

      onSent?.(data);
      // Auto-close only for email/sms; keep link tab open so they can copy
      if (channel !== 'link') onClose?.();
    } catch { toast.error('Could not reach the server. Check your connection and delivery history before retrying.'); } finally { setSending(false); }
  };

  const manageShare = async (revoke=false) => {
    setSending(true);
    try {
      const r=await fetch('/api/pro/documents/share',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({kind:isInvoice?'invoices':'quotes',id:doc.id,revoke})});
      const data=await r.json();
      if(!r.ok||!data.ok)throw Error(data.error||'Link operation failed');
      setShareUrl(revoke?'':window.location.origin+'/share/'+(isInvoice?'invoice':'estimate')+'/'+encodeURIComponent(doc.id)+'#token='+encodeURIComponent(data.token));
      toast.success(revoke?'Offline link revoked':'Read-only link created (expires in seven days)');
    }catch(e){toast.error(e.message);}finally{setSending(false);}
  };
  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
      toast.success('Link copied');
    } catch { toast.error('Copy failed — long-press the link to copy manually'); }
  };

  return (
    <Dialog open={open} onOpenChange={v => !v && onClose?.()}>
      <DialogContent className="max-w-md" data-testid="send-doc-dialog">
        <DialogHeader>
          <DialogTitle>Send {Label_.toLowerCase()} {idShort && <>· <span className="font-mono text-base">#{idShort}</span></>}</DialogTitle>
          <DialogDescription>Deliver to your client’s dashboard, email, text, or a shareable link.</DialogDescription>
        </DialogHeader>

        <Tabs value={channel} onValueChange={setChannel} className="w-full">
          <TabsList className="w-full grid grid-cols-4" data-testid="send-doc-tabs">
            <TabsTrigger value="dashboard">Dashboard</TabsTrigger>
            <TabsTrigger value="email" data-testid="send-doc-tab-email"><Mail  className="h-3.5 w-3.5 mr-1" />Email</TabsTrigger>
            <TabsTrigger value="sms"   data-testid="send-doc-tab-sms"  ><Phone className="h-3.5 w-3.5 mr-1" />SMS</TabsTrigger>
            <TabsTrigger value="link"  data-testid="send-doc-tab-link" ><LinkIcon className="h-3.5 w-3.5 mr-1" />Link</TabsTrigger>
          </TabsList>

          <TabsContent value="dashboard" className="space-y-3 mt-4"><Label>Registered homeowner email (if not already linked)</Label><Input type="email" value={emailTo} onChange={e=>setEmailTo(e.target.value)} /><p className="text-xs text-muted-foreground">Deliver directly to the homeowner account, without sending external email.</p></TabsContent>
          <TabsContent value="email" className="space-y-3 mt-4">
            <div>
              <Label>To *</Label>
              <Input type="email" value={emailTo} onChange={e => setEmailTo(e.target.value)} placeholder="client@example.com" data-testid="send-doc-email-to" />
            </div>
            <div>
              <Label>Subject</Label>
              <Input value={subject} onChange={e => setSubject(e.target.value)} data-testid="send-doc-email-subject" />
            </div>
            <div>
              <Label>Message <span className="text-xs text-muted-foreground">(optional)</span></Label>
              <Textarea rows={3} value={message} onChange={e => setMessage(e.target.value)} placeholder="Add a personal note…" data-testid="send-doc-email-message" />
            </div>
          </TabsContent>

          <TabsContent value="sms" className="space-y-3 mt-4">
            <div>
              <Label>To *</Label>
              <Input type="tel" value={smsTo} onChange={e => setSmsTo(e.target.value)} placeholder="+15551234567" data-testid="send-doc-sms-to" />
            </div>
            <div>
              <Label>Message <span className="text-xs text-muted-foreground">(optional — default includes the link)</span></Label>
              <Textarea rows={3} value={message} onChange={e => setMessage(e.target.value)}
                placeholder={`${profile?.businessName || 'Punchlistings'}: ${Label_} #${idShort} is ready. ${shareUrl}`}
                data-testid="send-doc-sms-message" />
            </div>
            <p className="text-xs text-muted-foreground">SMS provider is in mock mode — message will be logged but not actually delivered until a Twilio FROM number is configured.</p>
          </TabsContent>

          <TabsContent value="link" className="space-y-3 mt-4">
            <div>
              <Label>Shareable link</Label>
              <div className="flex gap-2 mt-1">
                <Input value={shareUrl} readOnly className="font-mono text-xs" data-testid="send-doc-link-url" />
                <Button type="button" variant="outline" size="icon" onClick={copyLink} data-testid="send-doc-link-copy">
                  {copied ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
                </Button>
              </div>
              <p className="text-xs text-muted-foreground mt-2">
                Registered homeowners must sign in. For offline customers, create a seven-day read-only link below.
              </p>
              {!doc?.clientId&&!doc?.leadId&&<div className="flex gap-2 mt-2"><Button disabled={sending} onClick={()=>manageShare(false)}>Create offline link</Button><Button variant="outline" disabled={sending} onClick={()=>manageShare(true)}>Revoke link</Button></div>}
            </div>
          </TabsContent>
        </Tabs>

        <DialogFooter className="mt-4">
          <Button variant="outline" onClick={onClose}>Close</Button>
          {channel !== 'link' && (
            <Button onClick={send} disabled={sending} className="btn-primary" data-testid="send-doc-submit">
              {sending ? <Loader2 className="h-4 w-4 animate-spin mr-1.5" /> : <Send className="h-4 w-4 mr-1.5" />}
              {channel==='dashboard'?'Deliver to dashboard':channel==='email'?'Send via email':'Send via SMS'}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
