import { after, NextRequest, NextResponse } from 'next/server';
import { DASHBOARD_CHANGE_TOPIC, getServerSupabase } from '@/lib/serverSupabase';
import { verifySessionToken, type SessionUser } from '@/lib/serverAuth';
import { ALL_TRANSIT_SEATS, splitTransitSeats, transitSlotKey } from '@/lib/transitCapacity';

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
  if (user.role !== 'customer' || (ownIc && row.passenger_name === user.full_name &&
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
    if (!user) {
      if (rows.length !== 1 || !['customer', 'driver'].includes(String(rows[0].role)) ||
          typeof rows[0].id !== 'string' || typeof rows[0].email !== 'string' ||
          typeof rows[0].password_hash !== 'string') return fail(403, 'Invalid registration.');
      const { data: existing } = await client.from('profiles').select('id')
        .eq('email', rows[0].email).maybeSingle();
      if (existing) return fail(409, 'Account already exists.');
      const profile = { ...rows[0], role: rows[0].role,
        is_approved: rows[0].role === 'customer', password_hash: rows[0].password_hash };
      return forward(request, table, profile, undefined, true);
    }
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
    const { data: profile } = await client.from('profiles').select('ic_or_oku_number')
      .eq('id', user.id).maybeSingle();
    const ownIc = String(profile?.ic_or_oku_number || '').replace(/\D/g, '');
    if (!ownIc || rows.some(row => String(row.oku_id || '').replace(/\D/g, '') !== ownIc ||
        row.passenger_name !== user.full_name || row.status !== 'pending')) {
      return fail(403, 'Booking must belong to your account.');
    }
  } else if (table === 'driver_leaves' && user.role === 'driver') {
    if (rows.some(row => row.driver_id !== user.id)) return fail(403, 'Not your leave request.');
    rows.forEach(row => { row.status = 'pending'; row.approved_by = null; });
  } else if (user.role !== 'admin') {
    return fail(403, 'Not permitted.');
  }
  if (table === 'transit_bookings') {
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
      if (!profileIc || row.passenger_name !== user.full_name ||
          String(row.oku_id || '').replace(/\D/g, '') !== profileIc) return fail(403, 'Not your booking.');
      const allowed = new Set(['rating', 'rating_feedback', 'donation_amount', 'donation_method',
        'donation_status', 'donation_recorded_at', 'updated_at']);
      if (Object.keys(changes).some(key => !allowed.has(key))) return fail(403, 'Not permitted.');
    } else {
      return fail(403, 'Not permitted.');
    }
  }
  return forward(request, table, changes, id);
}

export async function PATCH(request: NextRequest, ctx: Context) {
  return writeExisting(request, ctx);
}

export async function DELETE(request: NextRequest, ctx: Context) {
  return writeExisting(request, ctx);
}
