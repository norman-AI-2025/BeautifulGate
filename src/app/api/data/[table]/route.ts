import { after, NextRequest, NextResponse } from 'next/server';
import { DASHBOARD_CHANGE_TOPIC, getServerSupabase } from '@/lib/serverSupabase';
import { verifySessionToken, type SessionUser } from '@/lib/serverAuth';
import { groupBookingsIntoServices } from '@/lib/transitService';
import type { TransitBooking } from '@/types';
import { ALL_TRANSIT_SEATS, splitTransitSeats, transitDateKey, transitSlotKey } from '@/lib/transitCapacity';

const TABLES = new Set([
  'profiles', 'transit_bookings', 'card_products', 'card_work_logs',
  'vehicles', 'driver_leaves',
]);

type Row = Record<string, unknown>;
type Context = RouteContext<'/api/data/[table]'>;

function fail(status: number, message: string) {
  return NextResponse.json({ code: String(status), message }, { status });
}

function notifyDashboardChange(url: string, key: string, table: string, bookingId?: string) {
  after(async () => {
    try {
      const response = await fetch(new URL('/realtime/v1/api/broadcast', url), {
        method: 'POST',
        headers: {
          apikey: key,
          Authorization: `Bearer ${key}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messages: [{
            topic: DASHBOARD_CHANGE_TOPIC, event: 'changed', private: true, payload: { table, bookingId },
          }],
        }),
        signal: AbortSignal.timeout(2000),
      });
      if (!response.ok) console.warn('Dashboard notification rejected:', response.status);
    } catch (error) {
      console.warn('Dashboard notification failed:', error);
    }
  });
}

async function getContext(request: NextRequest, ctx: Context) {
  const { table } = await ctx.params;
  if (!TABLES.has(table)) return null;
  const client = getServerSupabase();
  if (!client) return null;
  const cookie = request.cookies.get('bg_session')?.value;
  const user = cookie ? await verifySessionToken(cookie) : null;
  return { table, client, user };
}

function cleanProfile(row: Row, user: SessionUser): Row {
  const withoutPassword = { ...row };
  delete withoutPassword.password_hash;
  const notes = typeof row.notes === 'string'
    ? row.notes.replace(/\[pwd:.+?\]\s?/g, '').trim()
    : row.notes;
  if (user.role === 'admin' || row.id === user.id) {
    return { ...withoutPassword, notes };
  }
  if (user.role === 'officer' && row.role === 'customer') {
    const { id, full_name, role, address, pickup_address, phone, ic_or_oku_number, mobility_type } = row;
    return { id, full_name, role, address, pickup_address, phone, ic_or_oku_number, mobility_type };
  }
  return {
    id: row.id,
    full_name: row.full_name,
    role: row.role,
    phone: row.role === 'driver' ? row.phone : '',
    email: '',
    ic_or_oku_number: '',
    mobility_type: row.mobility_type,
    driver_status: row.driver_status,
    assigned_vehicle_plate: row.assigned_vehicle_plate,
    avatar_url: row.avatar_url,
    is_approved: row.is_approved,
  };
}

function cleanBooking(row: Row, user: SessionUser, ownIc: string): Row {
  if (user.role !== 'customer' || row.booked_by === user.id || (ownIc && row.passenger_name === user.full_name &&
      String(row.oku_id || '').replace(/\D/g, '') === ownIc)) {
    return row;
  }
  // Other passengers' reservations are needed only for seat availability.
  return {
    id: row.id,
    date: row.date,
    appointment_time: row.appointment_time,
    status: row.status,
    assigned_space: row.assigned_space,
    vehicle_plate: row.vehicle_plate,
    passenger_name: '',
    oku_id: '',
    phone: '',
    pickup_address: '',
    hospital_name: '',
  };
}

export async function GET(request: NextRequest, ctx: Context) {
  const context = await getContext(request, ctx);
  if (!context) return fail(503, 'Data service is unavailable.');
  const { table, client, user } = context;
  if (!user) return fail(401, 'Sign in required.');

  const ownProfile = table === 'transit_bookings' && user.role === 'customer'
    ? client.from('profiles').select('ic_or_oku_number').eq('id', user.id).maybeSingle()
    : null;
  const idFilter = request.nextUrl.searchParams.get('id');
  const bookingQuery = client.from(table).select('*');
  const query = table === 'transit_bookings' && idFilter?.startsWith('eq.')
    ? bookingQuery.eq('id', idFilter.slice(3))
    : bookingQuery;
  const [{ data, error }, profile] = await Promise.all([query, ownProfile]);
  if (error) return fail(502, 'Database read failed.');
  let rows = (data || []) as Row[];

  if (table === 'profiles') rows = rows.map(row => cleanProfile(row, user));
  if (table === 'transit_bookings' && user.role === 'customer') {
    const ownIc = String(profile?.data?.ic_or_oku_number || '').replace(/\D/g, '');
    rows = rows.map(row => cleanBooking(row, user, ownIc));
  }
  if (table === 'card_work_logs' && user.role !== 'admin') {
    rows = user.role === 'customer' ? rows.filter(row => row.worker_id === user.id) : [];
  }
  if (table === 'driver_leaves' && user.role === 'customer') {
    rows = rows.map(row => ({ id: row.id, driver_id: row.driver_id, date: row.date,
      leave_date: row.leave_date, status: row.status }));
  }

  const ascending = table === 'vehicles';
  if (table !== 'card_products') {
    rows.sort((a, b) => {
      const comparison = String(a.created_at || '').localeCompare(String(b.created_at || ''));
      return ascending ? comparison : -comparison;
    });
  }
  return NextResponse.json(rows, { headers: { 'Cache-Control': 'no-store' } });
}

function objectRows(value: unknown): Row[] | null {
  const values = Array.isArray(value) ? value : [value];
  if (!values.length || values.some(item => !item || typeof item !== 'object' || Array.isArray(item))) return null;
  return values as Row[];
}

async function forward(
  request: NextRequest,
  table: string,
  payload: unknown,
  id?: string,
  insertOnly = false,
  assignedDriver?: string,
) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return fail(503, 'Data service is unavailable.');
  const target = new URL(`/rest/v1/${table}`, url);
  if (id) target.searchParams.set('id', `eq.${id}`);
  else if (request.method === 'POST' && !insertOnly) target.searchParams.set('on_conflict', 'id');
  if (assignedDriver !== undefined) target.searchParams.set('assigned_driver', `eq.${assignedDriver}`);
  const bookingPatch = table === 'transit_bookings' && request.method === 'PATCH';
  const prefer = request.headers.get('prefer') || 'return=minimal';
  const preferences = prefer.split(',').map(value => value.trim());
  const returnBooking = preferences.includes('return=representation');
  if (bookingPatch && !returnBooking) target.searchParams.set('select', 'id');

  const headers = new Headers({
    apikey: key,
    Authorization: `Bearer ${key}`,
    'Content-Type': 'application/json',
    Prefer: bookingPatch ? [...preferences.filter(value => !value.startsWith('return=')), 'return=representation'].join(',')
      : insertOnly ? 'return=minimal' : prefer,
  });
  const upstream = await fetch(target, {
    method: request.method,
    headers,
    body: request.method === 'DELETE' ? undefined : JSON.stringify(payload),
    cache: 'no-store',
  });
  const body = await upstream.text();
  if (upstream.ok) {
    if (bookingPatch && (!body || body.trim() === '[]')) return fail(404, 'Booking not found for this account.');
    notifyDashboardChange(url, key, table, bookingPatch ? id : undefined);
    if (bookingPatch && !returnBooking) return new Response(null, { status: 204 });
  }
  return new Response(body || null, {
    status: upstream.status,
    headers: { 'Content-Type': upstream.headers.get('content-type') || 'application/json' },
  });
}

export async function POST(request: NextRequest, ctx: Context) {
  const context = await getContext(request, ctx);
  if (!context) return fail(503, 'Data service is unavailable.');
  const { table, client, user } = context;
  const rows = objectRows(await request.json().catch(() => null));
  if (!rows) return fail(400, 'Invalid data.');

  if (table === 'profiles') {
    if (!user) return fail(401, 'Sign in required.');
    if (user.role === 'admin') return forward(request, table, rows.length === 1 ? rows[0] : rows);
    if (rows.length !== 1 || rows[0].id !== user.id) return fail(403, 'Not your profile.');
    const selfEditable = [
      'full_name', 'email', 'phone', 'ic_or_oku_number', 'address', 'pickup_address',
      'emergency_contact', 'emergency_phone', 'avatar_url', 'mobility_type',
      'beneficiary_type', 'welfare_number', 'driver_license', 'updated_at',
    ];
    const changes = Object.fromEntries(Object.entries(rows[0]).filter(([key]) => selfEditable.includes(key)));
    const { data, error } = await client.from('profiles').update(changes).eq('id', user.id)
      .select('id').maybeSingle();
    if (error) return NextResponse.json({ code: error.code, message: 'Profile update was rejected.' }, { status: 400 });
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (data && url && key) notifyDashboardChange(url, key, table);
    return data ? new Response(null, { status: 204 }) : fail(404, 'Profile not found.');
  }

  if (!user) return fail(401, 'Sign in required.');
  if (table === 'transit_bookings' && user.role === 'customer') {
    const { data: profile } = await client.from('profiles').select('ic_or_oku_number,phone')
      .eq('id', user.id).maybeSingle();
    const ownIc = String(profile?.ic_or_oku_number || '').replace(/\D/g, '');
    if (!ownIc || rows.some(row => row.status !== 'pending' ||
      (row.passenger_relationship == null
        ? String(row.oku_id || '').replace(/\D/g, '') !== ownIc || row.passenger_name !== user.full_name
        : !['family', 'friend'].includes(String(row.passenger_relationship)) ||
          typeof row.passenger_name !== 'string' || !row.passenger_name.trim()))) {
      return fail(403, 'Booking must belong to your account.');
    }
    rows.forEach(row => { row.oku_id = profile?.ic_or_oku_number; row.phone = profile?.phone || ''; });
  } else if (table === 'transit_bookings' && user.role === 'officer') {
    if (rows.some(row => row.status !== 'pending')) return fail(403, 'New bookings must be pending.');
  } else if (table === 'driver_leaves' && user.role === 'driver') {
    if (rows.some(row => row.driver_id !== user.id)) return fail(403, 'Not your leave request.');
    rows.forEach(row => { row.status = 'pending'; row.approved_by = null; });
  } else if (user.role !== 'admin') {
    return fail(403, 'Not permitted.');
  }
  if (table === 'transit_bookings') {
    rows.forEach(row => {
      delete row.booked_by;
      if (row.passenger_relationship === 'family' || row.passenger_relationship === 'friend') row.booked_by = user.id;
    });
    const requested = new Map<string, Set<string>>();
    for (const row of rows) {
      const key = transitSlotKey(String(row.date || ''), String(row.appointment_time || ''));
      const seats = splitTransitSeats(String(row.assigned_space || ''));
      if (!key || seats.some(seat => !ALL_TRANSIT_SEATS.has(seat))) {
        return fail(400, 'Choose a valid time and seat.');
      }
      const occupied = requested.get(key) ?? new Set<string>();
      for (const seat of seats) {
        if (occupied.has(seat)) return fail(409, 'A seat was selected more than once for this time.');
        occupied.add(seat);
      }
      requested.set(key, occupied);
    }
    const years = [...new Set([...requested.keys()].map(key => key.slice(0, 4)))];
    for (const year of years) {
      const pageSize = 500;
      for (let offset = 0; ; offset += pageSize) {
        const { data, error } = await client.from(table).select('date,appointment_time,assigned_space')
          .ilike('date', `%${year}%`).neq('status', 'declined').order('id').range(offset, offset + pageSize - 1);
        if (error) return fail(502, 'Could not verify seat availability.');
        for (const booking of data) {
          const seats = requested.get(transitSlotKey(booking.date, booking.appointment_time));
          if (seats && splitTransitSeats(booking.assigned_space).some(seat => seats.has(seat))) {
            return fail(409, 'A seat was just booked for this time. Choose another available seat or slot.');
          }
        }
        if (data.length < pageSize) break;
      }
    }
  }
  return forward(request, table, rows.length === 1 ? rows[0] : rows,
    undefined, table === 'transit_bookings' || table === 'driver_leaves' || table === 'card_work_logs');
}

async function writeExisting(request: NextRequest, ctx: Context) {
  const context = await getContext(request, ctx);
  if (!context) return fail(503, 'Data service is unavailable.');
  const { table, client, user } = context;
  if (!user) return fail(401, 'Sign in required.');
  const idFilter = request.nextUrl.searchParams.get('id');
  if (!idFilter?.startsWith('eq.') || idFilter.length < 4) return fail(400, 'A record ID is required.');
  const id = idFilter.slice(3);
  if (request.method === 'PATCH' && table === 'transit_bookings' && user.role !== 'customer') {
    const changes = await request.json().catch(() => null);
    if (!changes || typeof changes !== 'object' || Array.isArray(changes)) return fail(400, 'Invalid data.');
    if ('date' in changes || 'appointment_time' in changes) {
      if (user.role !== 'admin' && user.role !== 'officer') return fail(403, 'Not permitted.');
      if (Object.keys(changes).some(key => !['date', 'appointment_time', 'return_id', 'return_time'].includes(key))) return fail(400, 'Only schedule fields may be changed.');
      return reschedule(request, client, id, changes);
    }
    if (user.role === 'officer') return fail(403, 'Not permitted.');
    const allowed = new Set(['status', 'rating_feedback', 'updated_at']);
    if (user.role === 'driver' && Object.keys(changes).some(key => !allowed.has(key))) return fail(403, 'Not permitted.');
    // Confirm ownership in the same database operation that writes the status.
    return forward(request, table, changes, id, false, user.role === 'driver' ? user.full_name : undefined);
  }
  const { data: existing, error } = await client.from(table).select('*').eq('id', id).maybeSingle();
  if (error || !existing) return fail(404, 'Record not found.');
  const row = existing as Row;

  if (request.method === 'DELETE') {
    if (user.role !== 'admin' || !['profiles', 'card_products'].includes(table)) return fail(403, 'Not permitted.');
    return forward(request, table, null, id);
  }

  const payload = await request.json().catch(() => null);
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return fail(400, 'Invalid data.');
  const changes = payload as Row;
  if (user.role !== 'admin') {
    if (table === 'transit_bookings' && user.role === 'customer') {
      const { data: profile } = await client.from('profiles').select('ic_or_oku_number')
        .eq('id', user.id).maybeSingle();
      const profileIc = String(profile?.ic_or_oku_number || '').replace(/\D/g, '');
      if (row.booked_by !== user.id && (!profileIc || row.passenger_name !== user.full_name ||
          String(row.oku_id || '').replace(/\D/g, '') !== profileIc)) return fail(403, 'Not your booking.');
      const allowed = new Set(['rating', 'rating_feedback', 'donation_amount', 'donation_method',
        'donation_status', 'donation_recorded_at', 'updated_at']);
      if (Object.keys(changes).some(key => !allowed.has(key))) return fail(403, 'Not permitted.');
    } else {
      return fail(403, 'Not permitted.');
    }
  }
  return forward(request, table, changes, id);
}

async function reschedule(request: NextRequest, client: NonNullable<ReturnType<typeof getServerSupabase>>, id: string, changes: Row) {
  const date = String(changes.date || '');
  const time = String(changes.appointment_time || '');
  const parsed = new Date(`${date}T00:00:00+08:00`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(parsed.getTime()) ||
      new Date(parsed.getTime() + 28_800_000).toISOString().slice(0, 10) !== date) {
    return fail(400, 'Choose a future service date and time.');
  }
  const { data: booking, error } = await client.from('transit_bookings').select('*').eq('id', id).maybeSingle();
  if (error || !booking) return fail(404, 'Booking not found.');

  const linkedId = (feedback: string | null) => /"linked_booking_id"\s*:\s*"([^"]+)"/.exec(feedback || '')?.[1];
  const link = linkedId(booking.rating_feedback);
  const filters = [`date.ilike.*${date.slice(0, 4)}*`];
  const oldYear = transitDateKey(booking.date).slice(0, 4);
  if (/^\d{4}$/.test(oldYear) && oldYear !== date.slice(0, 4)) filters.push(`date.ilike.*${oldYear}*`);
  const filterId = /^[a-zA-Z0-9-]+$/;
  if (filterId.test(id)) filters.push(`rating_feedback.like.*${id}*`);
  if (link && filterId.test(link)) filters.push(`id.eq.${link}`);

  const [leaves, vehicles] = await Promise.all([
    client.from('driver_leaves').select('*').eq('status', 'approved'),
    client.from('vehicles').select('*').eq('status', 'maintenance'),
  ]);
  if (leaves.error || vehicles.error) {
    console.error('Reschedule service availability lookup failed:', leaves.error?.code, vehicles.error?.code);
    return fail(502, 'Could not verify availability.');
  }
  if (leaves.data.some(row => (row.date || row.leave_date) === date) ||
      vehicles.data.some(row => !row.maintenance_start_date || (date >= row.maintenance_start_date && date <= (row.maintenance_end_date || row.maintenance_start_date)))) {
    return fail(409, 'Service is unavailable on that date.');
  }

  const departures = [];
  const pageSize = 500;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await client.from('transit_bookings')
      .select('id,date,appointment_time,assigned_space,rating_feedback,status,updated_at,passenger_name,phone,hospital_name,clinic_department,created_at')
      .or(filters.join(',')).order('created_at', { ascending: false }).order('id').range(offset, offset + pageSize - 1);
    if (error) {
      console.error('Reschedule departure availability lookup failed:', error.code);
      return fail(502, 'Could not verify availability.');
    }
    departures.push(...data);
    if (data.length < pageSize) break;
  }
  if (!departures.some(row => row.id === id)) departures.push(booking);
  const services = groupBookingsIntoServices(departures.map(row => ({
    ...row,
    passenger_id: row.id,
    journey_type: row.rating_feedback?.includes('[journey:return]') ? 'return' : undefined,
    linked_booking_id: linkedId(row.rating_feedback),
  } as TransitBooking)));
  const service = services.find(item => item.outbound.id === id || item.returnLeg?.id === id);
  const outbound = departures.find(row => row.id === service?.outbound.id) ?? booking;
  const returnTrip = service?.isRoundtrip ? departures.find(row => row.id === service.returnLeg?.id) : undefined;

  if ((changes.return_id !== undefined || changes.return_time !== undefined) &&
      (!returnTrip || changes.return_id !== returnTrip.id || typeof changes.return_time !== 'string' || id !== outbound.id)) {
    return fail(409, 'The linked trips have changed. Refresh and try again.');
  }
  const trips = returnTrip
    ? [
        { row: outbound, time: id === outbound.id ? time : outbound.appointment_time },
        { row: returnTrip, time: id === returnTrip.id ? time : String(changes.return_time ?? returnTrip.appointment_time) },
      ]
    : [{ row: booking, time }];
  const minutes = (value: string) => Number(transitSlotKey(date, value).split(':')[1]);
  for (const trip of trips) {
    if (!['pending', 'approved'].includes(trip.row.status) ||
        /"dispatch_status"\s*:\s*"(?!approved")/.test(trip.row.rating_feedback || '')) {
      return fail(409, 'Only pending or approved trips can be rescheduled.');
    }
    const minute = minutes(trip.time);
    if (!/^(0[1-9]|1[0-2]):(00|30) (AM|PM)$/.test(trip.time) ||
        !Number.isFinite(minute) || minute < 390 || minute > 960 || parsed.getTime() + minute * 60_000 <= Date.now()) {
      return fail(400, 'Choose a future service date and time.');
    }
  }
  if (returnTrip && minutes(trips[1].time) <= minutes(trips[0].time)) {
    return fail(409, 'Return must be after the outbound trip.');
  }
  const tripIds = new Set(trips.map(trip => trip.row.id));
  for (const trip of trips) {
    const seats = splitTransitSeats(trip.row.assigned_space);
    if (departures.some(row => !tripIds.has(row.id) && row.status !== 'declined' &&
        transitSlotKey(row.date, row.appointment_time) === transitSlotKey(date, trip.time) &&
        splitTransitSeats(row.assigned_space).some(seat => seats.includes(seat)))) {
      return fail(409, 'The assigned seats are not available at that time.');
    }
  }
  if (!returnTrip) {
    return forward(request, 'transit_bookings', { date, appointment_time: time, updated_at: new Date().toISOString() }, id);
  }

  // Move the return first if the outbound needs its old slot.
  if (transitSlotKey(date, trips[0].time) === transitSlotKey(returnTrip.date, returnTrip.appointment_time)) trips.reverse();
  const { error: updateError } = await client.rpc('reschedule_transit_pair', {
    service_date: date,
    trips: trips.map(trip => ({ id: trip.row.id, time: trip.time, version: trip.row.updated_at })),
  });
  if (updateError) {
    if (updateError.code === 'PGRST202' || updateError.code === '42883') {
      return fail(503, 'Round-trip rescheduling is not enabled on the database yet.');
    }
    if (['23505', '23514', '40001'].includes(updateError.code)) {
      return fail(409, 'The trips or assigned seats have changed. Refresh and try again.');
    }
    console.error('Round-trip reschedule failed:', updateError.code);
    return fail(502, 'Could not update the schedule.');
  }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (url && key) notifyDashboardChange(url, key, 'transit_bookings');
  return new NextResponse(null, { status: 204 });
}

export async function PATCH(request: NextRequest, ctx: Context) {
  return writeExisting(request, ctx);
}

export async function DELETE(request: NextRequest, ctx: Context) {
  return writeExisting(request, ctx);
}
