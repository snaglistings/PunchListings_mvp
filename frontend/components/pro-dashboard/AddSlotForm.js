'use client';

import { useState } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Plus } from 'lucide-react';

export default function AddSlotForm({ proId, onAdd }) {
  const today = new Date().toISOString().split('T')[0];
  const [date, setDate] = useState('');
  const [start, setStart] = useState('08:00');
  const [end, setEnd] = useState('10:00');
  return (
    <div className="space-y-3">
      <div><Label>Date</Label><Input type="date" min={today} value={date} onChange={e => setDate(e.target.value)} /></div>
      <div className="grid grid-cols-2 gap-2">
        <div><Label>Start</Label><Input type="time" value={start} onChange={e => setStart(e.target.value)} /></div>
        <div><Label>End</Label><Input type="time" value={end} onChange={e => setEnd(e.target.value)} /></div>
      </div>
      <Button className="w-full btn-primary" onClick={() => { if (!date) return; onAdd(date, start, end); }}>
        <Plus className="h-4 w-4 mr-2" />Add slot
      </Button>
    </div>
  );
}
