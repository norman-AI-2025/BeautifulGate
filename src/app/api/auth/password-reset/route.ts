import { NextRequest, NextResponse } from 'next/server';
import { getServerSupabase } from '@/lib/serverSupabase';
import { checkRateLimit, recordFailedAttempt, secureHashPassword, verifySessionToken } from '@/lib/serverAuth';

const fail = (status: number) => NextResponse.json({ success: false }, { status });
const ok = () => NextResponse.json({ success: true });

async function isAdmin(request: NextRequest) {
  const token = request.cookies.get('bg_session')?.value;
  return !!token && (await verifySessionToken(token))?.role === 'admin';
}

export async function POST(request: NextRequest) {
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    request.headers.get('x-real-ip') || 'unknown';
  const rateKey = `password-reset:${ip}`;
  if (!checkRateLimit(rateKey, 5, 300000).allowed) return fail(429);
  const body = await request.json().catch(() => null);
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (email.length > 254 || !/^[^\s@%]+@[^\s@%]+\.[^\s@%]+$/.test(email)) return fail(400);
  const db = getServerSupabase();
  if (!db) return fail(503);
  recordFailedAttempt(rateKey, 300000);
  const { error } = await db.rpc('request_profile_recovery', { account_email: email });
  if (error) return fail(503);
  // The public response never confirms that an account exists.
  return ok();
}

export async function GET(request: NextRequest) {
  if (!(await isAdmin(request))) return fail(403);
  const db = getServerSupabase();
  if (!db) return fail(503);
  const { data, error } = await db.from('profile_recovery')
    .select('profile_id, requested_at, last_login_at, profiles!inner(full_name, email, phone)')
    .not('requested_at', 'is', null).is('completed_at', null).order('requested_at');
  if (error) return fail(503);
  return NextResponse.json(data, { headers: { 'Cache-Control': 'no-store' } });
}

export async function PATCH(request: NextRequest) {
  if (!(await isAdmin(request))) return fail(403);
  const db = getServerSupabase();
  if (!db) return fail(503);
  const body = await request.json().catch(() => null);
  if (typeof body?.id !== 'string' || typeof body.requestedAt !== 'string' ||
      !Number.isFinite(Date.parse(body.requestedAt))) return fail(400);
  if (body.sent === true) {
    const { data, error } = await db.from('profile_recovery').update({ whatsapp_sent_at: new Date().toISOString() })
      .eq('profile_id', body.id).eq('requested_at', body.requestedAt)
      .not('completed_at', 'is', null).select('profile_id').maybeSingle();
    return error ? fail(503) : data ? ok() : fail(409);
  }
  if (typeof body.password !== 'string' || body.password.length < 12 ||
      body.password.length > 128 || body.password !== body.confirmation) return fail(400);
  const { data, error } = await db.rpc('complete_profile_recovery', {
    target_id: body.id, request_time: body.requestedAt, new_hash: await secureHashPassword(body.password),
  });
  return error ? fail(503) : data ? ok() : fail(409);
}
