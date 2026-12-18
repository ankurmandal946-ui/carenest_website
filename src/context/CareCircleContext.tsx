import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
  testFirestoreConnection,
} from '../lib/firebase';
import { createDemoSeedData, DEMO_USERS } from '../lib/demoSeed';
import { getTimestampMs, getTodayDateKey } from '../lib/scheduleUtils';
import type {
  ActivityLog,
  AppLanguage,
  AppPage,
  Appointment,
  CareCircleProfile,
  CareTask,
  CircleMember,
  DemoInvitationRecord,
  FontScale,
  Medication,
  MedicationLog,
  NotificationItem,
  ThemeMode,
  UserAccount,
  UserCircleIndex,
  UserPrivateInfo,
  UserRole,
} from '../types/carecircle';

interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info';
  text: string;
}

interface Permissions {
  role: UserRole;
  isOwner: boolean;
  canEditMedications: boolean;
  canManageAppointments: boolean;
  canLogDoses: boolean;
  canManageMembers: boolean;
}

interface CareCircleContextValue {
  mode: 'none' | 'demo' | 'firebase';
  authReady: boolean;
  firebaseUser: FirebaseUser | null;
  currentPage: AppPage;
  setCurrentPage: (page: AppPage) => void;
  userAccount: UserAccount | null;
  userPrivate: UserPrivateInfo | null;
  userCircles: UserCircleIndex[];
  activeCircle: CareCircleProfile | null;
  members: CircleMember[];
  medications: Medication[];
  medicationLogs: MedicationLog[];
  appointments: Appointment[];
  careTasks: CareTask[];
  notifications: NotificationItem[];
  activityLogs: ActivityLog[];
  permissions: Permissions;
  firestoreSynced: boolean;
  emailProviderStatus: { configured: boolean; provider: 'resend' | 'simulated_demo'; fromEmail: string };
  toasts: ToastMessage[];
  dismissToast: (id: string) => void;
  notifyToast: (type: ToastMessage['type'], text: string) => void;

  // Accessibility & UI Preferences
  language: AppLanguage;
  theme: ThemeMode;
  highContrast: boolean;
  fontScale: FontScale;
  voiceEnabled: boolean;
  updatePreferences: (patch: Partial<{
    language: AppLanguage;
    theme: ThemeMode;
    highContrast: boolean;
    fontScale: FontScale;
    voiceEnabled: boolean;
    displayName: string;
  }>) => Promise<void>;
  updateNotificationPrefs: (patch: Partial<{
    email: string;
    phone: string;
    notifyUpcomingDose: boolean;
    notifyMissedDose: boolean;
    notifyAppointment: boolean;
    notifyCaregiverUpdates: boolean;
    emailAlertsEnabled: boolean;
  }>) => Promise<void>;

  // Auth & Sandbox
  signInWithGoogle: () => Promise<void>;
  enterDemoSandbox: (role?: UserRole) => void;
  switchDemoRole: (role: UserRole) => void;
  logout: () => Promise<void>;
  switchActiveCircle: (circleId: string) => Promise<void>;

  // Onboarding & CareCircle Profile
  createCareCircle: (input: {
    elderlyName: string;
    elderlyAge: number;
    bloodGroup: string;
    allergies: string;
    careNotes: string;
    emergencyContactName: string;
    emergencyContactPhone: string;
    emergencyContactRelation: string;
    language: AppLanguage;
    highContrast: boolean;
    fontScale: FontScale;
  }) => Promise<void>;
  updateCareCircleProfile: (patch: Partial<CareCircleProfile>) => Promise<void>;

  // Invitations & Members
  createInvitation: (input: {
    role: 'family' | 'caregiver';
    relation: string;
    canEditMedications: boolean;
    canManageAppointments: boolean;
    canLogDoses: boolean;
    expiresHours: number;
  }) => Promise<{ code: string; expiresAt: string }>;
  redeemInvitation: (code: string, displayName?: string) => Promise<void>;
  updateMemberPermissions: (
    memberUid: string,
    patch: Partial<Pick<CircleMember, 'canEditMedications' | 'canManageAppointments' | 'canLogDoses' | 'relation'>>
  ) => Promise<void>;
  removeMember: (memberUid: string) => Promise<void>;

  // Medications & Logs
  saveMedication: (input: Omit<Medication, 'id' | 'createdBy' | 'createdAt' | 'updatedAt'>, existingId?: string) => Promise<void>;
  archiveMedication: (medId: string, archived: boolean) => Promise<void>;
  deleteMedication: (medId: string) => Promise<void>;
  recordDose: (input: {
    medication: Medication;
    dateKey: string;
    scheduledTime: string;
    status: 'taken' | 'missed' | 'skipped';
    notes?: string;
  }) => Promise<void>;
  revertDoseLog: (medicationId: string, dateKey: string, scheduledTime: string) => Promise<void>;
  loadSampleSchedule: () => Promise<void>;

  // Appointments
  saveAppointment: (input: Omit<Appointment, 'id' | 'createdBy' | 'createdAt' | 'updatedAt' | 'reminderSent'>, existingId?: string) => Promise<void>;
  updateAppointmentStatus: (apptId: string, status: Appointment['status']) => Promise<void>;
  deleteAppointment: (apptId: string) => Promise<void>;

  // Care Tasks & Family Collaboration
  addCareTask: (input: { title: string; notes: string; category: CareTask['category']; dueDate: string }) => Promise<void>;
  toggleCareTask: (taskId: string) => Promise<void>;
  deleteCareTask: (taskId: string) => Promise<void>;

  // Notifications & Reminders
  sendTestNotification: (email: string) => Promise<void>;
  runReminderCheck: (options?: { silent?: boolean }) => Promise<{ missedCount: number; upcomingCount: number; apptCount: number }>;
  markNotificationRead: (notifId: string) => Promise<void>;
}

const CareCircleContext = createContext<CareCircleContextValue | null>(null);

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

async function clientSha256(text: string): Promise<string> {
  const data = new TextEncoder().encode(text.trim().toUpperCase().replace(/\s+/g, ''));
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function generateClientInviteCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  let part1 = '';
  let part2 = '';
  for (let i = 0; i < 4; i++) {
    part1 += alphabet[bytes[i] % alphabet.length];
    part2 += alphabet[bytes[i + 4] % alphabet.length];
  }
  return `CC-${part1}-${part2}`;
}

