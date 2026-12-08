'use client';

import React, { useState, useEffect } from 'react';
import Image from 'next/image';
import { useLanguage } from '@/context/LanguageContext';
import { useApp } from '@/context/AppContext';
import { 
  ChevronLeft, 
  ChevronRight, 
  CalendarDays, 
  ChevronDown, 
  Car, 
  Phone, 
  MessageSquare, 
  Star, 
} from 'lucide-react';

import { BookingProgress, BookingStepLabel, type BookingStep } from './BookingProgress';
import { VanLayoutDiagram } from './VanLayoutDiagram';

interface WeeklyTimetableProps {
  children: (date: string, legacyDate: string, onProgress: (completed: BookingStep) => void) => React.ReactNode;
}

export const TIME_SLOTS_TABLE = [
  '06:30 am - 07:00 am',
  '07:00 am - 07:30 am',
  '07:30 am - 08:00 am',
  '08:00 am - 08:30 am',
  '08:30 am - 09:00 am',
  '09:00 am - 09:30 am',
  '09:30 am - 10:00 am',
  '10:00 am - 10:30 am',
  '10:30 am - 11:00 am',
  '11:00 am - 11:30 am',
  '11:30 am - 12:00 pm',
  '12:00 pm - 12:30 pm',
  '12:30 pm - 01:00 pm',
  '01:00 pm - 01:30 pm',
  '01:30 pm - 02:00 pm',
  '02:00 pm - 02:30 pm',
  '02:30 pm - 03:00 pm',
  '03:00 pm - 03:30 pm',
  '03:30 pm - 04:00 pm',
  '04:00 pm - 04:30 pm',
];

interface DaySchedule {
  key: string;
  name: string;
  dateStr: string;
  isoDate: string;
  isHoliday?: boolean;
  holidayReason?: string;
  isToday?: boolean;
}

export const getCalendarDaysForCurrentWeek = (): DaySchedule[] => {
  const now = new Date();
  const dayOfWeek = now.getDay(); // 0 is Sunday, 1 is Monday...
  // Calculate Monday of current week
  const diffToMonday = (dayOfWeek === 0 ? -6 : 1) - dayOfWeek;
  const monday = new Date(now);
  monday.setDate(now.getDate() + diffToMonday);

  const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const shortMonths = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const dayKeys = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

  const days: DaySchedule[] = [];
  for (let i = 0; i < 7; i++) {
    const current = new Date(monday);
    current.setDate(monday.getDate() + i);

    const year = current.getFullYear();
    const month = current.getMonth();
    const dateNum = current.getDate();
    const dayIndex = current.getDay();

    const isoDate = `${year}-${String(month + 1).padStart(2, '0')}-${String(dateNum).padStart(2, '0')}`;
    const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

    days.push({
      key: dayKeys[dayIndex],
      name: dayNames[dayIndex],
      dateStr: `${dateNum} ${shortMonths[month]} ${year}`,
      isoDate,
      isToday: isoDate === todayIso,
    });
  }

  return days;
};

// Helper: parse slot start time into minutes from midnight
// e.g. "08:00 am - 08:30 am" -> 8 * 60 = 480
export const parseSlotStartMinutes = (slot: string): number => {
  const startPart = slot.split(' - ')[0].trim().toLowerCase(); // e.g. "08:00 am" or "01:30 pm"
  const match = startPart.match(/(\d+):(\d+)\s*(am|pm)/);
  if (!match) return 0;
  let hours = parseInt(match[1], 10);
  const minutes = parseInt(match[2], 10);
  const ampm = match[3];
  if (ampm === 'pm' && hours < 12) hours += 12;
  if (ampm === 'am' && hours === 12) hours = 0;
  return hours * 60 + minutes;
};

