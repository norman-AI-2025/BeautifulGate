'use client';

import { useEffect, useRef, useState } from 'react';
import { useApp } from '@/context/AppContext';
import { useLanguage } from '@/context/LanguageContext';
import type { Profile } from '@/types';

export function RequiredTransitAddresses({ profile }: { profile: Profile }) {
  const { updateProfile } = useApp();
  const { t } = useLanguage();
  const dialog = useRef<HTMLDialogElement>(null);
  const [home, setHome] = useState(profile.address || '');
  const [pickup, setPickup] = useState(profile.pickup_address || '');
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => { dialog.current?.showModal(); }, []);

  return <dialog ref={dialog} aria-labelledby="required-address-title" onCancel={event => event.preventDefault()}
    className="fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl border bg-white p-6 shadow-xl backdrop:bg-black/50">
    <form className="grid gap-4" onSubmit={async event => {
      event.preventDefault();
      if (saving || !home.trim() || !pickup.trim()) return;
      setSaving(true);
      setFailed(false);
      try {
        if (!(await updateProfile(profile.id, { address: home.trim(), pickup_address: pickup.trim() }))) setFailed(true);
      } catch {
        setFailed(true);
      } finally {
        setSaving(false);
      }
    }}>
      <h2 id="required-address-title" className="text-xl font-bold">{t('bookingFlow.saveAddresses', 'Save your home and pickup addresses')}</h2>
      <label className="grid gap-1 text-sm font-semibold">{t('profile.homeAddress', 'Home Address')}
        <textarea required className="rounded-lg border p-2" value={home} onChange={event => setHome(event.target.value)} />
      </label>
      <label className="grid gap-1 text-sm font-semibold">{t('profile.pickupAddress', 'Pickup Address')}
        <textarea required className="rounded-lg border p-2" value={pickup} onChange={event => setPickup(event.target.value)} />
      </label>
      {failed && <p role="alert">{t('bookingFlow.addressSaveFailed', 'Could not save your addresses. Please try again.')}</p>}
      <button disabled={saving || !home.trim() || !pickup.trim()} className="rounded-lg bg-slate-800 p-3 font-semibold text-white disabled:opacity-50">{t('common.save', 'Save')}</button>
    </form>
  </dialog>;
}
