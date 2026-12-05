'use client';

/**
 * Collapsible template-manager panel, embedded inside QuotesTab / InvoicesTab.
 * Owns TemplateDialog state internally so callers need no extra wiring.
 *
 * Props:
 *   templates  – array from the parent's state (refreshed by onRefresh)
 *   proId      – string, needed by TemplateDialog to POST new templates
 *   onRefresh  – called after create / edit / delete so parent re-fetches
 */

import { useState } from 'react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Layers, Plus, Edit2, Trash2, ChevronDown, ChevronRight } from 'lucide-react';
import { toast } from 'sonner';
import TemplateDialog from '@/components/pro-dashboard/TemplateDialog';

export default function TemplateManagerSection({ templates = [], proId, onRefresh, kind = 'estimate' }) {
  const label = kind === 'invoice' ? 'Invoice templates' : 'Estimate templates';
  const newLabel = kind === 'invoice' ? 'New invoice template' : 'New estimate template';
  const emptyHint = kind === 'invoice'
    ? 'Build reusable invoice templates to bill clients faster.'
    : 'Build reusable line-item bundles (e.g. AC tune-up, drain cleaning) to create estimates 10× faster.';
  const [open, setOpen]         = useState(false);
  const [tplOpen, setTplOpen]   = useState(false);
  const [editing, setEditing]   = useState(null);

  const handleAdd = () => { setEditing(null); setTplOpen(true); };
  const handleEdit = (t) => { setEditing(t); setTplOpen(true); };
  const handleDelete = async (id) => {
    if (!confirm('Delete this template?')) return;
    const res = await fetch('/api/estimate-templates/' + id, { method: 'DELETE' });
    if (res.ok) { toast.success('Template deleted'); onRefresh?.(); }
    else toast.error('Failed to delete template');
  };

  return (
    <div className="mt-4 border-t pt-4">
      {/* Section header / toggle */}
      <div className="flex items-center justify-between mb-3">
        <button
          type="button"
          onClick={() => setOpen(o => !o)}
          className="flex items-center gap-2 text-sm font-medium hover:text-foreground text-muted-foreground transition-colors"
          data-testid="template-section-toggle"
        >
          {open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
          <Layers className="h-4 w-4" />
          {label}
          {templates.length > 0 && (
            <span className="ml-1 text-xs bg-muted rounded-full px-1.5 py-0.5 font-normal">
              {templates.length}
            </span>
          )}
        </button>
        {open && (
          <Button size="sm" onClick={handleAdd} className="btn-primary" data-testid="template-add-btn">
            <Plus className="h-3.5 w-3.5 mr-1" /> {newLabel}
          </Button>
        )}
      </div>

      {open && (
        templates.length === 0 ? (
          <Card className="p-8 text-center">
            <Layers className="h-8 w-8 mx-auto mb-2 text-muted-foreground opacity-40" />
            <p className="font-medium text-sm">No templates yet</p>
            <p className="text-xs text-muted-foreground mt-1">{emptyHint}</p>
            <Button size="sm" className="btn-primary mt-3" onClick={handleAdd} data-testid="template-add-first-btn">
              <Plus className="h-3.5 w-3.5 mr-1" /> {newLabel}
            </Button>
          </Card>
        ) : (
          <div className="grid md:grid-cols-2 gap-3">
            {templates.map(t => (
              <Card key={t.id} className="p-4 card-soft" data-testid={`template-item-${t.id}`}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-semibold truncate">{t.name}</div>
                    {t.description && (
                      <div className="text-xs text-muted-foreground line-clamp-2">{t.description}</div>
                    )}
                    <div className="text-xs text-muted-foreground mt-1">
                      {(t.lineItems || []).length} line items · markup {t.markup ?? 0}% · tax {t.tax ?? 0}%
                    </div>
                  </div>
                  <div className="flex gap-1 shrink-0">
                    <Button
                      size="icon" variant="outline" className="h-8 w-8"
                      onClick={() => handleEdit(t)}
                      data-testid={`template-edit-${t.id}`}
                    >
                      <Edit2 className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      size="icon" variant="ghost" className="h-8 w-8 text-red-500 hover:text-red-700 hover:bg-red-50"
                      onClick={() => handleDelete(t.id)}
                      data-testid={`template-delete-${t.id}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              </Card>
            ))}
          </div>
        )
      )}

      <TemplateDialog
        open={tplOpen}
        onClose={() => setTplOpen(false)}
        editing={editing}
        profile={{ id: proId }}
        onSaved={() => { setTplOpen(false); onRefresh?.(); }}
      />
    </div>
  );
}
