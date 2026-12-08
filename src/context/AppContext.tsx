'use client';

import React, { createContext, useContext, useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { 
  Profile, 
  TransitBooking, 
  CardProduct, 
  CardWorkLog, 
  UserRole, 
  TransitStatus, 
  AssignedSpace, 
  ArtisanSummary, 
  MobilityType, 
  Vehicle, 
  VehicleSpec,
  DriverLeave, 
  LeaveStatus,
  BeneficiaryType 
} from '@/types';
import { 
  formatPhoneNumber, 
  formatICNumber, 
  downloadCSV, 
  getTodayDateString 
} from '@/lib/formatters';
import {
  isSupabaseConfigured,
  supabase,
  dbFetchProfiles,
  dbUpsertProfile,
  dbDeleteProfile,
  dbFetchBookings,
  dbInsertBookings,
  dbUpdateBooking,
  dbFetchProducts,
  dbUpsertProduct,
  dbDeleteProduct,
  dbFetchWorkLogs,
  dbInsertWorkLog,
  dbFetchVehicles,
  dbUpsertVehicle,
  dbFetchDriverLeaves,
  dbInsertDriverLeave,
  dbUpdateDriverLeaveStatus,
} from '@/lib/supabaseClient';

type BookingInput = {
  appointment_time: string;
  assigned_space: AssignedSpace | string;
  pickup_address: string;
  hospital_name: string;
  clinic_department: string;
  mobility_type: MobilityType;
  date?: string;
  destination_coordinates?: { lat: number; lon: number };
  destination_verified?: boolean;
  passenger_name?: string;
  oku_id?: string;
  phone?: string;
  journey_type?: 'outbound' | 'return';
  linked_booking_id?: string;
};

type AdminBookingPassenger = { customerId: string } | { name: string; relationship?: 'family' | 'friend' };

interface AppContextType {
  currentUser: Profile | null;
  profiles: Profile[];
  products: CardProduct[];
  bookings: TransitBooking[];
  workLogs: CardWorkLog[];
  isLoaded: boolean;
  isSupabaseLive: boolean;
  switchRole: (role: UserRole, userId?: string) => void;
  login: (email: string, password?: string, role?: UserRole) => Promise<{ success: boolean; error?: string }>;
  signup: (userData: {
    full_name: string;
    ic_or_oku_number: string;
    phone: string;
    email: string;
    role: UserRole;
    mobility_type: MobilityType;
    beneficiary_type?: BeneficiaryType;
    welfare_number?: string;
    password?: string;
  }) => Promise<Profile> | Profile;
  logout: () => Promise<void>;
  isSigningOut: boolean;
  // Booking actions
  createBooking: (data: BookingInput, returnData?: BookingInput, passenger?: AdminBookingPassenger) => Promise<TransitBooking>;
  updateBookingStatus: (bookingId: string, newStatus: TransitStatus) => Promise<boolean>;
  approveBooking: (bookingId: string) => void;
  declineBooking: (bookingId: string) => void;
  rateBooking: (bookingId: string, rating: number, feedback?: string) => void;
  recordDonation: (bookingId: string, amount: number, method: 'cash' | 'qr') => void;
  verifyDonation: (bookingId: string) => void;
  exportDonationsCSV: () => void;
  // Work log actions
  addWorkLog: (units: number, cardId: string, workerId?: string) => CardWorkLog;
  overrideWorkLog: (logId: string, units: number) => void;
  // Stats helpers
  getArtisanStats: (workerId: string) => ArtisanSummary;
  getDriverRating: (driverNameOrId?: string) => { average: number; count: number; display: string; stars: number };
  exportPayrollCSV: () => void;
  // Profile management
  updateProfile: (profileId: string, updates: Partial<Profile>) => Promise<boolean>;
  deleteProfile: (profileId: string) => Promise<boolean>;
  approveDriverAccount: (profileId: string) => void;
  rejectDriverAccount: (profileId: string) => void;
  // Vehicle management
  vehicles: Vehicle[];
  updateVehicle: (vehicleId: string, updates: Partial<Vehicle>) => Promise<boolean> | boolean;
  // Workshop Collaborator & Product management
  updateProduct: (productId: string, updates: Partial<CardProduct>) => Promise<boolean>;
  addProduct: (newProduct: Omit<CardProduct, 'id'>) => Promise<CardProduct>;
  deleteProduct: (productId: string) => Promise<boolean>;
  // Driver Leave management
  driverLeaves: DriverLeave[];
  requestDriverLeave: (data: { date: string; reason?: string }) => Promise<DriverLeave> | DriverLeave;
  approveDriverLeave: (leaveId: string) => void;
  rejectDriverLeave: (leaveId: string) => void;
  isDateBlockedByLeave: (dateStr: string) => boolean;
  isDateBlockedByMaintenance: (dateStr: string) => boolean;
  getMaintenanceNotice: () => { vehicle: Vehicle; startDate?: string; endDate?: string } | null;
}

const AppContext = createContext<AppContextType | undefined>(undefined);

const STORAGE_KEYS = {
  CURRENT_USER: 'bg_current_user',
  BOOKINGS: 'bg_transit_bookings_v2',
  WORK_LOGS: 'bg_work_logs_v2',
  PROFILES: 'bg_profiles_v2',
  VEHICLES: 'bg_vehicles_v2',
  DRIVER_LEAVES: 'bg_driver_leaves_v2',
  PRODUCTS: 'bg_card_products_v2',
};

// Safe client-side password hash helper
export function hashPassword(pwd: string): string {
  if (!pwd) return '';
  let hash = 0;
  for (let i = 0; i < pwd.length; i++) {
    const char = pwd.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash |= 0;
  }
  return 'bg_' + Math.abs(hash).toString(16);
}

// Default vehicle specification when not assigned
const DEFAULT_VEHICLE: VehicleSpec = {
  plate: 'WVV 4108',
  brand: 'Toyota',
  model: 'HiAce High-Roof Commuter',
  color: 'Pearl White',
  configuration: 'Row 1: Driver + 1 Pax | Row 2: 4 Regular Seats | Row 3: 2 Wheelchair Bays',
};

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [isLoaded, setIsLoaded] = useState(false);
  const [isSupabaseLive, setIsSupabaseLive] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [sessionProfile, setCurrentUser] = useState<Profile | null>(null);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [bookings, setBookings] = useState<TransitBooking[]>([]);
  const confirmedStatusVersion = useRef(0);
  const [workLogs, setWorkLogs] = useState<CardWorkLog[]>([]);
  const [products, setProducts] = useState<CardProduct[]>([]);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [driverLeaves, setDriverLeaves] = useState<DriverLeave[]>([]);

  const currentUser = useMemo(() => {
    if (!sessionProfile) return null;
    const latestProfile = profiles.find(profile => profile.id === sessionProfile.id);
    // Refresh profile details without changing the role from the signed session.
    return latestProfile
      ? { ...sessionProfile, ...latestProfile, role: sessionProfile.role }
      : sessionProfile;
  }, [profiles, sessionProfile]);

  // Initialize and Sync (100% Supabase-driven)
  useEffect(() => {
    let isSubscribed = true;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let polling = false;
    let refreshQueued = false;
    let bookingReadActive = false;
    let bookingReadQueued = false;
    let bookingReadVersion = 0;
    let appliedFullBookingRead = 0;
    const singleBookingReads = new Map<string, AbortController>();
    let events: EventSource | null = null;

    function onRemoteChange(event: MessageEvent<string>) {
      if (event.data.startsWith('booking:')) {
        void refreshSingleBooking(decodeURIComponent(event.data.slice('booking:'.length)));
        return;
      }
      void refreshBookings(true);
      if (event.data === 'bookings') return;
      if (polling) refreshQueued = true;
      else void refreshData();
    }

    async function refreshSingleBooking(id: string) {
      if (!isSubscribed || document.visibilityState === 'hidden') return;
      singleBookingReads.get(id)?.abort();
      const controller = new AbortController();
      singleBookingReads.set(id, controller);
      const version = ++bookingReadVersion;
      const statusVersion = confirmedStatusVersion.current;
      try {
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(4000)]);
        const [booking] = await dbFetchBookings(signal, id) ?? [];
        if (!isSubscribed || controller.signal.aborted || version < appliedFullBookingRead ||
            statusVersion !== confirmedStatusVersion.current) return;
        if (!booking) {
          void refreshBookings(true);
          return;
        }
        setBookings(previous => previous.some(item => item.id === id)
          ? previous.map(item => item.id === id ? booking : item)
          : [booking, ...previous]);
      } catch {
        if (!controller.signal.aborted) void refreshBookings(true);
      } finally {
        if (singleBookingReads.get(id) === controller) singleBookingReads.delete(id);
      }
    }

    async function refreshBookings(invalidated = false) {
      if (!isSubscribed || document.visibilityState === 'hidden') return;
      if (bookingReadActive) {
        bookingReadQueued ||= invalidated;
        return;
      }
      bookingReadActive = true;
      const version = ++bookingReadVersion;
      const statusVersion = confirmedStatusVersion.current;
      try {
        const latest = await dbFetchBookings(AbortSignal.timeout(8000));
        if (isSubscribed && !bookingReadQueued && latest && version === bookingReadVersion &&
            statusVersion === confirmedStatusVersion.current) {
          appliedFullBookingRead = version;
          setBookings(latest);
        }
      } catch (error) {
        console.warn('Booking refresh failed:', error);
      } finally {
        bookingReadActive = false;
        if (bookingReadQueued) {
          bookingReadQueued = false;
          void refreshBookings();
        }
      }
    }

    async function refreshData() {
      if (polling || !isSubscribed || document.visibilityState === 'hidden') return;
      polling = true;
      try {
        const [nextProfiles, nextProducts, nextLogs, nextVehicles, nextLeaves] = await Promise.all([
          dbFetchProfiles(), dbFetchProducts(),
          dbFetchWorkLogs(), dbFetchVehicles(), dbFetchDriverLeaves(),
        ]);
        if (!isSubscribed) return;
        if (nextProfiles) setProfiles(nextProfiles);
        if (nextProducts) setProducts(nextProducts);
        if (nextLogs) setWorkLogs(nextLogs);
        if (nextVehicles) setVehicles(nextVehicles);
        if (nextLeaves) setDriverLeaves(nextLeaves);
      } catch (error) {
        console.warn('Data refresh failed:', error);
      } finally {
        polling = false;
        if (refreshQueued) {
          refreshQueued = false;
          void refreshData();
        }
      }
    }

    function refreshDashboard() {
      void refreshBookings();
      void refreshData();
    }

    async function initializeData() {
      const live = isSupabaseConfigured();
      setIsSupabaseLive(live);

      // Clean old legacy storage keys
      try {
        localStorage.removeItem('bg_transit_bookings');
        localStorage.removeItem('bg_work_logs');
        localStorage.removeItem('bg_profiles');
      } catch {}

      // Check the signed server session before requesting protected data.
      // Visiting /login without a cookie must not produce six unauthorized requests.
      try {
        const sessionResponse = await fetch('/api/auth/session', { cache: 'no-store' });
        if (!sessionResponse.ok) {
          localStorage.removeItem(STORAGE_KEYS.CURRENT_USER);
          if (isSubscribed) {
            setCurrentUser(null);
            setIsLoaded(true);
          }
          return;
        }
        const session = await sessionResponse.json();
        const storedUser = localStorage.getItem(STORAGE_KEYS.CURRENT_USER);
        const cachedProfile = storedUser ? JSON.parse(storedUser) as Profile : null;
        const verifiedUser = session.user as Pick<Profile, 'id' | 'email' | 'full_name' | 'role'>;
        if (verifiedUser?.id && isSubscribed) {
          setCurrentUser({
            ...(cachedProfile?.id === verifiedUser.id ? cachedProfile : {}),
            ...verifiedUser,
            ic_or_oku_number: cachedProfile?.id === verifiedUser.id ? cachedProfile.ic_or_oku_number : '',
            phone: cachedProfile?.id === verifiedUser.id ? cachedProfile.phone : '',
            mobility_type: cachedProfile?.id === verifiedUser.id ? cachedProfile.mobility_type : 'None',
          });
        }
      } catch (e) {
        console.warn('User restore error', e);
        localStorage.removeItem(STORAGE_KEYS.CURRENT_USER);
        if (isSubscribed) {
          setCurrentUser(null);
          setIsLoaded(true);
        }
        return;
      }

      let loadedFromSupabase = false;

      if (live && supabase) {
        try {
          // 1. Fetch live Supabase data
          const [sbProfiles, sbBookings, sbProducts, sbWorkLogs, sbVehicles, sbLeaves] = await Promise.all([
            dbFetchProfiles(),
            dbFetchBookings(),
            dbFetchProducts(),
            dbFetchWorkLogs(),
            dbFetchVehicles(),
            dbFetchDriverLeaves(),
          ]);

          if (isSubscribed) {
            if (sbProfiles) {
              setProfiles(sbProfiles);
              try { localStorage.setItem(STORAGE_KEYS.PROFILES, JSON.stringify(sbProfiles)); } catch {}
            }
            if (sbBookings) {
              setBookings(sbBookings);
              try { localStorage.setItem(STORAGE_KEYS.BOOKINGS, JSON.stringify(sbBookings)); } catch {}
            }
            if (sbProducts) {
              setProducts(sbProducts);
              try { localStorage.setItem(STORAGE_KEYS.PRODUCTS, JSON.stringify(sbProducts)); } catch {}
            }
            if (sbWorkLogs) {
              setWorkLogs(sbWorkLogs);
              try { localStorage.setItem(STORAGE_KEYS.WORK_LOGS, JSON.stringify(sbWorkLogs)); } catch {}
            }
            if (sbVehicles) {
              setVehicles(sbVehicles);
              try { localStorage.setItem(STORAGE_KEYS.VEHICLES, JSON.stringify(sbVehicles)); } catch {}
            }
            if (sbLeaves) {
              setDriverLeaves(sbLeaves);
              try { localStorage.setItem(STORAGE_KEYS.DRIVER_LEAVES, JSON.stringify(sbLeaves)); } catch {}
            }
            loadedFromSupabase = true;
          }

        } catch (err) {
          console.warn('Error connecting to live Supabase, using local fallback:', err);
        }

        // Live events are only invalidation signals; data still comes from the role-scoped API.
        if (isSubscribed) {
          events = new EventSource('/api/data/events');
          events.onmessage = onRemoteChange;
          pollTimer = setInterval(refreshDashboard, 5000);
          document.addEventListener('visibilitychange', refreshDashboard);
          window.addEventListener('focus', refreshDashboard);
          window.addEventListener('online', refreshDashboard);
        }
      }

      // Hydrate from local storage if not fetched live from Supabase
      if (!loadedFromSupabase) {
        try {
          const storedProfiles = localStorage.getItem(STORAGE_KEYS.PROFILES);
          if (storedProfiles) {
            setProfiles(JSON.parse(storedProfiles));
          }

          const storedBookings = localStorage.getItem(STORAGE_KEYS.BOOKINGS);
          if (storedBookings) {
            setBookings(JSON.parse(storedBookings));
          }

          const storedLogs = localStorage.getItem(STORAGE_KEYS.WORK_LOGS);
          if (storedLogs) {
            setWorkLogs(JSON.parse(storedLogs));
          }

          const storedVehicles = localStorage.getItem(STORAGE_KEYS.VEHICLES);
          if (storedVehicles) {
            setVehicles(JSON.parse(storedVehicles));
          }

          const storedLeaves = localStorage.getItem(STORAGE_KEYS.DRIVER_LEAVES);
          if (storedLeaves) {
            setDriverLeaves(JSON.parse(storedLeaves));
          }

          const storedProducts = localStorage.getItem(STORAGE_KEYS.PRODUCTS);
          if (storedProducts) {
            setProducts(JSON.parse(storedProducts));
          }
        } catch (e) {
          console.warn('LocalStorage error', e);
        }
      }

      if (isSubscribed) {
        setIsLoaded(true);
      }
    }

    initializeData();

    return () => {
      isSubscribed = false;
      singleBookingReads.forEach(controller => controller.abort());
      events?.close();
      if (pollTimer) clearInterval(pollTimer);
      document.removeEventListener('visibilitychange', refreshDashboard);
      window.removeEventListener('focus', refreshDashboard);
      window.removeEventListener('online', refreshDashboard);
    };
  }, []);

  // Multi-tab storage listener for real-time local synchronization
  useEffect(() => {
    const handleStorageChange = (e: StorageEvent) => {
      if (!e.newValue) return;
      try {
        if (e.key === STORAGE_KEYS.BOOKINGS) {
          setBookings(JSON.parse(e.newValue));
        } else if (e.key === STORAGE_KEYS.WORK_LOGS) {
          setWorkLogs(JSON.parse(e.newValue));
        } else if (e.key === STORAGE_KEYS.CURRENT_USER) {
          setCurrentUser(JSON.parse(e.newValue));
        } else if (e.key === STORAGE_KEYS.PROFILES) {
          setProfiles(JSON.parse(e.newValue));
        }
      } catch (err) {
        console.error('Failed to sync storage event', err);
      }
    };

    window.addEventListener('storage', handleStorageChange);
    return () => window.removeEventListener('storage', handleStorageChange);
  }, []);

  const saveBookings = useCallback((newBookings: TransitBooking[]) => {
    setBookings(newBookings);
    try {
      localStorage.setItem(STORAGE_KEYS.BOOKINGS, JSON.stringify(newBookings));
    } catch (e) {
      console.warn(e);
    }
  }, []);

  const saveWorkLogs = useCallback((newLogs: CardWorkLog[]) => {
    setWorkLogs(newLogs);
    try {
      localStorage.setItem(STORAGE_KEYS.WORK_LOGS, JSON.stringify(newLogs));
    } catch (e) {
      console.warn(e);
    }
  }, []);

  const saveCurrentUser = useCallback((user: Profile | null) => {
    setCurrentUser(user);
    try {
      if (user) {
        localStorage.setItem(STORAGE_KEYS.CURRENT_USER, JSON.stringify(user));
      } else {
        localStorage.removeItem(STORAGE_KEYS.CURRENT_USER);
      }
    } catch (e) {
      console.warn(e);
    }
  }, []);

  const switchRole = useCallback((role: UserRole, userId?: string) => {
    let targetUser: Profile | undefined;
    if (userId) {
      targetUser = profiles.find(p => p.id === userId);
    }
    if (!targetUser) {
      targetUser = profiles.find(p => p.role === role);
    }
    if (targetUser) {
      saveCurrentUser(targetUser);
    }
  }, [profiles, saveCurrentUser]);

  const login = useCallback(async (
    email: string,
    password?: string,
    role?: UserRole
  ): Promise<{ success: boolean; error?: string }> => {
    const trimmedEmail = email.trim().toLowerCase();

    // 1. Attempt secure server-side login with rate-limiting and tamper-proof HTTP-only cookie
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: trimmedEmail, password: password || '' }),
        signal: AbortSignal.timeout(10000),
      });
      const data = await res.json().catch(() => null);

      if (res.ok && data?.success && data?.user) {
        saveCurrentUser(data.user);
        return { success: true };
      } else if (data?.error === 'too_many_attempts') {
        return { success: false, error: data.message || 'too_many_attempts' };
      } else if (data?.error && data.error !== 'server_error') {
        return { success: false, error: data.error };
      }
      return { success: false, error: data?.error || 'server_error' };
    } catch (apiErr) {
      console.warn('Custom authentication API unavailable:', apiErr);
      return { success: false, error: 'server_error' };
    }
  }, [saveCurrentUser]);

  const signup = useCallback(async (userData: {
    full_name: string;
    ic_or_oku_number: string;
    phone: string;
    email: string;
    role: UserRole;
    mobility_type: MobilityType;
    beneficiary_type?: BeneficiaryType;
    welfare_number?: string;
    password?: string;
  }): Promise<Profile> => {
    // If staff/driver signs up, they require administrator approval before active duty
    const isStaffOrDriver = userData.role === 'driver' || userData.role === 'admin';
    const passwordHash = userData.password ? hashPassword(userData.password) : undefined;

    const newProfile: Profile = {
      id: `user-${Date.now()}`,
      full_name: userData.full_name,
      ic_or_oku_number: formatICNumber(userData.ic_or_oku_number),
      phone: formatPhoneNumber(userData.phone),
      email: userData.email,
      role: userData.role,
      mobility_type: userData.mobility_type,
      beneficiary_type: userData.role === 'customer' ? (userData.beneficiary_type || 'resident') : undefined,
      welfare_number: userData.welfare_number ? userData.welfare_number.trim() : undefined,
      password_hash: passwordHash,
      is_approved: isStaffOrDriver ? false : true,
      driver_status: userData.role === 'driver' ? 'standby' : undefined,
    };
    const updated = [...profiles, newProfile];
    setProfiles(updated);
    try {
      localStorage.setItem(STORAGE_KEYS.PROFILES, JSON.stringify(updated));
    } catch (e) {
      console.warn(e);
    }

    // Persist to Supabase if configured
    if (!(await dbUpsertProfile(newProfile))) {
      throw new Error('Account could not be saved.');
    }

    // Establish secure session cookie for Next.js middleware and API routes
    if (userData.password) {
      try {
        const response = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: userData.email, password: userData.password }),
        });
        if (!response.ok) throw new Error('Account was created, but sign-in failed.');
      } catch (err) {
        console.warn('Auto-session signin on signup error:', err);
        throw err;
      }
    }

    saveCurrentUser(newProfile);
    return newProfile;
  }, [profiles, saveCurrentUser]);

  // Update profile details and/or avatar photo
  const updateProfile = useCallback(async (profileId: string, updates: Partial<Profile>) => {
    const normalizedUpdates = {
      ...updates,
      ...(updates.phone !== undefined ? { phone: formatPhoneNumber(updates.phone) } : {}),
      ...(updates.ic_or_oku_number !== undefined ? { ic_or_oku_number: formatICNumber(updates.ic_or_oku_number) } : {}),
    };

    const existing = profiles.find(profile => profile.id === profileId)
      || (currentUser?.id === profileId ? currentUser : null);
    if (!existing) return false;
    if (currentUser?.role !== 'admin') {
      delete normalizedUpdates.role;
      delete normalizedUpdates.is_approved;
      delete normalizedUpdates.driver_status;
      delete normalizedUpdates.assigned_vehicle_plate;
      delete normalizedUpdates.notes;
      delete normalizedUpdates.password_hash;
    }
    const payload = currentUser?.role === 'admin'
      ? { ...existing, ...normalizedUpdates }
      : { id: profileId, ...normalizedUpdates };
    if (!(await dbUpsertProfile(payload))) return false;

    setProfiles(prevProfiles => {
      const updated = prevProfiles.map(p => {
        if (p.id === profileId) {
          const merged = { ...p, ...normalizedUpdates };
          return merged;
        }
        return p;
      });
      try {
        localStorage.setItem(STORAGE_KEYS.PROFILES, JSON.stringify(updated));
      } catch (err) {
        console.warn('Storage error saving profiles', err);
      }
      return updated;
    });

    setCurrentUser(prevUser => {
      if (prevUser && prevUser.id === profileId) {
        const updatedUser = { ...prevUser, ...normalizedUpdates };
        try {
          localStorage.setItem(STORAGE_KEYS.CURRENT_USER, JSON.stringify(updatedUser));
        } catch (err) {
          console.warn('Storage error saving current user', err);
        }
        return updatedUser;
      }
      return prevUser;
    });
    return true;
  }, [profiles, currentUser]);

  // Administrator permanently deletes a user or driver account
  const deleteProfile = useCallback(async (profileId: string): Promise<boolean> => {
    if (currentUser?.id === profileId) {
      console.warn('Cannot delete currently logged-in administrator account.');
      return false;
    }

    setProfiles(prevProfiles => {
      const updated = prevProfiles.filter(p => p.id !== profileId);
      try {
        localStorage.setItem(STORAGE_KEYS.PROFILES, JSON.stringify(updated));
      } catch (err) {
        console.warn('Storage error deleting profile', err);
      }
      return updated;
    });

    try {
      await dbDeleteProfile(profileId);
    } catch (err) {
      console.warn('Supabase deleteProfile error:', err);
    }
    return true;
  }, [currentUser]);

  // Administrator approves staff/driver account
  const approveDriverAccount = useCallback((profileId: string) => {
    updateProfile(profileId, { 
      is_approved: true, 
      driver_status: 'active' 
    });
  }, [updateProfile]);

  // Administrator rejects / revokes staff/driver account
  const rejectDriverAccount = useCallback((profileId: string) => {
    updateProfile(profileId, { 
      is_approved: false, 
      driver_status: 'standby' 
    });
  }, [updateProfile]);

  // Vehicle management
  const updateVehicle = useCallback(async (vehicleId: string, updates: Partial<Vehicle>): Promise<boolean> => {
    let targetUpdated: Vehicle | null = null;
    setVehicles(prev => {
      const updatedList = prev.map(v => {
        if (v.id === vehicleId || v.plate === vehicleId) {
          targetUpdated = { ...v, ...updates, updated_at: new Date().toISOString() };
          return targetUpdated;
        }
        return v;
      });
      try {
        localStorage.setItem(STORAGE_KEYS.VEHICLES, JSON.stringify(updatedList));
      } catch (e) {
        console.warn(e);
      }
      return updatedList;
    });

    if (targetUpdated) {
      await dbUpsertVehicle(targetUpdated);
      return true;
    }
    return false;
  }, []);

  // Workshop Collaborator & Product management
  const updateProduct = useCallback(async (productId: string, updates: Partial<CardProduct>): Promise<boolean> => {
    let targetUpdated: CardProduct | null = null;
    setProducts(prev => {
      const updatedList = prev.map(p => {
        if (p.id === productId) {
          targetUpdated = { ...p, ...updates };
          return targetUpdated;
        }
        return p;
      });
      try {
        localStorage.setItem(STORAGE_KEYS.PRODUCTS, JSON.stringify(updatedList));
      } catch (e) {
        console.warn(e);
      }
      return updatedList;
    });

    if (targetUpdated) {
      await dbUpsertProduct(targetUpdated);
      return true;
    }
    return false;
  }, []);

  const addProduct = useCallback(async (newProductData: Omit<CardProduct, 'id'>): Promise<CardProduct> => {
    const newProduct: CardProduct = {
      id: `prod-${Date.now()}`,
      name: newProductData.name,
      resort_client: newProductData.resort_client,
      piece_rate: Number(newProductData.piece_rate) || 1.50,
    };

    setProducts(prev => {
      const updatedList = [newProduct, ...prev];
      try {
        localStorage.setItem(STORAGE_KEYS.PRODUCTS, JSON.stringify(updatedList));
      } catch (e) {
        console.warn(e);
      }
      return updatedList;
    });

    await dbUpsertProduct(newProduct);
    return newProduct;
  }, []);

  const deleteProduct = useCallback(async (productId: string): Promise<boolean> => {
    setProducts(prev => {
      const updatedList = prev.filter(p => p.id !== productId);
      try {
        localStorage.setItem(STORAGE_KEYS.PRODUCTS, JSON.stringify(updatedList));
      } catch (e) {
        console.warn(e);
      }
      return updatedList;
    });

    await dbDeleteProduct(productId);
    return true;
  }, []);

  // Driver leave requests
  const requestDriverLeave = useCallback(async (data: { date: string; reason?: string }): Promise<DriverLeave> => {
    const newLeave: DriverLeave = {
      id: `leave-${Date.now()}`,
      driver_id: currentUser?.id || 'user-driver-wongkokfu',
      driver_name: currentUser?.full_name || 'Wong Kok Fu',
      date: data.date,
      reason: data.reason || 'Personal / Medical Leave',
      status: 'pending',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    setDriverLeaves(prev => {
      const updated = [newLeave, ...prev.filter(l => l.date !== data.date || l.status === 'rejected')];
      try {
        localStorage.setItem(STORAGE_KEYS.DRIVER_LEAVES, JSON.stringify(updated));
      } catch (e) {
        console.warn(e);
      }
      return updated;
    });

    await dbInsertDriverLeave(newLeave);
    return newLeave;
  }, [currentUser]);

  const approveDriverLeave = useCallback(async (leaveId: string) => {
    const approver = currentUser?.full_name || 'Administrator';
    setDriverLeaves(prev => {
      const updated = prev.map(l => l.id === leaveId ? { ...l, status: 'approved' as LeaveStatus, approved_by: approver, updated_at: new Date().toISOString() } : l);
      try {
        localStorage.setItem(STORAGE_KEYS.DRIVER_LEAVES, JSON.stringify(updated));
      } catch (e) {
        console.warn(e);
      }
      return updated;
    });
    await dbUpdateDriverLeaveStatus(leaveId, 'approved', approver);
  }, [currentUser]);

  const rejectDriverLeave = useCallback(async (leaveId: string) => {
    const rejecter = currentUser?.full_name || 'Administrator';
    setDriverLeaves(prev => {
      const updated = prev.map(l => l.id === leaveId ? { ...l, status: 'rejected' as LeaveStatus, approved_by: rejecter, updated_at: new Date().toISOString() } : l);
      try {
        localStorage.setItem(STORAGE_KEYS.DRIVER_LEAVES, JSON.stringify(updated));
      } catch (e) {
        console.warn(e);
      }
      return updated;
    });
    await dbUpdateDriverLeaveStatus(leaveId, 'rejected', rejecter);
  }, [currentUser]);

  const isDateBlockedByLeave = useCallback((dateStr: string): boolean => {
    if (!dateStr) return false;
    const cleanQuery = dateStr.trim();
    return driverLeaves.some(l => {
      if (l.status !== 'approved') return false;
      const cleanLeave = (l.date || '').trim();
      if (cleanQuery.includes(cleanLeave) || cleanLeave.includes(cleanQuery)) return true;

      const queryDayMonth = cleanQuery.match(/(\d{1,2})\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)/i);
      const leaveDayMonth = cleanLeave.match(/(\d{4})-(\d{2})-(\d{2})/);
      if (queryDayMonth && leaveDayMonth) {
        const monthMap: Record<string, string> = {
          jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06',
          jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12'
        };
        const qDay = queryDayMonth[1].padStart(2, '0');
        const qMonth = monthMap[queryDayMonth[2].toLowerCase().slice(0, 3)];
        if (qDay === leaveDayMonth[3] && qMonth === leaveDayMonth[2]) {
          return true;
        }
      }

      try {
        const leaveD = new Date(cleanLeave);
        const queryD = new Date(cleanQuery);
        if (!isNaN(leaveD.getTime()) && !isNaN(queryD.getTime())) {
          return leaveD.toISOString().split('T')[0] === queryD.toISOString().split('T')[0];
        }
      } catch {}
      return false;
    });
  }, [driverLeaves]);

  // Check if date is blocked by vehicle maintenance window
  const isDateBlockedByMaintenance = useCallback((dateStr: string): boolean => {
    if (!dateStr) return false;
    const cleanQuery = dateStr.trim();
    
    // Normalize target date to YYYY-MM-DD
    let targetYmd = '';
    const ymdMatch = cleanQuery.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (ymdMatch) {
      targetYmd = `${ymdMatch[1]}-${ymdMatch[2]}-${ymdMatch[3]}`;
    } else {
      const dayMonthMatch = cleanQuery.match(/(\d{1,2})\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*,?\s*(\d{4})?/i);
      if (dayMonthMatch) {
        const day = dayMonthMatch[1].padStart(2, '0');
        const monthNames: Record<string, string> = {
          jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06',
          jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12'
        };
        const month = monthNames[dayMonthMatch[2].toLowerCase().slice(0, 3)] || '11';
        const year = dayMonthMatch[3] || '2026';
        targetYmd = `${year}-${month}-${day}`;
      } else {
        const parsed = new Date(cleanQuery.replace(/,/g, ' '));
        if (!isNaN(parsed.getTime())) {
          targetYmd = `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, '0')}-${String(parsed.getDate()).padStart(2, '0')}`;
        }
      }
    }

    if (!targetYmd) return false;

    return vehicles.some(v => {
      if (v.status !== 'maintenance') return false;
      const start = v.maintenance_start_date;
      const end = v.maintenance_end_date || start;
      if (!start) return true; // If vehicle is under maintenance without specific dates, all bookings suspended
      return targetYmd >= start && targetYmd <= (end || start);
    });
  }, [vehicles]);

  // Get active vehicle maintenance notice if any vehicle is under maintenance
  const getMaintenanceNotice = useCallback(() => {
    const v = vehicles.find(veh => veh.status === 'maintenance');
    if (!v) return null;
    return {
      vehicle: v,
      startDate: v.maintenance_start_date,
      endDate: v.maintenance_end_date || v.maintenance_start_date,
    };
  }, [vehicles]);

  const logout = useCallback(async () => {
    if (isSigningOut) return;
    setIsSigningOut(true);
    try {
      const response = await fetch('/api/auth/logout', {
        method: 'POST',
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) throw new Error('Logout failed: HTTP ' + response.status);

      saveCurrentUser(null);
      // Bypass any login redirect cached while the session was active.
      window.location.replace('/login');
    } catch (error) {
      console.warn('API logout error:', error);
      setIsSigningOut(false);
      window.alert('Could not sign out. Please try again.');
    }
  }, [isSigningOut, saveCurrentUser]);

  // Create Transit Booking
  const createBooking = useCallback(async (data: BookingInput, returnData?: BookingInput, passenger?: AdminBookingPassenger): Promise<TransitBooking> => {
    const relationship = passenger && 'name' in passenger ? passenger.relationship : undefined;
    if (passenger && !relationship && currentUser?.role !== 'admin' && currentUser?.role !== 'officer') {
      throw new Error('Select a relationship to book for another passenger.');
    }
    const customer = passenger && 'customerId' in passenger
      ? profiles.find(profile => profile.role === 'customer' && profile.id === passenger.customerId)
      : null;
    const manualName = passenger && 'name' in passenger ? passenger.name.trim() : '';
    if (passenger && !customer && !manualName) throw new Error('Select a customer or enter a passenger name.');
    for (const leg of returnData ? [data, returnData] : [data]) {
      if (leg.date && (isDateBlockedByMaintenance(leg.date) || isDateBlockedByLeave(leg.date))) {
        throw new Error('Transit bookings are unavailable on this date.');
      }
    }
    // Find active AND approved driver if one exists in the roster
    const activeDriver = profiles.find(p => p.role === 'driver' && p.is_approved !== false && p.driver_status !== 'on_leave');

    const buildBooking = (data: BookingInput): TransitBooking => ({
      id: `bk-${crypto.randomUUID()}`,
      passenger_id: passenger ? customer?.id || 'guest' : currentUser?.id || 'guest',
      booked_by: currentUser?.id,
      passenger_relationship: relationship,
      passenger_name: passenger ? customer?.full_name || manualName : data.passenger_name || currentUser?.full_name || 'Passenger',
      oku_id: formatICNumber(passenger ? customer?.ic_or_oku_number || (relationship ? currentUser?.ic_or_oku_number : '') || '' : data.oku_id || currentUser?.ic_or_oku_number || ''),
      phone: formatPhoneNumber(passenger ? customer?.phone || (relationship ? currentUser?.phone : '') || '' : data.phone || currentUser?.phone || ''),
      pickup_address: data.pickup_address,
      hospital_name: data.hospital_name,
      clinic_department: data.clinic_department || 'General Outpatient / Clinic',
      appointment_time: data.appointment_time,
      mobility_type: data.mobility_type || currentUser?.mobility_type || 'Manual Wheelchair',
      assigned_space: data.assigned_space,
      assigned_driver: activeDriver?.full_name || 'Assigned Driver',
      journey_type: data.journey_type || 'outbound',
      linked_booking_id: data.linked_booking_id,
      assigned_vehicle: activeDriver?.assigned_vehicle_plate ? {
        plate: activeDriver.assigned_vehicle_plate,
        brand: vehicles?.[0]?.brand || 'Toyota',
        model: vehicles?.[0]?.model || 'HiAce Commuter',
        color: vehicles?.[0]?.color || 'Pearl White',
        configuration: vehicles?.[0]?.seats || 'Row 1: Driver + 1 Pax | Row 2: 4 Pax | Row 3: 2 Wheelchairs',
      } : (vehicles?.[0] ? {
        plate: vehicles[0].plate,
        brand: vehicles[0].brand,
        model: vehicles[0].model,
        color: vehicles[0].color,
        configuration: vehicles[0].seats,
      } : DEFAULT_VEHICLE),
      status: 'pending',
      date: data.date || getTodayDateString(),
      destination_coordinates: data.destination_coordinates,
      destination_verified: data.destination_verified ?? Boolean(data.destination_coordinates),
      timestamps: {
        requested: new Date().toISOString(),
        ...(data.linked_booking_id ? { linked_booking_id: data.linked_booking_id } : {}),
      },
      created_at: new Date().toISOString(),
    });

    const outbound = buildBooking(data);
    const newBookings = returnData
      ? [outbound, buildBooking({ ...returnData, journey_type: 'return', linked_booking_id: outbound.id })]
      : [outbound];
    if (isSupabaseConfigured() && !(await dbInsertBookings(newBookings))) {
      throw new Error('Could not save transit bookings.');
    }

    setBookings(previous => {
      const next = [...newBookings, ...previous.filter(booking => !newBookings.some(saved => saved.id === booking.id))];
      try { localStorage.setItem(STORAGE_KEYS.BOOKINGS, JSON.stringify(next)); } catch {}
      return next;
    });
    return outbound;
  }, [currentUser, profiles, vehicles, isDateBlockedByMaintenance, isDateBlockedByLeave]);

  // Update Booking Status
  const updateBookingStatus = useCallback(async (bookingId: string, newStatus: TransitStatus) => {
    const nowIso = new Date().toISOString();
    const booking = bookings.find(b => b.id === bookingId);
    if (!booking) return false;
    const updatedTimestamps = { ...booking.timestamps, [newStatus]: nowIso };
    try {
      if (!(await dbUpdateBooking(bookingId, {
        status: newStatus,
        timestamps: updatedTimestamps,
        rating_feedback: [booking.journey_type === 'return' ? '[journey:return]' : '', booking.feedback]
          .filter(Boolean).join(' '),
      }))) return false;
    } catch (error) {
      console.warn('Could not save booking status:', error);
      return false;
    }
    confirmedStatusVersion.current++;
    setBookings(previous => previous.map(item => item.id === bookingId
      ? { ...item, status: newStatus, timestamps: { ...item.timestamps, [newStatus]: nowIso } }
      : item));
    return true;
  }, [bookings]);

  const approveBooking = useCallback((bookingId: string) => {
    const nowIso = new Date().toISOString();
    const activeDriver = profiles.find(p => p.role === 'driver' && p.is_approved !== false && p.driver_status !== 'on_leave');
    const updated = bookings.map(b => {
      if (b.id === bookingId) {
        return {
          ...b,
          status: 'approved' as TransitStatus,
          assigned_driver: b.assigned_driver || activeDriver?.full_name || 'Assigned Driver',
          assigned_vehicle: b.assigned_vehicle || (vehicles?.[0] ? {
            plate: vehicles[0].plate,
            brand: vehicles[0].brand,
            model: vehicles[0].model,
            color: vehicles[0].color,
            configuration: vehicles[0].seats,
          } : DEFAULT_VEHICLE),
          timestamps: {
            ...b.timestamps,
            approved: nowIso,
          },
        };
      }
      return b;
    });
    saveBookings(updated);
    dbUpdateBooking(bookingId, { 
      status: 'approved', 
      assigned_driver: activeDriver?.full_name || 'Assigned Driver' 
    }).catch(err => console.warn(err));
  }, [bookings, profiles, saveBookings]);

  const declineBooking = useCallback((bookingId: string) => {
    const nowIso = new Date().toISOString();
    const updated = bookings.map(b => {
      if (b.id === bookingId) {
        return {
          ...b,
          status: 'declined' as TransitStatus,
          timestamps: {
            ...b.timestamps,
            declined: nowIso,
          },
        };
      }
      return b;
    });
    saveBookings(updated);
    dbUpdateBooking(bookingId, { status: 'declined' }).catch(err => console.warn(err));
  }, [bookings, saveBookings]);

  const rateBooking = useCallback((bookingId: string, rating: number, feedback?: string) => {
    const nowIso = new Date().toISOString();
    const updated = bookings.map(b => {
      if (b.id === bookingId) {
        return {
          ...b,
          rating,
          feedback,
          rated_at: nowIso,
        };
      }
      return b;
    });
    saveBookings(updated);
    dbUpdateBooking(bookingId, { rating, rating_feedback: feedback, timestamps: updated.find(b => b.id === bookingId)?.timestamps }).catch(err => console.warn(err));
  }, [bookings, saveBookings]);

  const recordDonation = useCallback((bookingId: string, amount: number, method: 'cash' | 'qr') => {
    const nowIso = new Date().toISOString();
    const updated = bookings.map(b => {
      if (b.id === bookingId) {
        return {
          ...b,
          donation: {
            amount,
            method,
            status: method === 'qr' ? ('paid' as const) : ('pledged' as const),
            timestamp: nowIso,
          },
        };
      }
      return b;
    });
    saveBookings(updated);
    dbUpdateBooking(bookingId, {
      donation_amount: amount,
      donation_method: method,
      donation_status: method === 'qr' ? 'verified' : 'pending_verification',
      donation_recorded_at: nowIso,
    }).catch(err => console.warn(err));
  }, [bookings, saveBookings]);

  // Supervisor verifies cash donation handed over by driver
  const verifyDonation = useCallback((bookingId: string) => {
    const updated = bookings.map(b => {
      if (b.id === bookingId && b.donation) {
        return {
          ...b,
          donation: {
            ...b.donation,
            status: 'paid' as const,
          },
        };
      }
      return b;
    });
    saveBookings(updated);
    dbUpdateBooking(bookingId, { donation_status: 'verified' }).catch(err => console.warn(err));
  }, [bookings, saveBookings]);

  // Export Donation CSV with Monthly Summary Totals
  const exportDonationsCSV = useCallback(() => {
    const donatedBookings = bookings.filter(b => Boolean(b.donation));

    const now = new Date();
    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth();

    const isThisMonth = (dateStr?: string) => {
      if (!dateStr) return true;
      const d = new Date(dateStr);
      if (isNaN(d.getTime())) return true;
      return d.getFullYear() === currentYear && d.getMonth() === currentMonth;
    };

    const monthDonations = donatedBookings.filter(b => isThisMonth(b.donation?.timestamp));
    const totalMonth = monthDonations.reduce((sum, b) => sum + (b.donation?.amount || 0), 0);
    const qrMonth = monthDonations.filter(b => b.donation?.method === 'qr');
    const totalQrMonth = qrMonth.reduce((sum, b) => sum + (b.donation?.amount || 0), 0);
    const cashMonth = monthDonations.filter(b => b.donation?.method === 'cash');
    const totalCashMonth = cashMonth.reduce((sum, b) => sum + (b.donation?.amount || 0), 0);

    const rows: (string | number)[][] = [
      ['BEAUTIFUL GATE FOUNDATION FOR THE DISABLED'],
      ['TRANSIT DONATION & ACCESSIBLE TRANSPORT SUBSIDY AUDIT REPORT'],
      ['Generated At', new Date().toLocaleString()],
      ['Audit Scope', 'Month-to-Date Audit'],
      [''],
      ['--- MONTHLY AUDIT SUMMARY TOTALS ---'],
      ['Metric Description', 'Amount (MYR)', 'Contributions Count'],
      ['Total Transit Donations (MTD)', `RM ${totalMonth.toFixed(2)}`, `${monthDonations.length} contributions`],
      ['Total from DuitNow QR (MTD)', `RM ${totalQrMonth.toFixed(2)}`, `${qrMonth.length} contributions`],
      ['Total from Cash to Driver (MTD)', `RM ${totalCashMonth.toFixed(2)}`, `${cashMonth.length} contributions`],
      [''],
      ['--- DETAILED TRANSACTION AUDIT LEDGER ---'],
      [
        'Reference ID',
        'Date',
        'Time Slot',
        'Passenger Name',
        'OKU Number',
        'Contact Phone',
        'Destination Hospital',
        'Assigned Driver',
        'Vehicle Plate',
        'Payment Method',
        'Amount (MYR)',
        'Status',
        'Transaction Timestamp'
      ],
    ];

    donatedBookings.forEach(b => {
      const d = b.donation!;
      rows.push([
        `BG-TR-${b.id.toUpperCase()}`,
        b.date || '',
        b.appointment_time || '',
        b.passenger_name || '',
        formatICNumber(b.oku_id) || '',
        formatPhoneNumber(b.phone) || '',
        b.hospital_name || '',
        b.assigned_driver || 'Unassigned',
        b.assigned_vehicle?.plate || vehicles?.[0]?.plate || 'NDC 9751',
        d.method === 'cash' ? 'Cash to Driver' : 'DuitNow QR',
        `RM ${d.amount.toFixed(2)}`,
        d.status === 'paid' ? 'Paid / Reconciled' : 'Pledged to Driver',
        d.timestamp || ''
      ]);
    });

    // Summary totals at bottom of spreadsheet
    rows.push(['']);
    rows.push(['--- MONTHLY LEDGER TOTALS ---']);
    rows.push([
      'TOTAL IN A MONTH',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      `RM ${totalMonth.toFixed(2)}`,
      `${monthDonations.length} records`,
      ''
    ]);
    rows.push([
      'TOTAL FROM QR IN A MONTH',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      `RM ${totalQrMonth.toFixed(2)}`,
      `${qrMonth.length} records`,
      ''
    ]);
    rows.push([
      'TOTAL FROM CASH TO DRIVER IN A MONTH',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      `RM ${totalCashMonth.toFixed(2)}`,
      `${cashMonth.length} records`,
      ''
    ]);

    const today = getTodayDateString();
    downloadCSV(`BeautifulGate_Transit_Donations_${today}.csv`, rows);
  }, [bookings, vehicles]);

  // Add work log
  const addWorkLog = useCallback((units: number, cardId: string, workerId?: string): CardWorkLog => {
    const targetWorkerId = workerId || currentUser?.id || 'unknown';
    const worker = profiles.find(p => p.id === targetWorkerId) || currentUser;
    const product = products.find(p => p.id === cardId) || {
      id: cardId,
      name: 'Standard Greeting Card',
      resort_client: 'Beautiful Gate Seremban Artisan',
      piece_rate: 1.50,
    };
    const earned = Number((units * product.piece_rate).toFixed(2));
    
    const newLog: CardWorkLog = {
      id: `log-${Date.now()}`,
      worker_id: targetWorkerId,
      worker_name: worker?.full_name || 'Worker',
      card_id: product.id,
      card_name: product.name,
      units_completed: units,
      piece_rate_snapshot: product.piece_rate,
      total_earned: earned,
      logged_date: getTodayDateString(),
    };

    const updated = [newLog, ...workLogs];
    saveWorkLogs(updated);

    // Persist to Supabase if live
    dbInsertWorkLog(newLog).catch(err => console.warn(err));

    return newLog;
  }, [currentUser, profiles, products, workLogs, saveWorkLogs]);

  // Override work log (Admin action)
  const overrideWorkLog = useCallback((logId: string, units: number) => {
    const updated = workLogs.map(l => {
      if (l.id === logId) {
        const total = Number((units * l.piece_rate_snapshot).toFixed(2));
        return {
          ...l,
          units_completed: units,
          total_earned: total,
        };
      }
      return l;
    });
    saveWorkLogs(updated);
  }, [workLogs, saveWorkLogs]);

  // Artisan stats calculation helper
  const getArtisanStats = useCallback((workerId: string): ArtisanSummary => {
    const worker = profiles.find(p => p.id === workerId) || currentUser || {
      id: workerId,
      full_name: 'Worker',
      ic_or_oku_number: '',
      phone: '',
      email: '',
      role: 'customer' as UserRole,
      mobility_type: 'None' as MobilityType,
    };
    const logs = workLogs.filter(l => l.worker_id === workerId);
    const todayStr = getTodayDateString();

    const now = new Date();
    // Start of week (Monday 00:00:00) to End of week (Sunday 23:59:59)
    const dayOfWeek = now.getDay() === 0 ? 6 : now.getDay() - 1;
    const startOfWeek = new Date(now);
    startOfWeek.setDate(now.getDate() - dayOfWeek);
    startOfWeek.setHours(0, 0, 0, 0);

    const endOfWeek = new Date(startOfWeek);
    endOfWeek.setDate(startOfWeek.getDate() + 6);
    endOfWeek.setHours(23, 59, 59, 999);

    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth();

    let todayEarned = 0;
    let todayUnits = 0;
    let weekEarned = 0;
    let weekUnits = 0;
    let monthEarned = 0;
    let monthUnits = 0;
    let yearEarned = 0;
    let yearUnits = 0;

    logs.forEach(log => {
      const logDate = new Date(log.logged_date);
      const isToday = log.logged_date === todayStr;
      const isThisWeek = logDate >= startOfWeek && logDate <= endOfWeek;
      const isThisMonth = logDate.getFullYear() === currentYear && logDate.getMonth() === currentMonth;
      const isThisYear = logDate.getFullYear() === currentYear;

      if (isToday) {
        todayEarned += log.total_earned;
        todayUnits += log.units_completed;
      }
      if (isThisWeek) {
        weekEarned += log.total_earned;
        weekUnits += log.units_completed;
      }
      if (isThisMonth) {
        monthEarned += log.total_earned;
        monthUnits += log.units_completed;
      }
      if (isThisYear) {
        yearEarned += log.total_earned;
        yearUnits += log.units_completed;
      }
    });

    return {
      profile: worker,
      todayEarned: Number(todayEarned.toFixed(2)),
      todayUnits,
      weekEarned: Number(weekEarned.toFixed(2)),
      weekUnits,
      monthEarned: Number(monthEarned.toFixed(2)),
      monthUnits,
      yearEarned: Number(yearEarned.toFixed(2)),
      yearUnits,
      logs,
    };
  }, [profiles, currentUser, workLogs]);

  // True driver rating derived from verified passenger feedback (defaults to 5.0 when no ratings yet)
  const getDriverRating = useCallback((driverNameOrId?: string): { average: number; count: number; display: string; stars: number } => {
    const driverProfile = profiles.find(p => p.role === 'driver');
    const targetDriverName = driverNameOrId || driverProfile?.full_name || 'Wong Kok Fu';

    const ratedBookings = bookings.filter(b => {
      const isAssigned = !driverNameOrId || b.assigned_driver === targetDriverName || (driverProfile && b.assigned_driver === driverProfile.full_name);
      return isAssigned && typeof b.rating === 'number' && b.rating > 0;
    });

    if (ratedBookings.length === 0) {
      return {
        average: 5.0,
        count: 0,
        display: '5.0',
        stars: 5,
      };
    }

    const sum = ratedBookings.reduce((acc, b) => acc + (b.rating || 0), 0);
    const avg = Number((sum / ratedBookings.length).toFixed(1));
    return {
      average: avg,
      count: ratedBookings.length,
      display: avg.toFixed(1),
      stars: Math.round(avg),
    };
  }, [bookings, profiles]);

  // Export Payroll CSV for direct bank disbursement
  const exportPayrollCSV = useCallback(() => {
    const customers = profiles.filter(p => p.role === 'customer');
    const now = new Date();
    const monthName = now.toLocaleString('en-MY', { month: 'long', year: 'numeric' });

    let totalArtisanCards = 0;
    let totalArtisanDisbursable = 0;

    const artisanData = customers.map((c, index) => {
      const stats = getArtisanStats(c.id);
      totalArtisanCards += stats.monthUnits;
      totalArtisanDisbursable += stats.monthEarned;

      return [
        index + 1,
        c.full_name || '',
        formatICNumber(c.ic_or_oku_number) || '',
        c.welfare_number || '-',
        formatPhoneNumber(c.phone) || '',
        c.mobility_type || 'wheelchair',
        c.beneficiary_type || 'daycare',
        stats.monthUnits,
        `RM ${stats.monthEarned.toFixed(2)}`
      ];
    });

    const rows: (string | number)[][] = [
      ['BEAUTIFUL GATE FOUNDATION FOR THE DISABLED'],
      ['OKU ARTISAN WORKSHOP PAYROLL & DISBURSEMENT LEDGER'],
      ['Payroll Period', monthName],
      ['Generated At', new Date().toLocaleString()],
      ['Beneficiary Artisans Count', `${customers.length} Registered Artisans`],
      ['Total Units Completed (MTD)', `${totalArtisanCards} cards`],
      ['Total Disbursable Wages (MTD)', `RM ${totalArtisanDisbursable.toFixed(2)}`],
      [''],
      ['--- ARTISAN DISBURSEMENT SCHEDULE ---'],
      [
        'No.',
        'Artisan Full Name',
        'Malaysian IC / OKU Card',
        'Welfare Number (JKM)',
        'Contact Phone',
        'Mobility Profile',
        'Beneficiary Category',
        'Cards Completed (MTD)',
        'Disbursable Payout (MYR)'
      ],
      ...artisanData,
      [''],
      [
        'TOTAL',
        '',
        '',
        '',
        '',
        '',
        '',
        totalArtisanCards,
        `RM ${totalArtisanDisbursable.toFixed(2)}`
      ]
    ];

    const today = getTodayDateString();
    downloadCSV(`BeautifulGate_Artisan_Payroll_${today}.csv`, rows);
  }, [profiles, getArtisanStats]);

  const value = useMemo(() => ({
    currentUser,
    profiles,
    products,
    bookings,
    workLogs,
    isLoaded,
    isSupabaseLive,
    switchRole,
    login,
    signup,
    logout,
    isSigningOut,
    createBooking,
    updateBookingStatus,
    approveBooking,
    declineBooking,
    rateBooking,
    recordDonation,
    verifyDonation,
    exportDonationsCSV,
    addWorkLog,
    overrideWorkLog,
    getArtisanStats,
    getDriverRating,
    exportPayrollCSV,
    updateProfile,
    deleteProfile,
    approveDriverAccount,
    rejectDriverAccount,
    vehicles,
    updateVehicle,
    updateProduct,
    addProduct,
    deleteProduct,
    driverLeaves,
    requestDriverLeave,
    approveDriverLeave,
    rejectDriverLeave,
    isDateBlockedByLeave,
    isDateBlockedByMaintenance,
    getMaintenanceNotice,
  }), [
    currentUser,
    profiles,
    products,
    bookings,
    workLogs,
    isLoaded,
    isSupabaseLive,
    switchRole,
    login,
    signup,
    logout,
    isSigningOut,
    createBooking,
    updateBookingStatus,
    approveBooking,
    declineBooking,
    rateBooking,
    recordDonation,
    verifyDonation,
    exportDonationsCSV,
    addWorkLog,
    overrideWorkLog,
    getArtisanStats,
    getDriverRating,
    exportPayrollCSV,
    updateProfile,
    deleteProfile,
    approveDriverAccount,
    rejectDriverAccount,
    vehicles,
    updateVehicle,
    updateProduct,
    addProduct,
    deleteProduct,
    driverLeaves,
    requestDriverLeave,
    approveDriverLeave,
    rejectDriverLeave,
    isDateBlockedByLeave,
    isDateBlockedByMaintenance,
    getMaintenanceNotice,
  ]);

  return (
    <AppContext.Provider value={value}>
      {children}
    </AppContext.Provider>
  );
};

export const useApp = () => {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('useApp must be used within an AppProvider');
  }
  return context;
};
