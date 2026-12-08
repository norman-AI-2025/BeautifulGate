import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { Profile, TransitBooking, CardProduct, CardWorkLog, Vehicle, DriverLeave, LeaveStatus, BeneficiaryType } from '@/types';
import { formatPhoneNumber, formatICNumber } from './formatters';

// Environment variables for Supabase connection
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';

export const isSupabaseConfigured = (): boolean => {
  return Boolean(
    supabaseUrl &&
    supabaseAnonKey &&
    supabaseUrl !== 'https://your-project-id.supabase.co' &&
    supabaseAnonKey !== 'your-anon-key-here'
  );
};

// Singleton client instance (only initialized if credentials exist)
export const supabase: SupabaseClient | null = isSupabaseConfigured()
  ? createClient(supabaseUrl, supabaseAnonKey, {
      global: {
        // The browser never queries protected tables with the publishable key.
        // Database requests are authorized against the signed bg_session on our server.
        fetch: (input, init) => {
          const url = new URL(input instanceof Request ? input.url : String(input));
          if (!url.pathname.startsWith('/rest/v1/')) return fetch(input, init);
          const table = url.pathname.slice('/rest/v1/'.length);
          const headers = new Headers(init?.headers);
          const forwardedHeaders = new Headers();
          for (const name of ['content-type', 'prefer', 'accept']) {
            const value = headers.get(name);
            if (value) forwardedHeaders.set(name, value);
          }
          return fetch(`/api/data/${encodeURIComponent(table)}${url.search}`, {
            method: init?.method || 'GET',
            headers: forwardedHeaders,
            body: init?.body,
            credentials: 'same-origin',
            cache: 'no-store',
            signal: init?.signal,
          });
        },
      },
    })
  : null;

// ==============================================================================
// PROFILES API (With Automatic Fallback for Schemas Missing 'beneficiary_type')
// ==============================================================================
let hasNativeBeneficiaryTypeColumn: boolean | null = null;

export async function dbFetchProfiles(): Promise<Profile[] | null> {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) {
    console.error('Supabase fetchProfiles error:', error);
    return null;
  }

  // Parse beneficiary_type, password_hash, and welfare_number from notes tag if the column does not exist in Supabase table
  const mapped = (data as Profile[]).map((p) => {
    let beneficiaryType = p.beneficiary_type;
    let passwordHash = p.password_hash;
    let welfareNumber = p.welfare_number;
    let cleanNotes = p.notes || '';

    if (p.notes) {
      if (!beneficiaryType) {
        const match = p.notes.match(/\[beneficiary:(resident|daycare|non_resident)\]/);
        if (match) {
          beneficiaryType = match[1] as BeneficiaryType;
          cleanNotes = cleanNotes.replace(/\[beneficiary:(resident|daycare|non_resident)\]\s?/, '').trim();
        }
      }
      if (!passwordHash) {
        const pwdMatch = p.notes.match(/\[pwd:(.+?)\]/);
        if (pwdMatch) {
          passwordHash = pwdMatch[1];
          cleanNotes = cleanNotes.replace(/\[pwd:.+?\]\s?/, '').trim();
        }
      }
      if (!welfareNumber) {
        const welfMatch = p.notes.match(/\[welfare:(.+?)\]/);
        if (welfMatch) {
          welfareNumber = welfMatch[1];
          cleanNotes = cleanNotes.replace(/\[welfare:.+?\]\s?/, '').trim();
        }
      }
    }

    // Default to 'resident' for beneficiaries if not specified
    if (!beneficiaryType && p.role === 'customer') {
      beneficiaryType = 'resident';
    }

    return {
      ...p,
      phone: formatPhoneNumber(p.phone),
      ic_or_oku_number: formatICNumber(p.ic_or_oku_number),
      beneficiary_type: beneficiaryType,
      password_hash: undefined, // Stripped for security: client should never store or see password hashes
      welfare_number: welfareNumber,
      notes: cleanNotes || undefined,
    };
  });

  return mapped;
}

