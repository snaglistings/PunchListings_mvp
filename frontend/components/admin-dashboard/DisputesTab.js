import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Check } from 'lucide-react';

export default function DisputesTab({ disputes, onUpdate }) {
  return (
    <Card className="p-5 card-soft">
      <h3 className="font-semibold mb-3">Help requests ({disputes.length})</h3>
      {disputes.length === 0 && <p className="text-sm text-muted-foreground">No help requests filed.</p>}
      <div className="space-y-3">
        {disputes.map(d => (
          <Card key={d.id} className="p-4">
            <div className="flex items-start justify-between gap-2">
              <div className="flex-1">
                <div className="flex items-center gap-2">
                  <Badge variant={d.status === 'open' ? 'destructive' : d.status === 'resolved' ? 'default' : 'secondary'}>{d.status}</Badge>
                  <div className="font-semibold">{d.subject}</div>
                </div>
                <p className="text-sm text-muted-foreground mt-1">{d.description}</p>
                <div className="text-xs text-muted-foreground mt-1">{new Date(d.createdAt).toLocaleDateString()}</div>
                {d.resolution && <div className="text-sm mt-2 p-2 bg-muted/40 rounded"><span className="font-medium">Resolution: </span>{d.resolution}</div>}
              </div>
              <div className="flex flex-col gap-2 shrink-0">
                {d.status === 'open' && (
                  <>
                    <Button size="sm" onClick={() => onUpdate(d.id, 'in_review', '')} variant="outline">In Review</Button>
                    <Button size="sm" onClick={() => onUpdate(d.id, 'resolved', 'Resolved by admin.')} className="btn-primary"><Check className="h-3 w-3 mr-1" />Resolve</Button>
                  </>
                )}
                {d.status !== 'closed' && d.status !== 'open' && (
                  <Button size="sm" variant="outline" onClick={() => onUpdate(d.id, 'closed', d.resolution)}>Close</Button>
                )}
              </div>
            </div>
          </Card>
        ))}
      </div>
    </Card>
  );
}