export const WeeklyTimetable: React.FC<WeeklyTimetableProps> = ({
  children,
}) => {
  const { t, language } = useLanguage();
  const { profiles, vehicles, isDateBlockedByLeave, isDateBlockedByMaintenance, getDriverRating } = useApp();
  const driverProfile = profiles.find(p => p.role === 'driver');
  const driverRating = getDriverRating(driverProfile?.full_name);
  const activeVehicle = vehicles?.[0] || {
    plate: 'NDC 9751',
    brand: 'Toyota',
    model: 'HiAce High-Roof Commuter',
    color: 'Pearl White',
    seats: '7 Passengers (Row 1: Driver + 1 Pax | Row 2: 4 Regular Seats | Row 3: 2 Wheelchair Bays)',
    image_url: '/images/toyota-hiace-van.jpg',
  };
  const seatingConfiguration = activeVehicle.seats || '';
  const hasStandardLayout = /driver\s*\+\s*1\s*(?:pax|passenger)/i.test(seatingConfiguration)
    && /row 2:\s*4\s/i.test(seatingConfiguration)
    && /row 3:\s*2\s+wheelchair/i.test(seatingConfiguration);
  const [selectedIsoDate, setSelectedIsoDate] = useState<string>('2026-11-10');
  const [selectedDayObj, setSelectedDayObj] = useState<DaySchedule>({
    key: 'tue',
    name: 'Tuesday',
    dateStr: '10 Nov 2026',
    isoDate: '2026-11-10',
    isToday: true,
  });

  // Expandable calendar state
  const [formProgress, setFormProgress] = useState<BookingStep>(1);
  const [hasSelectedDate, setHasSelectedDate] = useState(false);
  const [isCalendarExpanded, setIsCalendarExpanded] = useState<boolean>(false);
  const [calendarMonth, setCalendarMonth] = useState<number>(10);
  const [calendarYear, setCalendarYear] = useState<number>(2026);
  const [nowDate, setNowDate] = useState<Date | null>(null);

  // Sync with client-side clock after hydration to avoid prerender dynamic-date errors
  useEffect(() => {
    const clientNow = new Date();
    setNowDate(clientNow);
    setCalendarMonth(clientNow.getMonth());
    setCalendarYear(clientNow.getFullYear());

    const clientWeek = getCalendarDaysForCurrentWeek();
    const todayObj = clientWeek.find(d => d.isToday) || clientWeek[0];
    if (todayObj) {
      setSelectedDayObj(todayObj);
      setSelectedIsoDate(todayObj.isoDate);
    }
  }, []);


  const monthNamesEn = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ];
  const monthNamesZh = [
    '一月', '二月', '三月', '四月', '五月', '六月',
    '七月', '八月', '九月', '十月', '十一月', '十二月'
  ];
  const monthNamesMs = [
    'Januari', 'Februari', 'Mac', 'April', 'Mei', 'Jun',
    'Julai', 'Ogos', 'September', 'Oktober', 'November', 'Disember'
  ];

  const currentMonthNames = language === 'zh' ? monthNamesZh : language === 'ms' ? monthNamesMs : monthNamesEn;

  const weekdayHeaders = language === 'zh' 
    ? ['日', '一', '二', '三', '四', '五', '六'] 
    : language === 'ms' 
    ? ['Ahd', 'Isn', 'Sel', 'Rab', 'Kha', 'Jum', 'Sab'] 
    : ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

  const getLocalizedDayName = (dayKeyOrName: string) => {
    const lower = dayKeyOrName.toLowerCase();
    if (lower.includes('mon')) return t('timetable.mon', 'Mon');
    if (lower.includes('tue')) return t('timetable.tue', 'Tue');
    if (lower.includes('wed')) return t('timetable.wed', 'Wed');
    if (lower.includes('thu')) return t('timetable.thu', 'Thu');
    if (lower.includes('fri')) return t('timetable.fri', 'Fri');
    if (lower.includes('sat')) return t('timetable.sat', 'Sat');
    if (lower.includes('sun')) return t('timetable.sun', 'Sun');
    return dayKeyOrName;
  };

  const handleSelectCalendarDate = (year: number, month: number, day: number) => {
    const isoDate = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const d = new Date(year, month, day);
    const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const shortMonths = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    
    const dayName = dayNames[d.getDay()];
    const dateFormatted = `${day} ${shortMonths[month]}, ${year}`;
    const now = new Date();
    const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

    const customDay: DaySchedule = {
      key: `cal-${isoDate}`,
      name: dayName,
      dateStr: dateFormatted,
      isoDate,
      isHoliday: false,
      isToday: isoDate === todayIso,
    };

    if (isoDate !== selectedIsoDate) setFormProgress(1);
    setHasSelectedDate(true);
    setSelectedDayObj(customDay);
    setSelectedIsoDate(isoDate);
    setIsCalendarExpanded(false);
  };

  // Generate days for the expanded calendar month
  const firstDayOfMonth = new Date(calendarYear, calendarMonth, 1).getDay();
  const daysInMonth = new Date(calendarYear, calendarMonth + 1, 0).getDate();
  const calendarDays = [];
  for (let i = 0; i < firstDayOfMonth; i++) {
    calendarDays.push(null);
  }
  for (let d = 1; d <= daysInMonth; d++) {
    calendarDays.push(d);
  }

  const handlePrevMonth = () => {
    if (calendarMonth === 0) {
      setCalendarMonth(11);
      setCalendarYear(y => y - 1);
    } else {
      setCalendarMonth(m => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (calendarMonth === 11) {
      setCalendarMonth(0);
      setCalendarYear(y => y + 1);
    } else {
      setCalendarMonth(m => m + 1);
    }
  };

  const canBookSelectedDate = hasSelectedDate && !selectedDayObj.isHoliday
    && !isDateBlockedByLeave(selectedIsoDate) && !isDateBlockedByLeave(selectedDayObj.dateStr)
    && !isDateBlockedByMaintenance(selectedIsoDate) && !isDateBlockedByMaintenance(selectedDayObj.dateStr);

  const selectorButtonClass = "flex items-center gap-2 px-4 py-2 rounded-xl bg-[#F37021] text-white font-black text-xs shadow-xs hover:bg-[#D9530F] transition-all tap-target self-start sm:self-auto";

  return (
    <div className="w-full bg-white rounded-2xl border border-neutral-200 shadow-xs overflow-hidden">
      <BookingProgress completed={canBookSelectedDate ? formProgress : 0} />
      <details className="group border-b border-neutral-200">
        <summary className="flex cursor-pointer list-none items-center gap-3 px-5 py-4 hover:bg-neutral-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-orange-600 [&::-webkit-details-marker]:hidden">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-orange-50 text-orange-800">
            <Car className="size-5" aria-hidden="true" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold text-neutral-950">
              {t('vanInfo.title', 'Vehicle & Driver Specifications')}
            </span>
            <span className="block text-sm text-neutral-600">{activeVehicle.brand} · {activeVehicle.plate}</span>
          </span>
          <ChevronDown className="size-5 shrink-0 text-neutral-600 motion-safe:transition-transform group-open:rotate-180" aria-hidden="true" />
        </summary>
      <div className="space-y-4 border-t border-neutral-200 px-5 py-4">
        <section aria-labelledby="vehicle-model">
          <div className="relative aspect-[2/1] max-h-64 overflow-hidden rounded-xl bg-neutral-100">
            <Image
              src={activeVehicle.image_url || '/images/toyota-hiace-van.jpg'}
              alt={`${activeVehicle.brand} ${activeVehicle.model}`}
              fill
              sizes="(max-width: 512px) 100vw, 472px"
              className="object-cover"
            />
          </div>
          <h5 id="vehicle-model" className="mt-3 text-base font-semibold text-neutral-950">
            {activeVehicle.brand} {activeVehicle.model}
          </h5>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 text-sm text-neutral-600">
            <span>{activeVehicle.plate}</span>
            <span aria-hidden="true">·</span>
            <span className="capitalize">
              {activeVehicle.status === 'active' ? (language === 'zh' ? '在勤' : language === 'ms' ? 'Aktif' : 'Active') : activeVehicle.status}
            </span>
          </p>

          <dl className="mt-4 space-y-3 rounded-xl bg-neutral-50 p-4 text-sm leading-relaxed">
            <div>
              <dt className="font-semibold text-neutral-950">{t('vanInfo.capacityTitle', 'Seating Configuration')}</dt>
              <dd className="mt-3 text-neutral-700">
                {hasStandardLayout ? <VanLayoutDiagram /> : seatingConfiguration || '7 Passengers (Wheelchair + Cabin Seats)'}
              </dd>
            </div>
            {activeVehicle.notes && (
              <div>
                <dt className="font-semibold text-neutral-950">
                  {language === 'zh' ? '车辆规格与无障碍设备' : language === 'ms' ? 'Spesifikasi & Peralatan' : 'Specifications & Notes'}
                </dt>
                <dd className="text-neutral-700">{activeVehicle.notes}</dd>
              </div>
            )}
          </dl>
        </section>

        <section aria-labelledby="vehicle-driver" className="space-y-3 rounded-xl border border-orange-100 bg-orange-50/40 p-4">
          <div className="flex items-center gap-3">
            <div className="relative size-14 shrink-0 overflow-hidden rounded-full bg-neutral-100">
              <Image
                src={driverProfile?.avatar_url || '/images/driver-johan.jpg'}
                alt=""
                fill
                sizes="56px"
                className="object-cover"
              />
            </div>
            <div className="min-w-0">
              <h5 id="vehicle-driver" className="font-semibold text-neutral-950">{driverProfile?.full_name || 'Johan bin Ariffin'}</h5>
              <p className="text-sm text-neutral-600">{t('vanInfo.driverTitle', 'Dedicated NGO Assisted Transit Driver')}</p>
              <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-neutral-700">
                <span className="flex gap-0.5" aria-hidden="true">
                  {[1, 2, 3, 4, 5].map(star => (
                    <Star key={star} className={`size-3.5 ${star <= driverRating.stars ? 'fill-amber-400 text-amber-600' : 'text-neutral-300'}`} />
                  ))}
                </span>
                <span className="font-semibold text-neutral-950">{driverRating.display} / 5</span>
                <span>
                  {driverRating.count > 0
                    ? (language === 'zh' ? `（${driverRating.count} 条评价）` : language === 'ms' ? `(${driverRating.count} ulasan)` : `(${driverRating.count} ${driverRating.count === 1 ? 'review' : 'reviews'})`)
                    : (language === 'zh' ? '（初始评分）' : language === 'ms' ? '(Penilaian awal)' : '(Initial rating)')}
                </span>
              </div>
            </div>
          </div>
          <p className="text-sm leading-relaxed text-neutral-700">
            {t('vanInfo.experience', '8 Years Certified Accessible Transit Experience')}
          </p>
          <div className="grid grid-cols-2 gap-2">
            <a
              href={`tel:${driverProfile?.phone || '+60193827104'}`}
              className="flex min-h-11 items-center justify-center gap-2 rounded-lg border border-neutral-200 bg-white px-2 text-sm font-semibold text-neutral-900 hover:bg-neutral-50"
            >
              <Phone className="size-4" aria-hidden="true" />
              {t('vanInfo.call', 'Call')}
            </a>
            <a
              href={`https://wa.me/${(driverProfile?.phone || '60193827104').replace(/[^0-9]/g, '')}`}
              target="_blank"
              rel="noopener noreferrer"
              className="flex min-h-11 items-center justify-center gap-2 rounded-lg border border-neutral-200 px-2 text-sm font-semibold text-neutral-900 hover:bg-neutral-50"
            >
              <MessageSquare className="size-4" aria-hidden="true" />
              {t('vanInfo.whatsapp', 'WhatsApp')}
            </a>
          </div>
        </section>
      </div>
      </details>

      {/* Date selector */}
      <div className="p-5 border-b border-neutral-200 bg-neutral-50/70 space-y-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h3 className="text-sm font-extrabold text-neutral-900 tracking-tight">
            <BookingStepLabel step={1}>{t('timetable.selectDate', 'Choose Date of Service')}</BookingStepLabel>
          </h3>

          <button
            type="button"
            id="booking-step-1"
            onClick={() => setIsCalendarExpanded(!isCalendarExpanded)}
            aria-expanded={isCalendarExpanded}
            className={`${selectorButtonClass} scroll-mt-24`}
          >
            <CalendarDays className="h-4 w-4 text-orange-200" />
            <span>
              {hasSelectedDate ? `${getLocalizedDayName(selectedDayObj.name)}, ${selectedDayObj.dateStr}` : t('timetable.selectDate', 'Select Date')}
            </span>
            <ChevronDown
              aria-hidden="true"
              className={`ml-1 size-4 motion-safe:transition-transform motion-safe:duration-300 ${isCalendarExpanded ? 'rotate-180' : ''}`}
            />
          </button>
        </div>

        {/* EXPANDED INTERACTIVE CALENDAR FOR ANY UPCOMING DATE */}
        {isCalendarExpanded && (
          <div className="rounded-2xl border-2 border-[#F37021] bg-white p-4 shadow-xl space-y-3 animate-in fade-in-50 duration-200">
            {/* Calendar Month Navigation Header */}
            <div className="flex items-center justify-between pb-2 border-b border-neutral-200">
              <span className="font-extrabold text-sm text-neutral-950">
                {currentMonthNames[calendarMonth]} {calendarYear}
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={handlePrevMonth}
                  className="p-1.5 rounded-lg hover:bg-neutral-100 text-neutral-700 tap-target"
                  title="Previous Month"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={handleNextMonth}
                  className="p-1.5 rounded-lg hover:bg-neutral-100 text-neutral-700 tap-target"
                  title="Next Month"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Weekday Labels */}
            <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-bold uppercase text-neutral-400">
              {weekdayHeaders.map((w, idx) => (
                <span key={idx}>{w}</span>
              ))}
            </div>

            {/* Month Days Grid */}
            <div className="grid grid-cols-7 gap-1">
              {calendarDays.map((dayNum, idx) => {
                if (dayNum === null) {
                  return <div key={`empty-${idx}`} className="h-9" />;
                }

                const dayIso = `${calendarYear}-${String(calendarMonth + 1).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
                const isSelected = selectedIsoDate === dayIso;
                const activeNow = nowDate || new Date(2026, 10, 10);
                const todayYmd = `${activeNow.getFullYear()}-${String(activeNow.getMonth() + 1).padStart(2, '0')}-${String(activeNow.getDate()).padStart(2, '0')}`;
                const isToday = dayIso === todayYmd;
                const isHoliday = false;
                const isUpcoming = dayIso >= todayYmd;

                return (
                  <button
                    key={dayIso}
                    type="button"
                    disabled={!isUpcoming}
                    onClick={() => handleSelectCalendarDate(calendarYear, calendarMonth, dayNum)}
                    className={`h-9 rounded-xl font-bold text-xs flex flex-col items-center justify-center transition-all tap-target ${
                      isSelected
                        ? 'bg-[#F37021] text-white font-black shadow-md scale-105'
                        : isToday
                        ? 'bg-orange-100 text-orange-950 border border-orange-300 font-extrabold hover:bg-orange-200'
                        : isHoliday
                        ? 'bg-red-50 text-red-900 border border-red-300'
                        : isUpcoming
                        ? 'hover:bg-orange-50 text-neutral-800 hover:border-orange-400 border border-transparent'
                        : 'text-neutral-300 cursor-not-allowed'
                    }`}
                  >
                    <span>{dayNum}</span>
                    {isToday && <span className="h-1 w-1 rounded-full bg-[#F37021] -mt-0.5" />}
                  </button>
                );
              })}
            </div>

            <p className="text-[10px] text-[#F37021] text-center font-bold pt-1">
              {t('bookingFlow.upcoming', 'Choose an upcoming service date')}
            </p>
          </div>
        )}
      </div>

      {/* Booking steps and service notices */}
      <div className="p-5 space-y-4">
        {/* VEHICLE UNDER MAINTENANCE WARNING BANNER - TRANSLATED IN EN, ZH, MS */}
        {hasSelectedDate && (isDateBlockedByMaintenance(selectedIsoDate) || isDateBlockedByMaintenance(selectedDayObj.dateStr)) && (
          <div className="rounded-xl border border-rose-300 bg-rose-50 p-4 shadow-xs space-y-1 animate-in fade-in-50">
            <div className="flex items-center gap-2 text-rose-950 font-bold text-xs sm:text-sm">
              <span className="h-2 w-2 rounded-full bg-rose-600 animate-pulse" />
              <span>
                {language === 'zh'
                  ? '接送专车定期检修中 · 暂停预约服务'
                  : language === 'ms'
                  ? 'Kenderaan Dalam Penyelenggaraan · Tempahan Ditutup'
                  : 'Vehicle Under Scheduled Maintenance · Bookings Unavailable'}
              </span>
            </div>
            <p className="text-xs text-rose-900 font-medium leading-relaxed">
              {language === 'zh'
                ? `接送专车（${activeVehicle.plate}）于 ${getLocalizedDayName(selectedDayObj.name)}, ${selectedDayObj.dateStr} 安排机械保养检修，所有接送预约时段均已关闭。`
                : language === 'ms'
                ? `Kenderaan transit (${activeVehicle.plate}) dijadualkan untuk penyelenggaraan mekanikal pada ${selectedDayObj.dateStr}. Semua slot ditutup dan tempahan tidak dapat dibuat.`
                : `The transit vehicle (${activeVehicle.plate}) is undergoing scheduled maintenance on ${selectedDayObj.dateStr}. All booking slots are suspended for this date.`}
            </p>
          </div>
        )}

        {/* DRIVER ON LEAVE WARNING BANNER - TRANSLATED IN EN, ZH, MS */}
        {hasSelectedDate && (isDateBlockedByLeave(selectedIsoDate) || isDateBlockedByLeave(selectedDayObj.dateStr)) && (
          <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 shadow-xs space-y-1">
            <div className="flex items-center gap-2 text-amber-950 font-bold text-xs sm:text-sm">
              <span className="h-2 w-2 rounded-full bg-amber-500" />
              <span>{t('timetable.driverOnLeaveTitle', 'Driver On Approved Leave · Bookings Unavailable')}</span>
            </div>
            <p className="text-xs text-amber-800 font-medium">
              {t('timetable.driverOnLeaveDesc', 'The van driver is on approved leave for {date}. All slots are closed and booking cannot be submitted.').replace(
                '{date}',
                `${getLocalizedDayName(selectedDayObj.name)}, ${selectedDayObj.dateStr}`
              )}
            </p>
          </div>
        )}

        {hasSelectedDate && (
          selectedDayObj.isHoliday ? (
            <p role="status" className="rounded-xl bg-rose-50 p-4 font-semibold text-rose-950">
              {selectedDayObj.holidayReason || t('timetable.closedOnHoliday', 'Van transit service is closed on this public holiday. Please choose another date above.')}
            </p>
          ) : canBookSelectedDate && children(selectedIsoDate, selectedDayObj.dateStr, setFormProgress)
        )}
      </div>
    </div>
  );
};
