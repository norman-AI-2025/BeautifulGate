'use client';

import { useEffect, useRef, useState } from 'react';
import { Accessibility, Armchair, Locate } from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { useLanguage } from '@/context/LanguageContext';
import { SEAT_TYPES, TRANSIT_SEATS, splitTransitSeats, transitSlotKey, type SeatType } from '@/lib/transitCapacity';
import { TIME_SLOTS_TABLE, parseSlotStartMinutes } from './WeeklyTimetable';
import { CURATED_MALAYSIAN_DESTINATIONS, type GeocodeItem } from '@/lib/transitDestinations';

import { BookingStepLabel, type BookingStep } from './BookingProgress';
import { AddressSuggestions } from './AddressSuggestions';

const EMPTY_SEATS = { passenger: 0, wheelchair: 0 };

const choiceClass = 'min-h-12 rounded-xl border border-neutral-200 px-4 py-2 text-sm font-bold aria-pressed:border-orange-600 aria-pressed:bg-orange-50 disabled:opacity-40';
const inputClass = 'w-full rounded-xl border border-neutral-300 bg-white px-3 py-2';

export function TransitBookingForm({ date, onProgress, onSuccess, forCustomer = false }: {
  date: string;
  onProgress: (completed: BookingStep) => void;
  onSuccess: (id: string) => void;
  forCustomer?: boolean;
}) {
  const { currentUser, bookings, createBooking, profiles } = useApp();
  const { t } = useLanguage();
  const [trip, setTrip] = useState<'single' | 'round' | null>(null);
  const [pickupOverride, setPickupOverride] = useState<string | null>(null);
  const [typedPickup, setTypedPickup] = useState({ address: '', count: 0 });
  const finishedPickup = useRef('');
  const [passengerName, setPassengerName] = useState('');
  const [bookForOthers, setBookForOthers] = useState(false);
  const [relationship, setRelationship] = useState<'' | 'family' | 'friend'>('');
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [destQuery, setDestQuery] = useState('');
  const [searchResult, setSearchResult] = useState<{ query: string; items: GeocodeItem[] }>();
  const [isLoadingGeo, setIsLoadingGeo] = useState(false);
  const [showDestDropdown, setShowDestDropdown] = useState(false);
  const [selectedDestinationItem, setSelectedDestinationItem] = useState<GeocodeItem | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [outbound, setOutbound] = useState('');
  const [returnSlot, setReturnSlot] = useState('');
  const [seatCounts, setSeatCounts] = useState(EMPTY_SEATS);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const nameQuery = passengerName.trim();
  const customer = forCustomer && selectedCustomerId
    ? profiles.find(profile => profile.role === 'customer' && profile.id === selectedCustomerId)
    : undefined;
  const customerMatches = forCustomer && !selectedCustomerId && nameQuery
    ? profiles.filter(profile => profile.role === 'customer' &&
      profile.full_name.toLowerCase().includes(nameQuery.toLowerCase())).slice(0, 6)
    : [];
  const passengerReady = forCustomer
    ? Boolean(nameQuery && (!selectedCustomerId || customer))
    : !bookForOthers || Boolean(nameQuery && relationship);

  const savedProfile = forCustomer ? customer : bookForOthers ? undefined : currentUser;
  const savedPickup = savedProfile?.pickup_address?.trim() || savedProfile?.address?.trim() || '';
  const pickupAddress = pickupOverride ?? savedPickup;
  const animatePickup = Boolean(trip && pickupOverride === null && savedPickup);
  const pickupCharacters = Array.from(savedPickup);
  const typedCount = typedPickup.address === savedPickup ? typedPickup.count : 0;
  const pickupTyping = animatePickup && typedCount < pickupCharacters.length;

  useEffect(() => {
    if (!animatePickup || finishedPickup.current === savedPickup) return;
    finishedPickup.current = '';
    const size = Array.from(savedPickup).length;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const started = performance.now();
    let frame = 0;
    function typeAddress(now: number) {
      const count = reducedMotion ? size : Math.min(size, Math.floor((now - started) / Math.min(24, 750 / size)));
      setTypedPickup(previous => previous.address === savedPickup && previous.count === count ? previous : { address: savedPickup, count });
      if (count < size) frame = requestAnimationFrame(typeAddress);
      else finishedPickup.current = savedPickup;
    }
    frame = requestAnimationFrame(typeAddress);
    return () => cancelAnimationFrame(frame);
  }, [animatePickup, savedPickup]);

  const query = destQuery.trim();
  const destSuggestions = searchResult?.query === query && searchResult.items.length
    ? searchResult.items
    : CURATED_MALAYSIAN_DESTINATIONS.filter(item =>
      item.display_name.toLowerCase().includes(query.toLowerCase())
    );

  useEffect(() => {
    if (selectedDestinationItem || query.length < 2 || !showDestDropdown) return;

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setIsLoadingGeo(true);
      try {
        const res = await fetch(`/api/geocode?q=${encodeURIComponent(query)}&countrycodes=my`, { signal: controller.signal });
        if (!res.ok) return;
        const data = await res.json();
        if (!controller.signal.aborted) {
          setSearchResult({ query, items: Array.isArray(data) ? data : data.results || [] });
        }
      } catch (err) {
        if (!controller.signal.aborted) console.error('Failed to query geocoding:', err);
      } finally {
        if (!controller.signal.aborted) setIsLoadingGeo(false);
      }
    }, 200);

    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [query, selectedDestinationItem, showDestDropdown]);

  function clearTimes() {
    setOutbound('');
    setReturnSlot('');
    setSeatCounts(EMPTY_SEATS);
    setError('');
  }

  function timeLabel(slot: string) {
    return slot.split(' - ')[0].toUpperCase();
  }

  const occupiedByTime = new Map<string, Set<string>>();
  for (const booking of bookings) {
    if (booking.status === 'declined') continue;
    const key = transitSlotKey(booking.date, booking.appointment_time);
    if (!key.startsWith(`${date}:`)) continue;
    const occupied = occupiedByTime.get(key) ?? new Set<string>();
    splitTransitSeats(booking.assigned_space).forEach(space => occupied.add(space));
    occupiedByTime.set(key, occupied);
  }

  function freeSpaces(slot: string, type: SeatType) {
    const occupied = occupiedByTime.get(transitSlotKey(date, slot));
    return TRANSIT_SEATS[type].filter(space => !occupied?.has(space));
  }

  const now = new Date();
  const today = new Intl.DateTimeFormat('sv-SE').format(now);
  const firstPickup = now.getHours() * 60 + now.getMinutes() + 120;

  function isOpen(slot: string) {
    return date > today || (date === today && parseSlotStartMinutes(slot) >= firstPickup);
  }

  function canBook(slot: string, type: SeatType, otherSlot?: string) {
    return isOpen(slot) && freeSpaces(slot, type).length > 0 && (!otherSlot || freeSpaces(otherSlot, type).length > 0);
  }

  const availableSlots = TIME_SLOTS_TABLE.filter(slot => SEAT_TYPES.some(type => canBook(slot, type)));
  const outboundSlots = availableSlots.filter(slot => trip !== 'round' || availableSlots.some(later =>
    parseSlotStartMinutes(later) > parseSlotStartMinutes(slot)
      && SEAT_TYPES.some(type => canBook(later, type, slot))
  ));
  const returnSlots = availableSlots.filter(slot => parseSlotStartMinutes(slot) > parseSlotStartMinutes(outbound)
    && SEAT_TYPES.some(type => canBook(slot, type, outbound)));
  const timesReady = confirmed && outboundSlots.includes(outbound) && (trip !== 'round' || returnSlots.includes(returnSlot));

  const completed = timesReady ? 4 : confirmed ? 3 : trip ? 2 : 1;

  useEffect(() => {
    onProgress(completed);
  }, [completed, onProgress]);

  function seatCapacity(type: SeatType) {
    const outboundCapacity = freeSpaces(outbound, type).length;
    return trip === 'round' ? Math.min(outboundCapacity, freeSpaces(returnSlot, type).length) : outboundCapacity;
  }

  const totalSeats = seatCounts.passenger + seatCounts.wheelchair;
  const seatsReady = totalSeats > 0
    && SEAT_TYPES.every(type => seatCounts[type] <= seatCapacity(type));

  function changeSeatCount(type: SeatType, change: -1 | 1) {
    setSeatCounts(counts => {
      const next = counts[type] + change;
      if (next < 0 || (change > 0 && next > seatCapacity(type))) return counts;
      return { ...counts, [type]: next };
    });
    setError('');
  }

  function assignSpaces(slot: string) {
    return SEAT_TYPES.flatMap(type => freeSpaces(slot, type).slice(0, seatCounts[type])).join(' + ');
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (submitting || !timesReady || !currentUser || !passengerReady) return;
    if (!seatsReady || !isOpen(outbound) || (trip === 'round' && !isOpen(returnSlot))) {
      setError(t('bookingFlow.unavailable', 'That seat type or time is no longer available. Please choose another.'));
      return;
    }

    setSubmitting(true);
    setError('');
    const destination = selectedDestinationItem?.name || destQuery.trim();
    const pickup = pickupAddress.trim();
    const mobility = forCustomer ? customer?.mobility_type || 'None' : currentUser.mobility_type;
    const mobilityType = seatCounts.wheelchair > 0
      ? (mobility === 'Motorized Wheelchair' ? mobility : 'Manual Wheelchair')
      : (mobility === 'Manual Wheelchair' || mobility === 'Motorized Wheelchair' ? 'None' : mobility);
    try {
      const booking = await createBooking({
        date,
        appointment_time: timeLabel(outbound),
        assigned_space: assignSpaces(outbound),
        pickup_address: pickup,
        hospital_name: destination,
        clinic_department: 'Outbound: Home → Destination',
        mobility_type: mobilityType,
        destination_coordinates: selectedDestinationItem ? { lat: selectedDestinationItem.lat, lon: selectedDestinationItem.lon } : undefined,
        destination_verified: selectedDestinationItem?.is_verified_hospital,
      }, trip === 'round' ? {
        date,
        appointment_time: timeLabel(returnSlot),
        assigned_space: assignSpaces(returnSlot),
        pickup_address: destination,
        hospital_name: pickup,
        clinic_department: 'Return: Destination → Home',
        mobility_type: mobilityType,
      } : undefined, forCustomer ? (customer ? { customerId: customer.id } : { name: nameQuery })
        : bookForOthers && relationship ? { name: nameQuery, relationship } : undefined);
      onSuccess(booking.id);
    } catch {
      setError(t('bookingFlow.failed', 'Could not submit the booking. Please try again.'));
      setSubmitting(false);
    }
  }

  function timeChoices(slots: string[], selected: string, select: (slot: string) => void) {
    if (!slots.length) return <p role="status" className="text-sm text-neutral-600">{t('bookingFlow.noTimes', 'No matching times are available. Choose another date or trip type.')}</p>;
    return <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
      {slots.map(slot => (
        <button key={slot} type="button" className={choiceClass} aria-pressed={selected === slot} onClick={() => select(slot)}>
          {slot.toUpperCase()}
        </button>
      ))}
    </div>;
  }

  return (
    <form onSubmit={submit}>
      <fieldset disabled={submitting} className="space-y-5">
        {!forCustomer && (
          <div className="space-y-2">
            <label className="flex items-center gap-2 text-sm font-semibold">
              <input type="checkbox" checked={bookForOthers} onChange={event => {
                setBookForOthers(event.target.checked);
                setPickupOverride(null);
                setConfirmed(false);
                clearTimes();
              }} />
              {t('bookingFlow.bookForOthers', 'Book for others')}
            </label>
            {bookForOthers && <div className="grid gap-2 sm:grid-cols-2">
              <label className="text-sm font-semibold">
                {t('bookingFlow.passengerName', 'Passenger name')}
                <input required className={inputClass} value={passengerName} onChange={event => setPassengerName(event.target.value)} />
              </label>
              <label className="text-sm font-semibold">
                {t('bookingFlow.relationship', 'Relationship')}
                <select required className={inputClass} value={relationship} onChange={event => setRelationship(event.target.value as typeof relationship)}>
                  <option value="">—</option>
                  <option value="family">{t('bookingFlow.familyMembers', 'Family members')}</option>
                  <option value="friend">{t('bookingFlow.friends', 'Friends')}</option>
                </select>
              </label>
            </div>}
          </div>
        )}
        {forCustomer && (
          <div className="space-y-2">
            <label htmlFor="booking-passenger" className="block font-bold">{t('bookingFlow.customerName', 'Customer name')}</label>
            <input id="booking-passenger" required autoComplete="off" className={inputClass} value={passengerName}
              onChange={event => {
                setPassengerName(event.target.value);
                if (selectedCustomerId) {
                  setSelectedCustomerId('');
                  setPickupOverride(null);
                  setConfirmed(false);
                  clearTimes();
                }
              }} />
            {customerMatches.length > 0 && (
              <ul className="max-h-44 divide-y divide-neutral-100 overflow-y-auto rounded-xl border border-neutral-200">
                {customerMatches.map(profile => (
                  <li key={profile.id}>
                    <button type="button" className="w-full px-3 py-2 text-left text-sm hover:bg-orange-50"
                      onClick={() => {
                        setPassengerName(profile.full_name);
                        setSelectedCustomerId(profile.id);
                        setPickupOverride(null);
                        setConfirmed(false);
                        clearTimes();
                      }}>
                      <span className="block font-semibold">{profile.full_name}</span>
                      <span className="block break-all text-neutral-600">{profile.email || profile.phone}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <p className="text-sm text-neutral-600">{customer
              ? t('bookingFlow.customerLinked', 'This ride is linked to the selected customer.')
              : t('bookingFlow.customerHint', 'Select an account to link the ride, or enter a name for a guest ride.')}</p>
          </div>
        )}
        <fieldset>
          <legend id="booking-step-2" tabIndex={-1} className="scroll-mt-24 font-bold"><BookingStepLabel step={2}>{t('bookingFlow.tripType', 'Choose your trip type')}</BookingStepLabel></legend>
          <div className="mt-2 grid grid-cols-2 gap-2">
            {(['single', 'round'] as const).map(type => (
              <button key={type} type="button" aria-pressed={trip === type} className={choiceClass} onClick={() => { setTrip(type); setConfirmed(false); clearTimes(); }}>
                {type === 'single' ? t('bookingFlow.single', 'Single trip') : t('bookingFlow.round', 'Round trip')}
              </button>
            ))}
          </div>
        </fieldset>

        {trip && (
          <div className="space-y-3 border-t border-neutral-200 pt-4">
            <label id="booking-step-3" tabIndex={-1} htmlFor="booking-pickup" className="block scroll-mt-24 font-bold"><BookingStepLabel step={3}>{t('bookingFlow.pickup', 'Confirm your pickup address')}</BookingStepLabel></label>
            <div className="flex items-start gap-2">
              <AddressSuggestions inline id="booking-pickup" value={pickupTyping ? pickupCharacters.slice(0, typedCount).join('') : pickupAddress} className={inputClass}
                onFocus={() => { if (pickupTyping) setPickupOverride(savedPickup); }}
                onChange={address => { setPickupOverride(address); setConfirmed(false); clearTimes(); }} />
              <button type="button" className={choiceClass} aria-label={t('bookingFlow.locate', 'Use current location')} onClick={() => {
                navigator.geolocation?.getCurrentPosition(({ coords }) => {
                  setPickupOverride(`${coords.latitude.toFixed(4)}, ${coords.longitude.toFixed(4)}`);
                  setConfirmed(false);
                  clearTimes();
                });
              }}><Locate size={18} /></button>
            </div>
            <label htmlFor="booking-destination" className="block font-bold">{t('bookingFlow.destination', 'Destination address')}</label>
            <input id="booking-destination" autoComplete="off" value={destQuery} className={inputClass} onFocus={() => { if (!confirmed && !selectedDestinationItem) setShowDestDropdown(true); }}
              onChange={event => {
                setDestQuery(event.target.value); setIsLoadingGeo(false); setSelectedDestinationItem(null); setShowDestDropdown(true); setConfirmed(false); clearTimes();
              }}
            />
            {showDestDropdown && destQuery.trim().length >= 2 && (
              <div className="max-h-44 overflow-y-auto rounded-xl border border-neutral-200">
                {isLoadingGeo && <p role="status" className="p-2 text-sm">{t('bookingFlow.searching', 'Searching addresses…')}</p>}
                {destSuggestions.map(item => (
                  <button key={item.id} type="button" className="block w-full px-3 py-2 text-left text-sm hover:bg-orange-50" onClick={() => {
                    setSelectedDestinationItem(item); setDestQuery(item.name); setShowDestDropdown(false); setIsLoadingGeo(false);
                  }}>{item.display_name}</button>
                ))}
              </div>
            )}
            <button type="button" className={choiceClass} disabled={pickupTyping || !pickupAddress.trim() || !destQuery.trim() || confirmed} onClick={() => {
              setConfirmed(true); setShowDestDropdown(false); setIsLoadingGeo(false);
            }}>
              {confirmed ? t('bookingFlow.confirmed', 'Addresses confirmed') : t('bookingFlow.confirm', 'Confirm addresses')}
            </button>
          </div>
        )}

        {confirmed && (
          <fieldset className="border-t border-neutral-200 pt-3">
            <legend id="booking-step-4" tabIndex={-1} className="scroll-mt-24 font-bold"><BookingStepLabel step={4}>{t('bookingFlow.outbound', 'Choose a pickup time')}</BookingStepLabel></legend>
            {timeChoices(outboundSlots, outbound, slot => { clearTimes(); setOutbound(slot); })}
          </fieldset>
        )}
        {confirmed && trip === 'round' && outboundSlots.includes(outbound) && (
          <fieldset>
            <legend className="font-bold">{t('bookingFlow.return', 'Choose a return pickup time')}</legend>
            {timeChoices(returnSlots, returnSlot, slot => { setReturnSlot(slot); setSeatCounts(EMPTY_SEATS); setError(''); })}
          </fieldset>
        )}
        {timesReady && (
          <fieldset>
            <legend id="booking-step-5" tabIndex={-1} className="scroll-mt-24 font-bold"><BookingStepLabel step={5}>{t('bookingFlow.seat', 'Choose seats')}</BookingStepLabel></legend>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              {SEAT_TYPES.map(type => {
                const label = type === 'wheelchair' ? t('bookingFlow.wheelchair', 'Wheelchair bay') : t('bookingFlow.passenger', 'Passenger seat');
                return (
                  <div key={type} role="group" aria-label={label} className="rounded-xl border border-neutral-200 p-3">
                    <div className="flex items-center gap-2 text-sm font-bold">
                      {type === 'wheelchair' ? <Accessibility size={20} aria-hidden="true" /> : <Armchair size={20} aria-hidden="true" />}
                      {label}
                    </div>
                    <div className="mt-2 flex items-center justify-between gap-2">
                      <button type="button" className={choiceClass} disabled={seatCounts[type] === 0}
                        aria-label={t('bookingFlow.removeSeat', 'Remove one: {type}').replace('{type}', label)}
                        onClick={() => changeSeatCount(type, -1)}>−</button>
                      <output className="font-bold">{seatCounts[type]}</output>
                      <button type="button" className={choiceClass} disabled={seatCounts[type] >= seatCapacity(type)}
                        aria-label={t('bookingFlow.addSeat', 'Add one: {type}').replace('{type}', label)}
                        onClick={() => changeSeatCount(type, 1)}>+</button>
                    </div>
                  </div>
                );
              })}
            </div>
            {totalSeats > 0 && !seatsReady && (
              <p role="status" className="mt-2 text-sm text-rose-800">
                {t('bookingFlow.unavailable', 'That seat type or time is no longer available. Please choose another.')}
              </p>
            )}
            <button type="submit" disabled={!seatsReady || !passengerReady}
              className="mt-4 min-h-12 w-full rounded-xl bg-[#C94B08] px-4 font-bold text-white disabled:opacity-50">
              {submitting ? t('bookingFlow.submitting', 'Submitting…') : t('bookingFlow.submit', 'Submit booking')}
            </button>
          </fieldset>
        )}
        {error && <p role="alert" className="text-sm font-semibold text-rose-800">{error}</p>}
      </fieldset>
    </form>
  );
}
