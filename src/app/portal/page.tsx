'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useRouter } from 'next/navigation';
import Image from 'next/image';
import { useApp } from '@/context/AppContext';
import { useLanguage } from '@/context/LanguageContext';
import { BookingProgress } from '@/components/BookingProgress';
import { WeeklyTimetable } from '@/components/WeeklyTimetable';
import { TransitBookingForm } from '@/components/TransitBookingForm';
import { TransitReschedule } from '@/components/TransitReschedule';
import { RequiredTransitAddresses } from '@/components/RequiredTransitAddresses';
import { LinearStageIndicator } from '@/components/LinearStageIndicator';
import { ServiceRatingCard } from '@/components/ServiceRatingCard';
import { TransitDonationModal } from '@/components/TransitDonationModal';
import { groupBookingsIntoServices } from '@/lib/transitService';
import { 
  Car, 
  Sparkles, 
  Calendar, 
  Clock, 
  HeartHandshake, 
  ChevronDown,
  Phone,
  MessageSquare,
  MapPin,
  UserRound,
  Wrench
} from 'lucide-react';
import { TransitBooking, TransitService } from '@/types';

export default function MobileArtisanPortalPage() {
  const router = useRouter();
  const { 
    isLoaded,
    currentUser, 
    bookings, 
    products, 
    getArtisanStats, 
    workLogs,
    profiles,
    getMaintenanceNotice
  } = useApp();
  const maintenanceNotice = getMaintenanceNotice();
  const { t } = useLanguage();

  // Route Authentication Guard: Only authenticated users can access
  useEffect(() => {
    if (!isLoaded) return;
    if (!currentUser) {
      router.replace('/login');
    }
  }, [isLoaded, currentUser, router]);

  // Beneficiary Access Control:
  // - 'resident' and 'daycare': access both van bookings and workshop income tracking
  // - 'non_resident': ONLY access booking van function
  const beneficiaryType = currentUser?.beneficiary_type || 'resident';
  const isOfficer = currentUser?.role === 'officer';
  const canAccessIncome = !isOfficer && (beneficiaryType === 'resident' || beneficiaryType === 'daycare');
  const [bookForCustomer, setBookForCustomer] = useState(false);

  // Main Tabs: "transit" | "earnings"
  const [mainTab, setMainTab] = useState<'transit' | 'earnings'>('transit');

  // Enforce access control: non-residents can only access transit
  useEffect(() => {
    if (!canAccessIncome && mainTab === 'earnings') {
      setMainTab('transit');
    }
  }, [canAccessIncome, mainTab]);

  // Van Transit Sub-Tabs: "book" | "status"
  const [transitTab, setTransitTab] = useState<'book' | 'status'>('book');

  const [justBookedId, setJustBookedId] = useState<string | null>(null);
  const [selectedDonationBooking, setSelectedDonationBooking] = useState<TransitBooking | null>(null);
  const [completedTripSelections, setCompletedTripSelections] = useState<Record<string, 'outbound' | 'return'>>({});

  // User's specific bookings
  const userBookings = useMemo(() => {
    return bookings.filter(b => 
      currentUser ? (b.booked_by === currentUser.id || b.passenger_id === currentUser.id || b.passenger_name === currentUser.full_name) : true
    );
  }, [bookings, currentUser]);

  // Unified Services: Home -> Hospital -> Home is ONE service
  const userServices = useMemo(() => {
    return groupBookingsIntoServices(userBookings);
  }, [userBookings]);

  // Filter pending, active, completed, and declined services
  const pendingServices = useMemo(() => userServices.filter(s => s.isPending && !s.isDeclined), [userServices]);
  const activeServices = useMemo(() => userServices.filter(s => !s.isCompleted && !s.isPending && !s.isDeclined), [userServices]);
  
  // USER SPEC: After completed ride, at booking status, don't minimise under completed before user gives review
  const unreviewedCompletedServices = useMemo(() => {
    return userServices.filter(s => s.isCompleted && !s.isDeclined && !(s.outbound.rating || s.returnLeg?.rating));
  }, [userServices]);

  const reviewedCompletedServices = useMemo(() => {
    return userServices.filter(s => s.isCompleted && !s.isDeclined && Boolean(s.outbound.rating || s.returnLeg?.rating));
  }, [userServices]);

  const declinedServices = useMemo(() => userServices.filter(s => s.isDeclined), [userServices]);

  const pickupInProgress = activeServices.find(service => service.activeLeg.status === 'en_route_pickup');
  const pickupServiceId = pickupInProgress?.id;
  const pickupLegId = pickupInProgress?.activeLeg.id;
  const focusedPickupLeg = useRef<string | null>(null);

  useEffect(() => {
    if (!isLoaded || !currentUser || !pickupLegId || focusedPickupLeg.current === pickupLegId || selectedDonationBooking) return;

    const frame = requestAnimationFrame(() => {
      if (mainTab !== 'transit' || transitTab !== 'status') {
        setMainTab('transit');
        setTransitTab('status');
        return;
      }
      const card = document.getElementById(`ride-${pickupServiceId}`);
      if (!card) return;
      focusedPickupLeg.current = pickupLegId;
      card.focus({ preventScroll: true });
      card.scrollIntoView({
        block: 'start',
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [currentUser, isLoaded, mainTab, pickupLegId, pickupServiceId, selectedDonationBooking, transitTab]);

  // Total active or pending trips (plus unreviewed completed trips needing rating action)
  const activeAlertCount = pendingServices.length + activeServices.length + unreviewedCompletedServices.length;

  const handleBookingSuccess = (id: string) => {
    setJustBookedId(id);
    setTransitTab('status');
  };

  function renderService(service: TransitService) {
    const canSwitchTrips = service.isCompleted && service.isRoundtrip && Boolean(service.returnLeg);
    const selectedTrip = completedTripSelections[service.id] ?? 'outbound';
    const leg = service.isCompleted
      ? (canSwitchTrips && selectedTrip === 'return' ? service.returnLeg! : service.outbound)
      : service.activeLeg;
    const isReturn = leg === service.returnLeg;
    const driver = profiles.find(profile => profile.role === 'driver'
      && (profile.id === leg.assigned_driver || profile.full_name === leg.assigned_driver));
    const driverPhone = driver?.phone?.replace(/[^+0-9]/g, '');
    const showDriver = !service.isPending && !service.isDeclined && !service.isCompleted;
    const ratingBooking = service.returnLeg || service.outbound;
    const donation = service.returnLeg?.donation || service.outbound.donation;

    return (
      <article
        key={service.id}
        id={`ride-${service.id}`}
        tabIndex={-1}
        className={`scroll-mt-4 overflow-hidden rounded-3xl border bg-white shadow-sm focus:outline-2 focus:outline-offset-2 focus:outline-orange-600 ${
          leg.status === 'en_route_pickup' ? 'border-orange-300 ring-2 ring-orange-100' : 'border-neutral-200'
        }`}
      >
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-orange-100 bg-linear-to-br from-orange-50 via-amber-50/60 to-white px-4 py-4 sm:px-5">
          <div className="flex min-w-0 items-center gap-3">
            <div>
              <h3 className="text-xl leading-tight font-bold tracking-tight text-neutral-950">{leg.appointment_time}</h3>
              <p className="mt-0.5 text-sm text-neutral-700">{leg.date || service.date}</p>
            </div>
          </div>
          {service.isDeclined ? (
            <span className="rounded-full bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-800">{t('adminTable.declined', 'Declined')}</span>
          ) : service.isPending && (
            <span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-900">{t('adminTable.pending', 'Pending')}</span>
          )}
        </header>

        <div className="space-y-4 p-4 sm:p-5">
          {canSwitchTrips && (
            <div className="grid grid-cols-2 gap-1 rounded-2xl bg-neutral-100 p-1" role="group" aria-label={t('portalStatus.tripDetails', 'Trip details')}>
              {(['outbound', 'return'] as const).map(trip => (
                <button
                  key={trip}
                  type="button"
                  aria-pressed={selectedTrip === trip}
                  onClick={() => setCompletedTripSelections(previous => ({ ...previous, [service.id]: trip }))}
                  className="min-h-11 rounded-xl px-3 text-sm font-semibold text-neutral-600 transition-all duration-300 ease-out hover:bg-white/60 aria-pressed:bg-white aria-pressed:text-orange-800 aria-pressed:shadow-sm"
                >
                  {trip === 'outbound' ? t('portalStatus.goTrip', 'Go trip') : t('portalStatus.returnTrip', 'Return trip')}
                </button>
              ))}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
            <p className="inline-flex items-center gap-2 rounded-full bg-neutral-100 px-3 py-1.5 font-semibold text-neutral-900">
              {isReturn ? t('admin.returnTrip', 'Return: Hospital → Home') : t('admin.goTrip', 'Go: Home → Hospital')}
            </p>
            {!isReturn && service.returnLeg && !service.isCompleted && (
              <p className="text-neutral-600">{t('admin.returnScheduledAt', 'Return at {time}').replace('{time}', service.returnLeg.appointment_time)}</p>
            )}
          </div>
          <dl className="relative space-y-4 before:absolute before:top-4 before:bottom-5 before:left-3.5 before:border-l-2 before:border-dashed before:border-orange-200">
            <div className="relative pl-10">
              <span className="absolute top-0 left-0 grid size-7 place-items-center rounded-full border border-orange-200 bg-orange-50" aria-hidden="true">
                <span className="size-2 rounded-full bg-orange-700" />
              </span>
              <dt className="text-sm font-medium text-neutral-600">{t('bookingFlow.pickupLabel', 'Pickup address')}</dt>
              <dd className="break-words font-semibold text-neutral-950">{leg.pickup_address}</dd>
            </div>
            <div className="relative pl-10">
              <span className="absolute top-0 left-0 grid size-7 place-items-center rounded-full bg-orange-700 text-white" aria-hidden="true">
                <MapPin className="size-4" />
              </span>
              <dt className="text-sm font-medium text-neutral-600">{t('bookingFlow.destination', 'Destination address')}</dt>
              <dd className="break-words font-semibold text-neutral-950">{leg.hospital_name}</dd>
            </div>
          </dl>

          {!service.isDeclined && (
            <div className="rounded-2xl border border-neutral-200 bg-neutral-50 px-3 sm:px-4">
              <LinearStageIndicator key={leg.id} status={leg.status} timestamps={leg.timestamps} />
            </div>
          )}

          {showDriver && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-100 bg-emerald-50/50 p-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-emerald-100 text-emerald-800">
                  <UserRound className="size-4" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-medium text-emerald-900">{t('portalStatus.driver', 'Driver')}</p>
                  <p className="break-words text-sm font-semibold text-neutral-950">{driver?.full_name || leg.assigned_driver}</p>
                </div>
              </div>
              {driverPhone && (
                <div className="flex flex-wrap gap-2">
                  <a href={`tel:${driverPhone}`} className="flex min-h-11 items-center gap-1.5 rounded-xl border border-emerald-200 bg-white px-3 text-sm font-semibold text-emerald-950 hover:bg-emerald-100">
                    <Phone className="size-4" aria-hidden="true" /> {t('vanInfo.call', 'Call')}
                  </a>
                  <a href={`https://wa.me/${driverPhone.replace(/\D/g, '')}`} target="_blank" rel="noopener noreferrer" className="flex min-h-11 items-center gap-1.5 rounded-xl bg-emerald-800 px-3 text-sm font-semibold text-white hover:bg-emerald-900">
                    <MessageSquare className="size-4" aria-hidden="true" /> {t('vanInfo.whatsapp', 'WhatsApp')}
                  </a>
                </div>
              )}
            </div>
          )}

          {service.isCompleted && !service.isDeclined && (
            <div className="space-y-2">
              <ServiceRatingCard booking={ratingBooking} />
              <button type="button" onClick={() => setSelectedDonationBooking(ratingBooking)} className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-neutral-200 px-3 text-sm font-semibold text-neutral-800 hover:bg-neutral-50">
                <HeartHandshake className="size-4" aria-hidden="true" />
                {donation ? t('donation.donated', 'Donation Completed') : t('donation.button', 'Make a Transit Donation (Cash / QR)')}
              </button>
            </div>
          )}

          {service.isDeclined && (
            <button type="button" onClick={() => setTransitTab('book')} className="min-h-11 text-sm font-semibold text-orange-800 hover:underline">
              {t('portalStatus.bookAnotherSlot', 'Book another slot')}
            </button>
          )}
        </div>
      </article>
    );
  }

  const artisanStats = currentUser ? getArtisanStats(currentUser.id) : null;
  const userRecentLogs = (currentUser 
    ? workLogs.filter(l => l.worker_id === currentUser.id)
    : workLogs
  ).slice(0, 5);

  // Block rendering dashboard if not authenticated
  if (!isLoaded || !currentUser) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-neutral-100">
        <div className="flex flex-col items-center gap-3">
          <div className="h-8 w-8 border-2 border-[#F37021] border-t-transparent rounded-full animate-spin" />
          <p className="text-xs font-bold text-neutral-600">Loading portal session...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="beneficiary-portal min-h-screen bg-[#f8fafc] text-neutral-900 pb-28">
      {['customer', 'officer'].includes(currentUser.role) && (!currentUser.address?.trim() || !currentUser.pickup_address?.trim()) &&
        <RequiredTransitAddresses key={currentUser.id} profile={currentUser} />}
      {canAccessIncome && (
        <nav aria-label={t('nav.portal', 'Beneficiary Portal')} className="mx-auto max-w-2xl px-4 pt-4">
          <div className="inline-flex rounded-full border border-neutral-200 bg-white p-1">
            <button
              type="button"
              onClick={() => setMainTab('transit')}
              aria-pressed={mainTab === 'transit'}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold transition-all tap-target ${
                mainTab === 'transit'
                  ? 'bg-orange-100 text-orange-950'
                  : 'text-neutral-600 hover:bg-neutral-100 hover:text-neutral-950'
              }`}
            >
              <Car className="h-3.5 w-3.5" />
              <span>{t('portal.vanTransit', 'Transit')}</span>
            </button>
            <button
              type="button"
              onClick={() => setMainTab('earnings')}
              aria-pressed={mainTab === 'earnings'}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold transition-all tap-target ${
                mainTab === 'earnings'
                  ? 'bg-orange-100 text-orange-950'
                  : 'text-neutral-600 hover:bg-neutral-100 hover:text-neutral-950'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>{t('portal.myEarnings', 'Earnings')}</span>
            </button>
          </div>
        </nav>
      )}

      <main className="max-w-2xl mx-auto px-4 pt-4 sm:pt-6 space-y-5">
        {/* ============================================================== */}
        {/* ======== TRI-LANGUAGE VEHICLE MAINTENANCE ADVISORY =========== */}
        {/* ============================================================== */}
        {transitTab === 'book' && maintenanceNotice && (
          <div className="rounded-2xl border-2 border-amber-400 bg-gradient-to-br from-amber-50/95 via-orange-50/70 to-amber-100/40 p-4 sm:p-5 shadow-sm space-y-3.5 animate-in fade-in-50">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200/80 pb-3">
              <div className="flex items-center gap-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-amber-500 text-white shadow-xs shrink-0">
                  <Wrench className="h-4 w-4" />
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-500 text-white">
                      Maintenance Advisory
                    </span>
                    <span className="font-mono text-xs font-black text-amber-950 bg-white/90 border border-amber-300 px-2 py-0.5 rounded-lg shadow-2xs">
                      {maintenanceNotice.vehicle.brand} ({maintenanceNotice.vehicle.plate})
                    </span>
                  </div>
                </div>
              </div>

              {(maintenanceNotice.startDate || maintenanceNotice.endDate) && (
                <div className="flex items-center gap-1.5 text-xs font-black text-amber-950 bg-white/90 border border-amber-300 px-2.5 py-1 rounded-xl shadow-2xs">
                  <Calendar className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                  <span className="font-mono">
                    {maintenanceNotice.startDate}
                    {maintenanceNotice.endDate && maintenanceNotice.endDate !== maintenanceNotice.startDate && ` → ${maintenanceNotice.endDate}`}
                  </span>
                </div>
              )}
            </div>

            <div className="space-y-2.5 text-xs">
              {/* EN */}
              <div className="p-2.5 rounded-xl bg-white/80 border border-amber-200/60 space-y-0.5">
                <div className="flex items-center gap-1.5 text-[10px] font-black text-amber-900 uppercase tracking-wide">
                  <span className="px-1.5 py-0.5 rounded bg-amber-200 text-amber-900 font-mono">EN</span>
                  <span>Vehicle Under Scheduled Maintenance · Service Suspended</span>
                </div>
                <p className="text-neutral-700 text-[11px] leading-relaxed font-medium">
                  The Beautiful Gate Seremban transit van ({maintenanceNotice.vehicle.plate}) is undergoing scheduled maintenance
                  {maintenanceNotice.startDate ? ` from ${maintenanceNotice.startDate}${maintenanceNotice.endDate && maintenanceNotice.endDate !== maintenanceNotice.startDate ? ` to ${maintenanceNotice.endDate}` : ''}` : ''}.
                  Transit bookings during this period are temporarily unavailable.
                </p>
              </div>

              {/* 中文 */}
              <div className="p-2.5 rounded-xl bg-white/80 border border-amber-200/60 space-y-0.5">
                <div className="flex items-center gap-1.5 text-[10px] font-black text-amber-900 uppercase tracking-wide">
                  <span className="px-1.5 py-0.5 rounded bg-orange-200 text-orange-950 font-mono">中文</span>
                  <span>接送专车定期检修保养 · 接送服务暂停</span>
                </div>
                <p className="text-neutral-700 text-[11px] leading-relaxed font-medium">
                  芙蓉美门残章关怀中心接送专车（{maintenanceNotice.vehicle.plate}）定于
                  {maintenanceNotice.startDate ? ` ${maintenanceNotice.startDate}${maintenanceNotice.endDate && maintenanceNotice.endDate !== maintenanceNotice.startDate ? ` 至 ${maintenanceNotice.endDate}` : ''}` : ''}
                  进行定期机械检修与保养，该期间所有接送预约服务暂停。感谢您的体谅与配合。
                </p>
              </div>

              {/* MS */}
              <div className="p-2.5 rounded-xl bg-white/80 border border-amber-200/60 space-y-0.5">
                <div className="flex items-center gap-1.5 text-[10px] font-black text-amber-900 uppercase tracking-wide">
                  <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-950 font-mono">MS</span>
                  <span>Kenderaan Dalam Penyelenggaraan · Perkhidmatan Digantung</span>
                </div>
                <p className="text-neutral-700 text-[11px] leading-relaxed font-medium">
                  Kenderaan transit Beautiful Gate Seremban ({maintenanceNotice.vehicle.plate}) sedang menjalani penyelenggaraan berjadual
                  {maintenanceNotice.startDate ? ` dari ${maintenanceNotice.startDate}${maintenanceNotice.endDate && maintenanceNotice.endDate !== maintenanceNotice.startDate ? ` hingga ${maintenanceNotice.endDate}` : ''}` : ''}.
                  Semua tempahan van transit pada tempoh tersebut digantung buat sementara waktu.
                </p>
              </div>
            </div>
          </div>
        )}
        {/* ============================================================== */}
        {/* ======================= VAN TRANSIT TAB ======================= */}
        {/* ============================================================== */}
        {mainTab === 'transit' && (
          <div className="space-y-4">
            {/* Sub-Tabs: "Book a Service" vs "Booking Status" */}
            <div className="grid grid-cols-2 p-1.5 bg-neutral-200/80 rounded-2xl border border-neutral-300">
              <button
                type="button"
                onClick={() => setTransitTab('book')}
                className={`py-2.5 rounded-xl text-xs font-extrabold transition-all flex items-center justify-center gap-2 tap-target ${
                  transitTab === 'book'
                    ? 'bg-[#F37021] text-white shadow-md'
                    : 'text-neutral-600 hover:text-black'
                }`}
              >
                <Calendar className="h-4 w-4" />
                {t('portal.bookService', 'Book a Service')}
              </button>

              <button
                type="button"
                onClick={() => setTransitTab('status')}
                className={`relative py-2.5 rounded-xl text-xs font-extrabold transition-all flex items-center justify-center gap-2 tap-target ${
                  transitTab === 'status'
                    ? 'bg-[#F37021] text-white shadow-md'
                    : 'text-neutral-600 hover:text-black'
                }`}
              >
                <Clock className="h-4 w-4" />
                {t('portal.bookingStatus', 'Booking Status')}
                {activeAlertCount > 0 && (
                  <span className="flex h-5 w-5 items-center justify-center rounded-full bg-white text-[#F37021] font-black text-[10px] shadow-xs">
                    {activeAlertCount}
                  </span>
                )}
              </button>
            </div>

            {/* Just Booked Notification Banner */}
            {transitTab === 'status' && justBookedId && (
              <div className="overflow-hidden rounded-3xl border border-emerald-100 bg-white text-center shadow-sm">
                <BookingProgress completed={5} />
                <div className="flex items-center justify-between gap-3 px-4 py-3 text-left">
                  <p role="status" className="text-sm font-semibold text-emerald-900">
                    {t('portalStatus.bookingSubmittedSuccess', 'Booking Submitted Successfully!')}
                  </p>
                  <button type="button" onClick={() => setJustBookedId(null)} className="min-h-11 shrink-0 px-2 text-sm font-semibold text-neutral-700 hover:text-neutral-950">
                    {t('portalStatus.dismiss', 'Dismiss')}
                  </button>
                </div>
              </div>
            )}

            {/* ----------------- SUB-VIEW 1: BOOK A SERVICE ----------------- */}
            {transitTab === 'book' && (
              <div className="space-y-4">
                {isOfficer && <label className="flex items-center gap-2 rounded-xl border bg-white p-3 text-sm font-semibold">
                  <input type="checkbox" checked={bookForCustomer} onChange={event => setBookForCustomer(event.target.checked)} />
                  {t('bookingFlow.bookForCustomer', 'Book for a customer')}
                </label>}
                <WeeklyTimetable>
                  {(date, _legacyDate, onProgress) => (
                    <TransitBookingForm key={`${date}:${bookForCustomer}`} date={date}
                      forCustomer={isOfficer && bookForCustomer} onProgress={onProgress} onSuccess={handleBookingSuccess} />
                  )}
                </WeeklyTimetable>
              </div>
            )}

            {/* ----------------- SUB-VIEW 2: BOOKING STATUS ----------------- */}
            {transitTab === 'status' && (
              <div className="space-y-4">
                {isOfficer && <section className="space-y-3 rounded-2xl border bg-white p-4">
                  <h2 className="font-bold">{t('bookingFlow.editSchedule', 'Edit date and time')}</h2>
                  {bookings.filter(booking => booking.status === 'pending' || booking.status === 'approved').map(booking => (
                    <article key={booking.id} className="space-y-2 border-t pt-3">
                      <p className="font-semibold">{booking.passenger_name} · {booking.date} · {booking.appointment_time}</p>
                      <p className="text-sm">{booking.pickup_address} → {booking.hospital_name}</p>
                      <TransitReschedule booking={booking} />
                    </article>
                  ))}
                </section>}
                {pickupInProgress && renderService(pickupInProgress)}
                {activeServices.filter(service => service.id !== pickupServiceId).map(renderService)}
                {pendingServices.map(renderService)}
                {unreviewedCompletedServices.map(renderService)}
                {reviewedCompletedServices.length > 0 && (
                  <details className="group rounded-2xl border border-neutral-200 bg-white">
                    <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 rounded-2xl px-4 py-3 font-semibold text-neutral-900 hover:bg-neutral-50 [&::-webkit-details-marker]:hidden">
                      <span>{t('portalStatus.completedAndRated', 'Completed & Rated Services')} ({reviewedCompletedServices.length})</span>
                      <ChevronDown className="size-4 shrink-0 motion-safe:transition-transform group-open:rotate-180" aria-hidden="true" />
                    </summary>
                    <div className="space-y-3 border-t border-neutral-100 bg-neutral-50 p-3">
                      {reviewedCompletedServices.map(renderService)}
                    </div>
                  </details>
                )}
                {declinedServices.map(renderService)}
                {userServices.length === 0 && (
                  <div className="space-y-3 rounded-2xl border border-neutral-200 bg-white p-6 text-center">
                    <p className="font-semibold text-neutral-900">{t('portalStatus.noBookingsYet', 'No Transit Bookings Yet')}</p>
                    <button type="button" onClick={() => setTransitTab('book')} className="min-h-11 rounded-xl bg-orange-700 px-4 text-sm font-semibold text-white hover:bg-orange-800">
                      {t('portal.bookService', 'Book a Service')}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* ============================================================== */}
        {/* ===================== MY EARNINGS TAB ======================== */}
        {/* ============================================================== */}
        {mainTab === 'earnings' && (
          <div className="space-y-5">
            {/* 4 Clean Stat Blocks with Vibrant Accents */}
            <div className="grid grid-cols-2 gap-3">
              {/* Today */}
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4 shadow-xs">
                <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700">
                  {t('portal.todayIncome', "Today's Income")}
                </span>
                <p className="text-2xl font-black text-emerald-950 font-mono mt-1 tabular-nums">
                  RM {artisanStats?.todayEarned.toFixed(2) || '0.00'}
                </p>
                <p className="text-[11px] font-semibold text-emerald-800 mt-0.5">
                  {artisanStats?.todayUnits || 0} {t('portal.cardsMade', 'cards made')}
                </p>
              </div>

              {/* This Week (Mon - Sun strictly) */}
              <div className="rounded-2xl border border-orange-200 bg-orange-50/60 p-4 shadow-xs">
                <span className="text-[10px] font-bold uppercase tracking-wider text-orange-700">
                  {t('portal.thisWeekMonSun', 'A Week (Mon – Sun)')}
                </span>
                <p className="text-2xl font-black text-orange-950 font-mono mt-1 tabular-nums">
                  RM {artisanStats?.weekEarned.toFixed(2) || '0.00'}
                </p>
                <p className="text-[11px] font-semibold text-orange-800 mt-0.5">
                  {artisanStats?.weekUnits || 0} {t('portal.cardsMade', 'cards made')}
                </p>
              </div>

              {/* This Month (Highlighted in brand charcoal card) */}
              <div className="rounded-2xl border border-neutral-700 bg-[#18181B] text-white p-4 shadow-xs">
                <span className="text-[10px] font-bold uppercase tracking-wider text-orange-400">
                  {t('portal.thisMonth', 'Month-to-Date (MTD)')}
                </span>
                <p className="text-2xl font-black text-white font-mono mt-1 tabular-nums">
                  RM {artisanStats?.monthEarned.toFixed(2) || '0.00'}
                </p>
                <p className="text-[11px] font-medium text-orange-200 mt-0.5">
                  {artisanStats?.monthUnits || 0} {t('portal.cardsProduced', 'cards produced')}
                </p>
              </div>

              {/* This Year */}
              <div className="rounded-2xl border border-purple-200 bg-purple-50/60 p-4 shadow-xs">
                <span className="text-[10px] font-bold uppercase tracking-wider text-purple-700">
                  {t('portal.thisYear', 'Year-to-Date (YTD)')}
                </span>
                <p className="text-2xl font-black text-purple-950 font-mono mt-1 tabular-nums">
                  RM {artisanStats?.yearEarned.toFixed(2) || '0.00'}
                </p>
                <p className="text-[11px] font-semibold text-purple-800 mt-0.5">
                  {artisanStats?.yearUnits || 0} {t('portal.cardsProduced', 'cards produced')}
                </p>
              </div>
            </div>

            {/* Recent Activity List */}
            <div className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-xs">
              <h3 className="text-sm font-bold text-neutral-900 pb-3 border-b border-neutral-100">
                {t('portal.recentHistory', 'Recent Production History')}
              </h3>
              <div className="divide-y divide-neutral-100 mt-2">
                {userRecentLogs.length === 0 ? (
                  <div className="py-8 text-center text-xs text-neutral-400 font-medium">
                    {t('portal.noRecentLogs', 'No production logs yet. Log cards completed to see your earnings history.')}
                  </div>
                ) : (
                  userRecentLogs.map((log) => (
                    <div key={log.id} className="py-2.5 flex items-center justify-between text-xs">
                      <div>
                        <p className="font-bold text-neutral-900">{log.card_name}</p>
                        <p className="text-[11px] text-neutral-500">
                          {log.logged_date} · {log.units_completed} {t('drawer.units', 'units')}
                        </p>
                      </div>
                      <span className="font-mono font-extrabold text-sm text-[#F37021]">
                        RM {log.total_earned.toFixed(2)}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Voluntary Transit Donation Modal (Replaces Boarding Pass) */}
      {selectedDonationBooking && (
        <TransitDonationModal
          booking={selectedDonationBooking}
          onClose={() => setSelectedDonationBooking(null)}
        />
      )}

    </div>
  );
}
