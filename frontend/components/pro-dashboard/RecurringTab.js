import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Repeat, Plus, Send, Pause, Play, Edit2, Trash2 } from 'lucide-react';
import { toast } from 'sonner';

export default function RecurringTab({ recurring, onAdd, onEdit, onRefresh }) {
  const generateNow = async (s) => {
    const res = await fetch('/api/recurring-invoices/' + s.id + '/generate', { method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({nextDueDate:s.nextDueDate}) });
    if (res.ok) { toast.success('Invoice generated'); onRefresh(); }
    else { toast.error('Generation not confirmed; schedule refreshed'); onRefresh(); }
  };

  const togglePause = async (s) => {
    const res = await fetch('/api/recurring-invoices/' + s.id, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ active: !s.active }),
    });
    if (res.ok) { toast(s.active ? 'Paused' : 'Resumed'); onRefresh(); }
  };

  const remove = async (id) => {
    if (!confirm('Delete this recurring schedule?')) return;
    const res=await fetch('/api/recurring-invoices/' + id, { method: 'DELETE' });
    onRefresh();
    if(res.ok)toast('Schedule deleted');else toast.error('Schedule could not be deleted');
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between mb-1">
        <div>
          <h3 className="font-semibold flex items-center gap-2"><Repeat className="h-4 w-4" /> Recurring invoices</h3>
          <p className="text-xs text-muted-foreground">Set it once — invoices auto-generate on the cadence you choose.</p>
        </div>
        <Button onClick={onAdd} className="btn-primary" data-testid="recurring-add-btn">
          <Plus className="h-4 w-4 mr-1" /> New recurring
        </Button>
      </div>
      {recurring.length === 0 ? (
        <Card className="p-12 text-center">
          <Repeat className="h-10 w-10 mx-auto mb-3 text-muted-foreground opacity-40" />
          <p className="font-medium">No recurring schedules yet</p>
          <p className="text-sm text-muted-foreground mt-1">Great for retainers, monthly maintenance, lawn service, or cleaning routes.</p>
        </Card>
      ) : recurring.map((s) => (
        <Card key={s.id} className="p-4 card-soft" data-testid={`recurring-item-${s.id}`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="font-semibold flex items-center gap-2">
                {s.clientName}
                <Badge variant="outline" className="capitalize text-[10px]">{s.frequency}</Badge>
                {!s.active && <Badge variant="secondary" className="text-[10px]">paused</Badge>}
              </div>
              <div className="text-xs text-muted-foreground">
                Next: {new Date(s.nextDueDate).toLocaleDateString()}
                {s.lastGeneratedAt && ` · Last generated ${new Date(s.lastGeneratedAt).toLocaleDateString()}`}
              </div>
              <div className="text-xs text-muted-foreground">{(s.lineItems || []).length} line items · {s.notes ? s.notes.slice(0, 60) : 'No notes'}</div>
            </div>
            <div className="flex items-center gap-2">
              <Button size="sm" variant="outline" disabled={!s.active} onClick={() => generateNow(s)} data-testid={`recurring-generate-${s.id}`}>
                <Send className="h-4 w-4 mr-1" />Generate now
              </Button>
              <Button size="sm" variant="outline" onClick={() => togglePause(s)}>
                {s.active ? <><Pause className="h-4 w-4 mr-1" />Pause</> : <><Play className="h-4 w-4 mr-1" />Resume</>}
              </Button>
              <Button size="sm" variant="outline" onClick={() => onEdit(s)}>
                <Edit2 className="h-4 w-4" />
              </Button>
              <Button size="sm" variant="ghost" onClick={() => remove(s.id)}>
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </Card>
      ))}
    </div>
  );
}
