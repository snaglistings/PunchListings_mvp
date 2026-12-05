'use client';
import { useState, useEffect, useCallback } from 'react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { toast } from 'sonner';
import { Send, History, Loader2, Megaphone, Users, Clock } from 'lucide-react';

export default function BroadcastTab({ adminId }) {
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [targetRole, setTargetRole] = useState('all');
  const [link, setLink] = useState('/');
  const [sending, setSending] = useState(false);
  const [history, setHistory] = useState([]);
  const [histLoading, setHistLoading] = useState(false);

  const loadHistory = useCallback(async () => {
    setHistLoading(true);
    try {
      const res = await fetch('/api/admin/broadcast', { headers: { 'x-actor-id': adminId } });
      const data = await res.json();
      setHistory(Array.isArray(data) ? data : []);
    } finally { setHistLoading(false); }
  }, [adminId]);

  useEffect(() => { loadHistory(); }, [loadHistory]);

  const send = async () => {
    if (!subject.trim() || !message.trim()) { toast.error('Subject and message required'); return; }
    if (!confirm(`Send "${subject}" to all ${targetRole === 'all' ? 'users' : targetRole + 's'}?`)) return;
    setSending(true);
    try {
      const res = await fetch('/api/admin/broadcast', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-actor-id': adminId },
        body: JSON.stringify({ subject, message, targetRole, link }),
      });
      const data = await res.json();
      if (!res.ok) { toast.error(data.error || 'Failed'); return; }
      toast.success(`Sent to ${data.sent} recipient${data.sent === 1 ? '' : 's'}`);
      setSubject(''); setMessage(''); setLink('/');
      loadHistory();
    } finally { setSending(false); }
  };

  return (
    <div className="grid md:grid-cols-2 gap-4" data-testid="admin-broadcast-tab">
      {/* Compose */}
      <Card className="p-5 card-soft space-y-4">
        <div className="flex items-center gap-2 font-semibold"><Megaphone className="h-4 w-4 text-primary" />Compose broadcast</div>
        <div>
          <Label>Subject *</Label>
          <Input placeholder="e.g. New feature announcement" value={subject} onChange={e => setSubject(e.target.value)} data-testid="broadcast-subject-input" />
        </div>
        <div>
          <Label>Message *</Label>
          <Textarea rows={4} placeholder="Write your message here…" value={message} onChange={e => setMessage(e.target.value)} data-testid="broadcast-message-input" />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label>Audience</Label>
            <Select value={targetRole} onValueChange={setTargetRole}>
              <SelectTrigger data-testid="broadcast-target-select"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All users</SelectItem>
                <SelectItem value="pro">Pros only</SelectItem>
                <SelectItem value="client">Clients only</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label>Link (optional)</Label>
            <Input placeholder="/" value={link} onChange={e => setLink(e.target.value)} data-testid="broadcast-link-input" />
          </div>
        </div>
        <Button className="btn-primary w-full" onClick={send} disabled={sending} data-testid="broadcast-send-btn">
          {sending ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <Send className="h-4 w-4 mr-2" />}
          {sending ? 'Sending…' : 'Send broadcast'}
        </Button>
        <p className="text-xs text-muted-foreground">Users who have opted out of notifications will not receive this message.</p>
      </Card>

      {/* History */}
      <div>
        <div className="flex items-center gap-2 mb-3 font-semibold text-sm"><History className="h-4 w-4" />Sent history</div>
        <Card className="card-soft divide-y max-h-[460px] overflow-y-auto">
          {histLoading && <div className="p-6 text-center"><Loader2 className="h-4 w-4 animate-spin mx-auto" /></div>}
          {!histLoading && history.length === 0 && <div className="p-6 text-center text-sm text-muted-foreground">No broadcasts sent yet</div>}
          {history.map((h, i) => (
            <div key={i} className="px-4 py-3 space-y-1" data-testid={`broadcast-history-row-${i}`}>
              <div className="flex items-center justify-between">
                <span className="font-medium text-sm">{h.after?.subject || 'Broadcast'}</span>
                <Badge variant="outline" className="text-[10px]"><Users className="h-2.5 w-2.5 mr-1" />{h.after?.sent ?? '?'}</Badge>
              </div>
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Clock className="h-3 w-3" />{h.at ? new Date(h.at).toLocaleString() : '—'}
                <span>· {h.target?.role || 'all'}</span>
              </div>
            </div>
          ))}
        </Card>
      </div>
    </div>
  );
}
