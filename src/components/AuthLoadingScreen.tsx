'use client';

import Image from 'next/image';
import { useEffect, useId, useRef } from 'react';
import { useLanguage } from '@/context/LanguageContext';

type AuthLoadingPhase = 'signingIn' | 'signupSubmitting' | 'openingDashboard';

export function AuthLoadingScreen() {
  return (
    <div className="auth-loading-surface fixed inset-0 z-[100] overflow-auto">
      <LoadingContent phase="openingDashboard" />
    </div>
  );
}

export function AuthLoadingOverlay({ phase }: { phase: AuthLoadingPhase }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const labelId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={labelId}
      onCancel={event => event.preventDefault()}
      className="auth-loading-surface auth-loading-overlay fixed inset-0 m-0 h-full max-h-none w-full max-w-none overflow-auto border-0 p-0"
    >
      <LoadingContent phase={phase} labelId={labelId} />
    </dialog>
  );
}

function LoadingContent({ phase, labelId }: { phase: AuthLoadingPhase; labelId?: string }) {
  const { t } = useLanguage();

  return (
    <div className="auth-loading-content grid min-h-full place-items-center px-6 py-8 text-center">
      <div className="flex w-full max-w-sm flex-col items-center">
        <div className="grid size-[5.5rem] place-items-center rounded-[1.65rem] border border-orange-100 bg-white shadow-[0_12px_32px_-16px_#b45309]/30">
          <Image
            src="/images/beautiful-gate-logo.png"
            alt={t('brand.name')}
            width={72}
            height={72}
            loading="eager"
            className="size-14 object-contain"
          />
        </div>
        <p id={labelId} role="status" className="mt-6 text-2xl leading-tight font-bold tracking-tight text-neutral-900 sm:text-[1.75rem]">
          {t(`auth.${phase}`)}
        </p>
        <div aria-hidden="true" className="mt-5 h-1 w-28 overflow-hidden rounded-full bg-[#f4e3d5]">
          <span className="auth-loading-indicator mx-auto block h-full w-[42%] rounded-full bg-bg-orange-dark" />
        </div>
      </div>
    </div>
  );
}
