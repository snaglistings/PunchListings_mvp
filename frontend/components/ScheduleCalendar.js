'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { toast } from 'sonner';
import {
  ChevronLeft, ChevronRight, CalendarDays, LayoutGrid,
  Bell, BellOff, Clock, User, Wrench, Check, X, GripVertical,
  Plus, AlertTriangle, Calendar, Briefcase,
} from 'lucide-react';

/* ─── Date utilities (no external lib) ─────────────────────────────────── */
const DAYS_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const DAYS_FULL  = ['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
const MONTHS     = ['January','February','March','April','May','June','July','August','September','October','November','December'];
const HOURS      = [7,8,9,10,11,12,13,14,15,16,17,18]; // 7am – 6pm

function toYMD(d) { return d.toISOString().split('T')[0]; }
function toHM(h)  { return `${String(h).padStart(2,'0')}:00`; }
function parseH(t) { return t ? parseInt(t.split(':')[0], 10) : 8; }

function startOfWeek(d) {
  const dt = new Date(d);
  const day = dt.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  dt.setDate(dt.getDate() + diff);
  dt.setHours(0,0,0,0);
  return dt;
}

function getWeekDays(start) {
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(start);
    d.setDate(d.getDate() + i);
    return d;
  });
}

function startOfMonth(d) {
  return new Date(d.getFullYear(), d.getMonth(), 1);
}

function getMonthGrid(d) {
  const first = startOfMonth(d);
  const last  = new Date(d.getFullYear(), d.getMonth() + 1, 0);
  // pad from Monday
  const startPad = (first.getDay() + 6) % 7;
  const total = startPad + last.getDate();
  const cells = [];
  for (let i = 0; i < startPad; i++) {
    const dt = new Date(first); dt.setDate(dt.getDate() - (startPad - i));
    cells.push({ date: dt, inMonth: false });
  }
  for (let i = 1; i <= last.getDate(); i++) cells.push({ date: new Date(d.getFullYear(), d.getMonth(), i), inMonth: true });
  while (cells.length % 7) {
    const dt = new Date(last); dt.setDate(last.getDate() + (cells.length - startPad - last.getDate() + 1));
    cells.push({ date: dt, inMonth: false });
  }
  return cells;
}

function fmtTime(t) {
  if (!t) return '';
  const [h, m] = t.split(':').map(Number);
  const ampm = h >= 12 ? 'pm' : 'am';
  return `${h > 12 ? h - 12 : h || 12}:${String(m).padStart(2,'0')}${ampm}`;
}

function appointmentInstant(appt){const v=appt.confirmedStartAt;return typeof v==='string'&&Number.isFinite(Date.parse(v))?new Date(v):new Date(appt.date+'T'+appt.startTime);}

