import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Save } from 'lucide-react';

export default function BrandingTab({ form, setForm, onSave }) {
  return (
    <Card className="p-5 card-soft space-y-3">
      <div className="grid md:grid-cols-2 gap-4">
        <div><Label>Site name</Label><Input value={form.siteName} onChange={e => setForm({ ...form, siteName: e.target.value })} /></div>
        <div><Label>Logo URL</Label><Input value={form.logoUrl} onChange={e => setForm({ ...form, logoUrl: e.target.value })} placeholder="https://…" /></div>
        <div className="md:col-span-2"><Label>Tagline / hero subtitle</Label><Input value={form.tagline} onChange={e => setForm({ ...form, tagline: e.target.value })} /></div>
        <div><Label>Header: &quot;Find Pros&quot; label</Label><Input value={form.headerLabels.findPros} onChange={e => setForm({ ...form, headerLabels: { ...form.headerLabels, findPros: e.target.value } })} /></div>
        <div><Label>Header: &quot;For Pros&quot; label</Label><Input value={form.headerLabels.forPros} onChange={e => setForm({ ...form, headerLabels: { ...form.headerLabels, forPros: e.target.value } })} /></div>
        <div><Label>Header: &quot;How It Works&quot; label</Label><Input value={form.headerLabels.howItWorks} onChange={e => setForm({ ...form, headerLabels: { ...form.headerLabels, howItWorks: e.target.value } })} /></div>
        <div><Label>Primary CTA label</Label><Input value={form.ctaLabel} onChange={e => setForm({ ...form, ctaLabel: e.target.value })} /></div>
        <div><Label>Lead cost (credits)</Label><Input type="number" value={form.leadCost} onChange={e => setForm({ ...form, leadCost: parseInt(e.target.value) || 0 })} /></div>
        <div><Label>Credits/month</Label><Input type="number" value={form.creditsPerMonth} onChange={e => setForm({ ...form, creditsPerMonth: parseInt(e.target.value) || 0 })} /></div>
      </div>
      <Button onClick={onSave} className="btn-primary"><Save className="h-4 w-4 mr-2" />Save settings</Button>
    </Card>
  );
}
