import { NextRequest, NextResponse } from 'next/server';
import { getServerSupabase } from '@/lib/serverSupabase';
import {
  checkRateLimit,
  recordFailedAttempt,
  clearRateLimit,
  verifyPasswordMatch,
  signSessionToken,
} from '@/lib/serverAuth';
import { Profile } from '@/types';

export async function POST(request: NextRequest) {
  try {
    const ip =
      request.headers.get('x-forwarded-for')?.split(',')[0].trim() ||
      request.headers.get('x-real-ip') ||
      '127.0.0.1';

    // 1. Rate Limiting Check (Max 5 failed attempts per 5 minutes per IP)
    const rateCheck = checkRateLimit(ip, 5, 5 * 60 * 1000);
    if (!rateCheck.allowed) {
      return NextResponse.json(
        {
          success: false,
          error: 'too_many_attempts',
          message: `Too many failed login attempts. Please wait ${rateCheck.resetSeconds} seconds before trying again.`,
        },
        { status: 429 }
      );
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body.email !== 'string' || typeof body.password !== 'string') {
      return NextResponse.json(
        { success: false, error: 'invalid_payload', message: 'Email and password are required.' },
        { status: 400 }
      );
    }

    const email = body.email.trim().toLowerCase();
    const password = body.password;

    if (!email || !password) {
      return NextResponse.json(
        { success: false, error: 'missing_credentials', message: 'Please enter both email and password.' },
        { status: 400 }
      );
    }

    // 2. Fetch User Record from Supabase
    let matchedProfile: Profile | null = null;
    let storedPasswordHash: string | undefined = undefined;

    const serverSupabase = getServerSupabase();
    if (!serverSupabase) {
      console.error('Login database client is not configured.');
      return NextResponse.json({ success: false, error: 'server_error' }, { status: 503 });
    }
    const { data, error } = await serverSupabase
        .from('profiles')
        .select('*')
        .ilike('email', email)
        .limit(1)
        .maybeSingle();

    if (error) {
      console.error('Login profile lookup failed:', error);
      return NextResponse.json({ success: false, error: 'server_error' }, { status: 503 });
    }
    if (data) {
        matchedProfile = data as Profile;

        // Extract password hash from column or from notes tag if stored there
        storedPasswordHash = data.password_hash;
        if (!storedPasswordHash && data.notes) {
          const pwdMatch = data.notes.match(/\[pwd:(.+?)\]/);
          if (pwdMatch) {
            storedPasswordHash = pwdMatch[1];
          }
        }
    }

    if (!matchedProfile) {
      recordFailedAttempt(ip);
      return NextResponse.json(
        {
          success: false,
          error: 'account_not_found',
          message: 'No account found with this email address.',
          remainingAttempts: Math.max(0, rateCheck.remaining - 1),
        },
        { status: 401 }
      );
    }

    if (!storedPasswordHash) {
      return NextResponse.json(
        { success: false, error: 'password_not_set' },
        { status: 403 }
      );
    }

    // 4. Verify Password Cryptographically
    const isPasswordValid = await verifyPasswordMatch(
      password,
      storedPasswordHash,
    );

    if (!isPasswordValid) {
      recordFailedAttempt(ip);
      return NextResponse.json(
        {
          success: false,
          error: 'invalid_password',
          message: 'Incorrect password. Please try again.',
          remainingAttempts: Math.max(0, rateCheck.remaining - 1),
        },
        { status: 401 }
      );
    }

    // Successful login: reset failed attempts
    clearRateLimit(ip);
    const { error: loginTrackingError } = await serverSupabase.from('profile_recovery').upsert({
      profile_id: matchedProfile.id,
      last_login_at: new Date().toISOString(),
    }, { onConflict: 'profile_id' });
    if (loginTrackingError) console.warn('Last login tracking unavailable:', loginTrackingError.code);

    // 5. Generate Signed Session Token (JWT-like HMAC-SHA256)
    const sessionToken = await signSessionToken({
      id: matchedProfile.id,
      email: matchedProfile.email,
      full_name: matchedProfile.full_name,
      role: matchedProfile.role,
    });

    // 6. Return Safe Profile (STRIP password_hash and internal credential notes)
    const safeUser: Profile = {
      ...matchedProfile,
      password_hash: undefined,
      notes: matchedProfile.notes
        ? matchedProfile.notes.replace(/\[pwd:.+?\]\s?/, '').trim()
        : undefined,
    };

    // 7. Set Secure HttpOnly Session Cookie
    const response = NextResponse.json({
      success: true,
      user: safeUser,
    });

    response.cookies.set('bg_session', sessionToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: 7 * 24 * 60 * 60, // 7 days
    });

    return response;
  } catch (err: unknown) {
    console.error('API /auth/login error:', err);
    return NextResponse.json(
      { success: false, error: 'server_error', message: 'An unexpected authentication error occurred.' },
      { status: 500 }
    );
  }
}
