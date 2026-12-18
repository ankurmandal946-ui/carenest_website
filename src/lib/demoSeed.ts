import type {
  ActivityLog,
  Appointment,
  CareCircleProfile,
  CareTask,
  CircleMember,
  DemoInvitationRecord,
  Medication,
  MedicationLog,
  NotificationItem,
  UserRole,
} from '../types/carecircle';
import { formatDateKey } from './scheduleUtils';
import avatarElderlyMartha from '../assets/images/avatar_elderly_martha_1794728031452.jpg';
import avatarFamilyRohan from '../assets/images/avatar_family_rohan_1794728030623.jpg';
import avatarCaregiverPriya from '../assets/images/avatar_caregiver_priya_1794728030527.jpg';

export const DEMO_AVATARS = {
  elderly: avatarElderlyMartha,
  family: avatarFamilyRohan,
  caregiver: avatarCaregiverPriya,
};

export const DEMO_USERS: Record<
  UserRole,
  { uid: string; displayName: string; email: string; relation: string; avatarUrl: string }
> = {
  elderly: {
    uid: 'demo-elderly-martha',
    displayName: 'Martha Sen',
    email: 'martha.sen.demo@carecircle.local',
    relation: 'Self (Patient)',
    avatarUrl: DEMO_AVATARS.elderly,
  },
  family: {
    uid: 'demo-family-rohan',
    displayName: 'Rohan Sen',
    email: 'rohan.sen.demo@carecircle.local',
    relation: 'Son (Remote Family)',
    avatarUrl: DEMO_AVATARS.family,
  },
  caregiver: {
    uid: 'demo-caregiver-sarah',
    displayName: 'Sarah Nair',
    email: 'sarah.nair.demo@carecircle.local',
    relation: 'Home Care Nurse',
    avatarUrl: DEMO_AVATARS.caregiver,
  },
};

