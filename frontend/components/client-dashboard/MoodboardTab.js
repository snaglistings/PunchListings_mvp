import { useMemo } from 'react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Image as ImageIcon, Plus, Pencil, Trash2, Filter } from 'lucide-react';

export const MOOD_CATEGORIES = ['general', 'kitchen', 'bathroom', 'lawn', 'painting', 'flooring', 'roofing', 'exterior', 'interior'];

export default function MoodboardTab({ moodboard, moodFilter, setMoodFilter, onCreate, onEdit, onDelete }) {
  const filtered = useMemo(
    () => (moodFilter === 'all' ? moodboard : moodboard.filter((m) => (m.category || 'general') === moodFilter)),
    [moodboard, moodFilter],
  );

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <div>
          <h3 className="font-semibold flex items-center gap-2"><ImageIcon className="h-4 w-4" /> Inspiration moodboard</h3>
          <p className="text-xs text-muted-foreground">Collect ideas, share with your pros — {moodboard.length} saved</p>
        </div>
        <div className="flex items-center gap-2">
          <Select value={moodFilter} onValueChange={setMoodFilter}>
            <SelectTrigger className="w-[150px] h-9" data-testid="moodboard-filter">
              <Filter className="h-3 w-3 mr-1" />
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All categories</SelectItem>
              {MOOD_CATEGORIES.map((c) => (
                <SelectItem key={c} value={c}>{c.charAt(0).toUpperCase() + c.slice(1)}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button onClick={onCreate} className="btn-primary" data-testid="moodboard-add-btn">
            <Plus className="h-4 w-4 mr-1" /> Add inspiration
          </Button>
        </div>
      </div>

      {filtered.length === 0 && (
        <Card className="p-10 text-center">
          <ImageIcon className="h-10 w-10 mx-auto mb-3 opacity-30" />
          <p className="text-sm text-muted-foreground mb-3">
            {moodboard.length === 0 ? 'Your moodboard is empty. Add your first inspiration.' : 'No items match this filter.'}
          </p>
          <Button onClick={onCreate} className="btn-primary"><Plus className="h-4 w-4 mr-1" /> Add inspiration</Button>
        </Card>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {filtered.map((item) => (
          <Card key={item.id} className="overflow-hidden card-soft group" data-testid={`moodboard-item-${item.id}`}>
            <div className="relative aspect-[4/3] overflow-hidden bg-muted">
              <img
                src={item.url}
                alt={item.title || 'inspiration'}
                className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                onError={(e) => { e.currentTarget.src = 'https://images.unsplash.com/photo-1505691938895-1758d7feb511?w=600&q=80'; }}
              />
              <div className="absolute top-2 right-2 flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                <Button size="icon" variant="secondary" className="h-8 w-8" onClick={() => onEdit(item)} data-testid={`moodboard-edit-${item.id}`}>
                  <Pencil className="h-3.5 w-3.5" />
                </Button>
                <Button size="icon" variant="destructive" className="h-8 w-8" onClick={() => onDelete(item)} data-testid={`moodboard-delete-${item.id}`}>
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
              {item.category && (
                <Badge variant="secondary" className="absolute top-2 left-2 text-[10px] uppercase tracking-wide">{item.category}</Badge>
              )}
            </div>
            <div className="p-3">
              <div className="font-medium text-sm truncate">{item.title || 'Untitled'}</div>
              {item.note && <div className="text-xs text-muted-foreground mt-1 line-clamp-2">{item.note}</div>}
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}
