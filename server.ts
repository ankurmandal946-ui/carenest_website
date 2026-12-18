import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';

interface FirebaseAppletConfig {
  projectId: string;
  appId: string;
  apiKey: string;
  authDomain: string;
  firestoreDatabaseId: string;
}

function loadFirebaseConfig(): FirebaseAppletConfig | null {
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (!fs.existsSync(configPath)) return null;
    const raw = fs.readFileSync(configPath, 'utf-8');
    return JSON.parse(raw) as FirebaseAppletConfig;
  } catch (err) {
    console.error('Failed to read firebase-applet-config.json:', err);
    return null;
  }
}

const firebaseConfig = loadFirebaseConfig();

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY || '',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

interface VerifiedUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  displayName: string;
}

async function verifyFirebaseIdToken(authHeader?: string): Promise<VerifiedUser | null> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const idToken = authHeader.slice('Bearer '.length).trim();
  if (!idToken || !firebaseConfig?.apiKey) return null;

  try {
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${firebaseConfig.apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      users?: Array<{
        localId: string;
        email?: string;
        emailVerified?: boolean;
        displayName?: string;
      }>;
    };
    const u = data.users?.[0];
    if (!u || !u.localId) return null;
    return {
      uid: u.localId,
      email: u.email || '',
      emailVerified: Boolean(u.emailVerified),
      displayName: u.displayName || u.email?.split('@')[0] || 'CareCircle User',
    };
  } catch {
    return null;
  }
}

function firestoreBaseUrl(): string {
  if (!firebaseConfig) throw new Error('Firebase is not configured');
  return `https://firestore.googleapis.com/v1/projects/${firebaseConfig.projectId}/databases/${firebaseConfig.firestoreDatabaseId}/documents`;
}

type FsValue =
  | { stringValue: string }
  | { integerValue: string }
  | { booleanValue: boolean }
  | { timestampValue: string }
  | { nullValue: null }
  | { arrayValue: { values: FsValue[] } };

function toFsValue(val: unknown): FsValue {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') return { integerValue: String(Math.trunc(val)) };
  if (val instanceof Date) return { timestampValue: val.toISOString() };
  if (Array.isArray(val)) return { arrayValue: { values: val.map(toFsValue) } };
  return { stringValue: String(val) };
}

function fromFsValue(val: Record<string, unknown> | undefined): unknown {
  if (!val) return undefined;
  if ('stringValue' in val) return val.stringValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('booleanValue' in val) return Boolean(val.booleanValue);
  if ('timestampValue' in val) return val.timestampValue;
  if ('nullValue' in val) return null;
  if ('arrayValue' in val) {
    const arr = val.arrayValue as { values?: Array<Record<string, unknown>> };
    return (arr.values || []).map(fromFsValue);
  }
  return undefined;
}

function fromFsDoc(doc: { name?: string; fields?: Record<string, Record<string, unknown>> }): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (doc.fields) {
    for (const [k, v] of Object.entries(doc.fields)) {
      out[k] = fromFsValue(v);
    }
  }
  return out;
}

async function fsGetDoc(docPath: string, idToken: string): Promise<Record<string, unknown> | null> {
  const url = `${firestoreBaseUrl()}/${docPath}`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${idToken}` },
  });
  if (res.status === 404) return null;
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Firestore read failed (${res.status}): ${errText}`);
  }
  const json = (await res.json()) as { name?: string; fields?: Record<string, Record<string, unknown>> };
  return fromFsDoc(json);
}