export async function dbUpsertProfile(profile: Partial<Profile> & { id: string }): Promise<boolean> {
  if (!supabase) return false;

  const normalizedProfile = {
    ...profile,
    ...(profile.phone ? { phone: formatPhoneNumber(profile.phone) } : {}),
    ...(profile.ic_or_oku_number ? { ic_or_oku_number: formatICNumber(profile.ic_or_oku_number) } : {}),
  };

  const beneficiaryType = normalizedProfile.beneficiary_type;

  // If native column support is unknown or supported, try native upsert first
  if (hasNativeBeneficiaryTypeColumn !== false) {
    const { error } = await supabase
      .from('profiles')
      .upsert({
        ...normalizedProfile,
        updated_at: new Date().toISOString(),
      }, { onConflict: 'id' });

    if (!error) {
      hasNativeBeneficiaryTypeColumn = true;
      return true;
    }

    // If error indicates column does not exist in Supabase (PGRST204)
    if (error.code === 'PGRST204' || error.message?.includes('beneficiary_type')) {
      console.warn('Supabase does not have beneficiary_type column yet. Storing classification safely in notes...');
      hasNativeBeneficiaryTypeColumn = false;
    } else {
      console.error('Supabase upsertProfile error:', error);
      return false;
    }
  }

  // Graceful Fallback: For older schemas without native classification columns,
  // embed only non-credential metadata into notes.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { beneficiary_type, password_hash, welfare_number, ...profileWithoutCol } = profile;
  
  let mergedNotes = profile.notes || '';
  if (beneficiaryType) {
    mergedNotes = mergedNotes.replace(/\[beneficiary:(resident|daycare|non_resident)\]\s?/, '').trim();
    mergedNotes = `[beneficiary:${beneficiaryType}] ${mergedNotes}`.trim();
  }
  if (profile.welfare_number !== undefined) {
    mergedNotes = mergedNotes.replace(/\[welfare:.+?\]\s?/, '').trim();
    if (profile.welfare_number.trim()) {
      mergedNotes = `[welfare:${profile.welfare_number.trim()}] ${mergedNotes}`.trim();
    }
  }

  const { error: fallbackError } = await supabase
    .from('profiles')
    .upsert({
      ...profileWithoutCol,
      ...(profile.password_hash ? { password_hash: profile.password_hash } : {}),
      notes: mergedNotes || null,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'id' });

  if (fallbackError) {
    console.error('Supabase upsertProfile fallback error:', fallbackError);
    return false;
  }
  return true;
}

export async function dbDeleteProfile(profileId: string): Promise<boolean> {
  if (!supabase) return false;
  const { error } = await supabase
    .from('profiles')
    .delete()
    .eq('id', profileId);

  if (error) {
    console.error('Supabase deleteProfile error:', error);
    return false;
  }
  return true;
}

// ==============================================================================
// TRANSIT BOOKINGS API
// ==============================================================================
// The database accepts these coarse statuses; the timeline tag preserves the exact UI stage.
const storedDispatchStatuses = {
  en_route_pickup: 'in_progress',
  picked_up: 'in_progress',
  en_route_hospital: 'in_progress',
  dropped_off: 'completed',
  en_route_next: 'completed',
} as const;

function dispatchStatus(value: unknown): keyof typeof storedDispatchStatuses | undefined {
  return typeof value === 'string' && Object.hasOwn(storedDispatchStatuses, value)
    ? value as keyof typeof storedDispatchStatuses
    : undefined;
}

