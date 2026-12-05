import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';

export default function LeadsTab({ leads }) {
  return (
    <Card className="p-5 card-soft">
      <h3 className="font-semibold mb-3">All leads ({leads.length})</h3>
      <div className="space-y-2 max-h-[500px] overflow-auto">
        {leads.map(l => (
          <div key={l.id} className="flex flex-wrap items-center justify-between gap-2 text-sm p-3 border rounded-xl">
            <div>
              <div className="font-medium">{l.name}</div>
              <div className="text-xs text-muted-foreground">{l.service?.name || l.serviceSlug} &middot; ZIP {l.zip} &middot; {l.budget}</div>
              <div className="text-xs text-muted-foreground">{l.email} &middot; {l.phone}</div>
            </div>
            <div className="flex items-center gap-2">
              <Badge variant={l.status === 'new' ? 'default' : 'secondary'}>{l.status}</Badge>
              <span className="text-xs text-muted-foreground">{new Date(l.createdAt).toLocaleDateString()}</span>
            </div>
          </div>
        ))}
      </div>
    </Card>
  );
}
