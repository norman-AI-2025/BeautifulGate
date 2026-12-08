'use client';

import { useState } from 'react';
import { useLanguage } from '@/context/LanguageContext';
import { transitDateKey, transitSlotKey } from '@/lib/transitCapacity';
import type { TransitBooking } from '@/types';
import { TIME_SLOTS_TABLE } from './WeeklyTimetable';

export function TransitReschedule({ booking }: { booking: TransitBooking }) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  if (booking.status !== 'pending' && booking.status !== 'approved') return null;
  const label = t('bookingFlow.editSchedule', 'Edit date and time');

  return (
    <div className="space-y-2 text-sm">
      <button type="button" aria-expanded={open} className="rounded-lg border border-neutral-300 px-3 py-2 font-semibold" onClick={() => {
        if (!open) {
          const day = transitDateKey(booking.date);
          setDate(day);
          const slot = TIME_SLOTS_TABLE.find(item => transitSlotKey(day, item) === transitSlotKey(day, booking.appointment_time));
          setTime(slot?.split(' - ')[0].toUpperCase() || '');
          setMessage('');
        }
        setOpen(!open);
      }}>{label}</button>
      {open && <form className="flex flex-wrap items-end gap-2" onSubmit={async event => {
        event.preventDefault();
        if (saving) return;
        setSaving(true);
        setMessage('');
        try {
          const response = await fetch(`/api/data/transit_bookings?id=eq.${encodeURIComponent(booking.id)}`, {
            method: 'PATCH', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ date, appointment_time: time }),
          });
          if (!response.ok) {
            const result = await response.json().catch(() => null);
            throw new Error(result?.message || '');
          }
          setMessage(t('bookingFlow.scheduleSaved', 'Schedule updated.'));
          setOpen(false);
        } catch (error) {
          setMessage((error instanceof Error && error.message) || t('bookingFlow.scheduleFailed', 'Could not update the schedule.'));
        } finally {
          setSaving(false);
        }
      }}>
        <label className="grid gap-1">{t('bookingFlow.stepDate', 'Date')}<input className="rounded-lg border p-2" required type="date" value={date} onChange={event => setDate(event.target.value)} /></label>
        <label className="grid gap-1">{t('bookingFlow.stepTimes', 'Time')}<select className="rounded-lg border p-2" required value={time} onChange={event => setTime(event.target.value)}>
          <option value="">—</option>
          {TIME_SLOTS_TABLE.map(slot => slot.split(' - ')[0].toUpperCase()).map(slot => <option key={slot}>{slot}</option>)}
        </select></label>
        <button disabled={saving} className="rounded-lg bg-slate-800 px-3 py-2 font-semibold text-white disabled:opacity-50">{t('common.save', 'Save')}</button>
      </form>}
      {message && <p role="status">{message}</p>}
    </div>
  );
}
