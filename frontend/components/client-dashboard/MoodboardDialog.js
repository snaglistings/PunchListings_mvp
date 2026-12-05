import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { MOOD_INDUSTRIES } from './MoodboardTab';

export default function MoodboardDialog({ open, onOpenChange, editing, form, setForm, onSave }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{editing ? 'Edit inspiration' : 'Add inspiration'}</DialogTitle>
          <DialogDescription>Paste an image URL and add a note for your pro.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div>
            <Label>Image URL</Label>
            <Input data-testid="mood-form-url" value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} placeholder="https://images.unsplash.com/..." />
          </div>
          {form.url && /^https?:\/\//i.test(form.url) && (
            <div className="aspect-video rounded-xl overflow-hidden bg-muted">
              <img src={form.url} alt="preview" className="w-full h-full object-cover"
                onError={(e) => { e.currentTarget.style.display = 'none'; }} />
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Title</Label>
              <Input data-testid="mood-form-title" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="e.g. Spa bathroom" />
            </div>
            <div>
              <Label>Industry</Label>
              <Select value={form.industry} onValueChange={(v) => setForm({ ...form, industry: v })}>
                <SelectTrigger data-testid="mood-form-industry"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {MOOD_INDUSTRIES.map((c) => (
                    <SelectItem key={c} value={c}>{c.charAt(0).toUpperCase() + c.slice(1)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div>
            <Label>Note</Label>
            <Textarea data-testid="mood-form-note" rows={3} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} placeholder="What you love about this — colors, materials, layout..." />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={onSave} className="btn-primary" data-testid="mood-form-save">{editing ? 'Save changes' : 'Add to moodboard'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
