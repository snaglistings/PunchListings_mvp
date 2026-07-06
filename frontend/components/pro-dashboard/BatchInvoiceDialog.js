'use client';

import { useState, useEffect } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { FileStack } from 'lucide-react';
import { toast } from 'sonner';

export default function BatchInvoiceDialog({ open, onClose, profile, templates = [], onCreated }) {
  const [templateId, setTemplateId] = useState('');
  const [batchTag, setBatchTag] = useState('');
  const [clientsText, setClientsText] = useState('');

  useEffect(() => {
    if (open) {
      setTemplateId(templates[0]?.id || '');
      setBatchTag(`Batch ${new Date().toLocaleDateString()}`);
      setClientsText('Acme Realty\nBlue Sky Apartments\nGreenleaf HOA');
    }
  // Re-init when the dialog opens or when the available templates change
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, templates?.length]);

  const save = async () => {
    if (!templateId) { toast.error('Pick a template'); return; }
    const lines = clientsText.split('\n').map((l) => l.trim()).filter(Boolean);
    if (lines.length === 0) { toast.error('Add at least one client'); return; }
    const clients = lines.map((line) => {
      const m = line.match(/^(.*?)[\s,<]+([\w.-]+@[\w.-]+\.[a-z]{2,})>?$/i);
      if (m) return { name: m[1].trim(), email: m[2].trim() };
      return { name: line };
    });
    const res = await fetch('/api/invoices/batch', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ proId: profile.id, templateId, clients, batchTag })
    });
    const data = await res.json();
    if (!res.ok) { toast.error(data.error || 'Batch failed'); return; }
    toast.success(`Created ${data.count} invoice${data.count === 1 ? '' : 's'}`);
    onCreated && onCreated();
    onClose();
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Batch invoice from template</DialogTitle>
          <DialogDescription>Generate identical invoices for multiple clients in one click.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div>
            <Label>Template</Label>
            <Select value={templateId} onValueChange={setTemplateId}>
              <SelectTrigger data-testid="batch-template"><SelectValue placeholder="Pick template..." /></SelectTrigger>
              <SelectContent>{templates.map((t) => <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>)}</SelectContent>
            </Select>
            {templates.length === 0 && <p className="text-xs text-muted-foreground mt-1">No templates yet — create one in the Templates tab first.</p>}
          </div>
          <div>
            <Label>Batch label (optional)</Label>
            <Input value={batchTag} onChange={(e) => setBatchTag(e.target.value)} />
          </div>
          <div>
            <Label>Clients (one per line — name or "name, email")</Label>
            <Textarea data-testid="batch-clients" rows={6} value={clientsText} onChange={(e) => setClientsText(e.target.value)} />
            <p className="text-xs text-muted-foreground mt-1">{clientsText.split('\n').filter((l) => l.trim()).length} client{clientsText.split('\n').filter((l) => l.trim()).length === 1 ? '' : 's'} ready</p>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button className="btn-primary" onClick={save} data-testid="batch-save"><FileStack className="h-4 w-4 mr-1" />Create batch</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