export async function dbFetchBookings(signal?: AbortSignal, bookingId?: string): Promise<TransitBooking[] | null> {
  if (!supabase) return null;
  const query = supabase
    .from('transit_bookings')
    .select('*')
    .order('created_at', { ascending: false });
  if (bookingId) query.eq('id', bookingId);
  const { data, error } = await (signal ? query.abortSignal(signal) : query);

  if (error) {
    console.error('Supabase fetchBookings error:', error);
    return null;
  }

  // Parse fields back into domain TransitBooking format
  return (data || []).map((row: any): TransitBooking => {
    let parsedTimestamps: any = {
      requested: row.created_at || new Date().toISOString(),
      approved: (row.status === 'approved' || row.status === 'in_progress' || row.status === 'completed' || row.status === 'dropped_off') ? row.updated_at : undefined,
    };

    let cleanFeedback = row.rating_feedback || undefined;
    if (row.rating_feedback && row.rating_feedback.includes('[ts:')) {
      const match = row.rating_feedback.match(/\[ts:(.+?)\]/);
      if (match) {
        try {
          const extra = JSON.parse(match[1]);
          parsedTimestamps = { ...parsedTimestamps, ...extra };
        } catch {}
        cleanFeedback = row.rating_feedback.replace(/\[ts:.+?\]\s?/, '').trim() || undefined;
      }
    }

    if (row.rating_feedback && row.rating_feedback.includes('[journey:return]')) {
      cleanFeedback = (cleanFeedback || '').replace(/\[journey:return\]\s?/, '').trim() || undefined;
    }

    // Fallbacks to ensure pickup time and drop off time are always recorded when status reached
    if (row.status === 'dropped_off' && !parsedTimestamps.dropped_off) {
      parsedTimestamps.dropped_off = row.updated_at || row.created_at;
    }
    if ((row.status === 'dropped_off' || row.status === 'picked_up' || row.status === 'en_route_hospital') && !parsedTimestamps.picked_up) {
      parsedTimestamps.picked_up = row.updated_at || row.created_at;
    }

    const isReturn = (row.clinic_department || '').toLowerCase().includes('return') ||
                     Boolean(row.rating_feedback && row.rating_feedback.includes('[journey:return]'));
    const journey_type: 'outbound' | 'return' = isReturn ? 'return' : 'outbound';

    let status = row.status;
    if (row.status === 'in_progress' || row.status === 'completed') {
      const savedStage = dispatchStatus(parsedTimestamps.dispatch_status);
      // Older rows stored the detailed stage only as a timestamp.
      const legacyStage = (Object.keys(storedDispatchStatuses) as (keyof typeof storedDispatchStatuses)[])
        .filter(stage => storedDispatchStatuses[stage] === row.status && typeof parsedTimestamps[stage] === 'string')
        .sort((a, b) => parsedTimestamps[b].localeCompare(parsedTimestamps[a]))[0];
      status = savedStage && storedDispatchStatuses[savedStage] === row.status
        ? savedStage
        : legacyStage ?? (row.status === 'completed' ? 'dropped_off' : 'en_route_pickup');
    }

    return {
      id: row.id,
      passenger_id: row.passenger_id || row.id,
      booked_by: row.booked_by,
      passenger_relationship: row.passenger_relationship,
      passenger_name: row.passenger_name,
      oku_id: formatICNumber(row.oku_id),
      phone: formatPhoneNumber(row.phone),
      mobility_type: row.mobility_type,
      pickup_address: row.pickup_address,
      hospital_name: row.hospital_name,
      clinic_department: row.clinic_department || (isReturn ? 'Return: Hospital → Home' : 'General Outpatient / Clinic'),
      date: row.date,
      appointment_time: row.appointment_time,
      status,
      assigned_space: row.assigned_space,
      assigned_driver: row.assigned_driver || 'Assigned Driver',
      journey_type,
      linked_booking_id: parsedTimestamps.linked_booking_id,
      assigned_vehicle: {
        plate: row.vehicle_plate || 'NDC 9751',
        brand: row.vehicle_brand || 'Toyota',
        model: row.vehicle_model || 'HiAce Commuter',
        color: row.vehicle_color || 'Pearl White',
        configuration: 'Row 1: Driver + 1 Pax | Row 2: 4 Pax | Row 3: 2 Wheelchairs',
      },
      rating: row.rating ?? undefined,
      feedback: cleanFeedback,
      donation: row.donation_amount ? {
        amount: Number(row.donation_amount),
        method: (row.donation_method as 'cash' | 'qr') || 'cash',
        status: row.donation_status === 'verified' ? 'paid' : 'pledged',
        timestamp: row.donation_recorded_at || row.created_at || new Date().toISOString(),
      } : undefined,
      destination_coordinates: (row.destination_lat && row.destination_lon) ? {
        lat: Number(row.destination_lat),
        lon: Number(row.destination_lon),
      } : undefined,
      destination_verified: Boolean(row.destination_verified),
      timestamps: parsedTimestamps,
    };
  });
}

