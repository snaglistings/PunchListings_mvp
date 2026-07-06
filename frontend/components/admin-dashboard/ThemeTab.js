import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Save } from 'lucide-react';

export default function ThemeTab({ palettes, form, setForm, setTheme, onSave }) {
  return (
    <Card className="p-5 card-soft">
      <p className="text-sm text-muted-foreground mb-4">Pick a global theme palette. Click to preview live; save to persist as default.</p>
      <div className="grid md:grid-cols-2 gap-3">
        {palettes.map(p => (
          <button
            key={p.id}
            onClick={() => { setTheme(p.id); setForm({ ...form, theme: p.id }); }}
            className={`text-left p-4 rounded-2xl border-2 transition-all ${form.theme === p.id ? 'border-primary shadow-md' : 'border-border'}`}
          >
            <div className="font-semibold mb-2">{p.name}</div>
            <div className="flex gap-1">{p.swatches.map(s => <div key={s} className="flex-1 h-10 rounded-md" style={{ background: s }} />)}</div>
          </button>
        ))}
      </div>
      <Button onClick={onSave} className="btn-primary mt-4"><Save className="h-4 w-4 mr-2" />Save as site default</Button>
    </Card>
  );
}