async function fsCommit(writes: unknown[], idToken: string): Promise<void> {
  if (!firebaseConfig) throw new Error('Firebase is not configured');
  const url = `https://firestore.googleapis.com/v1/projects/${firebaseConfig.projectId}/databases/${firebaseConfig.firestoreDatabaseId}/documents:commit`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ writes }),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Firestore commit failed (${res.status}): ${errText}`);
  }
}

function docName(docPath: string): string {
  if (!firebaseConfig) throw new Error('Firebase is not configured');
  return `projects/${firebaseConfig.projectId}/databases/${firebaseConfig.firestoreDatabaseId}/documents/${docPath}`;
}

function sha256Hex(input: string): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

function generateInviteCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(8);
  let part1 = '';
  let part2 = '';
  for (let i = 0; i < 4; i++) {
    part1 += alphabet[bytes[i] % alphabet.length];
    part2 += alphabet[bytes[i + 4] % alphabet.length];
  }
  return `CC-${part1}-${part2}`;
}

function normalizeInviteCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/\s+/g, '');
}

interface EmailSendResult {
  delivered: boolean;
  mode: 'real_email' | 'simulated_demo';
  provider: 'resend' | 'simulated';
  providerId?: string;
  note: string;
}

async function sendEmailViaAdapter(params: {
  to: string;
  subject: string;
  text: string;
  html?: string;
}): Promise<EmailSendResult> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const fromEmail = process.env.RESEND_FROM_EMAIL?.trim() || 'CareCircle <onboarding@resend.dev>';

  if (!apiKey) {
    return {
      delivered: false,
      mode: 'simulated_demo',
      provider: 'simulated',
      note: 'RESEND_API_KEY is not configured. Notification logged in Demonstration Mode.',
    };
  }

  if (!params.to || !params.to.includes('@')) {
    return {
      delivered: false,
      mode: 'simulated_demo',
      provider: 'simulated',
      note: 'No valid recipient email address provided; logged locally.',
    };
  }

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [params.to],
        subject: params.subject,
        text: params.text,
        html: params.html || `<p>${params.text.replace(/\n/g, '<br/>')}</p>`,
      }),
    });

    if (!res.ok) {
      const errBody = await res.text();
      return {
        delivered: false,
        mode: 'simulated_demo',
        provider: 'resend',
        note: `Resend rejected request (${res.status}): ${errBody}. Logged in fallback history.`,
      };
    }

    const json = (await res.json()) as { id?: string };
    return {
      delivered: true,
      mode: 'real_email',
      provider: 'resend',
      providerId: json.id,
      note: `Email delivered via Resend (${json.id || 'ok'}).`,
    };
  } catch (err) {
    return {
      delivered: false,
      mode: 'simulated_demo',
      provider: 'resend',
      note: `Resend network error: ${err instanceof Error ? err.message : 'Unknown error'}`,
    };
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  // ── Health & Email Provider Status ───────────────────────────────────
  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      firebaseConfigured: Boolean(firebaseConfig),
      emailProvider: process.env.RESEND_API_KEY ? 'resend' : 'simulated_demo',
      aiConfigured: Boolean(process.env.GEMINI_API_KEY),
    });
  });

  app.get('/api/email/status', (_req, res) => {
    const configured = Boolean(process.env.RESEND_API_KEY?.trim());
    res.json({
      configured,
      provider: configured ? 'resend' : 'simulated_demo',
      fromEmail: configured
        ? process.env.RESEND_FROM_EMAIL || 'CareCircle <onboarding@resend.dev>'
        : 'Demo Notification Simulator',
    });
  });

  // ── Secure Invitation Creation (SHA-256 hashed on server) ────────────
  app.post('/api/invitations/create', async (req, res) => {
    try {
      const { circleId, elderlyName, role, relation, canEditMedications, canManageAppointments, canLogDoses, expiresHours, demoMode } =
        req.body as {
          circleId?: string;
          elderlyName?: string;
          role?: 'family' | 'caregiver';
          relation?: string;
          canEditMedications?: boolean;
          canManageAppointments?: boolean;
          canLogDoses?: boolean;
          expiresHours?: number;
          demoMode?: boolean;
        };

      if (!circleId || !role || !['family', 'caregiver'].includes(role)) {
        res.status(400).json({ error: 'Valid circleId and role (family or caregiver) are required.' });
        return;
      }

      const hours = Math.min(Math.max(Number(expiresHours || 48), 1), 168);
      const code = generateInviteCode();
      const codeHash = sha256Hex(normalizeInviteCode(code));
      const expiresAt = new Date(Date.now() + hours * 3600 * 1000);

      if (demoMode) {
        res.json({
          code,
          codeHash,
          circleId,
          role,
          relation: relation || (role === 'caregiver' ? 'Caregiver' : 'Family Member'),
          expiresAt: expiresAt.toISOString(),
          mode: 'demo',
        });
        return;
      }

      const authHeader = req.headers.authorization;
      const user = await verifyFirebaseIdToken(authHeader);
      if (!user || !user.emailVerified) {
        res.status(401).json({ error: 'Verified authentication is required to create an invitation.' });
        return;
      }

      const idToken = authHeader!.slice('Bearer '.length).trim();
      const circle = await fsGetDoc(`careCircles/${circleId}`, idToken);
      if (!circle) {
        res.status(404).json({ error: 'CareCircle not found or access denied.' });
        return;
      }
      if (circle.ownerId !== user.uid) {
        res.status(403).json({ error: 'Only the CareCircle owner can generate invitations.' });
        return;
      }

      const resolvedElderlyName = String(elderlyName || circle.elderlyName || 'CareCircle Member').slice(0, 100);
      const inviteDocPath = `invitations/${codeHash}`;
      const activityId = `act_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
      const activityPath = `careCircles/${circleId}/activityLogs/${activityId}`;

      await fsCommit(
        [
          {
            update: {
              name: docName(inviteDocPath),
              fields: {
                codeHash: toFsValue(codeHash),
                circleId: toFsValue(circleId),
                elderlyName: toFsValue(resolvedElderlyName),
                role: toFsValue(role),
                relation: toFsValue((relation || '').slice(0, 64)),
                canEditMedications: toFsValue(Boolean(canEditMedications)),
                canManageAppointments: toFsValue(Boolean(canManageAppointments)),
                canLogDoses: toFsValue(canLogDoses !== false),
                createdBy: toFsValue(user.uid),
                expiresAt: toFsValue(expiresAt),
                usedAt: toFsValue(null),
                acceptedBy: toFsValue(null),
              },
            },
            currentDocument: { exists: false },
            updateTransforms: [
              { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
            ],
          },
          {
            update: {
              name: docName(activityPath),
              fields: {
                id: toFsValue(activityId),
                actorUid: toFsValue(user.uid),
                actorName: toFsValue(user.displayName.slice(0, 100)),
                actorRole: toFsValue('elderly'),
                action: toFsValue('Created CareCircle Invitation'),
                targetName: toFsValue(`${role} (${relation || 'Member'})`),
                details: toFsValue(`Single-use hashed invite expires in ${hours}h`),
              },
            },
            currentDocument: { exists: false },
            updateTransforms: [
              { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
            ],
          },
        ],
        idToken
      );

      res.json({
        code,
        codeHash,
        circleId,
        role,
        expiresAt: expiresAt.toISOString(),
        mode: 'firestore',
      });
    } catch (err) {
      console.error('Invitation creation error:', err);
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to create invitation.' });
    }
  });

  // ── Secure Invitation Redemption (Single-Use Atomic Batch) ───────────
  app.post('/api/invitations/redeem', async (req, res) => {
    try {
      const { code, displayName, demoMode } = req.body as {
        code?: string;
        displayName?: string;
        demoMode?: boolean;
      };

      if (!code || !code.trim()) {
        res.status(400).json({ error: 'Invitation passcode is required.' });
        return;
      }

      const normalized = normalizeInviteCode(code);
      const codeHash = sha256Hex(normalized);

      if (demoMode) {
        res.json({
          codeHash,
          status: 'verified_demo',
        });
        return;
      }

      const authHeader = req.headers.authorization;
      const user = await verifyFirebaseIdToken(authHeader);
      if (!user || !user.emailVerified) {
        res.status(401).json({ error: 'Verified Google account required to join a CareCircle.' });
        return;
      }

      const idToken = authHeader!.slice('Bearer '.length).trim();
      const invite = await fsGetDoc(`invitations/${codeHash}`, idToken);

      if (!invite) {
        res.status(404).json({ error: 'Invitation code is invalid or no longer exists.' });
        return;
      }

      if (invite.usedAt !== null && invite.usedAt !== undefined) {
        res.status(410).json({ error: 'This invitation code has already been accepted and cannot be reused.' });
        return;
      }

      const expiresAtStr = String(invite.expiresAt || '');
      if (!expiresAtStr || new Date(expiresAtStr).getTime() <= Date.now()) {
        res.status(410).json({ error: 'This invitation code has expired. Please ask for a fresh invitation.' });
        return;
      }

      const circleId = String(invite.circleId);
      const role = String(invite.role) as 'family' | 'caregiver';
      const relation = String(invite.relation || (role === 'caregiver' ? 'Caregiver' : 'Family Member'));
      const elderlyName = String(invite.elderlyName || 'CareCircle');
      const resolvedName = (displayName || user.displayName).trim().slice(0, 100) || 'Member';
      const activityId = `act_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;

      await fsCommit(
        [
          {
            update: {
              name: docName(`invitations/${codeHash}`),
              fields: {
                codeHash: toFsValue(codeHash),
                circleId: toFsValue(circleId),
                elderlyName: toFsValue(elderlyName),
                role: toFsValue(role),
                relation: toFsValue(relation),
                canEditMedications: toFsValue(Boolean(invite.canEditMedications)),
                canManageAppointments: toFsValue(Boolean(invite.canManageAppointments)),
                canLogDoses: toFsValue(Boolean(invite.canLogDoses)),
                createdBy: toFsValue(String(invite.createdBy)),
                expiresAt: toFsValue(new Date(expiresAtStr)),
                createdAt: toFsValue(new Date(String(invite.createdAt))),
                acceptedBy: toFsValue(user.uid),
              },
            },
            currentDocument: { exists: true },
            updateTransforms: [
              { fieldPath: 'usedAt', setToServerValue: 'REQUEST_TIME' },
            ],
          },
          {
            update: {
              name: docName(`careCircles/${circleId}/members/${user.uid}`),
              fields: {
                uid: toFsValue(user.uid),
                displayName: toFsValue(resolvedName),
                role: toFsValue(role),
                relation: toFsValue(relation),
                notifyEmail: toFsValue(user.email.slice(0, 254)),
                canEditMedications: toFsValue(Boolean(invite.canEditMedications)),
                canManageAppointments: toFsValue(Boolean(invite.canManageAppointments)),
                canLogDoses: toFsValue(Boolean(invite.canLogDoses)),
                inviteCodeHash: toFsValue(codeHash),
              },
            },
            currentDocument: { exists: false },
            updateTransforms: [
              { fieldPath: 'joinedAt', setToServerValue: 'REQUEST_TIME' },
              { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
            ],
          },
          {
            update: {
              name: docName(`users/${user.uid}/circles/${circleId}`),
              fields: {
                circleId: toFsValue(circleId),
                elderlyName: toFsValue(elderlyName),
                role: toFsValue(role),
              },
            },
            updateTransforms: [
              { fieldPath: 'joinedAt', setToServerValue: 'REQUEST_TIME' },
            ],
          },
          {
            update: {
              name: docName(`careCircles/${circleId}/activityLogs/${activityId}`),
              fields: {
                id: toFsValue(activityId),
                actorUid: toFsValue(user.uid),
                actorName: toFsValue(resolvedName),
                actorRole: toFsValue(role),
                action: toFsValue('Joined CareCircle'),
                targetName: toFsValue(elderlyName),
                details: toFsValue(`${resolvedName} joined as ${role} (${relation})`),
              },
            },
            currentDocument: { exists: false },
            updateTransforms: [
              { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
            ],
          },
        ],
        idToken
      );

      res.json({
        circleId,
        elderlyName,
        role,
        relation,
        joined: true,
      });
    } catch (err) {
      console.error('Invitation redemption error:', err);
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to redeem invitation.' });
    }
  });

  // ── Test Email Endpoint ──────────────────────────────────────────────
  app.post('/api/notifications/test', async (req, res) => {
    try {
      const { recipientEmail, elderlyName, demoMode } = req.body as {
        recipientEmail?: string;
        elderlyName?: string;
        demoMode?: boolean;
      };

      if (!demoMode) {
        const user = await verifyFirebaseIdToken(req.headers.authorization);
        if (!user) {
          res.status(401).json({ error: 'Authentication required to send test notifications.' });
          return;
        }
      }

      const targetEmail = (recipientEmail || '').trim();
      const subject = `CareCircle Reminder Test — ${elderlyName || 'Care Network'}`;
      const text = `Hello from CareCircle.\n\nThis is a test notification verifying reminder delivery for ${elderlyName || 'your CareCircle'}.\n\nTogether for Better Elderly Care.`;

      const emailResult = await sendEmailViaAdapter({
        to: targetEmail,
        subject,
        text,
      });

      res.json({
        eventType: 'test_email',
        title: 'Test Notification Check',
        message: `${emailResult.note} Target: ${targetEmail || 'In-App Only'}`,
        deliveryMode: emailResult.mode,
        emailTarget: targetEmail,
        delivered: emailResult.delivered,
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Test notification failed.' });
    }
  });

  // ── Reminder Processing Endpoint (Cron + Manual Trigger) ─────────────
  app.post('/api/reminders/process', async (req, res) => {
    try {
      const cronSecret = process.env.CRON_SECRET?.trim();
      const incomingCron = req.headers['x-cron-secret'];
      const isCronAuthorized = Boolean(cronSecret && incomingCron === cronSecret);

      const {
        demoMode,
        elderlyName,
        recipientEmails,
        preferences,
        dateKey,
        nowMinutes,
        medications,
        logs,
        appointments,
      } = req.body as {
        demoMode?: boolean;
        elderlyName?: string;
        recipientEmails?: string[];
        preferences?: {
          notifyUpcomingDose?: boolean;
          notifyMissedDose?: boolean;
          notifyAppointment?: boolean;
          emailAlertsEnabled?: boolean;
        };
        dateKey?: string;
        nowMinutes?: number;
        medications?: Array<{
          id: string;
          name: string;
          dosage: string;
          times: string[];
          startDate: string;
          endDate?: string;
          gracePeriodMinutes: number;
          archived: boolean;
        }>;
        logs?: Array<{
          medicationId: string;
          dateKey: string;
          scheduledTime: string;
          status: 'taken' | 'missed' | 'skipped';
        }>;
        appointments?: Array<{
          id: string;
          doctorName: string;
          clinicName: string;
          dateTime: string;
          status: string;
          reminderSent: boolean;
        }>;
      };

      if (!demoMode && !isCronAuthorized) {
        const user = await verifyFirebaseIdToken(req.headers.authorization);
        if (!user) {
          res.status(401).json({ error: 'Authentication or valid CRON_SECRET required.' });
          return;
        }
      }

      const today = dateKey || new Date().toISOString().slice(0, 10);
      const currentMins =
        typeof nowMinutes === 'number'
          ? nowMinutes
          : new Date().getHours() * 60 + new Date().getMinutes();

      const logSet = new Set(
        (logs || [])
          .filter((l) => l.dateKey === today)
          .map((l) => `${l.medicationId}__${l.scheduledTime}`)
      );

      const newlyMissed: Array<{
        medicationId: string;
        medicationName: string;
        dosage: string;
        scheduledTime: string;
        gracePeriodMinutes: number;
      }> = [];

      const upcomingDoses: Array<{
        medicationId: string;
        medicationName: string;
        dosage: string;
        scheduledTime: string;
        minutesUntil: number;
      }> = [];

      for (const med of medications || []) {
        if (med.archived) continue;
        if (med.startDate > today) continue;
        if (med.endDate && med.endDate < today) continue;

        const grace = Math.max(5, Number(med.gracePeriodMinutes || 60));

        for (const timeStr of med.times || []) {
          const [hh, mm] = timeStr.split(':').map(Number);
          if (Number.isNaN(hh) || Number.isNaN(mm)) continue;
          const schedMins = hh * 60 + mm;
          const key = `${med.id}__${timeStr}`;
          if (logSet.has(key)) continue;

          if (currentMins > schedMins + grace) {
            newlyMissed.push({
              medicationId: med.id,
              medicationName: med.name,
              dosage: med.dosage,
              scheduledTime: timeStr,
              gracePeriodMinutes: grace,
            });
          } else if (schedMins >= currentMins && schedMins - currentMins <= 45) {
            upcomingDoses.push({
              medicationId: med.id,
              medicationName: med.name,
              dosage: med.dosage,
              scheduledTime: timeStr,
              minutesUntil: schedMins - currentMins,
            });
          }
        }
      }

      const nowMs = Date.now();
      const appointmentReminders = (appointments || []).filter((appt) => {
        if (appt.status !== 'upcoming' || appt.reminderSent) return false;
        const apptMs = new Date(appt.dateTime).getTime();
        const diffHours = (apptMs - nowMs) / (1000 * 60 * 60);
        return diffHours > 0 && diffHours <= 24;
      });

      const notificationsToRecord: Array<{
        eventType: 'missed_dose' | 'upcoming_dose' | 'appointment_reminder';
        title: string;
        message: string;
        deliveryMode: 'real_email' | 'simulated_demo' | 'in_app';
        emailTarget: string;
      }> = [];

      const targetEmail = (recipientEmails && recipientEmails[0]) || '';
      const emailEnabled = preferences?.emailAlertsEnabled !== false;

      if (preferences?.notifyMissedDose !== false) {
        for (const m of newlyMissed) {
          const title = `Missed Dose Alert: ${m.medicationName} (${m.scheduledTime})`;
          const message = `${elderlyName || 'Patient'} has not logged ${m.medicationName} (${m.dosage}) scheduled at ${m.scheduledTime} after the ${m.gracePeriodMinutes}-minute grace period.`;
          let deliveryMode: 'real_email' | 'simulated_demo' | 'in_app' = 'in_app';
          let deliveryNote = '';

          if (emailEnabled && targetEmail) {
            const sent = await sendEmailViaAdapter({
              to: targetEmail,
              subject: `[CareCircle Alert] ${title}`,
              text: message,
            });
            deliveryMode = sent.mode;
            deliveryNote = ` (${sent.note})`;
          } else if (emailEnabled) {
            deliveryMode = 'simulated_demo';
          }

          notificationsToRecord.push({
            eventType: 'missed_dose',
            title,
            message: `${message}${deliveryNote}`,
            deliveryMode,
            emailTarget: targetEmail,
          });
        }
      }

      if (preferences?.notifyUpcomingDose !== false) {
        for (const u of upcomingDoses) {
          notificationsToRecord.push({
            eventType: 'upcoming_dose',
            title: `Upcoming Dose: ${u.medicationName} at ${u.scheduledTime}`,
            message: `${u.medicationName} (${u.dosage}) is due in ${u.minutesUntil} minutes.`,
            deliveryMode: 'in_app',
            emailTarget: '',
          });
        }
      }

      if (preferences?.notifyAppointment !== false) {
        for (const a of appointmentReminders) {
          const title = `Upcoming Appointment: ${a.doctorName}`;
          const message = `Reminder for ${elderlyName || 'Patient'}: Visit with ${a.doctorName} at ${a.clinicName} on ${new Date(a.dateTime).toLocaleString()}.`;
          let deliveryMode: 'real_email' | 'simulated_demo' | 'in_app' = 'in_app';
          if (emailEnabled && targetEmail) {
            const sent = await sendEmailViaAdapter({
              to: targetEmail,
              subject: `[CareCircle Reminder] ${title}`,
              text: message,
            });
            deliveryMode = sent.mode;
          }
          notificationsToRecord.push({
            eventType: 'appointment_reminder',
            title,
            message,
            deliveryMode,
            emailTarget: targetEmail,
          });
        }
      }

      res.json({
        processedAt: new Date().toISOString(),
        dateKey: today,
        newlyMissed,
        upcomingDoses,
        appointmentReminders: appointmentReminders.map((a) => a.id),
        notifications: notificationsToRecord,
      });
    } catch (err) {
      console.error('Reminder processing error:', err);
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to process reminders.' });
    }
  });

  // ── Gemini AI Care Assistant Proxy ───────────────────────────────────
  app.post('/api/ai/chat', async (req, res) => {
    try {
      const { message, history, circleId, language, contextSnapshot, demoMode } = req.body as {
        message?: string;
        history?: Array<{ role: 'user' | 'assistant'; content: string }>;
        circleId?: string;
        language?: 'en' | 'hi' | 'bn';
        contextSnapshot?: {
          userRole: string;
          userName: string;
          elderlyName: string;
          elderlyAge?: number;
          allergies?: string;
          medications: Array<{
            name: string;
            dosage: string;
            frequency: string;
            times: string[];
            instructions?: string;
            prescribingDoctor?: string;
            gracePeriodMinutes: number;
          }>;
          todaySchedule: Array<{
            medicationName: string;
            dosage: string;
            scheduledTime: string;
            status: 'taken' | 'missed' | 'skipped' | 'pending';
            recordedByName?: string;
          }>;
          weeklyAdherence: {
            taken: number;
            missed: number;
            skipped: number;
            eligibleTotal: number;
            ratePercent: number;
          };
          upcomingAppointments: Array<{
            doctorName: string;
            specialization?: string;
            clinicName: string;
            dateTime: string;
            notes?: string;
          }>;
          recentCareNotes: Array<{
            title: string;
            category: string;
            createdByName: string;
          }>;
        };
        demoMode?: boolean;
      };

      if (!message || !message.trim()) {
        res.status(400).json({ error: 'Message prompt is required.' });
        return;
      }

      if (!process.env.GEMINI_API_KEY) {
        res.status(503).json({
          error: 'GEMINI_API_KEY is not configured in environment secrets.',
        });
        return;
      }

      // Authorization check for live Firestore users
      if (!demoMode) {
        const authHeader = req.headers.authorization;
        const user = await verifyFirebaseIdToken(authHeader);
        if (!user) {
          res.status(401).json({ error: 'Authentication required to access the AI Care Assistant.' });
          return;
        }
        if (circleId) {
          const idToken = authHeader!.slice('Bearer '.length).trim();
          const circle = await fsGetDoc(`careCircles/${circleId}`, idToken);
          const member = await fsGetDoc(`careCircles/${circleId}/members/${user.uid}`, idToken);
          if (!circle && !member) {
            res.status(403).json({ error: 'Unauthorized: You do not belong to this CareCircle.' });
            return;
          }
        }
      }

      const langInstruction =
        language === 'hi'
          ? 'Respond in clear, respectful Hindi (Devanagari script), keeping medicine names accurate.'
          : language === 'bn'
          ? 'Respond in clear, respectful Bengali (বাংলা script), keeping medicine names accurate.'
          : 'Respond in warm, clear, accessible English.';

      const systemInstruction = `You are the CareCircle AI Care Assistant ("Together for Better Elderly Care").
${langInstruction}

CRITICAL MEDICAL SAFETY RULES (STRICTLY ENFORCED):
1. NEVER diagnose any disease, illness, or medical condition.
2. NEVER prescribe medications or recommend starting, stopping, or changing any medication dosage or schedule.
3. NEVER invent medical records, lab values, medications, or appointments not present in the Authorized CareCircle Context below.
4. For any clinical decision, new symptoms, side effects, or dosage questions, warmly direct the user to consult their prescribing doctor or qualified healthcare professional.
5. Clearly distinguish between:
   - **Recorded CareCircle Information** (facts directly from the authorized profile/schedule/logs below)
   - **General App Guidance** (how to use CareCircle features like inviting family members, logging doses, setting high-contrast mode, or running reminder checks)

AUTHORIZED CARECIRCLE CONTEXT (ONLY USE THIS DATA FOR PATIENT QUESTIONS):
${JSON.stringify(contextSnapshot || {}, null, 2)}

How to help with CareCircle app questions:
- Inviting family/caregivers: Go to "CareCircle Members", choose role & permissions, click "Generate Invite Code", and share the single-use passcode.
- Marking doses: Open "Daily Tracker" or "Dashboard" and tap "Mark Taken" or "Skip". Missed doses are flagged automatically only after the configured grace period expires.
- Accessibility: Users can toggle High-Contrast Mode, Large/Extra-Large Text, Dark/Light Theme, Voice Readback, and English/Hindi/Bengali in the top toolbar or Profile & Settings.

Keep formatting clean, readable for seniors (short paragraphs and clear bullet points), and reassuring.`;

      const contents = [
        ...(history || []).slice(-8).map((turn) => ({
          role: turn.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: turn.content }],
        })),
        {
          role: 'user',
          parts: [{ text: message.trim() }],
        },
      ];

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents,
        config: {
          systemInstruction,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      });

      res.json({
        reply: response.text || 'I could not generate a response right now. Please try again.',
      });
    } catch (err) {
      console.error('Gemini AI Care Assistant error:', err);
      res.status(500).json({
        error: err instanceof Error ? err.message : 'AI Care Assistant failed to respond.',
      });
    }
  });

  // ── Vite Middleware (Dev) or Static Assets (Prod) ────────────────────
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`CareCircle server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
