'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { CalendarClock, Check, ChevronDown } from 'lucide-react';
import { useLanguage } from '@/context/LanguageContext';
import { transitDateKey, transitSlotKey } from '@/lib/transitCapacity';
import type { TransitBooking, TransitService } from '@/types';
import { TIME_SLOTS_TABLE } from './WeeklyTimetable';

function timeFor(booking: TransitBooking) {
  const key = transitSlotKey(booking.date, booking.appointment_time);
  return TIME_SLOTS_TABLE.find(slot => transitSlotKey(booking.date, slot) === key)
    ?.split(' - ')[0].toUpperCase() || '';
}

export function TransitReschedule({ service, constrainDateField = false }: {
  service: TransitService;
  constrainDateField?: boolean;
}) {
  const booking = service.outbound;
  const returnTrip = service.isRoundtrip ? service.returnLeg : undefined;
  const { t } = useLanguage();
  const formId = useId();
  const editButton = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState(false);
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [returnTime, setReturnTime] = useState('');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (!saved) return;
    const timer = window.setTimeout(() => {
      setSaved(false);
      setMessage('');
    }, 5000);
    return () => window.clearTimeout(timer);
  }, [saved]);

  if ([booking, ...(returnTrip ? [returnTrip] : [])].some(trip => !['pending', 'approved'].includes(trip.status))) return null;
  const label = t('bookingFlow.editSchedule', 'Edit date and time');
  const Icon = saved ? Check : CalendarClock;

  return (
    <div className="space-y-2 text-sm">
      <div className={`max-w-full rounded-xl border ${saved ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-orange-200 bg-orange-50 text-orange-900'} ${open ? 'w-full' : 'w-fit'}`}>
        <button ref={editButton} type="button" aria-label={saved ? label : undefined} aria-expanded={open} aria-controls={open ? formId : undefined} aria-disabled={saving} className={`flex min-h-11 w-full min-w-11 items-center gap-2 rounded-xl px-3.5 py-2 text-left font-semibold motion-safe:transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 ${saved ? 'justify-center hover:bg-emerald-100 focus-visible:outline-emerald-700' : 'hover:bg-orange-100 focus-visible:outline-orange-700'}`} onClick={() => {
          if (saving) return;
          if (!open) {
            const day = transitDateKey(booking.date);
            setDate(day);
            setTime(timeFor(booking));
            setReturnTime(returnTrip ? timeFor(returnTrip) : '');
            setMessage('');
            setSaved(false);
          }
          setOpen(!open);
        }}>
          <Icon aria-hidden="true" className={`size-4 shrink-0 ${saved ? 'text-emerald-700' : 'text-orange-700'}`} />
          {!saved && label}
          {open && <ChevronDown aria-hidden="true" className="ml-auto size-4 shrink-0 rotate-180" />}
        </button>
        {open && <form id={formId} className={`grid gap-3 border-t border-orange-200 px-3.5 py-3 sm:grid-cols-[repeat(auto-fit,minmax(min(100%,8rem),1fr))] sm:items-end ${constrainDateField ? 'min-w-0 grid-cols-1' : ''}`} onSubmit={async event => {
          event.preventDefault();
          if (saving) return;
          setSaving(true);
          setMessage('');
          try {
            const response = await fetch(`/api/data/transit_bookings?id=eq.${encodeURIComponent(booking.id)}`, {
              method: 'PATCH', headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ date, appointment_time: time, ...(returnTrip && { return_id: returnTrip.id, return_time: returnTime }) }),
            });
            if (!response.ok) {
              const result = await response.json().catch(() => null);
              throw new Error(result?.message || '');
            }
            setMessage(t('bookingFlow.scheduleSaved', 'Schedule updated.'));
            setSaved(true);
            setOpen(false);
            editButton.current?.focus();
          } catch (error) {
            setMessage((error instanceof Error && error.message) || t('bookingFlow.scheduleFailed', 'Could not update the schedule.'));
          } finally {
            setSaving(false);
          }
        }}>
          <label className={`grid min-w-0 gap-1 font-medium ${constrainDateField ? 'grid-cols-1' : ''}`}>
            {t('bookingFlow.stepDate', 'Date')}
            <input
              className={`apple-input w-full min-w-0 ${constrainDateField ? 'block box-border max-w-full appearance-none [&::-webkit-date-and-time-value]:min-w-0 [&::-webkit-date-and-time-value]:text-left' : ''}`}
              required
              type="date"
              value={date}
              onChange={event => setDate(event.target.value)}
            />
          </label>
          <label className="grid min-w-0 gap-1 font-medium">{returnTrip ? t('admin.goTrip', 'Outbound trip') : t('bookingFlow.stepTimes', 'Time')}<select className="apple-input w-full min-w-0" required value={time} onChange={event => setTime(event.target.value)}>
            <option value="">—</option>
            {TIME_SLOTS_TABLE.map(slot => slot.split(' - ')[0].toUpperCase()).map(slot => <option key={slot}>{slot}</option>)}
          </select></label>
          {returnTrip && <label className="grid min-w-0 gap-1 font-medium">
            {t('admin.returnTrip', 'Return trip')}
            <select className="apple-input w-full min-w-0" required value={returnTime} onChange={event => setReturnTime(event.target.value)}>
              <option value="">—</option>
              {TIME_SLOTS_TABLE.map(slot => slot.split(' - ')[0].toUpperCase()).map(slot => <option key={slot}>{slot}</option>)}
            </select>
          </label>}
          <button disabled={saving} className="min-h-11 rounded-xl bg-orange-700 px-4 py-2 font-semibold text-white hover:bg-orange-800 disabled:opacity-50">{t('common.save', 'Save')}</button>
        </form>}
      </div>
      <p role="status" className={saved || !message ? 'sr-only' : undefined}>{message}</p>
    </div>
  );
}
