'use client';

import type { ReactNode } from 'react';
import { useLanguage } from '@/context/LanguageContext';

export type BookingStep = 1 | 2 | 3 | 4 | 5;

const STEPS = [1, 2, 3, 4, 5] as const;

export function BookingStepLabel({ step, children }: { step: BookingStep; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-2">
      <span aria-hidden="true" className="grid size-6 shrink-0 place-items-center rounded-full bg-orange-100 text-xs font-bold text-orange-950">
        {step}
      </span>
      {children}
    </span>
  );
}

export function ProgressMarker({ step, done, current, final = false, staticCheck = false }: {
  step: BookingStep;
  done: boolean;
  current: boolean;
  final?: boolean;
  staticCheck?: boolean;
}) {
  return (
    <span data-complete={done} data-final={final} className={`booking-progress-marker relative z-10 grid size-9 place-items-center rounded-full border text-sm font-semibold sm:size-10 ${
      done ? 'border-emerald-600 bg-emerald-600 text-white'
        : current ? 'border-orange-600 bg-orange-50 text-orange-950'
          : 'border-neutral-200 bg-neutral-50 text-neutral-600'
    }`}>
      <span className="booking-progress-number" aria-hidden="true">{step}</span>
      <svg className={`booking-progress-check size-7 ${staticCheck ? 'booking-progress-check-static' : ''}`} viewBox="0 0 32 32" fill="none" aria-hidden="true">
        <path d="m10 16 4 4 8-8" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round" pathLength="1" />
      </svg>
    </span>
  );
}

export function ProgressConnector({ done }: { done: boolean }) {
  return (
    <span aria-hidden="true" className="absolute top-4.5 left-1/2 h-0.5 w-full overflow-hidden bg-neutral-200 sm:top-5">
      <span className={`block h-full origin-left bg-emerald-600 motion-safe:transition-transform motion-safe:duration-500 ${done ? 'scale-x-100' : 'scale-x-0'}`} />
    </span>
  );
}

export function BookingProgress({ completed }: { completed: 0 | BookingStep }) {
  const { t } = useLanguage();
  const labels = [
    t('bookingFlow.stepDate', 'Date'),
    t('bookingFlow.stepTrip', 'Trip'),
    t('bookingFlow.stepAddresses', 'Addresses'),
    t('bookingFlow.stepTimes', 'Times'),
    t('bookingFlow.stepSeats', 'Seats'),
  ];
  const submitted = completed === STEPS.length;

  function goToStep(step: BookingStep) {
    const target = document.getElementById(`booking-step-${step}`);
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
      block: 'start',
    });
  }

  return (
    <section
      aria-label={t('bookingFlow.progress', 'Booking progress')}
      className="sticky top-[60px] z-30 border-b border-neutral-200 bg-white/95 px-2 py-4 shadow-sm backdrop-blur-md sm:top-[68px] sm:px-5"
    >
      <p className="sr-only" role="status">
        {t('bookingFlow.completedSteps', '{done} of {total} steps completed')
          .replace('{done}', String(completed))
          .replace('{total}', String(STEPS.length))}
      </p>
      <ol className="grid grid-cols-5">
        {STEPS.map(step => {
          const done = step <= completed;
          const current = step === completed + 1;
          const label = labels[step - 1];
          const marker = (
            <>
              <ProgressMarker step={step} done={done} current={current} final={submitted && step === 5} staticCheck={submitted && step < 5} />
              <span className={`max-w-full break-words text-center text-[11px] leading-tight sm:text-xs ${done || current ? 'font-semibold text-neutral-950' : 'text-neutral-600'}`}>
                {label}
              </span>
              {done && <span className="sr-only"> — {t('bookingFlow.stepComplete', 'Completed')}</span>}
            </>
          );

          return (
            <li key={step} className="relative min-w-0">
              {step < STEPS.length && (
                <ProgressConnector done={done} />
              )}
              {submitted ? (
                <div className="relative flex flex-col items-center gap-1.5 px-0.5">{marker}</div>
              ) : (
                <button
                  type="button"
                  disabled={!done && !current}
                  aria-current={current ? 'step' : undefined}
                  aria-label={done ? `${step}. ${label} — ${t('bookingFlow.stepComplete', 'Completed')}` : `${step}. ${label}`}
                  onClick={() => goToStep(step)}
                  className="relative flex min-h-11 w-full flex-col items-center gap-1.5 rounded-lg px-0.5 enabled:cursor-pointer enabled:hover:bg-neutral-100/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-orange-600"
                >
                  {marker}
                </button>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
