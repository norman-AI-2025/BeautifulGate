'use client';

import React, { useState, useMemo, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { createPortal } from 'react-dom';
import Image from 'next/image';
import { useApp } from '@/context/AppContext';
import { useLanguage } from '@/context/LanguageContext';
import { 
  Phone, 
  MessageSquare, 
  MapPin, 
  Building2, 
  ChevronRight, 
  ChevronLeft,
  ChevronDown, 
  Navigation, 
  CheckCircle2, 
  CheckCheck, 
  Clock, 
  RotateCcw, 
  HeartHandshake, 
  Banknote, 
  AlertCircle, 
  Users, 
  Check, 
  X,
  Sparkles
} from 'lucide-react';
import { TransitBooking, TransitStatus } from '@/types';

// Helper to normalize and sort time slots chronologically
const parseTimeToMinutes = (timeStr: string): number => {
  const match = timeStr.match(/(\d{1,2}):(\d{2})\s*(am|pm)/i);
  if (!match) return 9999;
  let hours = parseInt(match[1], 10);
  const minutes = parseInt(match[2], 10);
  const period = match[3].toLowerCase();
  if (period === 'pm' && hours < 12) hours += 12;
  if (period === 'am' && hours === 12) hours = 0;
  return hours * 60 + minutes;
};

const normalizeSlotTime = (rawTime: string): string => {
  if (!rawTime) return '08:00 AM';
  const clean = rawTime.trim().split('-')[0].trim();
  return clean.replace(/\b(am|pm)\b/i, (m) => m.toUpperCase());
};

// Robust date normalizer supporting ISO YYYY-MM-DD, with/without comma, e.g. "Tuesday, 10 Nov, 2026", "10 Nov 2026"
export const normalizeDateToYMD = (dateStr?: string): string => {
  if (!dateStr) return '2026-11-10';
  const clean = dateStr.trim();
  const ymdMatch = clean.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (ymdMatch) return `${ymdMatch[1]}-${ymdMatch[2]}-${ymdMatch[3]}`;

  const dayMonthMatch = clean.match(/(\d{1,2})\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*,?\s*(\d{4})?/i);
  if (dayMonthMatch) {
    const day = dayMonthMatch[1].padStart(2, '0');
    const monthNames: Record<string, string> = {
      jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06',
      jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12'
    };
    const month = monthNames[dayMonthMatch[2].toLowerCase().slice(0, 3)] || '11';
    const year = dayMonthMatch[3] || '2026';
    return `${year}-${month}-${day}`;
  }

  const cleaned = clean.replace(/,/g, ' ');
  const parsed = new Date(cleaned);
  if (!isNaN(parsed.getTime())) {
    const y = parsed.getFullYear();
    const m = String(parsed.getMonth() + 1).padStart(2, '0');
    const d = String(parsed.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  return clean;
};

// Unified Driver Job Interface
export interface DriverJobGroup {
  id: string; // `${ymd}_${slotTime}`
  date: string;
  ymd: string;
  displayTime: string;
  timestamp: number;
  bookings: TransitBooking[];
  isCompleted: boolean;
  isActive: boolean;
  isUpcoming: boolean;
  paxCount: number;
}

export interface WeekDayItem {
  ymd: string;
  key: string;
  dayNameEn: string;
  dayNameZh: string;
  dayNameMs: string;
  dateNum: string;
  isToday: boolean;
}

export const generateWeekDays = (offsetWeeks: number = 0): WeekDayItem[] => {
  const now = new Date();
  const dayOfWeek = now.getDay();
  const diffToMonday = (dayOfWeek === 0 ? -6 : 1) - dayOfWeek;
  const monday = new Date(now);
  monday.setDate(now.getDate() + diffToMonday + (offsetWeeks * 7));

  const dayNamesEn = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const dayNamesZh = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  const dayNamesMs = ['Ahd', 'Isn', 'Sel', 'Rab', 'Kha', 'Jum', 'Sab'];
  const fullDaysEn = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const shortMonths = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  const todayYmd = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

  const days: WeekDayItem[] = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);

    const year = d.getFullYear();
    const month = d.getMonth();
    const dateNum = d.getDate();
    const dayIdx = d.getDay();
    const ymd = `${year}-${String(month + 1).padStart(2, '0')}-${String(dateNum).padStart(2, '0')}`;

    days.push({
      ymd,
      key: `${fullDaysEn[dayIdx]}, ${dateNum} ${shortMonths[month]} ${year}`,
      dayNameEn: dayNamesEn[dayIdx],
      dayNameZh: dayNamesZh[dayIdx],
      dayNameMs: dayNamesMs[dayIdx],
      dateNum: `${dateNum} ${shortMonths[month]}`,
      isToday: ymd === todayYmd,
    });
  }
  return days;
};

export const generateCurrentWeekDays = (): WeekDayItem[] => generateWeekDays(0);

const getDayLabel = (d: WeekDayItem, lang: string): string => {
  if (lang === 'zh') return d.dayNameZh;
  if (lang === 'ms') return d.dayNameMs;
  return d.dayNameEn;
};

const formatDisplayDate = (dateOrYmd: string, lang: string): string => {
  const ymd = normalizeDateToYMD(dateOrYmd);
  const [y, m, d] = ymd.split('-').map(Number);
  const dateObj = new Date(y, (m || 1) - 1, d || 1);

  if (isNaN(dateObj.getTime())) return dateOrYmd;

  const locale = lang === 'zh' ? 'zh-CN' : lang === 'ms' ? 'ms-MY' : 'en-GB';
  return dateObj.toLocaleDateString(locale, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric'
  });
};

