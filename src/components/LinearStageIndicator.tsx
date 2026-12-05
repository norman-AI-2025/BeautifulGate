'use client';

import { Clock } from 'lucide-react';
import type { TransitBooking, TransitStatus } from '@/types';
import { useLanguage } from '@/context/LanguageContext';
import { ProgressConnector, ProgressMarker } from './BookingProgress';

interface LinearStageIndicatorProps {
  status: TransitStatus;
  timestamps: TransitBooking['timestamps'];
}

const STAGES = [
  { step: 1, key: 'portal.stage1', label: 'On the way to pick up', timestamp: 'en_route_pickup' },
  { step: 2, key: 'portal.stage2', label: 'Picked up', timestamp: 'picked_up' },
  { step: 3, key: 'portal.stage3', label: 'On the way to destination', timestamp: 'en_route_hospital' },
  { step: 4, key: 'portal.stage4', label: 'Arrived', timestamp: 'dropped_off' },
] as const;

const CURRENT_STEP: Partial<Record<TransitStatus, number>> = {
  approved: 1,
  en_route_pickup: 1,
  picked_up: 2,
  en_route_hospital: 3,
  dropped_off: 5,
  en_route_next: 5,
};

function formatTime(timestamp?: string) {
  if (!timestamp) return '';
  const time = new Date(timestamp);
  return Number.isNaN(time.getTime()) ? '' : time.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function LinearStageIndicator({ status, timestamps }: LinearStageIndicatorProps) {
  const { t } = useLanguage();
  const currentStep = CURRENT_STEP[status] ?? 0;

  return (
    <ol className="grid grid-cols-4 py-4">
      {STAGES.map(({ step, key, label, timestamp }) => {
        const done = step < currentStep;
        const current = step === currentStep;
        const time = formatTime(timestamps[timestamp]);

        return (
          <li key={step} aria-current={current ? 'step' : undefined} className="relative flex min-w-0 flex-col items-center gap-1.5 px-0.5 text-center">
            {step < STAGES.length && <ProgressConnector done={done} />}
            <ProgressMarker step={step} done={done} current={current} />
            <span className={`text-[11px] leading-tight sm:text-xs ${done || current ? 'font-semibold text-neutral-950' : 'text-neutral-600'}`}>
              <span className="sr-only">{step}. </span>
              {t(key, label)}
              {done && <span className="sr-only"> — {t('bookingFlow.stepComplete', 'Completed')}</span>}
            </span>
            {time && (
              <time dateTime={timestamps[timestamp]} className="flex items-center gap-1 text-[10px] text-neutral-600">
                <Clock className="size-2.5" aria-hidden="true" />
                {time}
              </time>
            )}
          </li>
        );
      })}
    </ol>
  );
}
