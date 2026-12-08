'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { useApp } from '@/context/AppContext';
import { useLanguage } from '@/context/LanguageContext';
import { AuthLoadingOverlay } from '@/components/AuthLoadingScreen';

export default function LoginPage() {
  const router = useRouter();
  const { currentUser, isLoaded, login } = useApp();
  const { t } = useLanguage();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isRecovery, setIsRecovery] = useState(false);
  const [recoverySent, setRecoverySent] = useState(false);

  async function requestReset(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting) return;
    setIsSubmitting(true);
    setErrorMsg('');
    try {
      const response = await fetch('/api/auth/password-reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      if (!response.ok) throw new Error('Request failed');
      setRecoverySent(true);
    } catch {
      setErrorMsg('Could not request a reset. Check the email and try again.');
    } finally {
      setIsSubmitting(false);
    }
  }

  // If already logged in, redirect directly to dashboard
  useEffect(() => {
    if (isLoaded && currentUser && !isSubmitting) {
      if (currentUser.role === 'admin') {
        router.replace('/admin');
      } else if (currentUser.role === 'driver') {
        router.replace('/driver');
      } else {
        router.replace('/portal');
      }
    }
  }, [isLoaded, currentUser, isSubmitting, router]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) {
      setErrorMsg(t('auth.enterEmail', 'Please enter your email address.'));
      return;
    }
    if (!password) {
      setErrorMsg(t('auth.enterPassword', 'Please enter your password.'));
      return;
    }
    if (isSubmitting) return;
    setIsSubmitting(true);
    setErrorMsg('');
    try {
      const result = await login(email, password);
      if (result.success) {
        // Read authenticated role from current user session
        let role = 'customer';
        try {
          const stored = typeof window !== 'undefined' ? localStorage.getItem('bg_current_user') : null;
          if (stored) {
            const parsed = JSON.parse(stored);
            if (parsed?.role) role = parsed.role;
          }
        } catch {}

        const searchParams = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
        const redirectParam = searchParams?.get('redirect');

        let destination = role === 'admin' ? '/admin' : role === 'driver' ? '/driver' : '/portal';
        if (redirectParam && redirectParam.startsWith('/') && !redirectParam.startsWith('//')) {
          const isAdminPath = redirectParam.startsWith('/admin');
          const isDriverPath = redirectParam.startsWith('/driver');
          if ((!isAdminPath || role === 'admin') &&
              (!isDriverPath || role === 'driver' || role === 'admin')) {
            destination = redirectParam;
          }
        }
        // Reload the provider so protected data is fetched with the new cookie.
        window.location.assign(destination);
        return;
      } else {
        if (result.error === 'invalid_password') {
          setErrorMsg(t('auth.invalidPassword', 'Incorrect password. Please try again.'));
        } else if (result.error === 'account_not_found') {
          setErrorMsg(t('auth.accountNotFound', 'Account not found with this email. Please create an account.'));
        } else if (result.error === 'password_not_set') {
          setErrorMsg('This account does not have a password yet. Please contact an administrator to set one.');
        } else if (result.error === 'server_error') {
          setErrorMsg(t('auth.errorSignIn', 'Unable to sign in. Please try again shortly.'));
        } else if (result.error?.includes('wait') || result.error === 'too_many_attempts') {
          setErrorMsg(result.error);
        } else {
          setErrorMsg(result.error || t('auth.invalidCredentials', 'Invalid email or password. Please try again.'));
        }
      }
    } catch {
      setErrorMsg(t('auth.errorSignIn', 'Unable to sign in. Please check your network and credentials.'));
    }
    setIsSubmitting(false);
  };

  return (
    <div className="min-h-screen bg-neutral-100/60 flex flex-col justify-center items-center px-4 py-12 relative">
      {isSubmitting && !isRecovery && <AuthLoadingOverlay phase="signingIn" />}
      {/* Brand Header */}
      <div className="mb-6 text-center">
        <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-2xl bg-white border border-neutral-200 shadow-xs p-2.5 mb-3">
          <Image
            src="/images/beautiful-gate-logo.png"
            alt="Beautiful Gate Seremban Foundation"
            width={72}
            height={72}
            priority
            className="object-contain"
          />
        </div>
        <h1 className="text-2xl font-black tracking-tight text-neutral-900">
          {t('brand.name', 'Beautiful Gate Seremban')}
        </h1>
        <p className="text-sm text-neutral-500 font-medium mt-1">
          {t('home.title', 'Assisted Mobility & Artisan Workshop Platform')}
        </p>
      </div>

      {/* Centered Modal Card */}
      <div className="w-full max-w-md rounded-2xl bg-white border border-neutral-200 p-8 shadow-xs">
        <h2 className="text-xl font-bold text-neutral-900 tracking-tight">
          {t('auth.signIn', 'Sign In')}
        </h2>
        <p className="text-xs text-neutral-500 mt-1 mb-6">
          {t('auth.accessSubtitle', 'Access your transit bookings and workshop craft earnings.')}
        </p>

        {errorMsg && (
          <div role="alert" className="mb-5 rounded-xl border border-red-200 bg-red-50/90 p-3.5 shadow-xs flex items-start gap-3 animate-in fade-in-50 duration-200">
            <div className="h-6 w-6 rounded-full bg-red-100 text-red-600 flex items-center justify-center shrink-0 mt-0.5">
              <span className="font-black text-xs">!</span>
            </div>
            <div className="flex-1">
              <p className="text-xs font-bold text-red-950 leading-snug">
                {errorMsg}
              </p>
            </div>
          </div>
        )}

        {isRecovery ? (
          <form onSubmit={requestReset} className="space-y-4">
            {recoverySent ? <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900">
              If this email is registered, an admin will review your request and contact the phone number on your profile.
            </p> : <>
              <label className="grid gap-1.5 text-sm font-semibold">Account email
                <input type="email" autoComplete="email" required maxLength={254} value={email}
                  onChange={event => setEmail(event.target.value)} className="apple-input" />
              </label>
              <button disabled={isSubmitting} className="w-full rounded-xl bg-slate-800 p-3 text-sm font-semibold text-white disabled:opacity-50">
                {isSubmitting ? 'Requesting…' : 'Request password reset'}
              </button>
            </>}
            <button type="button" disabled={isSubmitting} onClick={() => {
              setIsRecovery(false); setRecoverySent(false); setErrorMsg('');
            }} className="text-sm font-semibold text-neutral-700 hover:underline">Back to sign in</button>
          </form>
        ) : <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-neutral-700 mb-1.5">
              {t('auth.email', 'Email Address')}
            </label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@beautifulgate.org.my"
              className="apple-input w-full"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="block text-xs font-semibold text-neutral-700">
                {t('auth.password', 'Password')}
              </label>
              <button type="button" disabled={isSubmitting} onClick={() => {
                setIsRecovery(true); setPassword(''); setErrorMsg('');
              }} className="text-xs font-semibold text-neutral-500 hover:text-black">
                {t('auth.forgot', 'Forgot?')}
              </button>
            </div>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="apple-input w-full"
            />
          </div>

          {/* Primary Action Button */}
          <div className="pt-2">
            <button
              type="submit"
              disabled={isSubmitting}
              aria-busy={isSubmitting}
              className="w-full py-3.5 rounded-2xl bg-[#F37021] hover:bg-[#D9530F] text-white font-extrabold text-sm shadow-md transition-all active:scale-[0.99] tap-target"
            >
              {isSubmitting ? t('auth.signingIn', 'Signing in…') : t('auth.signIn', 'Sign In')}
            </button>
          </div>
        </form>}

        <div className="mt-6 text-center text-xs text-neutral-600">
          <span>{t('auth.noAccount', "Don't have an account?")} </span>
          <Link href="/signup" className="font-bold text-[#F37021] hover:underline">
            {t('auth.createAccount', 'Create an account')}
          </Link>
        </div>
      </div>
    </div>
  );
}