function bookingInsertPayload(booking: TransitBooking) {
  let embeddedFeedback = booking.feedback || '';
  if (booking.journey_type === 'return') {
    embeddedFeedback = `[journey:return] ${embeddedFeedback}`.trim();
  }
  if (booking.timestamps) {
    embeddedFeedback = `[ts:${JSON.stringify(booking.timestamps)}] ${embeddedFeedback}`.trim();
  }

  return {
    id: booking.id,
    ...(booking.passenger_relationship ? { passenger_relationship: booking.passenger_relationship } : {}),
    passenger_name: booking.passenger_name,
    oku_id: formatICNumber(booking.oku_id),
    phone: formatPhoneNumber(booking.phone),
    mobility_type: booking.mobility_type,
    pickup_address: booking.pickup_address,
    hospital_name: booking.hospital_name,
    clinic_department: booking.clinic_department || (booking.journey_type === 'return' ? 'Return: Hospital → Home' : 'General Outpatient / Clinic'),
    date: booking.date || 'Today',
    appointment_time: booking.appointment_time,
    status: booking.status,
    assigned_space: booking.assigned_space,
    assigned_driver: booking.assigned_driver || null,
    vehicle_plate: booking.assigned_vehicle?.plate || null,
    vehicle_brand: booking.assigned_vehicle?.brand || null,
    vehicle_model: booking.assigned_vehicle?.model || null,
    vehicle_color: booking.assigned_vehicle?.color || null,
    driver_avatar: null,
    rating: booking.rating ?? null,
    rating_feedback: embeddedFeedback || null,
    donation_amount: booking.donation?.amount ?? null,
    donation_method: booking.donation?.method ?? null,
    donation_status: booking.donation?.status === 'paid' ? 'verified' : 'pending_verification',
    donation_recorded_at: booking.donation?.timestamp ?? null,
    destination_lat: booking.destination_coordinates?.lat ?? null,
    destination_lon: booking.destination_coordinates?.lon ?? null,
    destination_verified: Boolean(booking.destination_verified),
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };

}

export async function dbInsertBookings(bookings: TransitBooking[]): Promise<boolean> {
  if (!supabase) return false;
  const { error } = await supabase.from('transit_bookings').insert(bookings.map(bookingInsertPayload));
  if (error) {
    console.error('Supabase insertBooking error:', error);
    return false;
  }
  return true;
}

