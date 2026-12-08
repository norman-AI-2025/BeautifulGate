'use client';

import { useEffect, useRef, useState } from 'react';
import { MapPin } from 'lucide-react';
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

  const addressClass = 'min-h-20 w-full resize-y rounded-xl border border-neutral-200 bg-neutral-50 px-3 py-2.5 text-base font-normal text-neutral-950 outline-none transition-colors focus:border-orange-600 focus:bg-white focus:ring-2 focus:ring-orange-100';

  return <dialog ref={dialog} aria-labelledby="required-address-title" onCancel={event => event.preventDefault()}
    className="fixed inset-0 m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-3xl border border-neutral-200 bg-white p-0 text-neutral-950 shadow-2xl backdrop:bg-neutral-950/45 backdrop:backdrop-blur-sm">
    <header tabIndex={-1} autoFocus className="flex items-center gap-3 border-b border-orange-100 bg-orange-50/70 px-5 py-4 outline-none sm:px-6">
      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-orange-100 text-orange-800">
        <MapPin className="size-5" aria-hidden="true" />
      </span>
      <h2 id="required-address-title" className="text-lg font-bold leading-tight tracking-tight">{t('bookingFlow.saveAddresses', 'Save your home and pickup addresses')}</h2>
    </header>
    <form className="grid gap-4 p-5 sm:p-6" onSubmit={async event => {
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
      <label className="grid gap-1.5 text-sm font-semibold">{t('profile.homeAddress', 'Home Address')}
        <textarea required autoComplete="street-address" className={addressClass} value={home} onChange={event => setHome(event.target.value)} />
      </label>
      <label className="grid gap-1.5 text-sm font-semibold">{t('profile.pickupAddress', 'Pickup Address')}
        <textarea required className={addressClass} value={pickup} onChange={event => setPickup(event.target.value)} />
      </label>
      <button type="button" disabled={saving || !home.trim()} onClick={() => setPickup(home.trim())}
        className="-mt-2 min-h-11 justify-self-start rounded-xl border border-orange-200 bg-orange-50 px-3 text-sm font-semibold text-orange-900 transition-colors hover:bg-orange-100 disabled:opacity-45">
        {t('bookingFlow.sameAsHome', 'Same as home address')}
      </button>
      {failed && <p role="alert" className="text-sm text-red-700">{t('bookingFlow.addressSaveFailed', 'Could not save your addresses. Please try again.')}</p>}
      <button type="submit" disabled={saving || !home.trim() || !pickup.trim()} className="min-h-11 rounded-xl bg-orange-700 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-orange-800 disabled:bg-neutral-200 disabled:text-neutral-500">{t('common.save', 'Save')}</button>
    </form>
  </dialog>;
}
