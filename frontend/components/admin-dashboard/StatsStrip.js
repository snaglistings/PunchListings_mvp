import { Card } from '@/components/ui/card';
import { Users, Briefcase, FileText, Receipt, TrendingUp } from 'lucide-react';

const ITEMS = [
  { key: 'users', icon: Users, label: 'Users' },
  { key: 'pros', icon: Briefcase, label: 'Pros' },
  { key: 'leads', icon: TrendingUp, label: 'Leads' },
  { key: 'quotes', icon: FileText, label: 'Quotes' },
  { key: 'invoices', icon: Receipt, label: 'Invoices' },
];

export default function StatsStrip({ stats }) {
  return (
    <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-6">
      {ITEMS.map(({ key, icon: Icon, label }) => (
        <Card key={key} className="p-4 card-soft">
          <Icon className="h-4 w-4 mb-1 text-primary" />
          <div className="text-2xl font-bold">{stats?.[key] ?? '—'}</div>
          <div className="text-xs text-muted-foreground">{label}</div>
        </Card>
      ))}
    </div>
  );
}