export async function dbUpdateBooking(id: string, updates: Record<string, any>): Promise<boolean> {
  if (!supabase) return false;
  const payload: Record<string, any> = {
    updated_at: new Date().toISOString(),
  };

  const stage = dispatchStatus(updates.status);
  if (updates.status !== undefined) payload.status = stage ? storedDispatchStatuses[stage] : updates.status;
  if (updates.assigned_driver !== undefined) payload.assigned_driver = updates.assigned_driver;
  if (updates.driver_avatar !== undefined) payload.driver_avatar = updates.driver_avatar;
  if (updates.rating !== undefined) payload.rating = updates.rating;
  if (updates.rating_feedback !== undefined) payload.rating_feedback = updates.rating_feedback;
  if (updates.timestamps !== undefined || stage) {
    // Safely embed timestamps in rating_feedback as [ts:JSON]
    const cleanFeedback = (updates.rating_feedback || '').replace(/\[ts:.+?\]\s?/, '').trim();
    const timestamps = { ...updates.timestamps };
    if (stage) timestamps.dispatch_status = stage;
    payload.rating_feedback = `[ts:${JSON.stringify(timestamps)}] ${cleanFeedback}`.trim();
  }
  if (updates.donation_amount !== undefined) payload.donation_amount = updates.donation_amount;
  if (updates.donation_method !== undefined) payload.donation_method = updates.donation_method;
  if (updates.donation_status !== undefined) payload.donation_status = updates.donation_status;
  if (updates.donation_recorded_at !== undefined) payload.donation_recorded_at = updates.donation_recorded_at;

  const { error } = await supabase.from('transit_bookings').update(payload).eq('id', id);
  if (error) {
    console.error('Supabase updateBooking error:', error);
    return false;
  }
  return true;
}

// ==============================================================================
// CRAFT WORKSHOP API
// ==============================================================================
export async function dbFetchProducts(): Promise<CardProduct[] | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.from('card_products').select('*');
  if (error) {
    console.error('Supabase fetchProducts error:', error);
    return null;
  }
  return (data || []).map((p: any) => ({
    id: p.id,
    name: p.name,
    resort_client: p.resort_client,
    piece_rate: Number(p.piece_rate),
  }));
}

export async function dbUpsertProduct(product: CardProduct): Promise<boolean> {
  if (!supabase) return false;
  const payload = {
    id: product.id,
    name: product.name,
    resort_client: product.resort_client,
    piece_rate: Number(product.piece_rate),
  };
  const { error } = await supabase
    .from('card_products')
    .upsert(payload, { onConflict: 'id' });

  if (error) {
    console.error('Supabase upsertProduct error:', error);
    return false;
  }
  return true;
}

export async function dbDeleteProduct(productId: string): Promise<boolean> {
  if (!supabase) return false;
  const { error } = await supabase
    .from('card_products')
    .delete()
    .eq('id', productId);

  if (error) {
    console.error('Supabase deleteProduct error:', error);
    return false;
  }
  return true;
}

export async function dbFetchWorkLogs(): Promise<CardWorkLog[] | null> {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from('card_work_logs')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) {
    console.error('Supabase fetchWorkLogs error:', error);
    return null;
  }
  return (data || []).map((w: any) => ({
    id: w.id,
    worker_id: w.worker_id,
    worker_name: w.worker_name || 'Worker',
    card_id: w.card_id,
    card_name: w.card_name || 'Greeting Card',
    units_completed: Number(w.units_completed || 0),
    piece_rate_snapshot: Number(w.piece_rate_snapshot || 1.50),
    total_earned: Number(w.total_payout || w.total_earned || 0),
    logged_date: w.date || w.logged_date || new Date().toISOString().split('T')[0],
  }));
}

export async function dbInsertWorkLog(log: CardWorkLog): Promise<boolean> {
  if (!supabase) return false;
  const { error } = await supabase.from('card_work_logs').insert({
    id: log.id,
    worker_id: log.worker_id,
    card_id: log.card_id,
    date: log.logged_date,
    units_completed: log.units_completed,
    total_payout: log.total_earned,
    status: 'logged',
  });
  if (error) {
    console.error('Supabase insertWorkLog error:', error);
    return false;
  }
  return true;
}

