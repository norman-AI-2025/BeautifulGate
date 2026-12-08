import { NextRequest, NextResponse } from 'next/server';
import { formatICNumber, formatPhoneNumber } from '@/lib/formatters';
import { secureHashPassword, signSessionToken, verifySessionToken } from '@/lib/serverAuth';
import { getServerSupabase } from '@/lib/serverSupabase';
import { disabilityLabels } from '@/lib/disabilityOptions';

export async function POST(request: NextRequest) {
  const fail = (status: number, error: string) => NextResponse.json({ error }, { status });
  const token = request.cookies.get('bg_session')?.value;
  if (token && await verifySessionToken(token)) return fail(409, 'already_signed_in');
  const body = await request.json().catch(() => null);
  const field = (key: string) => typeof body?.[key] === 'string' ? body[key].trim() as string : '';
  const email = field('email').toLowerCase();
  const role = field('role');
  const fullName = field('full_name');
  const ic = formatICNumber(field('ic_or_oku_number'));
  const phone = formatPhoneNumber(field('phone'));
  const beneficiaryType = field('beneficiary_type');
  const welfare = field('welfare_number');
  const mobility = field('mobility_type');
  const password = typeof body?.password === 'string' ? body.password : '';

  if (!fullName || !ic || !phone || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      (role !== 'customer' && role !== 'driver') || !password || password.length > 1024 ||
      (role === 'customer' && (!Object.hasOwn(disabilityLabels, mobility) ||
        !['resident', 'daycare', 'non_resident'].includes(beneficiaryType) ||
        (beneficiaryType !== 'non_resident' && !welfare)))) return fail(400, 'invalid_registration');

  try {
    const db = getServerSupabase();
    if (!db) {
      console.error('Registration database client is not configured.');
      return fail(503, 'signup_unavailable');
    }
    const escaped = email.replace(/[\\%_]/g, '\\$&');
    const existing = await db.from('profiles').select('id').ilike('email', escaped).limit(1).maybeSingle();
    if (existing.error) {
      console.error('Registration profile lookup failed:', existing.error.code || existing.status);
      return fail(503, 'signup_unavailable');
    }
    if (existing.data) return fail(409, 'account_exists');

    const user = {
      id: `user-${crypto.randomUUID()}`, full_name: fullName, ic_or_oku_number: ic, phone, email, role,
      mobility_type: role === 'driver' ? 'None' : mobility,
      is_approved: role === 'customer',
      ...(role === 'customer' ? { beneficiary_type: beneficiaryType, welfare_number: welfare || null } : { driver_status: 'standby' }),
    };
    const [passwordHash, session] = await Promise.all([
      secureHashPassword(password),
      signSessionToken({ id: user.id, email, full_name: fullName, role }),
    ]);
    const { error } = await db.from('profiles').insert({ ...user, password_hash: passwordHash });
    if (error) {
      if (error.code === '23505') return fail(409, 'account_exists');
      console.error('Registration insert failed:', error.code);
      return fail(503, 'signup_unavailable');
    }
    const response = NextResponse.json({ user }, { status: 201 });
    response.cookies.set('bg_session', session, {
      httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax',
      path: '/', maxAge: 7 * 24 * 60 * 60,
    });
    return response;
  } catch (error) {
    // Avoid logging registration details or credential values.
    console.error('Registration request failed:', error instanceof Error ? error.name : 'unknown error');
    return fail(503, 'signup_unavailable');
  }
}