export default function DriverPage() {
  const router = useRouter();
  const { 
    isLoaded,
    bookings, 
    updateBookingStatus, 
    currentUser, 
    profiles, 
    isDateBlockedByLeave,
    verifyDonation,
    requestDriverLeave
  } = useApp();
  const { t, language } = useLanguage();

  // Route Authentication Guard: Only authenticated Drivers (or Admins) can access
  useEffect(() => {
    if (!isLoaded) return;
    if (!currentUser) {
      router.replace('/login');
    } else if (currentUser.role !== 'driver' && currentUser.role !== 'admin') {
      router.replace('/portal');
    }
  }, [isLoaded, currentUser, router]);

  // Week navigation and view mode
  const [weekOffset, setWeekOffset] = useState<number>(0);
  const [viewMode, setViewMode] = useState<'selected_day' | 'week'>('selected_day');
  const [weekDaysList, setWeekDaysList] = useState<WeekDayItem[]>([]);
  const [selectedYmd, setSelectedYmd] = useState<string>('');
  const [calendarMonth, setCalendarMonth] = useState<Date | null>(null);
  const [isLeaveModalOpen, setIsLeaveModalOpen] = useState(false);
  const [leaveDate, setLeaveDate] = useState('');
  const [leaveReason, setLeaveReason] = useState('');
  const [leaveSubmitted, setLeaveSubmitted] = useState(false);
  const [leaveError, setLeaveError] = useState('');
  const [statusError, setStatusError] = useState('');
  const [savingStatus, setSavingStatus] = useState(false);
  const savingStatusRef = useRef(false);
  const [leaveCalendarMonth, setLeaveCalendarMonth] = useState<Date | null>(null);
  const [cashDonationModalBooking, setCashDonationModalBooking] = useState<TransitBooking | null>(null);
  const [expandedJobIds, setExpandedJobIds] = useState<Set<string>>(new Set());

  // Sync with client-side date and weekOffset dynamically
  useEffect(() => {
    const liveWeek = generateWeekDays(weekOffset);
    setWeekDaysList(liveWeek);
    const todayItem = liveWeek.find(d => d.isToday);
    const defaultDay = todayItem ?? liveWeek[0];
    setSelectedYmd(day => liveWeek.some(d => d.ymd === day) ? day : defaultDay.ymd);
  }, [weekOffset]);

  useEffect(() => {
    if (!leaveDate && selectedYmd) setLeaveDate(selectedYmd);
  }, [selectedYmd, leaveDate]);

  const submitLeaveRequest = async () => {
    if (!leaveDate) return;
    try {
      setLeaveError('');
      await requestDriverLeave({ date: leaveDate, reason: leaveReason.trim() || undefined });
      setLeaveSubmitted(true);
    } catch (error) {
      setLeaveError(error instanceof Error ? error.message : 'Unable to submit leave request.');
    }
  };

  // Driver profile being viewed/edited
  const driverProfile = useMemo(() => {
    if (currentUser?.role === 'driver') return currentUser;
    return profiles.find(p => p.role === 'driver') || currentUser;
  }, [currentUser, profiles]);

  // AUTO-POPUP FOR DRIVER: Cash collection notice
  const pendingCashDonationBooking = useMemo(() => {
    return bookings.find(b => 
      b.donation && 
      b.donation.method === 'cash' && 
      b.donation.status !== 'paid' &&
      (!b.assigned_driver || !driverProfile?.full_name || b.assigned_driver === driverProfile.full_name)
    );
  }, [bookings, driverProfile]);

  useEffect(() => {
    if (pendingCashDonationBooking && !cashDonationModalBooking) {
      setCashDonationModalBooking(pendingCashDonationBooking);
    }
  }, [pendingCashDonationBooking, cashDonationModalBooking]);

  // Approved bookings assigned to driver or all unassigned/driver runs
  const allJohanApprovedBookings = useMemo(() => {
    return bookings.filter(b => 
      b.status !== 'pending' && 
      b.status !== 'declined' && 
      (!b.assigned_driver || !driverProfile?.full_name || b.assigned_driver === driverProfile.full_name || currentUser?.role === 'admin')
    );
  }, [bookings, driverProfile, currentUser]);

  // Share the same per-day ride counts across the week strip and month picker.
  const dayRunsCountMap = useMemo(() => {
    const map = new Map<string, number>();
    allJohanApprovedBookings.forEach(booking => {
      const ymd = normalizeDateToYMD(booking.date);
      map.set(ymd, (map.get(ymd) ?? 0) + 1);
    });
    return map;
  }, [allJohanApprovedBookings]);

  // =========================================================================
  // UNIFIED STREAM OF DRIVER JOBS (COMPLETED, CURRENT, AND UPCOMING)
  // Grouped by [date + time slot] and sorted chronologically
  // =========================================================================
  const allDriverJobs: DriverJobGroup[] = useMemo(() => {
    const jobMap = new Map<string, {
      date: string;
      ymd: string;
      displayTime: string;
      timestamp: number;
      bookings: TransitBooking[];
    }>();

    allJohanApprovedBookings.forEach((b) => {
      const ymd = normalizeDateToYMD(b.date);
      const slotTime = normalizeSlotTime(b.appointment_time);
      const key = `${ymd}_${slotTime}`;

      if (!jobMap.has(key)) {
        const [y, m, d] = ymd.split('-').map(Number);
        const mins = parseTimeToMinutes(slotTime);
        const dateObj = new Date(y, (m || 1) - 1, d || 1, Math.floor(mins / 60), mins % 60);
        const timestamp = isNaN(dateObj.getTime()) ? 0 : dateObj.getTime();

        jobMap.set(key, {
          date: b.date || ymd,
          ymd,
          displayTime: slotTime,
          timestamp,
          bookings: [],
        });
      }

      jobMap.get(key)!.bookings.push(b);
    });

    const jobsList: DriverJobGroup[] = [];

    jobMap.forEach((val, id) => {
      const sortedPax = [...val.bookings].sort((a, b) => a.assigned_space.localeCompare(b.assigned_space));

      const isCompleted = sortedPax.length > 0 && sortedPax.every(b => 
        b.status === 'dropped_off' || b.status === 'en_route_next'
      );

      const isActive = sortedPax.some(b => 
        ['en_route_pickup', 'picked_up', 'en_route_hospital'].includes(b.status)
      );

      jobsList.push({
        id,
        date: val.date,
        ymd: val.ymd,
        displayTime: val.displayTime,
        timestamp: val.timestamp,
        bookings: sortedPax,
        isCompleted,
        isActive,
        isUpcoming: !isCompleted && !isActive,
        paxCount: sortedPax.length,
      });
    });

    // Chronological order: past completed first -> current in-progress -> upcoming jobs
    jobsList.sort((a, b) => a.timestamp - b.timestamp);

    return jobsList;
  }, [allJohanApprovedBookings]);

  // Filter jobs based on selected view mode (selected date vs entire week)
  const displayedJobs = useMemo(() => {
    if (viewMode === 'selected_day') {
      return allDriverJobs.filter(j => j.ymd === selectedYmd);
    }
    const weekYmds = new Set(weekDaysList.map(d => d.ymd));
    return allDriverJobs.filter(j => weekYmds.has(j.ymd));
  }, [allDriverJobs, viewMode, selectedYmd, weekDaysList]);

  // Determine current active job or first upcoming non-completed job
  const currentJob = useMemo(() => {
    const active = displayedJobs.find(j => j.isActive && !j.isCompleted);
    if (active) return active;
    const upcoming = displayedJobs.find(j => !j.isCompleted);
    if (upcoming) return upcoming;
    return null; // All jobs completed, no active current job
  }, [displayedJobs]);

  // Centered job in viewport
  const [centeredJobId, setCenteredJobId] = useState<string | null>(null);
  const jobRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const hasInitialScrolled = useRef<boolean>(false);

  // Auto-scroll current job to center of screen on initial load
  useEffect(() => {
    if (!hasInitialScrolled.current && currentJob && isLoaded && allDriverJobs.length > 0) {
      setCenteredJobId(currentJob.id);
      const timer = setTimeout(() => {
        const el = jobRefs.current.get(currentJob.id);
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'center' });
          hasInitialScrolled.current = true;
        }
      }, 350);
      return () => clearTimeout(timer);
    }
  }, [currentJob, isLoaded, allDriverJobs]);

  // Detect which job container is in the center of the screen as driver scrolls
  useEffect(() => {
    let ticking = false;

    const checkCenteredJob = () => {
      const viewportCenter = window.innerHeight / 2;
      let closestId: string | null = null;
      let minDistance = Infinity;

      jobRefs.current.forEach((el, id) => {
        if (!el) return;
        const rect = el.getBoundingClientRect();
        const elCenter = rect.top + rect.height / 2;
        const dist = Math.abs(viewportCenter - elCenter);
        if (dist < minDistance) {
          minDistance = dist;
          closestId = id;
        }
      });

      if (closestId && closestId !== centeredJobId) {
        setCenteredJobId(closestId);
      }
      ticking = false;
    };

    const onScroll = () => {
      if (!ticking) {
        window.requestAnimationFrame(checkCenteredJob);
        ticking = true;
      }
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    checkCenteredJob();

    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, [allDriverJobs, centeredJobId]);

  // USER SPEC: "after completed it will scroll to next job"
  const autoScrollToNextJob = (completedJobId: string) => {
    const currentIndex = allDriverJobs.findIndex(j => j.id === completedJobId);
    if (currentIndex === -1) return;

    // Find the next upcoming non-completed job, or the next adjacent job
    const nextJob = allDriverJobs.slice(currentIndex + 1).find(j => !j.isCompleted) || allDriverJobs[currentIndex + 1];

    if (nextJob) {
      setTimeout(() => {
        const el = jobRefs.current.get(nextJob.id);
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'center' });
          setCenteredJobId(nextJob.id);
        }
      }, 450);
    }
  };

  // Helper for single passenger status transition
  const getPassengerStatusAction = (status: TransitStatus) => {
    switch (status) {
      case 'pending':
      case 'approved':
        return {
          nextStatus: 'en_route_pickup' as TransitStatus,
          label: t('driverManifest.startRouteToPickup', 'Start Route to Pickup'),
          icon: Navigation,
          bgClass: 'bg-[#F37021] hover:bg-[#D9530F] text-white',
        };
      case 'en_route_pickup':
        return {
          nextStatus: 'picked_up' as TransitStatus,
          label: t('driverManifest.donePickUp', 'Done Pick Up'),
          icon: CheckCheck,
          bgClass: 'bg-emerald-600 hover:bg-emerald-700 text-white',
        };
      case 'picked_up':
        return {
          nextStatus: 'en_route_hospital' as TransitStatus,
          label: t('driverManifest.departToHospital', 'Depart to Hospital'),
          icon: Navigation,
          bgClass: 'bg-[#F37021] hover:bg-[#D9530F] text-white',
        };
      case 'en_route_hospital':
        return {
          nextStatus: 'dropped_off' as TransitStatus,
          label: t('driverManifest.doneDropOff', 'Done Drop Off'),
          icon: MapPin,
          bgClass: 'bg-emerald-700 hover:bg-emerald-800 text-white',
        };
      case 'dropped_off':
      case 'en_route_next':
      default:
        return {
          nextStatus: null,
          label: t('driverManifest.dropOffCompleted', 'Drop Off Completed'),
          icon: CheckCircle2,
          bgClass: 'bg-neutral-100 text-neutral-500 cursor-default border border-neutral-200',
        };
    }
  };

  const saveRouteStatus = async (bookingIds: string[], nextStatus: TransitStatus) => {
    if (savingStatusRef.current) return false;
    savingStatusRef.current = true;
    setSavingStatus(true);
    setStatusError('');
    try {
      const results = await Promise.all(bookingIds.map(id => updateBookingStatus(id, nextStatus)));
      if (results.every(Boolean)) return true;
      setStatusError(t('driverManifest.statusSaveFailed', 'Could not save every trip status. Please try again.'));
      return false;
    } finally {
      savingStatusRef.current = false;
      setSavingStatus(false);
    }
  };

  const handleAdvancePassenger = async (jobId: string, bookingId: string, nextStatus: TransitStatus | null) => {
    if (!nextStatus) return;
    if (!(await saveRouteStatus([bookingId], nextStatus))) return;

    // If marking dropped_off, check if all other passengers in this job are completed
    if (nextStatus === 'dropped_off') {
      const job = allDriverJobs.find(j => j.id === jobId);
      if (job) {
        const otherBookings = job.bookings.filter(b => b.id !== bookingId);
        const willCompleteJob = otherBookings.every(b => b.status === 'dropped_off' || b.status === 'en_route_next');
        if (willCompleteJob) {
          autoScrollToNextJob(jobId);
        }
      }
    }
  };

  // Advance all passengers in the current time slot to the next collective stage
  const handleAdvanceEntireSlot = async (job: DriverJobGroup) => {
    const stages: [TransitStatus[], TransitStatus][] = [
      [['approved', 'pending'], 'en_route_pickup'],
      [['en_route_pickup'], 'picked_up'],
      [['picked_up'], 'en_route_hospital'],
      [['en_route_hospital'], 'dropped_off'],
    ];
    for (const [current, next] of stages) {
      const ids = job.bookings.filter(booking => current.includes(booking.status)).map(booking => booking.id);
      if (!ids.length) continue;
      if (await saveRouteStatus(ids, next) && next === 'dropped_off') autoScrollToNextJob(job.id);
      return;
    }
  };

  // Block rendering dashboard if not authenticated or not driver/admin
  if (!isLoaded || !currentUser || (currentUser.role !== 'driver' && currentUser.role !== 'admin')) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-neutral-900 text-white">
        <div className="flex flex-col items-center gap-3">
          <div className="h-8 w-8 border-2 border-orange-500 border-t-transparent rounded-full animate-spin" />
          <p className="text-xs font-bold text-neutral-400">Verifying driver credentials...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#f8fafc] text-neutral-900 pb-36">
      <main className="max-w-xl mx-auto px-4 pt-5 sm:px-6 space-y-6">
        {statusError && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm font-semibold text-red-900">{statusError}</p>}
        {/* PENDING APPROVAL WARNING NOTICE */}
        {driverProfile && driverProfile.is_approved === false && (
          <div className="rounded-xl border border-amber-300 bg-amber-50/80 p-4 shadow-xs space-y-1.5">
            <div className="flex items-center gap-2 text-amber-900 font-bold text-sm">
              <Clock className="h-4 w-4 text-amber-600 shrink-0" />
              <span>{t('driver.accountPendingTitle', 'Staff Account Awaiting Administrator Approval')}</span>
            </div>
            <p className="text-xs text-amber-800 leading-relaxed font-medium">
              {t('driver.accountPendingDesc', 'Your staff / driver credentials have been submitted and are pending verification and approval by a Beautiful Gate Seremban administrator before active dispatch missions are scheduled.')}
            </p>
          </div>
        )}

        {/* ============================================================== */}
        {/* UPCOMING DAYS THIS WEEK CALENDAR BAR                           */}
        {/* ============================================================== */}
        <div className="rounded-2xl border border-neutral-200 bg-white p-4 sm:p-5 shadow-xs space-y-3.5">

          <div className="flex items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                aria-expanded={calendarMonth !== null}
                onClick={() => {
                  if (calendarMonth) {
                    setCalendarMonth(null);
                    return;
                  }
                  const today = generateWeekDays().find(day => day.isToday);
                  if (!today) return;
                  setWeekOffset(0);
                  setSelectedYmd(today.ymd);
                  setViewMode('selected_day');
                  setCalendarMonth(new Date(`${today.ymd}T00:00:00`));
                }}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-orange-200 bg-orange-50 px-3 text-sm font-semibold text-orange-900 transition-colors hover:bg-orange-100"
              >
                {t('driver.selectDate', 'Select date')}
                <ChevronDown aria-hidden="true" className={`size-4 motion-safe:transition-transform ${calendarMonth ? 'rotate-180' : ''}`} />
              </button>
              <button
                type="button"
                onClick={() => {
                  setLeaveSubmitted(false);
                  setLeaveError('');
                  setLeaveCalendarMonth(new Date(`${leaveDate || selectedYmd || generateWeekDays()[0].ymd}T00:00:00`));
                  setIsLeaveModalOpen(true);
                }}
                className="inline-flex min-h-11 items-center rounded-xl border border-orange-200 bg-orange-50 px-3 text-sm font-semibold text-orange-900 transition-colors hover:bg-orange-100"
              >
                {t('driver.takeLeave', 'Take leave')}
              </button>
            </div>

          </div>

          {calendarMonth && (() => {
            const year = calendarMonth.getFullYear();
            const month = calendarMonth.getMonth();
            const firstWeekday = new Date(year, month, 1).getDay();
            const dayCount = new Date(year, month + 1, 0).getDate();
            const locale = language === 'zh' ? 'zh-CN' : language === 'ms' ? 'ms-MY' : 'en-GB';
            const today = generateWeekDays().find(day => day.isToday)?.ymd;

            return (
              <div className="space-y-3 rounded-2xl border-2 border-[#F37021] bg-white p-4 shadow-xl">
                <div className="flex items-center justify-between border-b border-neutral-200 pb-2">
                  <span className="text-sm font-extrabold">
                    {calendarMonth.toLocaleDateString(locale, { month: 'long', year: 'numeric' })}
                  </span>
                  <div className="flex gap-1">
                    <button type="button" aria-label="Previous month" className="grid size-11 place-items-center rounded-lg hover:bg-neutral-100" onClick={() => setCalendarMonth(new Date(year, month - 1, 1))}>
                      <ChevronLeft className="size-4" />
                    </button>
                    <button type="button" aria-label="Next month" className="grid size-11 place-items-center rounded-lg hover:bg-neutral-100" onClick={() => setCalendarMonth(new Date(year, month + 1, 1))}>
                      <ChevronRight className="size-4" />
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-7 gap-1 text-center text-xs font-bold text-neutral-500">
                  {Array.from({ length: 7 }, (_, index) => (
                    <span key={index}>{new Date(2024, 0, 7 + index).toLocaleDateString(locale, { weekday: 'short' })}</span>
                  ))}
                </div>
                <div className="grid grid-cols-7 gap-1">
                  {Array.from({ length: firstWeekday }, (_, index) => <span key={`blank-${index}`} aria-hidden="true" />)}
                  {Array.from({ length: dayCount }, (_, index) => {
                    const day = index + 1;
                    const ymd = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
                    const rides = dayRunsCountMap.get(ymd) ?? 0;
                    const rideLabel = language === 'zh' ? `${rides} 趟`
                      : language === 'ms' ? `${rides} perjalanan`
                      : `${rides} ${rides === 1 ? 'ride' : 'rides'}`;
                    return (
                      <button
                        key={ymd}
                        type="button"
                        aria-label={`${formatDisplayDate(ymd, language)}, ${rideLabel}`}
                        aria-current={ymd === today ? 'date' : undefined}
                        aria-pressed={ymd === selectedYmd}
                        className="group flex min-h-11 flex-col items-center justify-center rounded-xl border border-transparent text-xs font-bold transition-colors hover:border-orange-400 hover:bg-orange-50 aria-[current=date]:border-orange-300 aria-[current=date]:bg-orange-100 aria-pressed:bg-orange-700 aria-pressed:text-white aria-pressed:hover:bg-orange-800"
                        onClick={() => {
                          const currentMonday = generateWeekDays()[0].ymd;
                          const daysFromMonday = (Date.parse(ymd) - Date.parse(currentMonday)) / 86_400_000;
                          setWeekOffset(Math.floor(daysFromMonday / 7));
                          setSelectedYmd(ymd);
                          setViewMode('selected_day');
                          setCalendarMonth(null);
                        }}
                      >
                        <span>{day}</span>
                        {rides > 0 ? (
                          <span
                            aria-hidden="true"
                            className="mt-0.5 min-w-4 rounded-full border border-emerald-300 bg-emerald-50 px-1 text-[10px] font-bold leading-4 tabular-nums text-emerald-700 group-aria-pressed:border-white/70 group-aria-pressed:bg-white/20 group-aria-pressed:text-white"
                          >
                            {rides}
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })()}
          {/* 7-Day Calendar Strip */}
          <div className="grid grid-cols-7 gap-1.5 sm:gap-2">
            {weekDaysList.map((d) => {
              const runCount = dayRunsCountMap.get(d.ymd) || 0;
              const dayLabel = getDayLabel(d, language);
              const isDayOnLeave = isDateBlockedByLeave(d.ymd);
              const isSelected = selectedYmd === d.ymd;

              return (
                <button
                  key={d.ymd}
                  type="button"
                  onClick={() => {
                    setSelectedYmd(d.ymd);
                    setViewMode('selected_day');
                    // Smoothly scroll to the first job matching this date
                    const targetJob = allDriverJobs.find(j => j.ymd === d.ymd);
                    if (targetJob) {
                      const el = jobRefs.current.get(targetJob.id);
                      if (el) {
                        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
                        setCenteredJobId(targetJob.id);
                      }
                    }
                  }}
                  className={`py-2 px-1 rounded-xl flex flex-col items-center justify-center transition-all tap-target relative cursor-pointer ${
                    isSelected
                      ? 'bg-[#F37021] text-white shadow-xs font-bold'
                      : isDayOnLeave
                      ? 'bg-amber-100/70 border border-amber-300 text-amber-900 font-bold'
                      : d.isToday
                      ? 'bg-orange-50/80 hover:bg-orange-100 border border-orange-300 text-neutral-900 font-bold'
                      : 'bg-neutral-50 hover:bg-neutral-100 border border-neutral-200 text-neutral-700 font-medium'
                  }`}
                >
                  {/* Today Badge */}
                  {d.isToday && (
                    <span className={`text-[7px] sm:text-[8px] font-bold uppercase tracking-wider px-1 rounded-full mb-0.5 leading-tight ${
                      isSelected ? 'bg-white text-[#F37021]' : 'bg-[#F37021] text-white'
                    }`}>
                      {t('driver.today', 'Today')}
                    </span>
                  )}

                  {/* Day of week */}
                  <span className={`text-[10px] uppercase font-mono ${isSelected ? 'text-orange-100' : 'text-neutral-500'}`}>
                    {dayLabel}
                  </span>

                  {/* Date number */}
                  <span className="text-xs font-bold mt-0.5 tabular-nums">
                    {d.dateNum.split(' ')[0]}
                  </span>

                  {/* On leave indicator or Run count pill */}
                  {isDayOnLeave ? (
                    <span className={`mt-1 text-[8px] px-1 py-0.2 rounded font-bold uppercase tracking-wider ${
                      isSelected ? 'bg-white text-amber-900' : 'bg-amber-200 text-amber-900'
                    }`}>
                      {t('driver.onLeaveTag', 'Leave')}
                    </span>
                  ) : runCount > 0 ? (
                    <span className={`mt-1 text-[9px] px-1.5 py-0.2 rounded-full font-mono font-bold leading-none tabular-nums ${
                      isSelected
                        ? 'bg-white text-[#F37021]'
                        : 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                    }`}>
                      {runCount}
                    </span>
                  ) : (
                    <span className={`mt-1.5 h-1.5 w-1.5 rounded-full ${isSelected ? 'bg-white/40' : 'bg-neutral-300'}`} />
                  )}
                </button>
              );
            })}
          </div>

          {/* View Mode Filter Switcher: Selected Day vs Entire Week */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-neutral-100">
            <div className="flex items-center gap-1 bg-neutral-100 p-1 rounded-xl">
              <button
                type="button"
                onClick={() => setViewMode('selected_day')}
                className={`px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  viewMode === 'selected_day'
                    ? 'bg-white text-neutral-900 shadow-xs'
                    : 'text-neutral-500 hover:text-neutral-900'
                }`}
              >
                {t('driver.selectedDayTasks', 'Selected Day')} ({allDriverJobs.filter(j => j.ymd === selectedYmd).length})
              </button>
              <button
                type="button"
                onClick={() => setViewMode('week')}
                className={`px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  viewMode === 'week'
                    ? 'bg-white text-neutral-900 shadow-xs'
                    : 'text-neutral-500 hover:text-neutral-900'
                }`}
              >
                {t('driver.entireWeekTasks', 'Entire Week')} ({allDriverJobs.filter(j => weekDaysList.some(d => d.ymd === j.ymd)).length})
              </button>
            </div>

            <span className="text-[11px] font-semibold text-neutral-600">
              {selectedYmd && formatDisplayDate(selectedYmd, language)}
            </span>
          </div>
        </div>

        {/* ON LEAVE NOTICE BANNER */}
        {isDateBlockedByLeave(selectedYmd) && (
          <div className="rounded-xl border border-amber-400 bg-amber-50 p-4 shadow-xs space-y-1.5 animate-in fade-in-50">
            <div className="flex items-center gap-2 text-amber-950 font-bold text-sm">
              <AlertCircle className="h-4 w-4 text-amber-600 shrink-0" />
              <span>{t('driver.onLeaveBannerTitle', 'ON LEAVE · Transport Services Suspended')}</span>
            </div>
            <p className="text-xs text-amber-900 leading-relaxed font-medium">
              {t('driver.onLeaveBannerDesc', 'You are officially registered as ON LEAVE on {date} with administrator approval. Public beneficiary bookings for this day are closed and no transport missions are assigned.').replace('{date}', formatDisplayDate(selectedYmd, language))}
            </p>
          </div>
        )}

        {/* ============================================================== */}
        {/* UP-TO-DOWN SCROLL OF JOB CONTAINERS                            */}
        {/* Center job has green outline; completed are faded/blurred;     */}
        {/* upcoming are clear; scrolling to completed makes it clear!     */}
        {/* ============================================================== */}
        <div className="space-y-4">
          <div className="flex items-center justify-between px-1">
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-bold text-neutral-900 tracking-tight">
                {t('driver.upcomingJobsTitle', 'Dispatch Missions Timeline')}
              </h2>
            </div>
            <span className="text-xs font-semibold text-neutral-500 tabular-nums">
              {displayedJobs.filter(j => !j.isCompleted).length} {t('driver.upcomingCount', 'Upcoming')}
            </span>
          </div>

          {displayedJobs.length === 0 ? (
            <p className="rounded-2xl border border-neutral-200 bg-white p-8 text-center text-sm font-bold text-neutral-900 shadow-xs">
              {t('driver.noJobsFound', 'No scheduled job')}
            </p>
          ) : (
            <div className="space-y-6 pt-2">
              {displayedJobs.map((job) => {
                const isCentered = centeredJobId === job.id;
                const isCompleted = job.isCompleted;
                const isCurrentJob = currentJob?.id === job.id;

                // Container Styling:
                // - ONLY the current job gets glowing green outline (even if driver scrolls back to completed job, completed never gets green glow)
                // - Completed & centered (scrolled back): clear, unblurred with neutral border
                // - Completed & not centered: readable with a subtle border
                // - Upcoming: clean, crisp, neutral border
                let containerStyle = '';
                if (isCurrentJob) {
                  containerStyle = 'border-2 border-emerald-600 ring-2 ring-emerald-500/15 shadow-sm bg-white opacity-100 blur-0 z-20';
                } else if (isCompleted) {
                  if (isCentered) {
                    // Scrolled back to completed job: unblurred, clear, but standard neutral border (NEVER glowing green)
                    containerStyle = 'border border-neutral-300 bg-white opacity-100 blur-0 scale-100 shadow-xs z-10';
                  } else {
                    // Keep completed trip details readable when not focused.
                    containerStyle = 'border border-neutral-200 bg-white shadow-xs z-10';
                  }
                } else {
                  // Upcoming jobs
                  containerStyle = 'border border-neutral-200 bg-white shadow-xs opacity-100 blur-0 hover:border-neutral-300 z-10';
                }

                return (
                  (() => {
                    const isExpanded = isCurrentJob || expandedJobIds.has(job.id);
                    return (
                  <div
                    key={job.id}
                    id={`job-${job.id}`}
                    ref={(el) => {
                      if (el) jobRefs.current.set(job.id, el);
                      else jobRefs.current.delete(job.id);
                    }}
                    onClick={() => {
                      if (!isCurrentJob && !isCompleted) {
                        setExpandedJobIds(previous => {
                          const next = new Set(previous);
                          if (next.has(job.id)) next.delete(job.id); else next.add(job.id);
                          return next;
                        });
                      }
                      // Tap any container (e.g. faded completed one) to scroll it to center and make it clear
                      if (!isCentered) {
                        const el = jobRefs.current.get(job.id);
                        el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                        setCenteredJobId(job.id);
                      }
                    }}
                    className={`relative overflow-hidden rounded-3xl transition-colors duration-200 ${containerStyle}`}
                  >
                    {/* Job Header */}
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-orange-100 bg-linear-to-br from-orange-50 via-amber-50/60 to-white px-4 py-4 sm:px-5">
                      <div className="space-y-1">
                        <div className="flex flex-col items-start gap-1">
                          {/* Date Badge */}
                          <span className="order-2 text-sm text-neutral-700">
                            {formatDisplayDate(job.date, language)}
                          </span>

                          {/* Time Slot */}
                          <span className="order-1 text-xl font-bold tracking-tight tabular-nums text-neutral-950">
                            {job.displayTime}
                          </span>

                          {/* Real-time date & time status pill */}
                          {(() => {
                            const now = new Date();
                            const todayYmd = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
                            const isToday = job.ymd === todayYmd;
                            const currentMins = now.getHours() * 60 + now.getMinutes();
                            const jobMins = parseTimeToMinutes(job.displayTime);

                            if (job.isCompleted) return null;

                            if (isToday) {
                              if (Math.abs(currentMins - jobMins) <= 60) {
                                return (
                                  <span className="inline-flex items-center gap-1 text-[10px] font-black bg-emerald-100 border border-emerald-300 text-emerald-800 px-2 py-0.5 rounded-full animate-pulse">
                                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-600" />
                                    {t('driver.currentActiveSlot', 'Active Time Slot')}
                                  </span>
                                );
                              } else if (currentMins < jobMins) {
                                return (
                                  <span className="inline-flex items-center gap-1 text-[10px] font-bold bg-blue-50 border border-blue-200 text-blue-800 px-2 py-0.5 rounded-full">
                                    <Clock className="h-3 w-3 text-blue-600" />
                                    {t('driver.upcomingToday', 'Upcoming Today')}
                                  </span>
                                );
                              }
                            }
                            return null;
                          })()}
                        </div>

                        {/* Customer count & Seat capacity */}
                        <p className="text-sm font-medium text-neutral-600 pt-0.5">
                          <span>{job.paxCount} {job.paxCount === 1 ? t('driverManifest.customer', 'Customer') : t('driverManifest.customers', 'Customers')}</span>
                        </p>
                      </div>

                      {/* Status Badges & Advance All */}
                      <div className="flex items-center gap-2">
                        {isCompleted ? (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-neutral-100 text-neutral-600 border border-neutral-200 flex items-center gap-1">
                            <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                            {t('driver.completedSlot', 'Completed')}
                          </span>
                        ) : isCurrentJob ? null : job.isActive ? (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide bg-[#F37021] text-white flex items-center gap-1 shadow-xs">
                            <span className="h-1.5 w-1.5 rounded-full bg-white/80" />
                            {t('driverManifest.inProgress', 'In Progress')}
                          </span>
                        ) : null}

                        {/* Collective Advance All Button if multiple pax */}
                        {job.paxCount > 1 && !isCompleted && (
                          <button
                            type="button"
                            disabled={savingStatus}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleAdvanceEntireSlot(job);
                            }}
                            className="text-[11px] font-bold text-neutral-900 bg-white hover:bg-orange-50 border border-orange-300 px-3 py-1 rounded-xl shadow-xs transition-all active:scale-95 cursor-pointer"
                          >
                            {savingStatus ? t('common.saving', 'Saving…') : t('driverManifest.advanceAll', 'Advance All')}
                          </button>
                        )}
                      </div>
                    </div>

                    {!isExpanded && (
                      <div className="space-y-2 px-4 py-4 sm:px-5">
                        <p className="text-sm font-semibold text-neutral-900">
                          {job.bookings[0]?.journey_type === 'return' ? t('admin.returnTrip', 'Return: Hospital → Home') : t('admin.goTrip', 'Go: Pickup → Hospital')}
                        </p>
                        <p className="break-words text-sm text-neutral-700">
                          <span className="font-medium text-neutral-500">{t('driver.pickupAddress', 'Pickup address')}:</span>{' '}
                          {job.bookings[0]?.pickup_address}
                        </p>
                      </div>
                    )}

                    {isExpanded && <>
                    {/* Passenger Manifest Cards inside this Job */}
                    <div className="space-y-3.5 p-4 sm:p-5">
                      {job.bookings.map((booking) => {
                        const statusAction = getPassengerStatusAction(booking.status);
                        const StatusIcon = statusAction.icon;
                        const cleanPhone = booking.phone.replace(/[^0-9]/g, '');

                        return (
                          <div
                            key={booking.id}
                            className="rounded-2xl border border-neutral-200 bg-white p-4 space-y-4 shadow-xs"
                          >
                            {/* Passenger Name & Assigned Seat */}
                            <div className="flex items-start justify-between gap-2 border-b border-neutral-200/60 pb-2.5">
                              <div>
                                <h4 className="text-base font-black text-neutral-900 leading-tight">
                                  {booking.passenger_name}
                                </h4>
                                <div className="flex flex-wrap items-center gap-1.5 mt-1">
                                  {/* Journey Badge (Go vs Return) */}
                                  {(() => {
                                    const isReturn = booking.journey_type === 'return' || (booking.clinic_department || '').toLowerCase().includes('return');
                                    return (
                                      <span className={`inline-flex items-center gap-1 text-[10px] font-extrabold px-2 py-0.5 rounded-md border ${
                                        isReturn 
                                          ? 'bg-amber-100 text-amber-950 border-amber-300' 
                                          : 'bg-blue-100 text-blue-950 border-blue-300'
                                      }`}>
                                        {isReturn ? t('admin.returnTrip', 'Return: Hospital → Home') : t('admin.goTrip', 'Go: Pickup → Hospital')}
                                      </span>
                                    );
                                  })()}

                                  {/* Cash or QR donation tag */}
                                  {booking.donation && (
                                    booking.donation.method === 'cash' ? (
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setCashDonationModalBooking(booking);
                                        }}
                                        className={`inline-flex items-center gap-1.5 text-[11px] font-extrabold px-2.5 py-1 rounded-lg border transition-all tap-target cursor-pointer ${
                                          booking.donation.status === 'paid'
                                            ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                                            : 'bg-amber-100 hover:bg-amber-200 text-amber-950 border-amber-300 shadow-2xs active:scale-95'
                                        }`}
                                      >
                                        <Banknote className="h-3.5 w-3.5 text-amber-700" />
                                        <span>
                                          RM {booking.donation.amount.toFixed(2)} ({booking.donation.status === 'paid' ? t('donation.received', 'Received') : t('driver.collectCash', 'Collect Cash')})
                                        </span>
                                      </button>
                                    ) : (
                                      <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-900 border border-emerald-300">
                                        <HeartHandshake className="h-3.5 w-3.5 text-emerald-700" />
                                        <span>{t('driver.qrDonated', 'QR Donated: RM {amount}').replace('{amount}', booking.donation.amount.toFixed(2))}</span>
                                      </span>
                                    )
                                  )}
                                </div>
                              </div>

                              {booking.status !== 'approved' && <span className={`text-[10px] font-mono font-extrabold uppercase px-2.5 py-1 rounded-md whitespace-nowrap ${
                                booking.status === 'dropped_off'
                                  ? 'bg-emerald-100 text-emerald-900 border border-emerald-200'
                                  : booking.status === 'en_route_pickup' || booking.status === 'picked_up' || booking.status === 'en_route_hospital'
                                  ? 'bg-[#F37021] text-white'
                                  : 'bg-orange-100 text-orange-900'
                              }`}>
                                {booking.status.replace(/_/g, ' ')}
                              </span>}
                            </div>

                            {/* Addresses with Navigation links */}
                            <div className="relative space-y-4 before:absolute before:top-4 before:bottom-5 before:left-3.5 before:border-l-2 before:border-dashed before:border-orange-200">
                              {/* Pickup */}
                              <div className="relative flex items-start gap-3">
                                <MapPin className="size-7 rounded-full border border-orange-200 bg-orange-50 p-1.5 text-orange-800 shrink-0" />
                                <div className="flex-1">
                                  <span className="text-sm font-medium text-neutral-600 block">
                                    {t('driver.pickupAddress', 'Pickup Address')}
                                  </span>
                                  <a
                                    href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(booking.pickup_address)}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    onClick={(e) => e.stopPropagation()}
                                    className="break-words text-sm font-semibold text-neutral-950 hover:text-orange-800 hover:underline leading-snug block mt-0.5"
                                  >
                                    {booking.pickup_address}
                                  </a>
                                </div>
                              </div>

                              {/* Destination */}
                              <div className="relative flex items-start gap-3">
                                <Building2 className="size-7 rounded-full bg-orange-700 p-1.5 text-white shrink-0" />
                                <div className="flex-1">
                                  <span className="text-sm font-medium text-neutral-600 block">
                                    {t('driver.dropOffAddress', 'Drop-off address')}
                                  </span>
                                  <a
                                    href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(booking.hospital_name)}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    onClick={(e) => e.stopPropagation()}
                                    className="break-words text-sm font-semibold text-neutral-950 hover:text-orange-800 hover:underline leading-snug block mt-0.5"
                                  >
                                    {booking.hospital_name}
                                  </a>
                                </div>
                              </div>
                            </div>

                            {/* Call, WhatsApp, and 4-Stage Status Advance Button */}
                            <div className="pt-1 space-y-2">
                              <div className="grid grid-cols-2 gap-2 rounded-2xl border border-emerald-100 bg-emerald-50/50 p-2.5">
                                <a
                                  href={`tel:${booking.phone}`}
                                  onClick={(e) => e.stopPropagation()}
                                  className="min-h-11 rounded-xl border border-emerald-200 bg-white hover:bg-emerald-100 text-emerald-950 font-semibold text-sm flex items-center justify-center gap-1.5 tap-target transition-colors"
                                >
                                  <Phone className="h-4 w-4 text-emerald-600" />
                                  <span>{t('driver.call', 'Call')}</span>
                                </a>

                                <a
                                  href={`https://wa.me/${cleanPhone}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  onClick={(e) => e.stopPropagation()}
                                  className="min-h-11 rounded-xl border border-emerald-200 bg-white hover:bg-emerald-100 text-emerald-950 font-semibold text-sm flex items-center justify-center gap-1.5 tap-target transition-colors"
                                >
                                  <MessageSquare className="h-4 w-4 text-emerald-600" />
                                  <span>{t('driver.whatsapp', 'WhatsApp')}</span>
                                </a>
                              </div>

                              {/* Status Action Button */}
                              {statusAction.nextStatus ? (
                                <button
                                  type="button"
                                  disabled={savingStatus}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleAdvancePassenger(job.id, booking.id, statusAction.nextStatus);
                                  }}
                                  className={`w-full h-11 rounded-xl flex items-center justify-center gap-2 font-black text-xs sm:text-sm tracking-tight shadow-md transition-all active:scale-[0.98] tap-target cursor-pointer ${statusAction.bgClass}`}
                                >
                                  <StatusIcon className="h-4 w-4 stroke-[2.5]" />
                                  <span>{savingStatus ? t('common.saving', 'Saving…') : statusAction.label}</span>
                                </button>
                              ) : (
                                <div className="w-full h-10 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-900 flex items-center justify-center gap-2 font-black text-xs">
                                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                                  <span>{t('driverManifest.dropOffCompleted', 'Drop Off Completed')}</span>
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div></>}
                  </div>
                    );
                  })()
                );
              })}
            </div>
          )}
        </div>
      </main>

      {/* Floating Jump to Current Job Button */}
      {currentJob && centeredJobId !== currentJob.id && (
        <button
          type="button"
          onClick={() => {
            setExpandedJobIds(new Set());
            const el = jobRefs.current.get(currentJob.id);
            if (el) {
              el.scrollIntoView({ behavior: 'smooth', block: 'center' });
              setCenteredJobId(currentJob.id);
            }
          }}
          className="fixed bottom-6 left-1/2 -translate-x-1/2 z-40 px-4 py-2 rounded-full bg-neutral-900 hover:bg-neutral-800 text-white font-bold text-xs shadow-lg flex items-center gap-2 border border-neutral-700/80 backdrop-blur-md cursor-pointer tap-target transition-all active:scale-[0.98]"
        >
          <Navigation className="h-3.5 w-3.5 text-white" />
          <span>
            {language === 'zh'
              ? '跳转至当前行程'
              : language === 'ms'
              ? 'Pergi ke Tugas Semasa'
              : t('driver.jumpToCurrentJob', 'Jump to Current Job')}
          </span>
        </button>
      )}

      {isLeaveModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4" onClick={() => setIsLeaveModalOpen(false)}>
          <div className="w-full max-w-md overflow-hidden rounded-3xl bg-white shadow-2xl" onClick={(event) => event.stopPropagation()}>
            <div className="flex items-start justify-between border-b border-orange-100 bg-orange-50/60 px-6 py-5">
              <h2 className="text-xl font-extrabold text-neutral-900">{t('driver.requestLeave', 'Request Driver Leave')}</h2>
              <button type="button" aria-label="Close" onClick={() => setIsLeaveModalOpen(false)} className="grid size-8 place-items-center rounded-full text-neutral-500 hover:bg-white hover:text-neutral-900">×</button>
            </div>
            {leaveSubmitted ? (
              <div className="space-y-4 p-6 text-center">
                <div className="mx-auto grid size-14 place-items-center rounded-full bg-emerald-500 text-2xl font-bold text-white">✓</div>
                <h3 className="text-lg font-bold">{t('driver.leaveSubmitted', 'Leave request submitted')}</h3>
                <button type="button" onClick={() => setIsLeaveModalOpen(false)} className="w-full rounded-xl bg-neutral-900 py-3 text-sm font-bold text-white">{t('common.done', 'Done')}</button>
              </div>
            ) : (
              <div className="space-y-5 p-6">
                <div>
                  <label className="mb-2 block text-sm font-bold">{t('driver.leaveDate', 'Leave Date')}</label>
                  <div className="rounded-2xl border border-neutral-200 bg-neutral-50 p-3">
                    {leaveCalendarMonth && (() => {
                      const year = leaveCalendarMonth.getFullYear();
                      const month = leaveCalendarMonth.getMonth();
                      const firstWeekday = new Date(year, month, 1).getDay();
                      const dayCount = new Date(year, month + 1, 0).getDate();
                      return <>
                        <div className="mb-3 flex items-center justify-between">
                          <span className="text-sm font-extrabold">{leaveCalendarMonth.toLocaleDateString(language === 'zh' ? 'zh-CN' : language === 'ms' ? 'ms-MY' : 'en-GB', { month: 'long', year: 'numeric' })}</span>
                          <div className="flex gap-1"><button type="button" onClick={() => setLeaveCalendarMonth(new Date(year, month - 1, 1))} className="grid size-8 place-items-center rounded-lg hover:bg-white">‹</button><button type="button" onClick={() => setLeaveCalendarMonth(new Date(year, month + 1, 1))} className="grid size-8 place-items-center rounded-lg hover:bg-white">›</button></div>
                        </div>
                        <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-bold text-neutral-500">{Array.from({ length: 7 }, (_, index) => <span key={index}>{new Date(2024, 0, 7 + index).toLocaleDateString('en-GB', { weekday: 'short' })}</span>)}</div>
                        <div className="mt-1 grid grid-cols-7 gap-1">{Array.from({ length: firstWeekday }, (_, index) => <span key={`empty-${index}`} />)}{Array.from({ length: dayCount }, (_, index) => { const day = index + 1; const ymd = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`; return <button key={ymd} type="button" onClick={() => setLeaveDate(ymd)} className={`min-h-9 rounded-lg text-xs font-bold transition-colors hover:bg-orange-100 ${leaveDate === ymd ? 'bg-orange-600 text-white hover:bg-orange-700' : ''}`}>{day}</button>; })}</div>
                      </>;
                    })()}
                  </div>
                </div>
                <div><label className="mb-2 block text-sm font-bold">{t('driver.leaveReason', 'Reason for Leave (Optional)')}</label><textarea value={leaveReason} onChange={(event) => setLeaveReason(event.target.value)} placeholder={t('driver.leaveReasonPlaceholder', 'e.g. Medical appointment, family matter, routine checkup')} rows={3} className="w-full resize-none rounded-xl border border-neutral-200 px-3 py-2.5 text-sm outline-none focus:border-orange-400" /></div>
                {leaveError && <p className="text-sm font-medium text-red-600">{leaveError}</p>}
                <button type="button" disabled={!leaveDate} onClick={submitLeaveRequest} className="w-full rounded-xl bg-orange-600 py-3 text-sm font-bold text-white transition-colors hover:bg-orange-700 disabled:cursor-not-allowed disabled:opacity-50">{t('driver.submitLeaveRequest', 'Submit Leave Request')}</button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Clean Modal for Cash Donation Collection */}
      {cashDonationModalBooking && typeof document !== 'undefined' && createPortal(
        <div 
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs animate-in fade-in-50 duration-200"
          onClick={() => setCashDonationModalBooking(null)}
        >
          <div 
            className="w-full max-w-sm rounded-2xl bg-white border border-neutral-200 p-5 shadow-xl space-y-4 animate-in zoom-in-95 duration-200"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-center justify-between pb-3 border-b border-neutral-100">
              <div className="flex items-center gap-2">
                <div className="h-7 w-7 rounded-lg bg-amber-100 text-amber-900 flex items-center justify-center">
                  <Banknote className="h-4 w-4 text-amber-700" />
                </div>
                <h3 className="font-bold text-sm text-neutral-900">
                  {t('donation.cashHandoverTitle', 'Cash Collection')}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setCashDonationModalBooking(null)}
                className="h-7 w-7 rounded-full flex items-center justify-center text-neutral-400 hover:text-neutral-900 hover:bg-neutral-100 transition-colors cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Clean Data Fields */}
            <div className="space-y-2.5 bg-neutral-50 rounded-xl p-3.5 border border-neutral-200/80 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-medium text-neutral-500">{t('admin.date', 'Date')}</span>
                <span className="font-semibold text-neutral-900">
                  {cashDonationModalBooking.date || t('common.today', 'Today')}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="font-medium text-neutral-500">{t('admin.timeSlot', 'Time Slot')}</span>
                <span className="font-mono font-bold text-neutral-900 tabular-nums">
                  {cashDonationModalBooking.appointment_time}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="font-medium text-neutral-500">{t('admin.name', 'Username')}</span>
                <span className="font-semibold text-neutral-900">
                  {cashDonationModalBooking.passenger_name}
                </span>
              </div>
              <div className="flex items-center justify-between pt-2 border-t border-neutral-200/60">
                <span className="font-medium text-neutral-500">{t('admin.amountCol', 'Amount')}</span>
                <span className="font-mono text-base font-bold text-[#F37021] tabular-nums">
                  RM {cashDonationModalBooking.donation?.amount.toFixed(2)}
                </span>
              </div>
            </div>

            {/* Action Button: Received */}
            <div className="pt-1">
              <button
                type="button"
                onClick={() => {
                  verifyDonation(cashDonationModalBooking.id);
                  setCashDonationModalBooking(null);
                }}
                className={`w-full py-2.5 rounded-xl text-xs font-bold shadow-xs transition-all tap-target flex items-center justify-center gap-2 cursor-pointer ${
                  cashDonationModalBooking.donation?.status === 'paid'
                    ? 'bg-emerald-600 text-white cursor-default'
                    : 'bg-[#F37021] hover:bg-[#D9530F] text-white active:scale-[0.99]'
                }`}
              >
                <Check className="h-4 w-4 stroke-[2.5]" />
                <span>
                  {cashDonationModalBooking.donation?.status === 'paid'
                    ? t('donation.received', 'Received')
                    : t('donation.markReceived', 'Mark as Received')}
                </span>
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
