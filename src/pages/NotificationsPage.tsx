import React, { useState } from 'react';
import { Bell, Check, Clock, Mail, Play, Send } from 'lucide-react';
import { useCareCircle } from '../context/CareCircleContext';
import { formatTimestamp } from '../lib/scheduleUtils';

export const NotificationsPage: React.FC = () => {
  const {
    notifications,
    userPrivate,
    emailProviderStatus,
    updateNotificationPrefs,
    sendTestNotification,
    runReminderCheck,
    markNotificationRead,
    notifyToast,
  } = useCareCircle();

  const [testEmail, setTestEmail] = useState(userPrivate?.email || '');
  const [sendingTest, setSendingTest] = useState(false);
  const [runningCheck, setRunningCheck] = useState(false);

  const handleTestEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setSendingTest(true);
    try {
      await sendTestNotification(testEmail);
    } catch (err) {
      notifyToast('error', err instanceof Error ? err.message : 'Test notification failed.');
    } finally {
      setSendingTest(false);
    }
  };

  const handleRunReminderCheck = async () => {
    setRunningCheck(true);
    try {
      await runReminderCheck();
    } catch (err) {
      notifyToast('error', err instanceof Error ? err.message : 'Reminder check failed.');
    } finally {
      setRunningCheck(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white sm:text-3xl">
            Smart Reminders &amp; Notifications
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Configure dose/appointment alerts, test email delivery, and run scheduled reminder checks.
          </p>
        </div>

        <button
          type="button"
          disabled={runningCheck}
          onClick={() => void handleRunReminderCheck()}
          className="hc-primary-btn inline-flex items-center gap-2 rounded-xl bg-sky-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-sky-800 disabled:opacity-50"
        >
          <Play className="h-4 w-4" aria-hidden="true" />
          {runningCheck ? 'Processing Reminders...' : 'Run Reminder Check'}
        </button>
      </div>

      {/* Email Provider Adapter Status Banner */}
      <section
        className={`hc-surface rounded-2xl border p-5 ${
          emailProviderStatus.configured
            ? 'border-emerald-200 bg-emerald-50/60 dark:border-emerald-900 dark:bg-emerald-950/30'
            : 'border-amber-200 bg-amber-50/70 dark:border-amber-900 dark:bg-amber-950/30'
        }`}
      >
        <div className="flex items-start gap-3">
          <Mail className="mt-0.5 h-5 w-5 shrink-0 text-slate-700 dark:text-slate-300" aria-hidden="true" />
          <div>
            <h2 className="font-semibold text-slate-900 dark:text-white">
              {emailProviderStatus.configured
                ? 'Live Email Provider Connected (Resend API)'
                : 'Demonstration Email Mode Active (No External Email Secret Configured)'}
            </h2>
            <p className="mt-1 text-sm text-slate-700 dark:text-slate-300">
              {emailProviderStatus.configured
                ? `Outbound reminder emails are dispatched via Resend (${emailProviderStatus.fromEmail}).`
                : 'Because RESEND_API_KEY is not set in server environment secrets, emails are safely simulated and recorded in the Notification History log below rather than sent externally.'}
            </p>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Preferences & Test Email */}
        <div className="space-y-6 lg:col-span-5">
          <section className="hc-surface rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              Notification Preferences
            </h2>
            <div className="mt-4 space-y-3 text-sm">
              {[
                { key: 'notifyUpcomingDose', label: 'Upcoming medication doses' },
                { key: 'notifyMissedDose', label: 'Missed dose alerts (after grace period)' },
                { key: 'notifyAppointment', label: 'Upcoming doctor appointments & changes' },
                { key: 'notifyCaregiverUpdates', label: 'Caregiver activity & assistance alerts' },
                { key: 'emailAlertsEnabled', label: 'Enable email delivery adapter' },
              ].map((pref) => {
                const checked = Boolean(userPrivate?.[pref.key as keyof typeof userPrivate]);
                return (
                  <label key={pref.key} className="flex cursor-pointer items-center justify-between gap-3 py-1">
                    <span className="text-slate-700 dark:text-slate-300">{pref.label}</span>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) =>
                        void updateNotificationPrefs({ [pref.key]: e.target.checked })
                      }
                      className="h-4 w-4 accent-sky-700"
                    />
                  </label>
                );
              })}
            </div>
          </section>

          <section className="hc-surface rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              Send Test Notification
            </h2>
            <form onSubmit={handleTestEmail} className="mt-3 space-y-3">
              <input
                type="email"
                required
                value={testEmail}
                onChange={(e) => setTestEmail(e.target.value)}
                placeholder="recipient@example.com"
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
              <button
                type="submit"
                disabled={sendingTest}
                className="hc-primary-btn inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
              >
                <Send className="h-4 w-4" aria-hidden="true" />
                {sendingTest ? 'Dispatching...' : 'Send Test Email'}
              </button>
            </form>
            <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
              Scheduled Cron Endpoint: <code className="font-mono">POST /api/reminders/process</code> (supports <code className="font-mono">x-cron-secret</code>).
            </p>
          </section>
        </div>

        {/* Notification History Log */}
        <section className="hc-surface rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900 lg:col-span-7">
          <div className="flex items-center gap-2">
            <Bell className="h-5 w-5 text-sky-700 dark:text-sky-400" aria-hidden="true" />
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              Notification History ({notifications.length})
            </h2>
          </div>

          <div className="mt-4 divide-y divide-slate-100 dark:divide-slate-800">
            {notifications.map((n) => (
              <div key={n.id} className="flex items-start justify-between gap-4 py-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-mono font-semibold text-sky-700 dark:text-sky-400">
                      {n.deliveryMode === 'real_email'
                        ? 'REAL EMAIL (RESEND)'
                        : n.deliveryMode === 'simulated_demo'
                        ? 'SIMULATED DEMO EMAIL'
                        : 'IN-APP ALERT'}
                    </span>
                    <span className="text-slate-400" aria-hidden="true">·</span>
                    <span className="font-mono text-slate-500 tabular-nums">
                      {formatTimestamp(n.createdAt)}
                    </span>
                  </div>
                  <h3 className="mt-1 font-semibold text-slate-900 dark:text-white">{n.title}</h3>
                  <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-300">{n.message}</p>
                </div>

                {!n.read && (
                  <button
                    type="button"
                    onClick={() => void markNotificationRead(n.id)}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-medium hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
                  >
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    Read
                  </button>
                )}
              </div>
            ))}
            {notifications.length === 0 && (
              <div className="py-10 text-center text-sm text-slate-500">
                <Clock className="mx-auto mb-2 h-6 w-6 text-slate-400" aria-hidden="true" />
                No notifications recorded yet. Click &ldquo;Run Reminder Check&rdquo; or &ldquo;Send Test Email&rdquo;.
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