async function safeParseJson<T>(res: Response): Promise<T | null> {
  const ct = res.headers.get('content-type') || '';
  if (!ct.includes('application/json')) return null;
  try {
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export const CareCircleProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [mode, setMode] = useState<'none' | 'demo' | 'firebase'>('none');
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [currentPage, setCurrentPage] = useState<AppPage>('landing');
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const [emailProviderStatus, setEmailProviderStatus] = useState<{
    configured: boolean;
    provider: 'resend' | 'simulated_demo';
    fromEmail: string;
  }>({ configured: false, provider: 'simulated_demo', fromEmail: 'Demo Notification Simulator' });

  // Accessibility & UI state (persisted locally + synced to Firestore when logged in)
  const [language, setLanguage] = useState<AppLanguage>('en');
  const [theme, setTheme] = useState<ThemeMode>('light');
  const [highContrast, setHighContrast] = useState(false);
  const [fontScale, setFontScale] = useState<FontScale>('normal');
  const [voiceEnabled, setVoiceEnabled] = useState(true);

  // Active account & CareCircle state
  const [userAccount, setUserAccount] = useState<UserAccount | null>(null);
  const [userPrivate, setUserPrivate] = useState<UserPrivateInfo | null>(null);
  const [userCircles, setUserCircles] = useState<UserCircleIndex[]>([]);
  const [activeCircle, setActiveCircle] = useState<CareCircleProfile | null>(null);
  const [members, setMembers] = useState<CircleMember[]>([]);
  const [medications, setMedications] = useState<Medication[]>([]);
  const [medicationLogs, setMedicationLogs] = useState<MedicationLog[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [careTasks, setCareTasks] = useState<CareTask[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [activityLogs, setActivityLogs] = useState<ActivityLog[]>([]);
  const [firestoreSynced, setFirestoreSynced] = useState(false);

  // Demo Sandbox persistent in-session store
  const [demoRole, setDemoRole] = useState<UserRole>('elderly');
  const [demoInvitations, setDemoInvitations] = useState<DemoInvitationRecord[]>([]);

  const notifyToast = useCallback((type: ToastMessage['type'], text: string) => {
    const id = makeId('toast');
    setToasts((prev) => [...prev, { id, type, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // Apply DOM classes for theme, high contrast, and font scale
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') root.classList.add('dark');
    else root.classList.remove('dark');

    if (highContrast) root.classList.add('high-contrast');
    else root.classList.remove('high-contrast');

    root.classList.remove('font-large', 'font-xlarge');
    if (fontScale === 'large') root.classList.add('font-large');
    if (fontScale === 'xlarge') root.classList.add('font-xlarge');
  }, [theme, highContrast, fontScale]);

  // Fetch server email status + test Firestore connection on boot
  useEffect(() => {
    void testFirestoreConnection();
    fetch('/api/email/status')
      .then(async (r) => (r.ok ? safeParseJson<typeof emailProviderStatus>(r) : null))
      .then((data) => {
        if (data) setEmailProviderStatus(data);
      })
      .catch(() => {});
  }, []);

  // Listen to Firebase Auth state
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      setFirebaseUser(fbUser);
      if (fbUser) {
        setMode('firebase');
        try {
          const userRef = doc(db, 'users', fbUser.uid);
          const snap = await getDoc(userRef);
          if (!snap.exists()) {
            const newAccount: UserAccount = {
              uid: fbUser.uid,
              displayName: (fbUser.displayName || fbUser.email?.split('@')[0] || 'CareCircle Member').slice(0, 100),
              preferredRole: 'elderly',
              activeCircleId: '',
              language: 'en',
              theme: 'light',
              highContrast: false,
              fontScale: 'normal',
              voiceEnabled: true,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            };
            await setDoc(userRef, newAccount);

            const privRef = doc(db, 'users', fbUser.uid, 'private', 'info');
            const newPriv: UserPrivateInfo = {
              uid: fbUser.uid,
              email: (fbUser.email || '').slice(0, 254),
              phone: '',
              notifyUpcomingDose: true,
              notifyMissedDose: true,
              notifyAppointment: true,
              notifyCaregiverUpdates: true,
              emailAlertsEnabled: true,
              updatedAt: serverTimestamp(),
            };
            await setDoc(privRef, newPriv);
          }
        } catch (err) {
          console.error('User profile bootstrap failed:', err);
        }
      } else {
        setMode((prev) => (prev === 'demo' ? 'demo' : 'none'));
      }
      setAuthReady(true);
    });
    return () => unsub();
  }, []);

  // Listen to user doc, private doc, and user's CareCircles index when in firebase mode
  useEffect(() => {
    if (mode !== 'firebase' || !firebaseUser) return;
    const uid = firebaseUser.uid;

    const unsubUser = onSnapshot(
      doc(db, 'users', uid),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as UserAccount;
          setUserAccount(data);
          setLanguage(data.language);
          setTheme(data.theme);
          setHighContrast(data.highContrast);
          setFontScale(data.fontScale);
          setVoiceEnabled(data.voiceEnabled);
        }
      },
      (err) => handleFirestoreError(err, OperationType.GET, `users/${uid}`)
    );

    const unsubPriv = onSnapshot(
      doc(db, 'users', uid, 'private', 'info'),
      (snap) => {
        if (snap.exists()) {
          setUserPrivate(snap.data() as UserPrivateInfo);
        }
      },
      (err) => handleFirestoreError(err, OperationType.GET, `users/${uid}/private/info`)
    );

    const unsubCircles = onSnapshot(
      collection(db, 'users', uid, 'circles'),
      (snap) => {
        const list = snap.docs.map((d) => d.data() as UserCircleIndex);
        setUserCircles(list);
        setCurrentPage((prev) => {
          if (prev === 'landing' || prev === 'auth') {
            return list.length === 0 ? 'onboarding' : 'dashboard';
          }
          return prev;
        });
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `users/${uid}/circles`)
    );

    return () => {
      unsubUser();
      unsubPriv();
      unsubCircles();
    };
  }, [mode, firebaseUser]);

  // Resolve activeCircleId
  const activeCircleId = useMemo(() => {
    if (mode === 'demo') return activeCircle?.id || 'demo-circle-sen';
    if (mode !== 'firebase') return '';
    if (userAccount?.activeCircleId && userCircles.some((c) => c.circleId === userAccount.activeCircleId)) {
      return userAccount.activeCircleId;
    }
    return userCircles[0]?.circleId || '';
  }, [mode, activeCircle?.id, userAccount?.activeCircleId, userCircles]);

  // Listen to all subcollections of the active CareCircle in Firebase mode
  useEffect(() => {
    if (mode !== 'firebase' || !firebaseUser || !activeCircleId) {
      setFirestoreSynced(false);
      if (mode === 'firebase' && !activeCircleId) {
        setActiveCircle(null);
        setMembers([]);
        setMedications([]);
        setMedicationLogs([]);
        setAppointments([]);
        setCareTasks([]);
        setNotifications([]);
        setActivityLogs([]);
      }
      return;
    }

    const base = `careCircles/${activeCircleId}`;
    let revokedHandled = false;

    const cleanupStaleCircleMembership = async () => {
      if (revokedHandled) return;
      revokedHandled = true;
      setFirestoreSynced(false);
      try {
        await deleteDoc(doc(db, 'users', firebaseUser.uid, 'circles', activeCircleId));
        if (userAccount?.activeCircleId === activeCircleId) {
          await updateDoc(doc(db, 'users', firebaseUser.uid), {
            activeCircleId: '',
            updatedAt: serverTimestamp(),
          });
        }
        notifyToast('error', 'Your access to this CareCircle was removed or is no longer active.');
      } catch {
        // Ignore secondary cleanup error
      }
    };

    const handleSubListenerError = (err: unknown, op: OperationType, path: string) => {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('permission') || msg.includes('Missing or insufficient permissions')) {
        void cleanupStaleCircleMembership();
      }
      handleFirestoreError(err, op, path);
    };

    const unsubCircle = onSnapshot(
      doc(db, 'careCircles', activeCircleId),
      (snap) => {
        if (!snap.exists()) {
          setActiveCircle(null);
          setFirestoreSynced(false);
          void cleanupStaleCircleMembership();
          return;
        }
        setActiveCircle(snap.data() as CareCircleProfile);
        setFirestoreSynced(true);
      },
      (err) => handleSubListenerError(err, OperationType.GET, base)
    );

    const unsubMembers = onSnapshot(
      collection(db, base, 'members'),
      (snap) => setMembers(snap.docs.map((d) => d.data() as CircleMember)),
      (err) => handleSubListenerError(err, OperationType.LIST, `${base}/members`)
    );

    const unsubMeds = onSnapshot(
      collection(db, base, 'medications'),
      (snap) => setMedications(snap.docs.map((d) => d.data() as Medication)),
      (err) => handleSubListenerError(err, OperationType.LIST, `${base}/medications`)
    );

    const unsubLogs = onSnapshot(
      collection(db, base, 'medicationLogs'),
      (snap) => setMedicationLogs(snap.docs.map((d) => d.data() as MedicationLog)),
      (err) => handleSubListenerError(err, OperationType.LIST, `${base}/medicationLogs`)
    );

    const unsubAppts = onSnapshot(
      collection(db, base, 'appointments'),
      (snap) => setAppointments(snap.docs.map((d) => d.data() as Appointment)),
      (err) => handleSubListenerError(err, OperationType.LIST, `${base}/appointments`)
    );

    const unsubTasks = onSnapshot(
      collection(db, base, 'careTasks'),
      (snap) =>
        setCareTasks(
          snap.docs
            .map((d) => d.data() as CareTask)
            .sort((a, b) => getTimestampMs(b.createdAt) - getTimestampMs(a.createdAt))
        ),
      (err) => handleSubListenerError(err, OperationType.LIST, `${base}/careTasks`)
    );

    const unsubNotifs = onSnapshot(
      collection(db, base, 'notifications'),
      (snap) =>
        setNotifications(
          snap.docs
            .map((d) => d.data() as NotificationItem)
            .sort((a, b) => getTimestampMs(b.createdAt) - getTimestampMs(a.createdAt))
        ),
      (err) => handleSubListenerError(err, OperationType.LIST, `${base}/notifications`)
    );

    const unsubActivity = onSnapshot(
      collection(db, base, 'activityLogs'),
      (snap) =>
        setActivityLogs(
          snap.docs
            .map((d) => d.data() as ActivityLog)
            .sort((a, b) => getTimestampMs(b.createdAt) - getTimestampMs(a.createdAt))
        ),
      (err) => handleSubListenerError(err, OperationType.LIST, `${base}/activityLogs`)
    );

    return () => {
      unsubCircle();
      unsubMembers();
      unsubMeds();
      unsubLogs();
      unsubAppts();
      unsubTasks();
      unsubNotifs();
      unsubActivity();
    };
  }, [mode, firebaseUser, activeCircleId, userAccount?.activeCircleId, notifyToast]);

  // Demo Sandbox bootstrap
  const loadDemoAccountForRole = useCallback((role: UserRole, preserveCircleData: boolean) => {
    const demoUser = DEMO_USERS[role];
    setDemoRole(role);
    setUserAccount({
      uid: demoUser.uid,
      displayName: demoUser.displayName,
      preferredRole: role,
      activeCircleId: 'demo-circle-sen',
      language: 'en',
      theme: 'light',
      highContrast: false,
      fontScale: role === 'elderly' ? 'large' : 'normal',
      voiceEnabled: true,
    });
    setUserPrivate({
      uid: demoUser.uid,
      email: demoUser.email,
      phone: '+1 (555) 234-8910',
      notifyUpcomingDose: true,
      notifyMissedDose: true,
      notifyAppointment: true,
      notifyCaregiverUpdates: true,
      emailAlertsEnabled: true,
    });
    setUserCircles([
      { circleId: 'demo-circle-sen', elderlyName: 'Martha Sen', role },
    ]);

    if (!preserveCircleData) {
      const seed = createDemoSeedData();
      setActiveCircle(seed.profile);
      setMembers(seed.members);
      setMedications(seed.medications);
      setMedicationLogs(seed.logs);
      setAppointments(seed.appointments);
      setCareTasks(seed.tasks);
      setNotifications(seed.notifications);
      setActivityLogs(seed.activityLogs);
      setDemoInvitations(seed.invitations);
    }
  }, []);

  const enterDemoSandbox = useCallback(
    (role: UserRole = 'elderly') => {
      setMode('demo');
      loadDemoAccountForRole(role, false);
      setFontScale(role === 'elderly' ? 'large' : 'normal');
      setCurrentPage('dashboard');
      notifyToast('info', `Entered Demo Sandbox as ${DEMO_USERS[role].displayName} (${role}).`);
    },
    [loadDemoAccountForRole, notifyToast]
  );

  const switchDemoRole = useCallback(
    (role: UserRole) => {
      if (mode !== 'demo') return;
      loadDemoAccountForRole(role, true);
      setFontScale(role === 'elderly' ? 'large' : 'normal');
      setCurrentPage('dashboard');
      notifyToast('info', `Switched Demo Persona to ${DEMO_USERS[role].displayName} (${role}).`);
    },
    [mode, loadDemoAccountForRole, notifyToast]
  );

  const signInWithGoogle = useCallback(async () => {
    try {
      await signInWithPopup(auth, googleProvider);
      notifyToast('success', 'Signed in with Google.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google Sign-In failed.';
      notifyToast('error', msg);
    }
  }, [notifyToast]);

  const logout = useCallback(async () => {
    if (mode === 'firebase') {
      await signOut(auth);
    }
    setMode('none');
    setUserAccount(null);
    setUserPrivate(null);
    setUserCircles([]);
    setActiveCircle(null);
    setMembers([]);
    setMedications([]);
    setMedicationLogs([]);
    setAppointments([]);
    setCareTasks([]);
    setNotifications([]);
    setActivityLogs([]);
    setCurrentPage('landing');
    notifyToast('info', 'Signed out safely.');
  }, [mode, notifyToast]);

  // Compute current permissions
  const currentUid = mode === 'demo' ? DEMO_USERS[demoRole].uid : firebaseUser?.uid || '';
  const activeMember = useMemo(
    () => members.find((m) => m.uid === currentUid) || null,
    [members, currentUid]
  );

  const permissions: Permissions = useMemo(() => {
    if (mode === 'demo') {
      const m = members.find((mem) => mem.uid === DEMO_USERS[demoRole].uid);
      const isOwner = demoRole === 'elderly';
      return {
        role: demoRole,
        isOwner,
        canEditMedications: isOwner || Boolean(m?.canEditMedications),
        canManageAppointments: isOwner || Boolean(m?.canManageAppointments),
        canLogDoses: isOwner || Boolean(m?.canLogDoses),
        canManageMembers: isOwner,
      };
    }
    const isOwner = Boolean(activeCircle && activeCircle.ownerId === currentUid);
    const indexRole = userCircles.find((c) => c.circleId === activeCircleId)?.role;
    const role: UserRole = isOwner
      ? 'elderly'
      : activeMember?.role || indexRole || userAccount?.preferredRole || 'family';
    return {
      role,
      isOwner,
      canEditMedications: isOwner || Boolean(activeMember?.canEditMedications),
      canManageAppointments: isOwner || Boolean(activeMember?.canManageAppointments),
      canLogDoses: isOwner || Boolean(activeMember?.canLogDoses),
      canManageMembers: isOwner,
    };
  }, [mode, demoRole, members, activeCircle, currentUid, activeMember, userCircles, activeCircleId, userAccount?.preferredRole]);

  // Helper to record CareCircle Activity Log
  const logActivity = useCallback(
    async (action: string, targetName: string, details: string) => {
      const actorName = userAccount?.displayName || 'User';
      const actorRole = permissions.role;
      const id = makeId('act');

      if (mode === 'demo') {
        setActivityLogs((prev) => [
          {
            id,
            actorUid: currentUid,
            actorName,
            actorRole,
            action,
            targetName,
            details,
            createdAt: new Date().toISOString(),
          },
          ...prev,
        ]);
        return;
      }

      if (mode === 'firebase' && activeCircleId && currentUid) {
        const path = `careCircles/${activeCircleId}/activityLogs/${id}`;
        try {
          await setDoc(doc(db, 'careCircles', activeCircleId, 'activityLogs', id), {
            id,
            actorUid: currentUid,
            actorName: actorName.slice(0, 100),
            actorRole,
            action: action.slice(0, 80),
            targetName: targetName.slice(0, 160),
            details: details.slice(0, 400),
            createdAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, path);
        }
      }
    },
    [mode, activeCircleId, currentUid, userAccount?.displayName, permissions.role]
  );

  // Update Preferences
  const updatePreferences = useCallback(
    async (
      patch: Partial<{
        language: AppLanguage;
        theme: ThemeMode;
        highContrast: boolean;
        fontScale: FontScale;
        voiceEnabled: boolean;
        displayName: string;
      }>
    ) => {
      if (patch.language !== undefined) setLanguage(patch.language);
      if (patch.theme !== undefined) setTheme(patch.theme);
      if (patch.highContrast !== undefined) setHighContrast(patch.highContrast);
      if (patch.fontScale !== undefined) setFontScale(patch.fontScale);
      if (patch.voiceEnabled !== undefined) setVoiceEnabled(patch.voiceEnabled);

      if (mode === 'demo') {
        setUserAccount((prev) => (prev ? { ...prev, ...patch } : prev));
        return;
      }
      if (mode === 'firebase' && firebaseUser) {
        const path = `users/${firebaseUser.uid}`;
        try {
          await updateDoc(doc(db, 'users', firebaseUser.uid), {
            ...patch,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, path);
        }
      }
    },
    [mode, firebaseUser]
  );

  const updateNotificationPrefs = useCallback(
    async (
      patch: Partial<{
        email: string;
        phone: string;
        notifyUpcomingDose: boolean;
        notifyMissedDose: boolean;
        notifyAppointment: boolean;
        notifyCaregiverUpdates: boolean;
        emailAlertsEnabled: boolean;
      }>
    ) => {
      if (mode === 'demo') {
        setUserPrivate((prev) => (prev ? { ...prev, ...patch } : prev));
        notifyToast('success', 'Notification preferences saved.');
        return;
      }
      if (mode === 'firebase' && firebaseUser) {
        const path = `users/${firebaseUser.uid}/private/info`;
        try {
          await updateDoc(doc(db, 'users', firebaseUser.uid, 'private', 'info'), {
            ...patch,
            updatedAt: serverTimestamp(),
          });
          notifyToast('success', 'Notification preferences saved.');
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, path);
        }
      }
    },
    [mode, firebaseUser, notifyToast]
  );

  const switchActiveCircle = useCallback(
    async (circleId: string) => {
      if (mode !== 'firebase' || !firebaseUser) return;
      try {
        await updateDoc(doc(db, 'users', firebaseUser.uid), {
          activeCircleId: circleId,
          updatedAt: serverTimestamp(),
        });
        notifyToast('info', 'Switched CareCircle.');
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `users/${firebaseUser.uid}`);
      }
    },
    [mode, firebaseUser, notifyToast]
  );

  // Onboarding: Create Elderly CareCircle atomically
  const createCareCircle = useCallback(
    async (input: {
      elderlyName: string;
      elderlyAge: number;
      bloodGroup: string;
      allergies: string;
      careNotes: string;
      emergencyContactName: string;
      emergencyContactPhone: string;
      emergencyContactRelation: string;
      language: AppLanguage;
      highContrast: boolean;
      fontScale: FontScale;
    }) => {
      if (mode === 'demo') {
        setActiveCircle((prev) =>
          prev
            ? {
                ...prev,
                elderlyName: input.elderlyName,
                elderlyAge: input.elderlyAge,
                bloodGroup: input.bloodGroup,
                allergies: input.allergies,
                careNotes: input.careNotes,
                emergencyContactName: input.emergencyContactName,
                emergencyContactPhone: input.emergencyContactPhone,
                emergencyContactRelation: input.emergencyContactRelation,
              }
            : null
        );
        await updatePreferences({
          language: input.language,
          highContrast: input.highContrast,
          fontScale: input.fontScale,
          displayName: input.elderlyName,
        });
        setCurrentPage('dashboard');
        notifyToast('success', 'CareCircle profile updated.');
        return;
      }

      if (mode !== 'firebase' || !firebaseUser) return;
      const circleId = makeId('circle');
      const uid = firebaseUser.uid;
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

      try {
        const batch = writeBatch(db);
        batch.set(doc(db, 'careCircles', circleId), {
          id: circleId,
          ownerId: uid,
          elderlyName: input.elderlyName.trim().slice(0, 100),
          elderlyAge: Math.min(Math.max(Math.trunc(input.elderlyAge), 1), 130),
          bloodGroup: input.bloodGroup.trim().slice(0, 16),
          allergies: input.allergies.trim().slice(0, 500),
          careNotes: input.careNotes.trim().slice(0, 1000),
          emergencyContactName: input.emergencyContactName.trim().slice(0, 100),
          emergencyContactPhone: input.emergencyContactPhone.trim().slice(0, 32),
          emergencyContactRelation: input.emergencyContactRelation.trim().slice(0, 64),
          timezone: tz.slice(0, 64),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        batch.set(doc(db, 'careCircles', circleId, 'members', uid), {
          uid,
          displayName: input.elderlyName.trim().slice(0, 100),
          role: 'elderly',
          relation: 'Self (CareCircle Owner)',
          notifyEmail: (firebaseUser.email || '').slice(0, 254),
          canEditMedications: true,
          canManageAppointments: true,
          canLogDoses: true,
          inviteCodeHash: '',
          joinedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        batch.set(doc(db, 'users', uid, 'circles', circleId), {
          circleId,
          elderlyName: input.elderlyName.trim().slice(0, 100),
          role: 'elderly',
          joinedAt: serverTimestamp(),
        });

        batch.update(doc(db, 'users', uid), {
          displayName: input.elderlyName.trim().slice(0, 100),
          preferredRole: 'elderly',
          activeCircleId: circleId,
          language: input.language,
          highContrast: input.highContrast,
          fontScale: input.fontScale,
          updatedAt: serverTimestamp(),
        });

        await batch.commit();
        setCurrentPage('dashboard');
        notifyToast('success', 'Your CareCircle has been created.');
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `careCircles/${circleId}`);
      }
    },
    [mode, firebaseUser, updatePreferences, notifyToast]
  );

  const updateCareCircleProfile = useCallback(
    async (patch: Partial<CareCircleProfile>) => {
      if (!activeCircle) return;
      if (mode === 'demo') {
        setActiveCircle((prev) => (prev ? { ...prev, ...patch } : prev));
        await logActivity('Updated Profile', activeCircle.elderlyName, 'Modified CareCircle profile details');
        notifyToast('success', 'CareCircle profile updated.');
        return;
      }
      if (mode === 'firebase' && activeCircleId) {
        const path = `careCircles/${activeCircleId}`;
        try {
          await updateDoc(doc(db, 'careCircles', activeCircleId), {
            ...patch,
            updatedAt: serverTimestamp(),
          });
          await logActivity('Updated Profile', activeCircle.elderlyName, 'Modified CareCircle profile details');
          notifyToast('success', 'CareCircle profile updated.');
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, path);
        }
      }
    },
    [activeCircle, mode, activeCircleId, logActivity, notifyToast]
  );

  // Create Hashed Invitation via Backend
  const createInvitation = useCallback(
    async (input: {
      role: 'family' | 'caregiver';
      relation: string;
      canEditMedications: boolean;
      canManageAppointments: boolean;
      canLogDoses: boolean;
      expiresHours: number;
    }): Promise<{ code: string; expiresAt: string }> => {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (mode === 'firebase' && firebaseUser) {
        headers.Authorization = `Bearer ${await firebaseUser.getIdToken()}`;
      }

      type InviteCreatePayload = { code: string; codeHash: string; expiresAt: string; error?: string };
      let json: InviteCreatePayload | null = null;
      try {
        const res = await fetch('/api/invitations/create', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            circleId: activeCircleId,
            elderlyName: activeCircle?.elderlyName || 'CareCircle',
            ...input,
            demoMode: mode === 'demo',
          }),
        });
        const parsed = await safeParseJson<InviteCreatePayload>(res);
        json = parsed;
        if (!res.ok) {
          if (mode === 'demo' && !parsed) {
            json = null;
          } else {
            throw new Error(parsed?.error || 'Failed to generate invitation');
          }
        }
      } catch (err) {
        if (mode !== 'demo') {
          throw err instanceof Error ? err : new Error('Backend server required to generate live invitations.');
        }
      }

      if (!json) {
        if (mode === 'demo') {
          const code = generateClientInviteCode();
          const codeHash = await clientSha256(code);
          const hours = Math.min(Math.max(Number(input.expiresHours || 48), 1), 168);
          json = {
            code,
            codeHash,
            expiresAt: new Date(Date.now() + hours * 3600 * 1000).toISOString(),
          };
        } else {
          throw new Error('Invitation API is unavailable on static hosting.');
        }
      }

      if (mode === 'demo') {
        setDemoInvitations((prev) => [
          {
            codeHash: json.codeHash,
            circleId: activeCircleId,
            elderlyName: activeCircle?.elderlyName || 'Martha Sen',
            role: input.role,
            relation: input.relation,
            canEditMedications: input.canEditMedications,
            canManageAppointments: input.canManageAppointments,
            canLogDoses: input.canLogDoses,
            expiresAt: json.expiresAt,
            usedAt: null,
            acceptedBy: null,
            createdBy: currentUid,
          },
          ...prev,
        ]);
        await logActivity('Created CareCircle Invitation', `${input.role} (${input.relation})`, `Expires in ${input.expiresHours}h`);
      }

      notifyToast('success', 'Single-use invitation passcode generated.');
      return { code: json.code, expiresAt: json.expiresAt };
    },
    [mode, firebaseUser, activeCircleId, activeCircle?.elderlyName, currentUid, logActivity, notifyToast]
  );

  const redeemInvitation = useCallback(
    async (code: string, displayName?: string) => {
      if (mode === 'demo') {
        const hash = await clientSha256(code);
        const found = demoInvitations.find((inv) => inv.codeHash === hash);
        if (!found) throw new Error('Invitation code is invalid in this Demo Sandbox session.');
        if (found.usedAt) throw new Error('This invitation code has already been used.');
        if (new Date(found.expiresAt).getTime() <= Date.now()) throw new Error('This invitation code has expired.');

        const newMemberUid = makeId(`demo-${found.role}`);
        const newName = (displayName || `New ${found.role}`).trim();
        setDemoInvitations((prev) =>
          prev.map((inv) =>
            inv.codeHash === hash ? { ...inv, usedAt: new Date().toISOString(), acceptedBy: newMemberUid } : inv
          )
        );
        setMembers((prev) => [
          ...prev,
          {
            uid: newMemberUid,
            displayName: newName,
            role: found.role,
            relation: found.relation || found.role,
            notifyEmail: `${newName.toLowerCase().replace(/\s+/g, '.')}@carecircle.local`,
            canEditMedications: found.canEditMedications,
            canManageAppointments: found.canManageAppointments,
            canLogDoses: found.canLogDoses,
            inviteCodeHash: hash,
            joinedAt: new Date().toISOString(),
          },
        ]);
        await logActivity('Joined via Invite', newName, `Accepted single-use ${found.role} invitation`);
        notifyToast('success', `${newName} joined the CareCircle!`);
        return;
      }

      if (mode !== 'firebase' || !firebaseUser) {
        throw new Error('Please sign in with Google first.');
      }

      const idToken = await firebaseUser.getIdToken();
      const res = await fetch('/api/invitations/redeem', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ code, displayName }),
      });
      const json = await safeParseJson<{ circleId: string; elderlyName: string; role: UserRole; error?: string }>(res);
      if (!res.ok || !json) {
        throw new Error(json?.error || 'Could not redeem invitation code. Ensure backend server is running.');
      }

      await updateDoc(doc(db, 'users', firebaseUser.uid), {
        activeCircleId: json.circleId,
        preferredRole: json.role,
        updatedAt: serverTimestamp(),
      });
      setCurrentPage('dashboard');
      notifyToast('success', `Joined ${json.elderlyName}'s CareCircle as ${json.role}!`);
    },
    [mode, demoInvitations, firebaseUser, logActivity, notifyToast]
  );

  const updateMemberPermissions = useCallback(
    async (
      memberUid: string,
      patch: Partial<Pick<CircleMember, 'canEditMedications' | 'canManageAppointments' | 'canLogDoses' | 'relation'>>
    ) => {
      if (!permissions.canManageMembers) {
        notifyToast('error', 'Only the CareCircle owner can modify member permissions.');
        return;
      }
      if (mode === 'demo') {
        setMembers((prev) => prev.map((m) => (m.uid === memberUid ? { ...m, ...patch } : m)));
        await logActivity('Updated Permissions', memberUid, 'Adjusted CareCircle member permissions');
        notifyToast('success', 'Member permissions updated.');
        return;
      }
      if (mode === 'firebase' && activeCircleId) {
        const path = `careCircles/${activeCircleId}/members/${memberUid}`;
        try {
          await updateDoc(doc(db, 'careCircles', activeCircleId, 'members', memberUid), {
            ...patch,
            updatedAt: serverTimestamp(),
          });
          await logActivity('Updated Permissions', memberUid, 'Adjusted CareCircle member permissions');
          notifyToast('success', 'Member permissions updated.');
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, path);
        }
      }
    },
    [permissions.canManageMembers, mode, activeCircleId, logActivity, notifyToast]
  );

  const removeMember = useCallback(
    async (memberUid: string) => {
      if (!permissions.canManageMembers) {
        notifyToast('error', 'Only the CareCircle owner can remove members.');
        return;
      }
      if (mode === 'demo') {
        const target = members.find((m) => m.uid === memberUid);
        setMembers((prev) => prev.filter((m) => m.uid !== memberUid));
        await logActivity('Removed Member', target?.displayName || memberUid, 'Revoked CareCircle access');
        notifyToast('info', 'Member removed from CareCircle.');
        return;
      }
      if (mode === 'firebase' && activeCircleId) {
        const path = `careCircles/${activeCircleId}/members/${memberUid}`;
        try {
          await deleteDoc(doc(db, 'careCircles', activeCircleId, 'members', memberUid));
          await logActivity('Removed Member', memberUid, 'Revoked CareCircle access');
          notifyToast('info', 'Member removed from CareCircle.');
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, path);
        }
      }
    },
    [permissions.canManageMembers, mode, members, activeCircleId, logActivity, notifyToast]
  );

  // Medications CRUD
  const saveMedication = useCallback(
    async (
      input: Omit<Medication, 'id' | 'createdBy' | 'createdAt' | 'updatedAt'>,
      existingId?: string
    ) => {
      if (!permissions.canEditMedications) {
        notifyToast('error', 'Your role does not have permission to edit medications.');
        return;
      }
      const medId = existingId || makeId('med');
      const cleanPayload = {
        id: medId,
        name: input.name.trim().slice(0, 120),
        dosage: input.dosage.trim().slice(0, 80),
        frequency: input.frequency,
        times: input.times.slice(0, 8),
        startDate: input.startDate.slice(0, 20),
        endDate: (input.endDate || '').slice(0, 20),
        instructions: (input.instructions || '').trim().slice(0, 400),
        prescribingDoctor: (input.prescribingDoctor || '').trim().slice(0, 120),
        gracePeriodMinutes: Math.min(Math.max(Math.trunc(input.gracePeriodMinutes || 60), 5), 720),
        archived: Boolean(input.archived),
      };

      if (mode === 'demo') {
        if (existingId) {
          setMedications((prev) => prev.map((m) => (m.id === existingId ? { ...m, ...cleanPayload } : m)));
          await logActivity('Edited Medicine', cleanPayload.name, `${cleanPayload.dosage} at ${cleanPayload.times.join(', ')}`);
          notifyToast('success', `${cleanPayload.name} updated.`);
        } else {
          setMedications((prev) => [...prev, { ...cleanPayload, createdBy: currentUid }]);
          await logActivity('Added Medicine', cleanPayload.name, `${cleanPayload.dosage} at ${cleanPayload.times.join(', ')}`);
          notifyToast('success', `${cleanPayload.name} added to schedule.`);
        }
        return;
      }

      if (mode === 'firebase' && activeCircleId && currentUid) {
        const path = `careCircles/${activeCircleId}/medications/${medId}`;
        try {
          if (existingId) {
            await updateDoc(doc(db, 'careCircles', activeCircleId, 'medications', medId), {
              name: cleanPayload.name,
              dosage: cleanPayload.dosage,
              frequency: cleanPayload.frequency,
              times: cleanPayload.times,
              startDate: cleanPayload.startDate,
              endDate: cleanPayload.endDate,
              instructions: cleanPayload.instructions,
              prescribingDoctor: cleanPayload.prescribingDoctor,
              gracePeriodMinutes: cleanPayload.gracePeriodMinutes,
              archived: cleanPayload.archived,
              updatedAt: serverTimestamp(),
            });
            await logActivity('Edited Medicine', cleanPayload.name, `${cleanPayload.dosage}`);
            notifyToast('success', `${cleanPayload.name} updated.`);
          } else {
            await setDoc(doc(db, 'careCircles', activeCircleId, 'medications', medId), {
              ...cleanPayload,
              createdBy: currentUid,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            await logActivity('Added Medicine', cleanPayload.name, `${cleanPayload.dosage}`);
            notifyToast('success', `${cleanPayload.name} added to schedule.`);
          }
        } catch (err) {
          handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, path);
        }
      }
    },
    [permissions.canEditMedications, mode, currentUid, activeCircleId, logActivity, notifyToast]
  );

  const archiveMedication = useCallback(
    async (medId: string, archived: boolean) => {
      if (!permissions.canEditMedications) {
        notifyToast('error', 'Your role does not have permission to archive medications.');
        return;
      }
      const med = medications.find((m) => m.id === medId);
      if (mode === 'demo') {
        setMedications((prev) => prev.map((m) => (m.id === medId ? { ...m, archived } : m)));
        await logActivity(archived ? 'Archived Medicine' : 'Restored Medicine', med?.name || medId, '');
        notifyToast('info', `${med?.name || 'Medicine'} ${archived ? 'archived' : 'restored'}.`);
        return;
      }
      if (mode === 'firebase' && activeCircleId) {
        const path = `careCircles/${activeCircleId}/medications/${medId}`;
        try {
          await updateDoc(doc(db, 'careCircles', activeCircleId, 'medications', medId), {
            archived,
            updatedAt: serverTimestamp(),
          });
          await logActivity(archived ? 'Archived Medicine' : 'Restored Medicine', med?.name || medId, '');
          notifyToast('info', `${med?.name || 'Medicine'} ${archived ? 'archived' : 'restored'}.`);
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, path);
        }
      }
    },
    [permissions.canEditMedications, medications, mode, activeCircleId, logActivity, notifyToast]
  );

  const deleteMedication = useCallback(
    async (medId: string) => {
      if (!permissions.canEditMedications) {
        notifyToast('error', 'Your role does not have permission to delete medications.');
        return;
      }
      const med = medications.find((m) => m.id === medId);
      if (mode === 'demo') {
        setMedications((prev) => prev.filter((m) => m.id !== medId));
        await logActivity('Deleted Medicine', med?.name || medId, 'Removed from active medication list');
        notifyToast('info', `${med?.name || 'Medicine'} deleted.`);
        return;
      }
      if (mode === 'firebase' && activeCircleId) {
        const path = `careCircles/${activeCircleId}/medications/${medId}`;
        try {
          await deleteDoc(doc(db, 'careCircles', activeCircleId, 'medications', medId));
          await logActivity('Deleted Medicine', med?.name || medId, 'Removed from active medication list');
          notifyToast('info', `${med?.name || 'Medicine'} deleted.`);
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, path);
        }
      }
    },
    [permissions.canEditMedications, medications, mode, activeCircleId, logActivity, notifyToast]
  );

  // Record Dose (Taken / Missed / Skipped)
  const recordDose = useCallback(
    async (input: {
      medication: Medication;
      dateKey: string;
      scheduledTime: string;
      status: 'taken' | 'missed' | 'skipped';
      notes?: string;
    }) => {
      if (!permissions.canLogDoses) {
        notifyToast('error', 'Your role has view-only medication log access.');
        return;
      }
      const actorName = userAccount?.displayName || 'CareCircle Member';
      const actorRole = permissions.role;
      const existing = medicationLogs.find(
        (l) =>
          l.medicationId === input.medication.id &&
          l.dateKey === input.dateKey &&
          l.scheduledTime === input.scheduledTime
      );
      const logId = existing?.id || `log_${input.medication.id}_${input.dateKey}_${input.scheduledTime.replace(':', '')}`;

      if (mode === 'demo') {
        const record: MedicationLog = {
          id: logId,
          medicationId: input.medication.id,
          medicationName: input.medication.name,
          dosage: input.medication.dosage,
          dateKey: input.dateKey,
          scheduledTime: input.scheduledTime,
          status: input.status,
          recordedByUid: currentUid,
          recordedByName: actorName,
          recordedByRole: actorRole,
          notes: (input.notes || '').slice(0, 300),
          recordedAt: new Date().toISOString(),
        };
        setMedicationLogs((prev) =>
          existing ? prev.map((l) => (l.id === logId ? record : l)) : [record, ...prev]
        );
        await logActivity(
          `Marked Dose ${input.status.toUpperCase()}`,
          `${input.medication.name} (${input.scheduledTime})`,
          `Recorded by ${actorName}`
        );
        notifyToast('success', `${input.medication.name} marked as ${input.status}.`);
        return;
      }

      if (mode === 'firebase' && activeCircleId && currentUid) {
        const path = `careCircles/${activeCircleId}/medicationLogs/${logId}`;
        try {
          if (existing) {
            await updateDoc(doc(db, 'careCircles', activeCircleId, 'medicationLogs', logId), {
              status: input.status,
              notes: (input.notes || '').slice(0, 300),
              recordedByUid: currentUid,
              recordedByName: actorName.slice(0, 100),
              recordedByRole: actorRole,
              recordedAt: serverTimestamp(),
            });
          } else {
            await setDoc(doc(db, 'careCircles', activeCircleId, 'medicationLogs', logId), {
              id: logId,
              medicationId: input.medication.id,
              medicationName: input.medication.name.slice(0, 120),
              dosage: input.medication.dosage.slice(0, 80),
              dateKey: input.dateKey,
              scheduledTime: input.scheduledTime,
              status: input.status,
              recordedByUid: currentUid,
              recordedByName: actorName.slice(0, 100),
              recordedByRole: actorRole,
              notes: (input.notes || '').slice(0, 300),
              recordedAt: serverTimestamp(),
              createdAt: serverTimestamp(),
            });
          }
          await logActivity(
            `Marked Dose ${input.status.toUpperCase()}`,
            `${input.medication.name} (${input.scheduledTime})`,
            `Recorded by ${actorName}`
          );
          notifyToast('success', `${input.medication.name} marked as ${input.status}.`);
        } catch (err) {
          handleFirestoreError(err, existing ? OperationType.UPDATE : OperationType.CREATE, path);
        }
      }
    },
    [permissions.canLogDoses, permissions.role, userAccount?.displayName, medicationLogs, mode, currentUid, activeCircleId, logActivity, notifyToast]
  );

  // Revert / Undo a Dose Log back to Pending
  const revertDoseLog = useCallback(
    async (medicationId: string, dateKey: string, scheduledTime: string) => {
      if (!permissions.canLogDoses) {
        notifyToast('error', 'Your role has view-only medication log access.');
        return;
      }
      const existing = medicationLogs.find(
        (l) =>
          l.medicationId === medicationId &&
          l.dateKey === dateKey &&
          l.scheduledTime === scheduledTime
      );
      if (!existing) return;

      if (mode === 'demo') {
        setMedicationLogs((prev) => prev.filter((l) => l.id !== existing.id));
        await logActivity(
          'Reverted Dose Status',
          `${existing.medicationName} (${scheduledTime})`,
          'Restored dose slot to pending'
        );
        notifyToast('info', `${existing.medicationName} restored to pending.`);
        return;
      }

      if (mode === 'firebase' && activeCircleId) {
        const path = `careCircles/${activeCircleId}/medicationLogs/${existing.id}`;
        try {
          await deleteDoc(doc(db, 'careCircles', activeCircleId, 'medicationLogs', existing.id));
          await logActivity(
            'Reverted Dose Status',
            `${existing.medicationName} (${scheduledTime})`,
            'Restored dose slot to pending'
          );
          notifyToast('info', `${existing.medicationName} restored to pending.`);
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, path);
        }
      }
    },
    [permissions.canLogDoses, medicationLogs, mode, activeCircleId, logActivity, notifyToast]
  );

  // Load Starter Sample Schedule into Empty Circle (Permission-Gated)
  const loadSampleSchedule = useCallback(async () => {
    if (!permissions.canEditMedications || !permissions.canManageAppointments) {
      notifyToast('error', 'Only members authorized to edit medicines and appointments can load sample data.');
      return;
    }
    if (medications.length > 0 || appointments.length > 0) {
      notifyToast('info', 'This CareCircle already has scheduled items.');
      return;
    }

    const seed = createDemoSeedData();
    const actorName = userAccount?.displayName || activeCircle?.elderlyName || 'Owner';

    if (mode === 'demo') {
      setMedications(seed.medications);
      setAppointments(seed.appointments.filter((a) => a.status === 'upcoming'));
      setCareTasks(seed.tasks);
      await logActivity('Loaded Sample Schedule', activeCircle?.elderlyName || 'CareCircle', 'Populated starter routine');
      notifyToast('success', 'Starter schedule loaded.');
      return;
    }

    if (mode === 'firebase' && activeCircleId && currentUid) {
      const base = `careCircles/${activeCircleId}`;
      try {
        const batch = writeBatch(db);

        for (const med of seed.medications) {
          const medId = makeId('med');
          batch.set(doc(db, 'careCircles', activeCircleId, 'medications', medId), {
            id: medId,
            name: med.name.slice(0, 120),
            dosage: med.dosage.slice(0, 80),
            frequency: med.frequency,
            times: med.times.slice(0, 8),
            startDate: med.startDate.slice(0, 20),
            endDate: (med.endDate || '').slice(0, 20),
            instructions: (med.instructions || '').slice(0, 400),
            prescribingDoctor: (med.prescribingDoctor || '').slice(0, 120),
            gracePeriodMinutes: med.gracePeriodMinutes,
            archived: false,
            createdBy: currentUid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        for (const appt of seed.appointments.filter((a) => a.status === 'upcoming')) {
          const apptId = makeId('appt');
          batch.set(doc(db, 'careCircles', activeCircleId, 'appointments', apptId), {
            id: apptId,
            doctorName: appt.doctorName.slice(0, 120),
            specialization: (appt.specialization || '').slice(0, 100),
            clinicName: appt.clinicName.slice(0, 160),
            dateTime: appt.dateTime.slice(0, 40),
            notes: (appt.notes || '').slice(0, 500),
            status: 'upcoming',
            reminderSent: false,
            createdBy: currentUid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        for (const task of seed.tasks) {
          const taskId = makeId('task');
          batch.set(doc(db, 'careCircles', activeCircleId, 'careTasks', taskId), {
            id: taskId,
            title: task.title.slice(0, 160),
            notes: task.notes.slice(0, 500),
            category: task.category,
            completed: task.completed,
            completedBy: task.completed ? actorName.slice(0, 100) : '',
            dueDate: task.dueDate.slice(0, 40),
            createdBy: currentUid,
            createdByName: actorName.slice(0, 100),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        const actId = makeId('act');
        batch.set(doc(db, 'careCircles', activeCircleId, 'activityLogs', actId), {
          id: actId,
          actorUid: currentUid,
          actorName: actorName.slice(0, 100),
          actorRole: permissions.role,
          action: 'Loaded Sample Schedule',
          targetName: (activeCircle?.elderlyName || 'CareCircle').slice(0, 160),
          details: 'Added 4 starter medicines, 2 appointments, and 2 care tasks',
          createdAt: serverTimestamp(),
        });

        await batch.commit();
        notifyToast('success', 'Starter CareCircle schedule saved to Cloud Firestore.');
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `${base}/medications`);
      }
    }
  }, [
    permissions.canEditMedications,
    permissions.canManageAppointments,
    permissions.role,
    medications.length,
    appointments.length,
    userAccount?.displayName,
    activeCircle?.elderlyName,
    mode,
    activeCircleId,
    currentUid,
    logActivity,
    notifyToast,
  ]);

  // Appointments CRUD
  const saveAppointment = useCallback(
    async (
      input: Omit<Appointment, 'id' | 'createdBy' | 'createdAt' | 'updatedAt' | 'reminderSent'>,
      existingId?: string
    ) => {
      if (!permissions.canManageAppointments) {
        notifyToast('error', 'Your role does not have permission to manage appointments.');
        return;
      }
      const apptId = existingId || makeId('appt');
      const clean = {
        id: apptId,
        doctorName: input.doctorName.trim().slice(0, 120),
        specialization: (input.specialization || '').trim().slice(0, 100),
        clinicName: input.clinicName.trim().slice(0, 160),
        dateTime: input.dateTime.slice(0, 40),
        notes: (input.notes || '').trim().slice(0, 500),
        status: input.status || 'upcoming',
        reminderSent: false,
      };

      if (mode === 'demo') {
        if (existingId) {
          setAppointments((prev) => prev.map((a) => (a.id === existingId ? { ...a, ...clean } : a)));
          await logActivity('Updated Appointment', clean.doctorName, `${clean.clinicName} on ${clean.dateTime}`);
          notifyToast('success', `Appointment with ${clean.doctorName} updated.`);
        } else {
          setAppointments((prev) => [{ ...clean, createdBy: currentUid }, ...prev]);
          await logActivity('Scheduled Appointment', clean.doctorName, `${clean.clinicName} on ${clean.dateTime}`);
          notifyToast('success', `Appointment with ${clean.doctorName} scheduled.`);
        }
        return;
      }

      if (mode === 'firebase' && activeCircleId && currentUid) {
        const path = `careCircles/${activeCircleId}/appointments/${apptId}`;
        try {
          if (existingId) {
            await updateDoc(doc(db, 'careCircles', activeCircleId, 'appointments', apptId), {
              doctorName: clean.doctorName,
              specialization: clean.specialization,
              clinicName: clean.clinicName,
              dateTime: clean.dateTime,
              notes: clean.notes,
              status: clean.status,
              reminderSent: clean.reminderSent,
              updatedAt: serverTimestamp(),
            });
            await logActivity('Updated Appointment', clean.doctorName, clean.clinicName);
            notifyToast('success', `Appointment with ${clean.doctorName} updated.`);
          } else {
            await setDoc(doc(db, 'careCircles', activeCircleId, 'appointments', apptId), {
              ...clean,
              createdBy: currentUid,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            await logActivity('Scheduled Appointment', clean.doctorName, clean.clinicName);
            notifyToast('success', `Appointment with ${clean.doctorName} scheduled.`);
          }
        } catch (err) {
          handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, path);
        }
      }
    },
    [permissions.canManageAppointments, mode, currentUid, activeCircleId, logActivity, notifyToast]
  );

  const updateAppointmentStatus = useCallback(
    async (apptId: string, status: Appointment['status']) => {
      if (!permissions.canManageAppointments) {
        notifyToast('error', 'Your role does not have permission to update appointments.');
        return;
      }
      const appt = appointments.find((a) => a.id === apptId);
      if (mode === 'demo') {
        setAppointments((prev) => prev.map((a) => (a.id === apptId ? { ...a, status } : a)));
        await logActivity(`Appointment ${status}`, appt?.doctorName || apptId, '');
        notifyToast('info', `Appointment marked ${status}.`);
        return;
      }
      if (mode === 'firebase' && activeCircleId) {
        const path = `careCircles/${activeCircleId}/appointments/${apptId}`;
        try {
          await updateDoc(doc(db, 'careCircles', activeCircleId, 'appointments', apptId), {
            status,
            updatedAt: serverTimestamp(),
          });
          await logActivity(`Appointment ${status}`, appt?.doctorName || apptId, '');
          notifyToast('info', `Appointment marked ${status}.`);
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, path);
        }
      }
    },
    [permissions.canManageAppointments, appointments, mode, activeCircleId, logActivity, notifyToast]
  );

  const deleteAppointment = useCallback(
    async (apptId: string) => {
      if (!permissions.canManageAppointments) {
        notifyToast('error', 'Your role does not have permission to delete appointments.');
        return;
      }
      const appt = appointments.find((a) => a.id === apptId);
      if (mode === 'demo') {
        setAppointments((prev) => prev.filter((a) => a.id !== apptId));
        await logActivity('Deleted Appointment', appt?.doctorName || apptId, '');
        notifyToast('info', 'Appointment removed.');
        return;
      }
      if (mode === 'firebase' && activeCircleId) {
        const path = `careCircles/${activeCircleId}/appointments/${apptId}`;
        try {
          await deleteDoc(doc(db, 'careCircles', activeCircleId, 'appointments', apptId));
          await logActivity('Deleted Appointment', appt?.doctorName || apptId, '');
          notifyToast('info', 'Appointment removed.');
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, path);
        }
      }
    },
    [permissions.canManageAppointments, appointments, mode, activeCircleId, logActivity, notifyToast]
  );

  // Care Tasks & Daily Care Notes
  const addCareTask = useCallback(
    async (input: { title: string; notes: string; category: CareTask['category']; dueDate: string }) => {
      const taskId = makeId('task');
      const actorName = userAccount?.displayName || 'Member';

      if (mode === 'demo') {
        const newTask: CareTask = {
          id: taskId,
          title: input.title.trim().slice(0, 160),
          notes: input.notes.trim().slice(0, 500),
          category: input.category,
          completed: input.category === 'care_log',
          completedBy: input.category === 'care_log' ? actorName : '',
          dueDate: input.dueDate,
          createdBy: currentUid,
          createdByName: actorName,
          createdAt: new Date().toISOString(),
        };
        setCareTasks((prev) => [newTask, ...prev]);

        if (input.category === 'assistance_alert') {
          const notifId = makeId('notif');
          setNotifications((prev) => [
            {
              id: notifId,
              eventType: 'caregiver_update',
              title: `Caregiver Assistance Alert: ${newTask.title}`,
              message: `${actorName} reported: ${newTask.notes || newTask.title}`,
              deliveryMode: 'simulated_demo',
              emailTarget: members.find((m) => m.role === 'family')?.notifyEmail || '',
              read: false,
              createdBy: currentUid,
              createdAt: new Date().toISOString(),
            },
            ...prev,
          ]);
        }

        await logActivity(
          input.category === 'assistance_alert' ? 'Sent Family Alert' : 'Added Care Update',
          newTask.title,
          newTask.notes
        );
        notifyToast('success', input.category === 'assistance_alert' ? 'Family alert recorded.' : 'Care update saved.');
        return;
      }

      if (mode === 'firebase' && activeCircleId && currentUid) {
        const path = `careCircles/${activeCircleId}/careTasks/${taskId}`;
        try {
          await setDoc(doc(db, 'careCircles', activeCircleId, 'careTasks', taskId), {
            id: taskId,
            title: input.title.trim().slice(0, 160),
            notes: input.notes.trim().slice(0, 500),
            category: input.category,
            completed: input.category === 'care_log',
            completedBy: input.category === 'care_log' ? actorName.slice(0, 100) : '',
            dueDate: input.dueDate.slice(0, 40),
            createdBy: currentUid,
            createdByName: actorName.slice(0, 100),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });

          if (input.category === 'assistance_alert') {
            const notifId = makeId('notif');
            await setDoc(doc(db, 'careCircles', activeCircleId, 'notifications', notifId), {
              id: notifId,
              eventType: 'caregiver_update',
              title: `Assistance Alert: ${input.title.trim().slice(0, 120)}`,
              message: `${actorName}: ${input.notes.trim() || input.title.trim()}`.slice(0, 600),
              deliveryMode: emailProviderStatus.configured ? 'real_email' : 'simulated_demo',
              emailTarget: members.find((m) => m.role === 'family')?.notifyEmail || '',
              read: false,
              createdBy: currentUid,
              createdAt: serverTimestamp(),
            });
          }

          await logActivity('Added Care Update', input.title.trim(), input.notes.trim());
          notifyToast('success', 'Care update saved.');
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, path);
        }
      }
    },
    [mode, currentUid, userAccount?.displayName, members, activeCircleId, emailProviderStatus.configured, logActivity, notifyToast]
  );

  const toggleCareTask = useCallback(
    async (taskId: string) => {
      const task = careTasks.find((t) => t.id === taskId);
      if (!task) return;
      const nextDone = !task.completed;
      const completedBy = nextDone ? userAccount?.displayName || 'Member' : '';

      if (mode === 'demo') {
        setCareTasks((prev) =>
          prev.map((t) => (t.id === taskId ? { ...t, completed: nextDone, completedBy } : t))
        );
        return;
      }

      if (mode === 'firebase' && activeCircleId) {
        const path = `careCircles/${activeCircleId}/careTasks/${taskId}`;
        try {
          await updateDoc(doc(db, 'careCircles', activeCircleId, 'careTasks', taskId), {
            completed: nextDone,
            completedBy: completedBy.slice(0, 100),
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, path);
        }
      }
    },
    [careTasks, mode, activeCircleId, userAccount?.displayName]
  );

  const deleteCareTask = useCallback(
    async (taskId: string) => {
      if (mode === 'demo') {
        setCareTasks((prev) => prev.filter((t) => t.id !== taskId));
        return;
      }
      if (mode === 'firebase' && activeCircleId) {
        const path = `careCircles/${activeCircleId}/careTasks/${taskId}`;
        try {
          await deleteDoc(doc(db, 'careCircles', activeCircleId, 'careTasks', taskId));
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, path);
        }
      }
    },
    [mode, activeCircleId]
  );

  // Notifications & Reminder Check
  const sendTestNotification = useCallback(
    async (email: string) => {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (mode === 'firebase' && firebaseUser) {
        headers.Authorization = `Bearer ${await firebaseUser.getIdToken()}`;
      }

      type TestNotifPayload = {
        title: string;
        message: string;
        deliveryMode: NotificationItem['deliveryMode'];
        emailTarget: string;
        delivered: boolean;
        timestamp: string;
        error?: string;
      };
      let json: TestNotifPayload | null = null;
      try {
        const res = await fetch('/api/notifications/test', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            recipientEmail: email,
            elderlyName: activeCircle?.elderlyName || 'CareCircle',
            demoMode: mode === 'demo',
          }),
        });
        const parsed = await safeParseJson<TestNotifPayload>(res);
        json = parsed;
        if (!res.ok && parsed) {
          throw new Error(parsed.error || 'Failed to send test notification');
        }
      } catch (err) {
        if (err instanceof Error && err.message && !err.message.includes('Failed to fetch')) {
          throw err;
        }
      }

      if (!json) {
        json = {
          title: 'Test Notification Check',
          message: `Simulated in-app notification logged for ${email || 'In-App Only'}.`,
          deliveryMode: 'simulated_demo',
          emailTarget: email.trim(),
          delivered: false,
          timestamp: new Date().toISOString(),
        };
      }

      const notifId = makeId('notif');
      if (mode === 'demo') {
        setNotifications((prev) => [
          {
            id: notifId,
            eventType: 'test_email',
            title: json.title,
            message: json.message,
            deliveryMode: json.deliveryMode,
            emailTarget: json.emailTarget || '',
            read: false,
            createdBy: currentUid,
            createdAt: json.timestamp,
          },
          ...prev,
        ]);
      } else if (mode === 'firebase' && activeCircleId && currentUid) {
        const path = `careCircles/${activeCircleId}/notifications/${notifId}`;
        try {
          await setDoc(doc(db, 'careCircles', activeCircleId, 'notifications', notifId), {
            id: notifId,
            eventType: 'test_email',
            title: String(json.title).slice(0, 160),
            message: String(json.message).slice(0, 600),
            deliveryMode: json.deliveryMode,
            emailTarget: String(json.emailTarget || '').slice(0, 254),
            read: false,
            createdBy: currentUid,
            createdAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, path);
        }
      }
      notifyToast(
        'info',
        json.delivered
          ? 'Real test email sent via Resend!'
          : 'Simulated test notification logged (no Resend API key configured).'
      );
    },
    [mode, firebaseUser, activeCircle?.elderlyName, currentUid, activeCircleId, notifyToast]
  );

  const runReminderCheck = useCallback(
    async (options?: { silent?: boolean }): Promise<{
      missedCount: number;
      upcomingCount: number;
      apptCount: number;
    }> => {
      const todayKey = getTodayDateKey();
      const now = new Date();
      const nowMinutes = now.getHours() * 60 + now.getMinutes();

      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (mode === 'firebase' && firebaseUser) {
        headers.Authorization = `Bearer ${await firebaseUser.getIdToken()}`;
      }

      const recipientEmails = [
        userPrivate?.email,
        ...members.map((m) => m.notifyEmail),
      ].filter((e): e is string => Boolean(e && e.includes('@')));

      type MissedDoseEntry = {
        medicationId: string;
        medicationName: string;
        dosage: string;
        scheduledTime: string;
        gracePeriodMinutes: number;
      };
      type UpcomingDoseEntry = {
        medicationId: string;
        medicationName: string;
        dosage: string;
        scheduledTime: string;
        minutesUntil: number;
      };
      type GeneratedNotifEntry = {
        eventType: NotificationItem['eventType'];
        title: string;
        message: string;
        deliveryMode: NotificationItem['deliveryMode'];
        emailTarget: string;
      };
      type ReminderPayload = {
        newlyMissed?: MissedDoseEntry[];
        upcomingDoses?: UpcomingDoseEntry[];
        appointmentReminders?: string[];
        notifications?: GeneratedNotifEntry[];
        error?: string;
      };
      let json: ReminderPayload | null = null;

      try {
        const res = await fetch('/api/reminders/process', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            demoMode: mode === 'demo',
            elderlyName: activeCircle?.elderlyName || 'Patient',
            recipientEmails,
            preferences: {
              notifyUpcomingDose: userPrivate?.notifyUpcomingDose ?? true,
              notifyMissedDose: userPrivate?.notifyMissedDose ?? true,
              notifyAppointment: userPrivate?.notifyAppointment ?? true,
              emailAlertsEnabled: userPrivate?.emailAlertsEnabled ?? true,
            },
            dateKey: todayKey,
            nowMinutes,
            medications: medications.map((m) => ({
              id: m.id,
              name: m.name,
              dosage: m.dosage,
              times: m.times,
              startDate: m.startDate,
              endDate: m.endDate,
              gracePeriodMinutes: m.gracePeriodMinutes,
              archived: m.archived,
            })),
            logs: medicationLogs.map((l) => ({
              medicationId: l.medicationId,
              dateKey: l.dateKey,
              scheduledTime: l.scheduledTime,
              status: l.status,
            })),
            appointments: appointments.map((a) => ({
              id: a.id,
              doctorName: a.doctorName,
              clinicName: a.clinicName,
              dateTime: a.dateTime,
              status: a.status,
              reminderSent: a.reminderSent,
            })),
          }),
        });
        const parsed = await safeParseJson<ReminderPayload>(res);
        json = parsed;
        if (!res.ok && parsed) {
          throw new Error(parsed.error || 'Reminder check failed');
        }
      } catch (err) {
        if (err instanceof Error && err.message && !err.message.includes('Failed to fetch')) {
          throw err;
        }
      }

      // Client-side fallback when deployed as a static site (e.g., GitHub Pages)
      if (!json) {
        const logSet = new Set(
          medicationLogs
            .filter((l) => l.dateKey === todayKey)
            .map((l) => `${l.medicationId}__${l.scheduledTime}`)
        );
        const fallbackMissed: MissedDoseEntry[] = [];
        const fallbackUpcoming: UpcomingDoseEntry[] = [];
        const fallbackNotifs: GeneratedNotifEntry[] = [];

        for (const med of medications) {
          if (med.archived || med.startDate > todayKey || (med.endDate && med.endDate < todayKey)) continue;
          const grace = Math.max(5, Number(med.gracePeriodMinutes || 60));
          for (const timeStr of med.times) {
            const [hh, mm] = timeStr.split(':').map(Number);
            if (Number.isNaN(hh) || Number.isNaN(mm)) continue;
            const schedMins = hh * 60 + mm;
            if (logSet.has(`${med.id}__${timeStr}`)) continue;
            if (nowMinutes > schedMins + grace) {
              fallbackMissed.push({
                medicationId: med.id,
                medicationName: med.name,
                dosage: med.dosage,
                scheduledTime: timeStr,
                gracePeriodMinutes: grace,
              });
              if (userPrivate?.notifyMissedDose ?? true) {
                fallbackNotifs.push({
                  eventType: 'missed_dose',
                  title: `Missed Dose Alert: ${med.name} (${timeStr})`,
                  message: `${activeCircle?.elderlyName || 'Patient'} has not logged ${med.name} (${med.dosage}) scheduled at ${timeStr} after the ${grace}-minute grace period.`,
                  deliveryMode: 'in_app',
                  emailTarget: recipientEmails[0] || '',
                });
              }
            } else if (schedMins >= nowMinutes && schedMins - nowMinutes <= 45) {
              const minsUntil = schedMins - nowMinutes;
              fallbackUpcoming.push({
                medicationId: med.id,
                medicationName: med.name,
                dosage: med.dosage,
                scheduledTime: timeStr,
                minutesUntil: minsUntil,
              });
              if (userPrivate?.notifyUpcomingDose ?? true) {
                fallbackNotifs.push({
                  eventType: 'upcoming_dose',
                  title: `Upcoming Dose: ${med.name} at ${timeStr}`,
                  message: `${med.name} (${med.dosage}) is due in ${minsUntil} minutes.`,
                  deliveryMode: 'in_app',
                  emailTarget: '',
                });
              }
            }
          }
        }

        const nowMs = Date.now();
        const fallbackAppts = appointments
          .filter((a) => {
            if (a.status !== 'upcoming' || a.reminderSent) return false;
            const diffHours = (new Date(a.dateTime).getTime() - nowMs) / 3600000;
            return diffHours > 0 && diffHours <= 24;
          })
          .map((a) => {
            if (userPrivate?.notifyAppointment ?? true) {
              fallbackNotifs.push({
                eventType: 'appointment_reminder',
                title: `Upcoming Appointment: ${a.doctorName}`,
                message: `Reminder for ${activeCircle?.elderlyName || 'Patient'}: Visit with ${a.doctorName} at ${a.clinicName}.`,
                deliveryMode: 'in_app',
                emailTarget: recipientEmails[0] || '',
              });
            }
            return a.id;
          });

        json = {
          newlyMissed: fallbackMissed,
          upcomingDoses: fallbackUpcoming,
          appointmentReminders: fallbackAppts,
          notifications: fallbackNotifs,
        };
      }

      const newlyMissed = json.newlyMissed || [];
      const appointmentReminderIds = json.appointmentReminders || [];

      const existingNotifTitlesToday = new Set(
        notifications
          .filter((n) => {
            const ms = getTimestampMs(n.createdAt);
            if (!ms) return true;
            const d = new Date(ms);
            const dk = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
            return dk === todayKey;
          })
          .map((n) => n.title)
      );

      const generatedNotifs = (json.notifications || []).filter((n) => !existingNotifTitlesToday.has(n.title));

      // Persist newly missed dose logs (after grace period), appointment reminderSent flags, and notifications
      if (mode === 'demo') {
        if (newlyMissed.length > 0 && permissions.canLogDoses) {
          const missedLogs: MedicationLog[] = newlyMissed.map((m) => ({
            id: `log_${m.medicationId}_${todayKey}_${m.scheduledTime.replace(':', '')}`,
            medicationId: m.medicationId,
            medicationName: m.medicationName,
            dosage: m.dosage,
            dateKey: todayKey,
            scheduledTime: m.scheduledTime,
            status: 'missed',
            recordedByUid: 'system',
            recordedByName: 'Reminder Engine',
            recordedByRole: 'system',
            notes: `Auto-recorded after ${m.gracePeriodMinutes}m grace period`,
            recordedAt: new Date().toISOString(),
          }));
          setMedicationLogs((prev) => [...missedLogs, ...prev]);
        }

        if (appointmentReminderIds.length > 0) {
          const idSet = new Set(appointmentReminderIds);
          setAppointments((prev) =>
            prev.map((a) => (idSet.has(a.id) ? { ...a, reminderSent: true } : a))
          );
        }

        if (generatedNotifs.length > 0) {
          const items: NotificationItem[] = generatedNotifs.map((n) => ({
            id: makeId('notif'),
            ...n,
            read: false,
            createdBy: currentUid || 'system',
            createdAt: new Date().toISOString(),
          }));
          setNotifications((prev) => [...items, ...prev]);
        }
      } else if (mode === 'firebase' && activeCircleId && currentUid) {
        try {
          if (permissions.canLogDoses) {
            for (const m of newlyMissed) {
              const logId = `log_${m.medicationId}_${todayKey}_${m.scheduledTime.replace(':', '')}`;
              const logRef = doc(db, 'careCircles', activeCircleId, 'medicationLogs', logId);
              const existingSnap = await getDoc(logRef);
              if (!existingSnap.exists()) {
                await setDoc(logRef, {
                  id: logId,
                  medicationId: m.medicationId,
                  medicationName: m.medicationName.slice(0, 120),
                  dosage: m.dosage.slice(0, 80),
                  dateKey: todayKey,
                  scheduledTime: m.scheduledTime,
                  status: 'missed',
                  recordedByUid: currentUid,
                  recordedByName: `${userAccount?.displayName || 'System'} (Reminder Check)`.slice(0, 100),
                  recordedByRole: 'system',
                  notes: `Recorded after ${m.gracePeriodMinutes}m grace period`,
                  recordedAt: serverTimestamp(),
                  createdAt: serverTimestamp(),
                });
              }
            }
          }
          if (permissions.canManageAppointments) {
            for (const apptId of appointmentReminderIds) {
              await updateDoc(doc(db, 'careCircles', activeCircleId, 'appointments', apptId), {
                reminderSent: true,
                updatedAt: serverTimestamp(),
              });
            }
          }
          for (const n of generatedNotifs) {
            const notifId = makeId('notif');
            await setDoc(doc(db, 'careCircles', activeCircleId, 'notifications', notifId), {
              id: notifId,
              eventType: n.eventType,
              title: n.title.slice(0, 160),
              message: n.message.slice(0, 600),
              deliveryMode: n.deliveryMode,
              emailTarget: n.emailTarget.slice(0, 254),
              read: false,
              createdBy: currentUid,
              createdAt: serverTimestamp(),
            });
          }
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `careCircles/${activeCircleId}/notifications`);
        }
      }

      const missedCount = newlyMissed.length;
      const upcomingCount = (json.upcomingDoses || []).length;
      const apptCount = appointmentReminderIds.length;

      if (!options?.silent || missedCount > 0 || apptCount > 0) {
        notifyToast(
          missedCount > 0 ? 'error' : 'info',
          `Reminder check: ${missedCount} missed (post-grace), ${upcomingCount} upcoming doses, ${apptCount} appointment alerts.`
        );
      }

      return { missedCount, upcomingCount, apptCount };
    },
    [
      mode,
      firebaseUser,
      userPrivate,
      members,
      activeCircle?.elderlyName,
      medications,
      medicationLogs,
      appointments,
      notifications,
      currentUid,
      activeCircleId,
      permissions.canLogDoses,
      permissions.canManageAppointments,
      userAccount?.displayName,
      notifyToast,
    ]
  );

  const markNotificationRead = useCallback(
    async (notifId: string) => {
      if (mode === 'demo') {
        setNotifications((prev) => prev.map((n) => (n.id === notifId ? { ...n, read: true } : n)));
        return;
      }
      if (mode === 'firebase' && activeCircleId) {
        const path = `careCircles/${activeCircleId}/notifications/${notifId}`;
        try {
          await updateDoc(doc(db, 'careCircles', activeCircleId, 'notifications', notifId), {
            read: true,
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, path);
        }
      }
    },
    [mode, activeCircleId]
  );

  const value: CareCircleContextValue = {
    mode,
    authReady,
    firebaseUser,
    currentPage,
    setCurrentPage,
    userAccount,
    userPrivate,
    userCircles,
    activeCircle,
    members,
    medications,
    medicationLogs,
    appointments,
    careTasks,
    notifications,
    activityLogs,
    permissions,
    firestoreSynced,
    emailProviderStatus,
    toasts,
    dismissToast,
    notifyToast,
    language,
    theme,
    highContrast,
    fontScale,
    voiceEnabled,
    updatePreferences,
    updateNotificationPrefs,
    signInWithGoogle,
    enterDemoSandbox,
    switchDemoRole,
    logout,
    switchActiveCircle,
    createCareCircle,
    updateCareCircleProfile,
    createInvitation,
    redeemInvitation,
    updateMemberPermissions,
    removeMember,
    saveMedication,
    archiveMedication,
    deleteMedication,
    recordDose,
    revertDoseLog,
    loadSampleSchedule,
    saveAppointment,
    updateAppointmentStatus,
    deleteAppointment,
    addCareTask,
    toggleCareTask,
    deleteCareTask,
    sendTestNotification,
    runReminderCheck,
    markNotificationRead,
  };

  return <CareCircleContext.Provider value={value}>{children}</CareCircleContext.Provider>;
};

export function useCareCircle(): CareCircleContextValue {
  const ctx = useContext(CareCircleContext);
  if (!ctx) throw new Error('useCareCircle must be used inside CareCircleProvider');
  return ctx;
}
