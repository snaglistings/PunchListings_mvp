import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Layers, Plus, Edit2, Trash2 } from 'lucide-react';
import { toast } from 'sonner';

export default function TemplatesTab({ templates, onAdd, onEdit, onRefresh }) {
  const remove = async (id) => {
    if (!confirm('Delete this template?')) return;
    await fetch('/api/estimate-templates/' + id, { method: 'DELETE' });
    onRefresh();
    toast('Template deleted');
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between mb-1">
        <div>
          <h3 className="font-semibold flex items-center gap-2"><Layers className="h-4 w-4" /> Estimate templates</h3>
          <p className="text-xs text-muted-foreground">Reusable line-item bundles — load into any estimate or batch invoice.</p>
        </div>
        <Button onClick={onAdd} className="btn-primary" data-testid="template-add-btn">
          <Plus className="h-4 w-4 mr-1" /> New template
        </Button>
      </div>
      {templates.length === 0 ? (
        <Card className="p-12 text-center">
          <Layers className="h-10 w-10 mx-auto mb-3 text-muted-foreground opacity-40" />
          <p className="font-medium">No templates yet</p>
          <p className="text-sm text-muted-foreground mt-1">Build templates for common services (e.g. AC tune-up, drain cleaning, lawn package) to send estimates 10× faster.</p>
        </Card>
      ) : (
        <div className="grid md:grid-cols-2 gap-3">
          {templates.map((t) => (
            <Card key={t.id} className="p-4 card-soft" data-testid={`template-item-${t.id}`}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-semibold truncate">{t.name}</div>
                  {t.description && <div className="text-xs text-muted-foreground line-clamp-2">{t.description}</div>}
                  <div className="text-xs text-muted-foreground mt-1">{(t.lineItems || []).length} line items · markup {t.markup}% · tax {t.tax}%</div>
                </div>
                <div className="flex gap-1 shrink-0">
                  <Button size="icon" variant="outline" className="h-8 w-8" onClick={() => onEdit(t)}>
                    <Edit2 className="h-3.5 w-3.5" />
                  </Button>
                  <Button size="icon" variant="ghost" className="h-8 w-8" onClick={() => remove(t.id)}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