export function createDemoSeedData(): {
  profile: CareCircleProfile;
  members: CircleMember[];
  medications: Medication[];
  logs: MedicationLog[];
  appointments: Appointment[];
  tasks: CareTask[];
  notifications: NotificationItem[];
  activityLogs: ActivityLog[];
  invitations: DemoInvitationRecord[];
} {
  const now = new Date();
  const todayKey = formatDateKey(now);

  const dayOffset = (offset: number) => {
    const d = new Date(now);
    d.setDate(now.getDate() + offset);
    return formatDateKey(d);
  };

  const isoOffsetHours = (hours: number) => {
    return new Date(now.getTime() + hours * 3600 * 1000).toISOString();
  };

  const profile: CareCircleProfile = {
    id: 'demo-circle-sen',
    ownerId: 'demo-elderly-martha',
    elderlyName: 'Martha Sen',
    elderlyAge: 74,
    bloodGroup: 'O+',
    allergies: 'Penicillin (mild rash)',
    careNotes: 'Prefers warm water with morning tablets; short 15-minute afternoon walk.',
    emergencyContactName: 'Rohan Sen (Son)',
    emergencyContactPhone: '+1 (555) 234-8910',
    emergencyContactRelation: 'Son',
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
  };

  const members: CircleMember[] = [
    {
      uid: 'demo-elderly-martha',
      displayName: 'Martha Sen',
      role: 'elderly',
      relation: 'Self (CareCircle Owner)',
      notifyEmail: 'martha.sen.demo@carecircle.local',
      canEditMedications: true,
      canManageAppointments: true,
      canLogDoses: true,
      inviteCodeHash: '',
      avatarUrl: DEMO_AVATARS.elderly,
      joinedAt: isoOffsetHours(-24 * 30),
    },
    {
      uid: 'demo-family-rohan',
      displayName: 'Rohan Sen',
      role: 'family',
      relation: 'Son (Lives in Boston)',
      notifyEmail: 'rohan.sen.demo@carecircle.local',
      canEditMedications: false,
      canManageAppointments: true,
      canLogDoses: false,
      inviteCodeHash: 'demo-hash-rohan',
      avatarUrl: DEMO_AVATARS.family,
      joinedAt: isoOffsetHours(-24 * 28),
    },
    {
      uid: 'demo-caregiver-sarah',
      displayName: 'Sarah Nair',
      role: 'caregiver',
      relation: 'Assigned Caregiver',
      notifyEmail: 'sarah.nair.demo@carecircle.local',
      canEditMedications: true,
      canManageAppointments: true,
      canLogDoses: true,
      inviteCodeHash: 'demo-hash-sarah',
      avatarUrl: DEMO_AVATARS.caregiver,
      joinedAt: isoOffsetHours(-24 * 20),
    },
  ];

  const medications: Medication[] = [
    {
      id: 'med-amlodipine',
      name: 'Amlodipine',
      dosage: '5 mg (1 tablet)',
      frequency: 'once_daily',
      times: ['08:00'],
      startDate: dayOffset(-30),
      endDate: '',
      instructions: 'Take with a full glass of water after breakfast.',
      prescribingDoctor: 'Dr. Kavita Rao',
      gracePeriodMinutes: 60,
      archived: false,
      createdBy: 'demo-elderly-martha',
    },
    {
      id: 'med-metformin',
      name: 'Metformin',
      dosage: '500 mg (1 tablet)',
      frequency: 'twice_daily',
      times: ['08:30', '20:00'],
      startDate: dayOffset(-30),
      endDate: '',
      instructions: 'Take immediately with morning and evening meals.',
      prescribingDoctor: 'Dr. Arvind Mehta',
      gracePeriodMinutes: 60,
      archived: false,
      createdBy: 'demo-caregiver-sarah',
    },
    {
      id: 'med-atorvastatin',
      name: 'Atorvastatin',
      dosage: '10 mg (1 tablet)',
      frequency: 'once_daily',
      times: ['21:30'],
      startDate: dayOffset(-25),
      endDate: '',
      instructions: 'Take at bedtime as prescribed.',
      prescribingDoctor: 'Dr. Kavita Rao',
      gracePeriodMinutes: 60,
      archived: false,
      createdBy: 'demo-elderly-martha',
    },
    {
      id: 'med-vitd3',
      name: 'Vitamin D3',
      dosage: '1000 IU (1 softgel)',
      frequency: 'once_daily',
      times: ['13:00'],
      startDate: dayOffset(-20),
      endDate: '',
      instructions: 'Take after lunch.',
      prescribingDoctor: 'Dr. Arvind Mehta',
      gracePeriodMinutes: 90,
      archived: false,
      createdBy: 'demo-caregiver-sarah',
    },
  ];

  // Create realistic 7-day history + today's morning dose taken
  const logs: MedicationLog[] = [
    {
      id: 'log-today-1',
      medicationId: 'med-amlodipine',
      medicationName: 'Amlodipine',
      dosage: '5 mg (1 tablet)',
      dateKey: todayKey,
      scheduledTime: '08:00',
      status: 'taken',
      recordedByUid: 'demo-elderly-martha',
      recordedByName: 'Martha Sen',
      recordedByRole: 'elderly',
      notes: 'Taken after oatmeal breakfast',
      recordedAt: `${todayKey}T08:12:00.000Z`,
    },
  ];

  for (let d = 1; d <= 6; d++) {
    const dk = dayOffset(-d);
    logs.push(
      {
        id: `log-aml-${d}`,
        medicationId: 'med-amlodipine',
        medicationName: 'Amlodipine',
        dosage: '5 mg (1 tablet)',
        dateKey: dk,
        scheduledTime: '08:00',
        status: 'taken',
        recordedByUid: 'demo-elderly-martha',
        recordedByName: 'Martha Sen',
        recordedByRole: 'elderly',
        notes: '',
        recordedAt: `${dk}T08:15:00.000Z`,
      },
      {
        id: `log-met-am-${d}`,
        medicationId: 'med-metformin',
        medicationName: 'Metformin',
        dosage: '500 mg (1 tablet)',
        dateKey: dk,
        scheduledTime: '08:30',
        status: 'taken',
        recordedByUid: 'demo-caregiver-sarah',
        recordedByName: 'Sarah Nair',
        recordedByRole: 'caregiver',
        notes: '',
        recordedAt: `${dk}T08:38:00.000Z`,
      },
      {
        id: `log-vitd-${d}`,
        medicationId: 'med-vitd3',
        medicationName: 'Vitamin D3',
        dosage: '1000 IU (1 softgel)',
        dateKey: dk,
        scheduledTime: '13:00',
        status: d === 3 ? 'skipped' : 'taken',
        recordedByUid: 'demo-elderly-martha',
        recordedByName: 'Martha Sen',
        recordedByRole: 'elderly',
        notes: d === 3 ? 'Light lunch, skipped supplement' : '',
        recordedAt: `${dk}T13:10:00.000Z`,
      },
      {
        id: `log-met-pm-${d}`,
        medicationId: 'med-metformin',
        medicationName: 'Metformin',
        dosage: '500 mg (1 tablet)',
        dateKey: dk,
        scheduledTime: '20:00',
        status: d === 2 || d === 5 ? 'missed' : 'taken',
        recordedByUid: d === 2 || d === 5 ? 'system' : 'demo-elderly-martha',
        recordedByName: d === 2 || d === 5 ? 'Reminder System' : 'Martha Sen',
        recordedByRole: d === 2 || d === 5 ? 'system' : 'elderly',
        notes: d === 2 || d === 5 ? 'Grace period expired' : '',
        recordedAt: `${dk}T21:05:00.000Z`,
      },
      {
        id: `log-ator-${d}`,
        medicationId: 'med-atorvastatin',
        medicationName: 'Atorvastatin',
        dosage: '10 mg (1 tablet)',
        dateKey: dk,
        scheduledTime: '21:30',
        status: 'taken',
        recordedByUid: 'demo-elderly-martha',
        recordedByName: 'Martha Sen',
        recordedByRole: 'elderly',
        notes: '',
        recordedAt: `${dk}T21:35:00.000Z`,
      }
    );
  }

  const appointments: Appointment[] = [
    {
      id: 'appt-cardio',
      doctorName: 'Dr. Kavita Rao',
      specialization: 'Cardiology',
      clinicName: 'Mercy Heart & Senior Wellness Clinic',
      dateTime: isoOffsetHours(30).slice(0, 16),
      notes: 'Bring 7-day blood pressure notebook and medication list.',
      status: 'upcoming',
      reminderSent: false,
      createdBy: 'demo-family-rohan',
    },
    {
      id: 'appt-endo',
      doctorName: 'Dr. Arvind Mehta',
      specialization: 'Endocrinology',
      clinicName: 'Oakwood Medical Center, Suite 4B',
      dateTime: isoOffsetHours(24 * 6).slice(0, 16),
      notes: 'Quarterly HbA1c lab follow-up.',
      status: 'upcoming',
      reminderSent: false,
      createdBy: 'demo-caregiver-sarah',
    },
    {
      id: 'appt-past',
      doctorName: 'Dr. Priya Deshmukh',
      specialization: 'Ophthalmology',
      clinicName: 'ClearView Eye Care',
      dateTime: isoOffsetHours(-24 * 9).slice(0, 16),
      notes: 'Annual vision check completed; glasses prescription unchanged.',
      status: 'completed',
      reminderSent: true,
      createdBy: 'demo-elderly-martha',
    },
  ];

  const tasks: CareTask[] = [
    {
      id: 'task-1',
      title: 'Refill Metformin 500 mg prescription',
      notes: 'Pharmacy confirmed ready for pickup by Friday.',
      category: 'task',
      completed: false,
      completedBy: '',
      dueDate: dayOffset(2),
      createdBy: 'demo-family-rohan',
      createdByName: 'Rohan Sen',
      createdAt: isoOffsetHours(-18),
    },
    {
      id: 'task-2',
      title: 'Morning vitals & hydration check',
      notes: 'Blood pressure 124/78 mmHg. Drank 2 glasses of water and enjoyed breakfast.',
      category: 'care_log',
      completed: true,
      completedBy: 'Sarah Nair',
      dueDate: todayKey,
      createdBy: 'demo-caregiver-sarah',
      createdByName: 'Sarah Nair',
      createdAt: isoOffsetHours(-3),
    },
  ];

  const notifications: NotificationItem[] = [
    {
      id: 'notif-1',
      eventType: 'appointment_reminder',
      title: 'Upcoming Cardiology Visit',
      message: 'Dr. Kavita Rao appointment at Mercy Heart & Senior Wellness Clinic is coming up soon.',
      deliveryMode: 'simulated_demo',
      emailTarget: 'rohan.sen.demo@carecircle.local',
      read: false,
      createdBy: 'demo-family-rohan',
      createdAt: isoOffsetHours(-4),
    },
    {
      id: 'notif-2',
      eventType: 'caregiver_update',
      title: 'Caregiver Morning Visit Logged',
      message: 'Sarah Nair recorded morning vitals and breakfast medication support.',
      deliveryMode: 'in_app',
      emailTarget: '',
      read: true,
      createdBy: 'demo-caregiver-sarah',
      createdAt: isoOffsetHours(-3),
    },
  ];

  const activityLogs: ActivityLog[] = [
    {
      id: 'act-1',
      actorUid: 'demo-elderly-martha',
      actorName: 'Martha Sen',
      actorRole: 'elderly',
      action: 'Marked Dose Taken',
      targetName: 'Amlodipine 5 mg (08:00)',
      details: 'Recorded after oatmeal breakfast',
      createdAt: `${todayKey}T08:12:00.000Z`,
    },
    {
      id: 'act-2',
      actorUid: 'demo-caregiver-sarah',
      actorName: 'Sarah Nair',
      actorRole: 'caregiver',
      action: 'Logged Daily Care Note',
      targetName: 'Morning vitals & hydration check',
      details: 'BP 124/78 mmHg; routine steady',
      createdAt: isoOffsetHours(-3),
    },
    {
      id: 'act-3',
      actorUid: 'demo-family-rohan',
      actorName: 'Rohan Sen',
      actorRole: 'family',
      action: 'Scheduled Appointment',
      targetName: 'Dr. Kavita Rao (Cardiology)',
      details: 'Added note to bring BP notebook',
      createdAt: isoOffsetHours(-20),
    },
  ];

  return {
    profile,
    members,
    medications,
    logs,
    appointments,
    tasks,
    notifications,
    activityLogs,
    invitations: [],
  };
}