function timeUntil(appt) {
  const now = new Date();
  const apptTime = appointmentInstant(appt);
  const diff = apptTime - now;
  if (diff <= 0) return null;
  const mins = Math.floor(diff / 60000);
  if (mins < 60) return `in ${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `in ${hrs}h ${mins % 60}m`;
  return `in ${Math.floor(hrs / 24)}d`;
}

/* ─── Status helpers ──────────────────────────────────────────────────── */
const STATUS_COLORS = {
  pending:   { bg: 'bg-amber-100 dark:bg-amber-900/50',   text: 'text-amber-800 dark:text-amber-200',  border: 'border-amber-300', dot: 'bg-amber-400' },
  confirmed: { bg: 'bg-blue-100 dark:bg-blue-900/50',     text: 'text-blue-800 dark:text-blue-200',    border: 'border-blue-300',  dot: 'bg-blue-500'  },
  completed: { bg: 'bg-green-100 dark:bg-green-900/50',   text: 'text-green-800 dark:text-green-200',  border: 'border-green-300', dot: 'bg-green-500' },
  cancelled:          { bg: 'bg-gray-100 dark:bg-gray-800/50',     text: 'text-gray-500 dark:text-gray-400',    border: 'border-gray-300',  dot: 'bg-gray-400'  },
  pending_reschedule: { bg: 'bg-orange-100 dark:bg-orange-900/50', text: 'text-orange-800 dark:text-orange-200', border: 'border-orange-300', dot: 'bg-orange-400' },
};
const sc = (status) => STATUS_COLORS[status] || STATUS_COLORS.pending;

/* ─── Appointment block (week view) ──────────────────────────────────── */
function ApptBlock({ appt, onDragStart, onDragEnd, onClick, isDragging, readOnly }) {
  const c = sc(appt.status);
  const dur = Math.max(1, parseH(appt.endTime) - parseH(appt.startTime));
  return (
    <div
      draggable={!readOnly && appt.status !== 'cancelled'}
      onDragStart={() => onDragStart(appt)}
      onDragEnd={onDragEnd}
      onClick={() => onClick(appt)}
      data-testid={`appt-block-${appt.id}`}
      className={`absolute left-0.5 right-0.5 rounded-lg border px-2 py-1 text-xs cursor-pointer select-none
        transition-all duration-150 overflow-hidden
        ${c.bg} ${c.text} ${c.border}
        ${isDragging ? 'opacity-40 scale-95 rotate-1 shadow-lg z-10' : 'hover:scale-[1.01] hover:shadow-md z-10'}
        ${!readOnly && appt.status !== 'cancelled' ? 'cursor-grab active:cursor-grabbing' : ''}
      `}
      style={{ top: 0, height: `${dur * 100}%` }}
    >
      {!readOnly && appt.status !== 'cancelled' && (
        <GripVertical className="h-3 w-3 absolute top-1 right-1 opacity-40" />
      )}
      <div className="font-semibold truncate leading-tight">{appt.clientName || appt.service}</div>
      <div className="opacity-70 truncate">{fmtTime(appt.startTime)}–{fmtTime(appt.endTime)}</div>
      {appt.service && <div className="opacity-60 truncate">{appt.service}</div>}
    </div>
  );
}

/* ─── Drop cell (week view) ───────────────────────────────────────────── */
function DropCell({ date, hour, isOver, onDragOver, onDragLeave, onDrop }) {
  return (
    <div
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      className={`h-14 border-b border-r relative transition-colors duration-100
        ${isOver ? 'bg-primary/10 ring-1 ring-inset ring-primary/40' : 'hover:bg-muted/30'}
      `}
      data-testid={`drop-cell-${date}-${hour}`}
    />
  );
}

/* ─── Reminder banner ─────────────────────────────────────────────────── */
function ReminderBanner({ reminders, onDismiss }) {
  if (!reminders.length) return null;
  return (
    <div className="flex items-start gap-3 px-4 py-2.5 rounded-xl border mb-3 animate-in slide-in-from-top-2 duration-300"
      style={{ background: 'hsl(var(--secondary)/0.4)', borderColor: 'hsl(var(--primary)/0.3)' }}
      data-testid="reminder-banner">
      <div className="h-7 w-7 rounded-lg flex items-center justify-center shrink-0 mt-0.5 bg-secondary">
        <Bell className="h-4 w-4 text-primary" />
      </div>
      <div className="flex-1 min-w-0">
        <div className="text-xs font-bold uppercase tracking-wide mb-0.5 text-primary">
          Upcoming {reminders.length > 1 ? `${reminders.length} appointments` : 'appointment'}
        </div>
        <div className="flex flex-wrap gap-2">
          {reminders.map(a => (
            <span key={a.id} className="flex items-center gap-1.5 text-xs bg-background rounded-full px-2.5 py-1 border shadow-sm"
              data-testid={`reminder-item-${a.id}`}>
              <span className={`h-2 w-2 rounded-full ${sc(a.status).dot}`} />
              <span className="font-medium">{a.service || a.clientName}</span>
              <span className="text-muted-foreground">{timeUntil(a)}</span>
            </span>
          ))}
        </div>
      </div>
      <button onClick={onDismiss} className="p-1 rounded hover:bg-muted transition-colors mt-0.5">
        <X className="h-3.5 w-3.5 text-muted-foreground" />
      </button>
    </div>
  );
}

/* ─── Appointment detail drawer ───────────────────────────────────────── */
function ApptDetail({ appt, onClose, onStatusChange, readOnly, userRole = 'pro' }) {
  const router = useRouter();
  if (!appt) return null;
  const isPendingReschedule = appt.status === 'pending_reschedule';
  const c = sc(appt.status);
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4" onClick={onClose}>
      <div className="absolute inset-0 bg-black/40" />
      <div className="relative bg-background rounded-2xl border shadow-2xl w-full max-w-sm p-5 animate-in slide-in-from-bottom-4 sm:zoom-in-95 duration-200"
        onClick={e => e.stopPropagation()} data-testid="appt-detail">
        <div className="flex items-start justify-between mb-4">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className={`h-2.5 w-2.5 rounded-full ${c.dot}`} />
              <Badge variant="outline" className={`text-xs capitalize ${c.text}`}>{appt.status.replace(/_/g, ' ')}</Badge>
            </div>
            <h3 className="font-black text-lg leading-tight font-outfit">{appt.service}</h3>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-muted transition-colors">
            <X className="h-4 w-4 text-muted-foreground" />
          </button>
        </div>
        <div className="space-y-2.5 text-sm">
          <div className="flex items-center gap-2.5">
            <User className="h-4 w-4 text-muted-foreground shrink-0" />
            <span className="font-medium">{appt.clientName}</span>
          </div>
          <div className="flex items-center gap-2.5">
            <Clock className="h-4 w-4 text-muted-foreground shrink-0" />
            <span>{appt.date} &middot; {fmtTime(appt.startTime)} – {fmtTime(appt.endTime)}</span>
          </div>
          {appt.jobId && (
            <div className="flex items-center gap-2.5">
              <Briefcase className="h-4 w-4 text-muted-foreground shrink-0" />
              <button
                className="text-primary underline text-sm font-medium hover:opacity-80 transition-opacity"
                onClick={() => { onClose(); router.push(`/jobs/${appt.jobId}`); }}
                data-testid="view-job-link"
              >View job details →</button>
            </div>
          )}
          {appt.alarm?.enabled && (
            <div className="flex items-center gap-2.5 text-xs text-muted-foreground">
              <Bell className="h-4 w-4 shrink-0" />
              <span>Alarm {appt.alarm.minutesBefore} min before</span>
            </div>
          )}
          {appt.notes && (
            <div className="flex items-start gap-2.5">
              <Wrench className="h-4 w-4 text-muted-foreground shrink-0 mt-0.5" />
              <span className="text-muted-foreground">{appt.notes}</span>
            </div>
          )}
          {(() => { const t = timeUntil(appt); return t ? <div className="text-xs text-primary font-medium">⏰ {t}</div> : null; })()}
        </div>

        {/* Pending reschedule proposal */}
        {isPendingReschedule && appt.pendingDate && (
          <div className="mt-4 p-3 rounded-xl bg-orange-50 dark:bg-orange-950/30 border border-orange-200 dark:border-orange-800">
            <div className="text-xs font-bold text-orange-700 dark:text-orange-400 mb-1.5 flex items-center gap-1.5">
              <AlertTriangle className="h-3.5 w-3.5" /> Reschedule proposed
            </div>
            <div className="text-sm text-orange-800 dark:text-orange-200">
              {appt.pendingDate} &middot; {fmtTime(appt.pendingStartTime)} – {fmtTime(appt.pendingEndTime)}
            </div>
            {userRole === 'client' && (
              <div className="flex gap-2 mt-2.5">
                <Button size="sm" className="flex-1 bg-green-600 hover:bg-green-700 text-white"
                  onClick={() => onStatusChange(appt.id, 'reschedule_approved')}
                  data-testid="approve-reschedule-btn">
                  <Check className="h-3.5 w-3.5 mr-1" />Accept
                </Button>
                <Button size="sm" variant="outline" className="flex-1 border-red-300 text-red-600 hover:bg-red-50"
                  onClick={() => onStatusChange(appt.id, 'reschedule_rejected')}
                  data-testid="reject-reschedule-btn">
                  <X className="h-3.5 w-3.5 mr-1" />Decline
                </Button>
              </div>
            )}
            {userRole !== 'client' && (
              <div className="text-xs text-orange-600 mt-1.5">Awaiting client approval</div>
            )}
          </div>
        )}

        {!readOnly && !isPendingReschedule && (
          <div className="flex gap-2 mt-5 pt-4 border-t">
            {appt.status === 'pending' && (
              <>
                <Button size="sm" className="flex-1 btn-primary" onClick={() => onStatusChange(appt.id, 'confirmed')}>
                  <Check className="h-3.5 w-3.5 mr-1" />Confirm
                </Button>
                <Button size="sm" variant="outline" className="flex-1" onClick={() => onStatusChange(appt.id, 'cancelled')}>
                  <X className="h-3.5 w-3.5 mr-1" />Decline
                </Button>
              </>
            )}
            {appt.status === 'confirmed' && (
              <Button size="sm" className="flex-1 btn-primary" onClick={() => onStatusChange(appt.id, 'completed')}>
                <Check className="h-3.5 w-3.5 mr-1" />Mark done
              </Button>
            )}
          </div>
        )}
        {/* Client can also approve/reject when readOnly */}
        {readOnly && userRole === 'client' && isPendingReschedule && !appt.pendingDate && null}
      </div>
    </div>
  );
}

/* ─── Month view ──────────────────────────────────────────────────────── */
function MonthView({ monthDate, appointments, onApptClick, dragging, onDropMonth }) {
  const cells = getMonthGrid(monthDate);
  const today = toYMD(new Date());
  const [dropDay, setDropDay] = useState(null);

  return (
    <div className="flex-1 overflow-auto" data-testid="month-view">
      {/* Day headers */}
      <div className="grid grid-cols-7 border-b sticky top-0 bg-background z-10">
        {DAYS_SHORT.map(d => (
          <div key={d} className="py-2 text-center text-xs font-bold text-muted-foreground uppercase tracking-wide">{d}</div>
        ))}
      </div>
      <div className="grid grid-cols-7">
        {cells.map(({ date, inMonth }, i) => {
          const ymd = toYMD(date);
          const dayAppts = appointments.filter(a => a.date === ymd);
          const isToday = ymd === today;
          const isDropTarget = dropDay === ymd;
          return (
            <div key={ymd}
              className={`min-h-[100px] border-b border-r p-1 transition-colors duration-100
                ${!inMonth ? 'bg-muted/20 opacity-50' : ''}
                ${isToday ? 'bg-primary/5' : ''}
                ${isDropTarget ? 'bg-primary/10 ring-1 ring-inset ring-primary/40' : ''}
              `}
              onDragOver={e => { e.preventDefault(); setDropDay(ymd); }}
              onDragLeave={() => setDropDay(null)}
              onDrop={e => { e.preventDefault(); setDropDay(null); if (dragging) onDropMonth(dragging, ymd); }}
              data-testid={`month-cell-${ymd}`}
            >
              <div className={`text-xs font-bold mb-1 w-6 h-6 flex items-center justify-center rounded-full
                ${isToday ? 'text-white' : 'text-muted-foreground'}
              `} style={isToday ? { background: 'hsl(var(--primary))' } : {}}>
                {date.getDate()}
              </div>
              <div className="space-y-0.5">
                {dayAppts.slice(0, 3).map(a => (
                  <div key={a.id} onClick={() => onApptClick(a)}
                    className={`text-[10px] font-medium px-1.5 py-0.5 rounded truncate cursor-pointer hover:opacity-80 transition-opacity ${sc(a.status).bg} ${sc(a.status).text}`}
                    data-testid={`month-appt-${a.id}`}>
                    {fmtTime(a.startTime)} {a.service || a.clientName}
                  </div>
                ))}
                {dayAppts.length > 3 && (
                  <div className="text-[10px] text-muted-foreground px-1">+{dayAppts.length - 3} more</div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ─── Week view ───────────────────────────────────────────────────────── */
function WeekView({ weekStart, appointments, onApptClick, onReschedule, readOnly }) {
  const days = getWeekDays(weekStart);
  const today = toYMD(new Date());
  const [dragging, setDragging] = useState(null);
  const [dropTarget, setDropTarget] = useState(null); // {date, hour}

  const apptsByDayHour = {};
  appointments.forEach(a => {
    const h = parseH(a.startTime);
    const key = `${a.date}-${h}`;
    if (!apptsByDayHour[key]) apptsByDayHour[key] = [];
    apptsByDayHour[key].push(a);
  });

  const handleDrop = async (date, hour) => {
    if (!dragging) return;
    const newDate = date;
    const newStart = toHM(hour);
    const dur = Math.max(1, parseH(dragging.endTime) - parseH(dragging.startTime));
    const newEnd = toHM(Math.min(hour + dur, 19));
    setDragging(null);
    setDropTarget(null);
    if (newDate === dragging.date && newStart === dragging.startTime) return;
    await onReschedule(dragging, newDate, newStart, newEnd);
  };

  return (
    <div className="flex-1 overflow-auto" data-testid="week-view">
      {/* Day headers */}
      <div className="grid border-b sticky top-0 bg-background z-10" style={{ gridTemplateColumns: '52px repeat(7, 1fr)' }}>
        <div className="py-2" />
        {days.map(d => {
          const ymd = toYMD(d);
          const isToday = ymd === today;
          return (
            <div key={ymd} className={`py-2 text-center border-l ${isToday ? 'bg-primary/5' : ''}`}>
              <div className="text-xs text-muted-foreground font-medium uppercase">{DAYS_SHORT[(d.getDay()+6)%7]}</div>
              <div className={`text-sm font-black mx-auto mt-0.5 w-7 h-7 flex items-center justify-center rounded-full transition-colors
                ${isToday ? 'text-white' : ''}`}
                style={isToday ? { background: 'hsl(var(--primary))' } : {}}>
                {d.getDate()}
              </div>
            </div>
          );
        })}
      </div>
      {/* Hour rows */}
      <div className="grid" style={{ gridTemplateColumns: '52px repeat(7, 1fr)' }}>
        {HOURS.map(hour => (
          <React.Fragment key={`row-${hour}`}>
            {/* Time label */}
            <div key={`label-${hour}`} className="h-14 border-b border-r flex items-start justify-end pr-2 pt-1">
              <span className="text-[10px] text-muted-foreground font-medium">{fmtTime(`${hour}:00`)}</span>
            </div>
            {/* Day cells */}
            {days.map(d => {
              const ymd = toYMD(d);
              const key = `${ymd}-${hour}`;
              const cellAppts = apptsByDayHour[key] || [];
              const isOver = dropTarget?.date === ymd && dropTarget?.hour === hour;
              const isToday = ymd === today;
              return (
                <div key={key} className={`relative h-14 border-b border-l ${isToday ? 'bg-primary/[0.03]' : ''}`}>
                  <DropCell
                    date={ymd} hour={hour} isOver={isOver}
                    onDragOver={e => { e.preventDefault(); setDropTarget({ date: ymd, hour }); }}
                    onDragLeave={() => setDropTarget(null)}
                    onDrop={e => { e.preventDefault(); handleDrop(ymd, hour); }}
                  />
                  {cellAppts.map(a => (
                    <ApptBlock key={a.id} appt={a}
                      onDragStart={a => setDragging(a)}
                      onDragEnd={() => { setDragging(null); setDropTarget(null); }}
                      onClick={onApptClick}
                      isDragging={dragging?.id === a.id}
                      readOnly={readOnly}
                    />
                  ))}
                </div>
              );
            })}
          </React.Fragment>
        ))}
      </div>
    </div>
  );
}

/* ─── Reminders permission button ─────────────────────────────────────── */
function RemindersBtn({ granted, onRequest }) {
  return (
    <Button variant="outline" size="sm" onClick={onRequest}
      className="gap-1.5 text-xs" data-testid="reminders-permission-btn">
      {granted ? <Bell className="h-3.5 w-3.5 text-green-500" /> : <BellOff className="h-3.5 w-3.5" />}
      {granted ? 'Reminders on' : 'Enable reminders'}
    </Button>
  );
}

/* ─── Add schedule item form ──────────────────────────────────────────── */
function AddApptForm({ proId, userId, userRole, userName, onClose, onCreated }) {
  const today = toYMD(new Date());
  const [form, setForm] = useState({
    date: today, startTime: '09:00', endTime: '10:00',
    service: '', notes: '', jobId: '', alarmEnabled: false, alarmMinutes: 30,
  });
  const [saving, setSaving] = useState(false);
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));

  const submit = async () => {
    if (!form.date || !form.startTime) return;
    setSaving(true);
    try {
      const res = await fetch('/api/schedule/appointments', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          proId, clientId: userRole === 'client' ? userId : undefined,
          clientName: userRole === 'client' ? (userName || 'Me') : undefined,
          date: form.date, startTime: form.startTime, endTime: form.endTime,
          service: form.service, notes: form.notes,
          jobId: form.jobId || null,
          alarm: { enabled: form.alarmEnabled, minutesBefore: Number(form.alarmMinutes) },
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Failed to create');
      }
      toast.success('Schedule item added');
      onCreated(); onClose();
    } catch (e) { toast.error(e.message); }
    finally { setSaving(false); }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4" onClick={onClose}>
      <div className="absolute inset-0 bg-black/40" />
      <div className="relative bg-background rounded-2xl border shadow-2xl w-full max-w-sm p-5 animate-in slide-in-from-bottom-4 sm:zoom-in-95 duration-200"
        onClick={e => e.stopPropagation()} data-testid="add-appt-form">
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-black text-base font-outfit">Add schedule item</h3>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-muted"><X className="h-4 w-4 text-muted-foreground" /></button>
        </div>
        <div className="space-y-3 text-sm">
          <div>
            <label className="text-xs font-semibold text-muted-foreground block mb-1">Service / Title</label>
            <input className="w-full border rounded-lg px-3 py-2 text-sm bg-background focus:outline-none focus:ring-2 focus:ring-primary/30"
              value={form.service} onChange={e => set('service', e.target.value)} placeholder="e.g. Plumbing repair"
              data-testid="add-appt-service" />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-xs font-semibold text-muted-foreground block mb-1">Date</label>
              <input type="date" className="w-full border rounded-lg px-3 py-2 text-sm bg-background focus:outline-none focus:ring-2 focus:ring-primary/30"
                value={form.date} onChange={e => set('date', e.target.value)} data-testid="add-appt-date" />
            </div>
            <div>
              <label className="text-xs font-semibold text-muted-foreground block mb-1">Start</label>
              <select className="w-full border rounded-lg px-3 py-2 text-sm bg-background focus:outline-none"
                value={form.startTime} onChange={e => set('startTime', e.target.value)} data-testid="add-appt-start">
                {HOURS.map(h => <option key={h} value={toHM(h)}>{fmtTime(toHM(h))}</option>)}
              </select>
            </div>
          </div>
          <div>
            <label className="text-xs font-semibold text-muted-foreground block mb-1">End time</label>
            <select className="w-full border rounded-lg px-3 py-2 text-sm bg-background focus:outline-none"
              value={form.endTime} onChange={e => set('endTime', e.target.value)} data-testid="add-appt-end">
              {HOURS.filter(h => h > parseInt(form.startTime)).map(h => <option key={h} value={toHM(h)}>{fmtTime(toHM(h))}</option>)}
            </select>
          </div>
          <div>
            <label className="text-xs font-semibold text-muted-foreground block mb-1">
              Linked job ID <span className="font-normal opacity-60">(optional — click opens /jobs/:id)</span>
            </label>
            <input className="w-full border rounded-lg px-3 py-2 text-sm bg-background focus:outline-none focus:ring-2 focus:ring-primary/30 font-mono text-xs"
              value={form.jobId} onChange={e => set('jobId', e.target.value)} placeholder="Paste job ID…"
              data-testid="add-appt-jobid" />
          </div>
          <div className="flex items-center justify-between pt-1">
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => set('alarmEnabled', !form.alarmEnabled)}
                className={`w-9 h-5 rounded-full transition-colors relative flex items-center ${form.alarmEnabled ? 'bg-primary' : 'bg-muted'}`}
                data-testid="alarm-toggle">
                <span className={`absolute h-3.5 w-3.5 bg-white rounded-full shadow transition-transform ${form.alarmEnabled ? 'translate-x-[18px]' : 'translate-x-[2px]'}`} />
              </button>
              <label className="text-xs font-medium">Alarm</label>
            </div>
            {form.alarmEnabled && (
              <select className="border rounded-lg px-2 py-1 text-xs bg-background focus:outline-none"
                value={form.alarmMinutes} onChange={e => set('alarmMinutes', Number(e.target.value))}
                data-testid="alarm-minutes">
                <option value={15}>15 min before</option>
                <option value={30}>30 min before</option>
                <option value={60}>1 hr before</option>
                <option value={120}>2 hrs before</option>
                <option value={1440}>1 day before</option>
              </select>
            )}
          </div>
        </div>
        <Button className="w-full btn-primary mt-4" onClick={submit} disabled={saving || !form.date || !form.startTime}
          data-testid="add-appt-submit">
          {saving ? 'Adding…' : 'Add to schedule'}
        </Button>
      </div>
    </div>
  );
}

/* ─── Main ScheduleCalendar export ────────────────────────────────────── */
export default function ScheduleCalendar({
  proId,
  userId,
  userName,
  userRole = 'pro',
  readOnly = false,
  initialView = 'week',
  publicProfile = false,
}) {
  const router = useRouter();
  const [view, setView]               = useState(initialView);
  const [weekStart, setWeekStart]     = useState(() => startOfWeek(new Date()));
  const [monthDate, setMonthDate]     = useState(() => new Date());
  const [appointments, setAppointments] = useState([]);
  const [loading, setLoading]         = useState(true);
  const [selectedAppt, setSelectedAppt] = useState(null);
  const [reminders, setReminders]     = useState([]);
  const [remindersDismissed, setRemindersDismissed] = useState(false);
  const [notifGranted, setNotifGranted] = useState(false);
  const reminded=useRef(new Set());
  const [draggingMonth, setDraggingMonth] = useState(null);
  const [addOpen, setAddOpen]         = useState(false);

  const loadAppts = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (proId) params.set('proId', proId);
      if (userId && !proId) params.set('clientId', userId);
      const r = await fetch('/api/schedule/appointments?' + params);
      if (r.ok) {
        const data = await r.json();
        setAppointments(Array.isArray(data) ? data : []);
      }
    } catch (err) { console.warn('Failed to load appointments:', err?.message); }
    finally { setLoading(false); }
  }, [proId, userId]);

  useEffect(() => { loadAppts(); }, [loadAppts]);

  // Check notification permission on mount
  useEffect(() => {
    if ('Notification' in window) {
      setNotifGranted(Notification.permission === 'granted');
    }
  }, []);

  // Only confirmed appointments can notify. Use the explicit appointment instant
  // when supplied, otherwise the existing browser-local calendar display time.
  useEffect(() => {
    function tick(){
      const now=new Date();
      const upcoming=appointments.filter(a=>{
        if(a.status!=='confirmed')return false;
        const diff=appointmentInstant(a)-now;
        const windowMs=a.alarm?.enabled&&a.alarm?.minutesBefore?a.alarm.minutesBefore*60000:86400000;
        return diff>0&&diff<=windowMs;
      });
      setReminders(upcoming);
      if('Notification' in window&&Notification.permission==='granted'){
        for(const a of upcoming){
          const diff=appointmentInstant(a)-now;
          const key=a.id+':'+appointmentInstant(a).toISOString();
          if(diff<=0||diff>3600000||reminded.current.has(key))continue;
          try{new Notification('Upcoming appointment — Punchlistings',{body:(a.service||'Appointment')+' at '+fmtTime(a.startTime),icon:'/favicon.ico',tag:'appt-'+a.id});reminded.current.add(key);}catch{}
        }
      }
    }
    tick();const timer=setInterval(tick,60000);return ()=>clearInterval(timer);
  },[appointments,notifGranted]);

  const requestNotifPermission = async () => {
    if (!('Notification' in window)) { toast.error('Browser notifications not supported'); return; }
    const perm = await Notification.requestPermission();
    setNotifGranted(perm === 'granted');
    if (perm === 'granted') toast.success('Reminders enabled — you\'ll get alerts for upcoming appointments');
    else toast.error('Permission denied. Enable notifications in browser settings.');
  };

  const reschedule = async (appt, newDate, newStart, newEnd) => {
    try {
      const res = await fetch(`/api/schedule/appointments/${appt.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ date: newDate, startTime: newStart, endTime: newEnd, requesterRole: userRole }),
      });
      if (!res.ok) throw new Error('Reschedule failed');
      const label = (userRole === 'pro' && appt.clientId)
        ? `Proposed reschedule to ${newDate} — awaiting client approval`
        : `Rescheduled to ${newDate} at ${fmtTime(newStart)}`;
      toast.success(label);
      loadAppts();
    } catch (e) {
      toast.error(e.message);
    }
  };

  const updateStatus = async (id, status) => {
    try {
      const a=appointments.find(x=>x.id===id),body={status};
      if(a&&['confirmed','reschedule_approved'].includes(status)){
        const day=status==='reschedule_approved'?a.pendingDate:a.date,time=status==='reschedule_approved'?a.pendingStartTime:a.startTime;
        const offset=window.prompt('Optional: enter the appointment location UTC offset for a 24-hour email reminder (for example -05:00). Leave blank to confirm without email reminder.','');
        if(offset===null)return;
        if(offset.trim()){
          if(!/^(?:Z|[+-](?:0\d|1[0-4]):[0-5]\d)$/.test(offset.trim()))throw Error('Enter a valid UTC offset');
          body.confirmedStartAt=day+'T'+time+':00'+offset.trim();
        }
      }
      const response=await fetch(`/api/schedule/appointments/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if(!response.ok)throw Error((await response.json().catch(()=>({}))).error||'Update failed');
      toast.success(`Appointment ${status}`);
      setSelectedAppt(null);
      loadAppts();
    } catch { toast.error('Update failed'); }
  };

  // Navigation
  const prev = () => {
    if (view === 'week') {
      const d = new Date(weekStart); d.setDate(d.getDate() - 7); setWeekStart(d);
    } else {
      setMonthDate(d => new Date(d.getFullYear(), d.getMonth() - 1, 1));
    }
  };
  const next = () => {
    if (view === 'week') {
      const d = new Date(weekStart); d.setDate(d.getDate() + 7); setWeekStart(d);
    } else {
      setMonthDate(d => new Date(d.getFullYear(), d.getMonth() + 1, 1));
    }
  };
  const goToday = () => {
    setWeekStart(startOfWeek(new Date()));
    setMonthDate(new Date());
  };

  const openAddForm = () => {
    // A public pro profile is a client-facing surface. Never let a guest (or
    // another pro) create an appointment against that pro's calendar.
    if (publicProfile && userRole !== 'client') {
      const returnTo = `/pro/${proId}?tab=schedule`;
      router.push(`/login?redirect=${encodeURIComponent(returnTo)}`);
      return;
    }
    setAddOpen(true);
  };

  const headerLabel = view === 'week'
    ? (() => {
        const days = getWeekDays(weekStart);
        const s = days[0], e = days[6];
        if (s.getMonth() === e.getMonth()) {
          return `${MONTHS[s.getMonth()]} ${s.getDate()} – ${e.getDate()}, ${e.getFullYear()}`;
        }
        return `${MONTHS[s.getMonth()]} ${s.getDate()} – ${MONTHS[e.getMonth()]} ${e.getDate()}, ${e.getFullYear()}`;
      })()
    : `${MONTHS[monthDate.getMonth()]} ${monthDate.getFullYear()}`;

  return (
    <div className="flex flex-col h-full" data-testid="schedule-calendar">

      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <Button variant="outline" size="sm" onClick={goToday} className="font-semibold" data-testid="today-btn">Today</Button>
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={prev} data-testid="cal-prev"><ChevronLeft className="h-4 w-4" /></Button>
          <span className="text-sm font-bold min-w-[180px] text-center" data-testid="cal-header-label">{headerLabel}</span>
          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={next} data-testid="cal-next"><ChevronRight className="h-4 w-4" /></Button>
        </div>
        <div className="flex items-center gap-1 border rounded-lg p-0.5">
          <Button variant={view === 'week' ? 'default' : 'ghost'} size="sm" className="h-7 gap-1.5" onClick={() => setView('week')} data-testid="view-week-btn">
            <CalendarDays className="h-3.5 w-3.5" />Week
          </Button>
          <Button variant={view === 'month' ? 'default' : 'ghost'} size="sm" className="h-7 gap-1.5" onClick={() => setView('month')} data-testid="view-month-btn">
            <LayoutGrid className="h-3.5 w-3.5" />Month
          </Button>
        </div>
        <div className="ml-auto flex items-center gap-1.5">
          {!readOnly && (
            <Button size="sm" className="btn-primary h-8 gap-1.5" onClick={openAddForm} data-testid="add-appt-btn">
              <Plus className="h-3.5 w-3.5" />Add
            </Button>
          )}
          <RemindersBtn granted={notifGranted} onRequest={requestNotifPermission} />
        </div>
      </div>

      {/* Reminder banner */}
      {!remindersDismissed && reminders.length > 0 && (
        <ReminderBanner reminders={reminders} onDismiss={() => setRemindersDismissed(true)} />
      )}

      {/* Legend */}
      <div className="flex items-center gap-3 mb-2 flex-wrap">
        {Object.entries(STATUS_COLORS).map(([s, c]) => (
          <span key={s} className="flex items-center gap-1 text-xs text-muted-foreground capitalize">
            <span className={`h-2 w-2 rounded-full ${c.dot}`} />{s}
          </span>
        ))}
        {!readOnly && (
          <span className="ml-auto flex items-center gap-1 text-xs text-muted-foreground italic">
            <GripVertical className="h-3 w-3" />Drag to reschedule
          </span>
        )}
      </div>

      {/* Calendar body */}
      {loading ? (
        <div className="flex-1 flex items-center justify-center">
          <Calendar className="h-8 w-8 animate-pulse text-muted-foreground opacity-40" />
        </div>
      ) : view === 'week' ? (
        <WeekView
          weekStart={weekStart}
          appointments={appointments}
          onApptClick={setSelectedAppt}
          onReschedule={reschedule}
          readOnly={readOnly}
        />
      ) : (
        <MonthView
          monthDate={monthDate}
          appointments={appointments}
          onApptClick={setSelectedAppt}
          dragging={draggingMonth}
          onDropMonth={(appt, newDate) => {
            setDraggingMonth(null);
            reschedule(appt, newDate, appt.startTime, appt.endTime);
          }}
        />
      )}

      {/* Appointment detail drawer */}
      {selectedAppt && (
        <ApptDetail
          appt={selectedAppt}
          onClose={() => setSelectedAppt(null)}
          onStatusChange={(id, s) => { updateStatus(id, s); setSelectedAppt(null); }}
          readOnly={readOnly}
          userRole={userRole}
        />
      )}
      {/* Add schedule item form */}
      {addOpen && (
        <AddApptForm
          proId={proId}
          userId={userId}
          userName={userName}
          userRole={userRole}
          onClose={() => setAddOpen(false)}
          onCreated={loadAppts}
        />
      )}
    </div>
  );
}
