'use client';

import { Clock } from 'lucide-react';
import type { TransitBooking, TransitStatus } from '@/types';
import { useLanguage } from '@/context/LanguageContext';
import { ProgressConnector, ProgressMarker } from './BookingProgress';
import { getTransitStageIndex, TRANSIT_STAGES } from '@/lib/transitStages';

interface LinearStageIndicatorProps {
  status: TransitStatus;
  timestamps: TransitBooking['timestamps'];
}

function formatTime(timestamp?: string) {
  if (!timestamp) return '';
  const time = new Date(timestamp);
  return Number.isNaN(time.getTime()) ? '' : time.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function LinearStageIndicator({ status, timestamps }: LinearStageIndicatorProps) {
  const { t } = useLanguage();
  const currentIndex = getTransitStageIndex(status);

  return (
    <ol className="grid grid-cols-5 py-4">
      {TRANSIT_STAGES.map(({ step, status: stage, key, label }, index) => {
        const current = index === currentIndex;
        const final = stage === 'dropped_off';
        const done = index < currentIndex || (current && final);
        const time = index <= currentIndex ? formatTime(timestamps[stage]) : '';

        return (
          <li key={step} aria-current={current ? 'step' : undefined} className="relative flex min-w-0 flex-col items-center gap-1.5 px-0.5 text-center">
            {!final && <ProgressConnector done={done} />}
            <ProgressMarker step={step} done={done} current={current} final={final && done} />
            <span className={`text-[11px] leading-tight sm:text-xs ${done || current ? 'font-semibold text-neutral-950' : 'text-neutral-600'}`}>
              <span className="sr-only">{step}. </span>
              {t(key, label)}
              {done && <span className="sr-only"> — {t('bookingFlow.stepComplete', 'Completed')}</span>}
            </span>
            {time && (
              <time dateTime={timestamps[stage]} className="flex items-center gap-1 text-[10px] text-neutral-600">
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
