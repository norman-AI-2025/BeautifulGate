'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Check, Copy, X } from 'lucide-react';
import { formatPhoneNumber } from '@/lib/formatters';

export type PasswordResetRequest = {
  profile_id: string;
  requested_at: string;
  last_login_at: string | null;
  profiles: { full_name: string; email: string; phone: string };
};

export function PasswordResetDialog({ request, onClose, onReset }: {
  request: PasswordResetRequest;
  onClose: () => void;
  onReset: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [complete, setComplete] = useState(false);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const passwordTooShort = password.length > 0 && password.length < 12;
  const passwordsMismatch = confirmation.length > 0 && confirmation !== password;
  const { full_name, email, phone } = request.profiles;
  const digits = formatPhoneNumber(phone).replace(/\D/g, '');
  const hasPhone = /^60\d{8,10}$/.test(digits);
  const lastLogin = request.last_login_at
    ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kuala_Lumpur' }).format(new Date(request.last_login_at)) + ' (MYT)'
    : 'Not recorded';
  const whatsappUrl = hasPhone
    ? `https://wa.me/${digits}?text=${encodeURIComponent(`Beautiful Gate password reset for ${email}. Your new password is: ${password}`)}`
    : null;

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  async function update(sentStatus = false) {
    setMessage('');
    setBusy(true);
    try {
      const response = await fetch('/api/auth/password-reset', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: request.profile_id, requestedAt: request.requested_at,
          ...(sentStatus ? { sent: true } : { password, confirmation }),
        }),
      });
      if (!response.ok) {
        setMessage(response.status === 409 ? 'This request is no longer pending.' : 'Could not save. Please try again.');
        return;
      }
      if (sentStatus) setSent(true);
      else {
        setComplete(true);
        setConfirmation('');
        onReset();
      }
    } catch {
      setMessage('Could not connect. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!busy && password.length >= 12 && password.length <= 128 && password === confirmation) void update();
  }

  return (
    <dialog ref={dialog} aria-labelledby="reset-title"
      onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}
      className="m-auto w-[calc(100%-2rem)] max-w-md rounded-3xl border border-neutral-200 bg-white p-5 text-neutral-950 shadow-xl backdrop:bg-neutral-950/45">
      <div className="flex items-center justify-between gap-3">
        <h2 id="reset-title" className="text-lg font-bold">Password reset</h2>
        <button type="button" aria-label="Close" disabled={busy} onClick={onClose} className="rounded-full p-2 hover:bg-neutral-100"><X size={20} /></button>
      </div>
      {complete && <div role="status" className="mt-3 rounded-2xl bg-emerald-50 p-5 text-center">
        <span className="mx-auto grid size-14 place-items-center rounded-full bg-emerald-600 text-white"><Check size={29} /></span>
        <h3 className="mt-2 font-bold">Password reset successful</h3>
      </div>}
      <dl className="my-4 divide-y divide-neutral-100 rounded-2xl border border-neutral-200 px-4 text-sm">
        {!complete && <div className="py-3"><dt className="text-neutral-500">User</dt><dd className="font-medium">{full_name}</dd></div>}
        <div className="py-3"><dt className="text-neutral-500">Email</dt><dd className="break-all font-medium">{email}</dd></div>
        <div className="py-3"><dt className="text-neutral-500">Last login</dt><dd className="font-medium">{lastLogin}</dd></div>
        {complete && <>
          <div className="py-3"><dt className="text-neutral-500">New password</dt><dd className="flex items-center justify-between gap-2 font-medium"><span className="break-all">{password}</span>
            <button type="button" aria-label="Copy password" className="shrink-0 rounded-lg p-2 hover:bg-neutral-100" onClick={async () => {
              try { await navigator.clipboard.writeText(password); setMessage('Password copied.'); }
              catch { setMessage('Could not copy the password.'); }
            }}><Copy size={16} /></button>
          </dd></div>
          <div className="py-3"><dt className="text-neutral-500">Status</dt><dd className="font-medium">{sent ? 'Sent to WhatsApp' : 'Not sent'}</dd></div>
        </>}
      </dl>
      {complete ? (
        <div className="grid gap-2">
          {!sent && whatsappUrl && <>
            <a href={whatsappUrl} target="_blank" rel="noopener noreferrer" className="rounded-xl bg-emerald-700 p-3 text-center text-sm font-semibold text-white">Open WhatsApp to send</a>
            <button type="button" disabled={busy} onClick={() => void update(true)} className="rounded-xl border border-neutral-200 p-3 text-sm font-semibold">Confirm I sent it</button>
          </>}
          {!sent && !whatsappUrl && <p className="text-sm text-neutral-600">No valid Malaysian WhatsApp number on this profile.</p>}
        </div>
      ) : (
        <form onSubmit={submit} className="grid gap-3">
          <label className="grid gap-1 text-sm font-medium">New password
            <input type="password" autoComplete="new-password" required minLength={12} maxLength={128} aria-describedby="reset-password-length" aria-invalid={passwordTooShort} className="apple-input" value={password} onChange={e => setPassword(e.target.value)} />
            <span id="reset-password-length" className={passwordTooShort ? 'text-xs text-red-700' : 'text-xs text-neutral-600'}>
              Use at least 12 characters.{passwordTooShort && ` (${password.length}/12)`}
            </span>
          </label>
          <label className="grid gap-1 text-sm font-medium">Confirm password
            <input type="password" autoComplete="new-password" required minLength={12} maxLength={128} aria-invalid={passwordsMismatch} aria-describedby={passwordsMismatch ? 'reset-password-match' : undefined} className="apple-input" value={confirmation} onChange={e => setConfirmation(e.target.value)} />
          </label>
          {passwordsMismatch && <p id="reset-password-match" className="text-sm text-red-700">Passwords must match.</p>}
          <button disabled={busy || password.length < 12 || password !== confirmation} className="rounded-xl bg-slate-800 p-3 text-sm font-semibold text-white disabled:opacity-50">{busy ? 'Saving…' : 'Reset password'}</button>
        </form>
      )}
      {message && <p role="status" className="mt-3 text-sm">{message}</p>}
    </dialog>
  );
}
