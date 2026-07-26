'use client';

/**
 * Reusable history list for quotes & invoices.
 * entries: [{ id, type, at, actorRole, actorId, actorName, fields, reason, note }]
 */
import { Check, Pencil, DollarSign, RotateCcw, MessageSquare, History as HistoryIcon, Send } from 'lucide-react';

const TYPE_META = {
  sent:     { label: 'Sent',     icon: Send,        color: 'text-sky-600'     },
  accepted: { label: 'Accepted', icon: Check,       color: 'text-emerald-600' },
  edit:     { label: 'Edited',   icon: Pencil,      color: 'text-blue-600'    },
  paid:     { label: 'Paid',     icon: DollarSign,  color: 'text-emerald-600' },
  unpaid:   { label: 'Unmarked paid', icon: RotateCcw, color: 'text-amber-600' },
  note:     { label: 'Note',     icon: MessageSquare, color: 'text-muted-foreground' },
};

export default function HistoryList({ entries = [], testidPrefix = 'history' }) {
  if (!entries.length) return null;
  // Most-recent first
  const sorted = [...entries].sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
  return (
    <div className="mt-3 pt-3 border-t" data-testid={`${testidPrefix}-list`}>
      <div className="flex items-center gap-1.5 mb-2 text-xs font-medium text-muted-foreground">
        <HistoryIcon className="h-3 w-3" />History
      </div>
      <ul className="space-y-1.5">
        {sorted.map((e) => {
          const meta = TYPE_META[e.type] || TYPE_META.note;
          const Icon = meta.icon;
          const when = e.at ? new Date(e.at).toLocaleString() : '';
          const actor = e.actorName || (e.actorRole ? e.actorRole : 'system');
          const fieldText = Array.isArray(e.fields) && e.fields.length ? ` · ${e.fields.join(', ')}` : '';
          const sentText = e.type === 'sent'
            ? ` via ${e.channel || 'email'}${e.to ? ` to ${e.to}` : ''}${e.provider === 'mock' ? ' (mock)' : ''}`
            : '';
          const detail = e.reason ? ` — ${e.reason}` : (e.note ? ` — ${e.note}` : '');
          return (
            <li key={e.id || `${e.type}-${e.at}`}
              className="flex items-start gap-2 text-xs"
              data-testid={`${testidPrefix}-entry-${e.type}`}
            >
              <Icon className={`h-3 w-3 mt-0.5 shrink-0 ${meta.color}`} />
              <span className="text-muted-foreground">
                <span className="font-medium text-foreground">{meta.label}</span>
                <span>{sentText} by {actor}{fieldText}{detail} · {when}</span>
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
