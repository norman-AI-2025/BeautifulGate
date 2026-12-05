'use client';

import { Accessibility, Armchair, CircleGauge } from 'lucide-react';
import { useLanguage } from '@/context/LanguageContext';

export function VanLayoutDiagram() {
  const { t } = useLanguage();
  const passengerTile = 'grid min-h-11 place-items-center rounded-lg border border-sky-200 bg-sky-50 text-sky-900';

  return (
    <figure className="grid items-center gap-4 sm:grid-cols-[minmax(0,1fr)_auto]">
      <div aria-hidden="true" className="mx-auto w-full max-w-60 text-center">
        <div className="relative rounded-t-[2.5rem] rounded-b-2xl border-2 border-neutral-500 bg-white px-3 pb-3 pt-2.5 shadow-sm">
          <div className="absolute -left-2 top-10 h-3 w-2 rounded-l-md bg-neutral-500" />
          <div className="absolute -right-2 top-10 h-3 w-2 rounded-r-md bg-neutral-500" />
          <div className="mb-2 rounded-t-3xl border-b border-sky-200 bg-sky-100/60 py-1.5 text-xs font-semibold text-sky-950">
            {t('vanInfo.floorPlanFront', 'Front')}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div className={passengerTile}><Armchair className="size-5" /></div>
            <div className="grid min-h-11 place-items-center rounded-lg border border-neutral-300 bg-neutral-200 text-neutral-800">
              <CircleGauge className="size-5" />
            </div>
          </div>
          <div className="my-2 grid grid-cols-4 gap-1.5 border-t border-dashed border-neutral-200 pt-2">
            {[1, 2, 3, 4].map(seat => (
              <div key={seat} className={passengerTile}><Armchair className="size-4" /></div>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-2 border-t border-dashed border-neutral-200 pt-2">
            {[1, 2].map(bay => (
              <div key={bay} className="grid min-h-14 place-items-center rounded-lg border border-dashed border-teal-400 bg-teal-50 text-teal-900">
                <Accessibility className="size-5" />
              </div>
            ))}
          </div>
          <div className="mx-auto mt-2.5 h-1 w-2/3 rounded-full bg-neutral-400" />
        </div>
        <p className="mt-1 text-xs font-semibold text-neutral-600">{t('vanInfo.floorPlanRear', 'Rear')}</p>
      </div>

      <figcaption>
        <span className="sr-only">
          {t('vanInfo.floorPlanSummary', 'Top-down layout: driver and one passenger in front, four passenger seats in the middle, and two wheelchair bays at the rear.')}
        </span>
        <ul aria-hidden="true" className="flex flex-wrap justify-center gap-x-4 gap-y-2 text-sm text-neutral-700 sm:flex-col">
          <li className="flex items-center gap-2"><CircleGauge className="size-4 text-neutral-800" />{t('vanInfo.floorPlanDriver', 'Driver')}</li>
          <li className="flex items-center gap-2"><Armchair className="size-4 text-sky-900" />5 × {t('bookingFlow.passenger', 'Passenger seat')}</li>
          <li className="flex items-center gap-2"><Accessibility className="size-4 text-teal-900" />2 × {t('bookingFlow.wheelchair', 'Wheelchair bay')}</li>
        </ul>
      </figcaption>
    </figure>
  );
}
