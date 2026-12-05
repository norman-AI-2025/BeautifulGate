import type { AssignedSpace } from '@/types';

export const SEAT_TYPES = ['passenger', 'wheelchair'] as const;
export type SeatType = typeof SEAT_TYPES[number];

export const TRANSIT_SEATS: Record<SeatType, AssignedSpace[]> = {
  passenger: [
    'Row 1: Front Passenger Seat',
    'Row 2: Passenger Seat 1',
    'Row 2: Passenger Seat 2',
    'Row 2: Passenger Seat 3',
    'Row 2: Passenger Seat 4',
  ],
  wheelchair: ['Row 3: Wheelchair Bay 1', 'Row 3: Wheelchair Bay 2'],
};

export const ALL_TRANSIT_SEATS = new Set<string>(Object.values(TRANSIT_SEATS).flat());

export function splitTransitSeats(spaces: string): string[] {
  return spaces.split('+').map(space => space.trim());
}

export function transitDateKey(value?: string): string {
  const date = value?.trim() || '';
  const iso = date.match(/^\d{4}-\d{2}-\d{2}/);
  if (iso) return iso[0];
  const legacy = date.match(/\b(\d{1,2})\s+([a-z]{3})\s+(\d{4})\b/i);
  if (!legacy) return '';
  const month = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ').indexOf(legacy[2].toLowerCase()) + 1;
  return month ? `${legacy[3]}-${String(month).padStart(2, '0')}-${legacy[1].padStart(2, '0')}` : '';
}

export function transitSlotKey(date: string | undefined, time: string): string {
  const day = transitDateKey(date);
  const start = time.trim().match(/^(\d{1,2}):(\d{2})\s*(am|pm)?/i);
  if (!day || !start) return '';
  const hours = Number(start[1]);
  const minutes = Number(start[2]);
  const period = start[3]?.toLowerCase();
  if (minutes > 59 || (period ? hours < 1 || hours > 12 : hours > 23)) return '';
  const hour24 = period ? hours % 12 + (period === 'pm' ? 12 : 0) : hours;
  return `${day}:${hour24 * 60 + minutes}`;
}