// ==============================================================================
// VEHICLES API
// ==============================================================================
export async function dbFetchVehicles(): Promise<Vehicle[] | null> {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from('vehicles')
    .select('*')
    .order('created_at', { ascending: true });

  if (error) {
    console.warn('Supabase fetchVehicles error:', error);
    return null;
  }
  return (data || []).map((v: any): Vehicle => {
    const rawNotes = v.notes || '';
    const match = rawNotes.match(/\[MAINTENANCE:(.*?)\.\.(.*?)\]/);
    const maintenance_start_date = match ? match[1] : (v.maintenance_start_date || undefined);
    const maintenance_end_date = match ? match[2] : (v.maintenance_end_date || undefined);
    const cleanNotes = rawNotes.replace(/\[MAINTENANCE:.*?\]/g, '').trim();

    return {
      id: v.id,
      plate: v.plate,
      brand: v.brand,
      model: v.model,
      color: v.color,
      seats: v.seats,
      image_url: v.image_url || '/images/toyota-hiace-van.jpg',
      status: v.status || 'active',
      notes: cleanNotes,
      maintenance_start_date,
      maintenance_end_date,
      created_at: v.created_at,
      updated_at: v.updated_at,
    };
  });
}

export async function dbUpsertVehicle(vehicle: Vehicle): Promise<boolean> {
  if (!supabase) return false;

  // Encode maintenance dates into notes for reliable persistence across Supabase instances
  let cleanNotes = (vehicle.notes || '').replace(/\[MAINTENANCE:.*?\]/g, '').trim();
  if (vehicle.status === 'maintenance' && vehicle.maintenance_start_date) {
    const end = vehicle.maintenance_end_date || vehicle.maintenance_start_date;
    cleanNotes = `[MAINTENANCE:${vehicle.maintenance_start_date}..${end}] ${cleanNotes}`.trim();
  }

  // Construct payload safe for PostgREST
  const payload: any = {
    id: vehicle.id,
    plate: vehicle.plate,
    brand: vehicle.brand,
    model: vehicle.model,
    color: vehicle.color,
    seats: vehicle.seats,
    image_url: vehicle.image_url,
    status: vehicle.status,
    notes: cleanNotes,
    updated_at: new Date().toISOString(),
  };

  const { error } = await supabase
    .from('vehicles')
    .upsert(payload, { onConflict: 'id' });

  if (error) {
    console.error('Supabase upsertVehicle error:', error);
    return false;
  }
  return true;
}

// ==============================================================================
// DRIVER LEAVES API
// ==============================================================================
export async function dbFetchDriverLeaves(): Promise<DriverLeave[] | null> {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from('driver_leaves')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) {
    console.warn('Supabase fetchDriverLeaves error:', error);
    return null;
  }
  return (data || []).map((l: any): DriverLeave => ({
    id: l.id,
    driver_id: l.driver_id,
    driver_name: l.driver_name,
    date: l.date || l.leave_date || '',
    reason: l.reason || '',
    status: l.status || 'pending',
    approved_by: l.approved_by || '',
    created_at: l.created_at,
    updated_at: l.updated_at,
  }));
}

export async function dbInsertDriverLeave(leave: DriverLeave): Promise<boolean> {
  if (!supabase) return false;
  const payload: Record<string, any> = {
    id: leave.id,
    driver_id: leave.driver_id,
    driver_name: leave.driver_name,
    date: leave.date,
    reason: leave.reason || '',
    status: leave.status || 'pending',
    approved_by: leave.approved_by || null,
    created_at: leave.created_at || new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };

  let { error } = await supabase.from('driver_leaves').insert(payload);
  if (error && (error.code === '42703' || error.message?.includes('date'))) {
    // In case column was created as 'leave_date'
    delete payload.date;
    payload.leave_date = leave.date;
    const retry = await supabase.from('driver_leaves').insert(payload);
    error = retry.error;
  }

  if (error) {
    console.error('Supabase insertDriverLeave error:', error);
    return false;
  }
  return true;
}

export async function dbUpdateDriverLeaveStatus(id: string, status: LeaveStatus, approvedBy?: string): Promise<boolean> {
  if (!supabase) return false;
  const { error } = await supabase
    .from('driver_leaves')
    .update({
      status,
      approved_by: approvedBy || null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', id);

  if (error) {
    console.error('Supabase updateDriverLeaveStatus error:', error);
    return false;
  }
  return true;
}
