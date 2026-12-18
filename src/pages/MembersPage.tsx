import React, { useState } from 'react';
import {
  BellRing,
  CheckSquare,
  Copy,
  KeyRound,
  Plus,
  ShieldCheck,
  Square,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { useCareCircle } from '../context/CareCircleContext';
import { formatTimestamp, getTodayDateKey } from '../lib/scheduleUtils';
import type { CareTask } from '../types/carecircle';

export const MembersPage: React.FC = () => {
  const {
    activeCircle,
    members,
    careTasks,
    permissions,
    createInvitation,
    redeemInvitation,
    updateMemberPermissions,
    removeMember,
    addCareTask,
    toggleCareTask,
    deleteCareTask,
    notifyToast,
  } = useCareCircle();

  // Invitation generator state
  const [inviteRole, setInviteRole] = useState<'family' | 'caregiver'>('family');
  const [inviteRelation, setInviteRelation] = useState('Daughter');
  const [canEditMeds, setCanEditMeds] = useState(false);
  const [canManageAppts, setCanManageAppts] = useState(true);
  const [canLogDoses, setCanLogDoses] = useState(false);
  const [expiresHours, setExpiresHours] = useState('48');
  const [generatedCode, setGeneratedCode] = useState<{ code: string; expiresAt: string } | null>(null);
  const [generating, setGenerating] = useState(false);

  // Redeem code state
  const [redeemCode, setRedeemCode] = useState('');
  const [redeemName, setRedeemName] = useState('');
  const [redeeming, setRedeeming] = useState(false);

  // Family & Caregiver Collaboration state
  const [taskTitle, setTaskTitle] = useState('');
  const [taskNotes, setTaskNotes] = useState('');
  const [taskCategory, setTaskCategory] = useState<CareTask['category']>('task');

  const handleGenerateInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setGenerating(true);
    try {
      const res = await createInvitation({
        role: inviteRole,
        relation: inviteRelation.trim() || (inviteRole === 'caregiver' ? 'Caregiver' : 'Family Member'),
        canEditMedications: canEditMeds,
        canManageAppointments: canManageAppts,
        canLogDoses,
        expiresHours: Number(expiresHours) || 48,
      });
      setGeneratedCode(res);
    } catch (err) {
      notifyToast('error', err instanceof Error ? err.message : 'Failed to generate invite');
    } finally {
      setGenerating(false);
    }
  };

  const handleRedeem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!redeemCode.trim()) return;
    setRedeeming(true);
    try {
      await redeemInvitation(redeemCode, redeemName);
      setRedeemCode('');
      setRedeemName('');
    } catch (err) {
      notifyToast('error', err instanceof Error ? err.message : 'Failed to redeem invitation');
    } finally {
      setRedeeming(false);
    }
  };

  const handleAddTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!taskTitle.trim()) return;
    await addCareTask({
      title: taskTitle,
      notes: taskNotes,
      category: taskCategory,
      dueDate: getTodayDateKey(),
    });
    setTaskTitle('');
    setTaskNotes('');
  };

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white sm:text-3xl">
          CareCircle Members &amp; Collaboration
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Manage who has access to {activeCircle?.elderlyName}’s healthcare data, issue hashed single-use invitations, and coordinate care tasks.
        </p>
      </div>

      {/* Members Directory */}
      <section className="hc-surface rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-5 w-5 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
            Authorized CareCircle Members ({members.length})
          </h2>
        </div>

        <div className="mt-4 divide-y divide-slate-200 dark:divide-slate-800">
          {members.map((m) => (
            <div
              key={m.uid}
              className="flex flex-col justify-between gap-4 py-4 lg:flex-row lg:items-center"
            >
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-slate-900 dark:text-white">{m.displayName}</span>
                  <span className="text-xs font-medium capitalize text-sky-700 dark:text-sky-400">
                    · {m.role}
                  </span>
                  {m.relation && (
                    <span className="text-xs text-slate-500 dark:text-slate-400">· {m.relation}</span>
                  )}
                </div>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Permissions: {m.canLogDoses ? 'Log Doses' : 'View Logs'} ·{' '}
                  {m.canEditMedications ? 'Edit Medicines' : 'View Medicines'} ·{' '}
                  {m.canManageAppointments ? 'Manage Appointments' : 'View Appointments'}
                </p>
              </div>

              {permissions.canManageMembers && m.role !== 'elderly' && (
                <div className="flex flex-wrap items-center gap-3 text-xs">
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={m.canLogDoses}
                      onChange={(e) =>
                        void updateMemberPermissions(m.uid, { canLogDoses: e.target.checked })
                      }
                      className="accent-sky-700"
                    />
                    Log Doses
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={m.canEditMedications}
                      onChange={(e) =>
                        void updateMemberPermissions(m.uid, { canEditMedications: e.target.checked })
                      }
                      className="accent-sky-700"
                    />
                    Edit Meds
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={m.canManageAppointments}
                      onChange={(e) =>
                        void updateMemberPermissions(m.uid, {
                          canManageAppointments: e.target.checked,
                        })
                      }
                      className="accent-sky-700"
                    />
                    Manage Appts
                  </label>
                  <button
                    type="button"
                    onClick={() => void removeMember(m.uid)}
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2.5 py-1 text-rose-700 hover:bg-rose-50 dark:border-rose-900 dark:text-rose-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Revoke
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* Invitations Row */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Generate Invite (Owner only) */}
        <section className="hc-surface rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center gap-2">
            <UserPlus className="h-5 w-5 text-sky-700 dark:text-sky-400" aria-hidden="true" />
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              Invite Family Member or Caregiver
            </h2>
          </div>

          {!permissions.canManageMembers ? (
            <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">
              Only the Elderly CareCircle owner ({activeCircle?.elderlyName}) can generate invitation passcodes.
            </p>
          ) : (
            <form onSubmit={handleGenerateInvite} className="mt-4 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium">Role</label>
                  <select
                    value={inviteRole}
                    onChange={(e) => {
                      const r = e.target.value as 'family' | 'caregiver';
                      setInviteRole(r);
                      if (r === 'caregiver') {
                        setInviteRelation('Home Care Nurse');
                        setCanEditMeds(true);
                        setCanLogDoses(true);
                      } else {
                        setInviteRelation('Daughter');
                        setCanEditMeds(false);
                        setCanLogDoses(false);
                      }
                    }}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="family">Family Member</option>
                    <option value="caregiver">Caregiver</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium">Expires After</label>
                  <select
                    value={expiresHours}
                    onChange={(e) => setExpiresHours(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="24">24 Hours</option>
                    <option value="48">48 Hours</option>
                    <option value="168">7 Days</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium">Relationship / Title</label>
                <input
                  type="text"
                  value={inviteRelation}
                  onChange={(e) => setInviteRelation(e.target.value)}
                  placeholder="e.g., Daughter, Son, Visiting Nurse"
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                />
              </div>

              <div className="space-y-2 text-sm">
                <p className="text-xs font-medium text-slate-600 dark:text-slate-400">Scoped Permissions</p>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={canLogDoses}
                    onChange={(e) => setCanLogDoses(e.target.checked)}
                    className="accent-sky-700"
                  />
                  Allow recording medication doses
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={canEditMeds}
                    onChange={(e) => setCanEditMeds(e.target.checked)}
                    className="accent-sky-700"
                  />
                  Allow adding/editing medication schedules
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={canManageAppts}
                    onChange={(e) => setCanManageAppts(e.target.checked)}
                    className="accent-sky-700"
                  />
                  Allow managing doctor appointments
                </label>
              </div>

              <button
                type="submit"
                disabled={generating}
                className="hc-primary-btn w-full rounded-xl bg-sky-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-sky-800 disabled:opacity-50"
              >
                {generating ? 'Generating Hashed Passcode...' : 'Generate Single-Use Invite Code'}
              </button>

              {generatedCode && (
                <div className="rounded-xl border border-emerald-300 bg-emerald-50 p-4 dark:border-emerald-900 dark:bg-emerald-950/40">
                  <p className="text-xs font-semibold text-emerald-900 dark:text-emerald-300">
                    Share this one-time passcode (stored only as SHA-256 hash on server):
                  </p>
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <code className="font-mono text-lg font-bold tracking-wider text-emerald-950 dark:text-emerald-100">
                      {generatedCode.code}
                    </code>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard.writeText(generatedCode.code);
                        notifyToast('info', 'Passcode copied to clipboard.');
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
                    >
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      Copy
                    </button>
                  </div>
                  <p className="mt-1 text-xs text-emerald-800 dark:text-emerald-400">
                    Expires: {new Date(generatedCode.expiresAt).toLocaleString()}
                  </p>
                </div>
              )}
            </form>
          )}
        </section>

        {/* Redeem Invite Code */}
        <section className="hc-surface rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center gap-2">
            <KeyRound className="h-5 w-5 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              Join a CareCircle with Passcode
            </h2>
          </div>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Redeem a single-use invitation code to test or join a CareCircle.
          </p>

          <form onSubmit={handleRedeem} className="mt-4 space-y-4">
            <div>
              <label className="block text-xs font-medium">Member Name</label>
              <input
                type="text"
                value={redeemName}
                onChange={(e) => setRedeemName(e.target.value)}
                placeholder="e.g., Ananya Sen"
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-medium">Invitation Code *</label>
              <input
                type="text"
                required
                value={redeemCode}
                onChange={(e) => setRedeemCode(e.target.value.toUpperCase())}
                placeholder="CC-XXXX-XXXX"
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 font-mono text-base uppercase dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <button
              type="submit"
              disabled={redeeming}
              className="w-full rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
            >
              {redeeming ? 'Validating Code...' : 'Redeem & Join CareCircle'}
            </button>
          </form>
        </section>
      </div>

      {/* Family & Caregiver Collaboration Space */}
      <section className="hc-surface rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              Family &amp; Caregiver Collaboration Space
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Coordinate pharmacy refills, record daily care observations, or alert family members.
            </p>
          </div>
        </div>

        <form onSubmit={handleAddTask} className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-12">
          <select
            aria-label="Update type"
            value={taskCategory}
            onChange={(e) => setTaskCategory(e.target.value as CareTask['category'])}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-950 sm:col-span-3"
          >
            <option value="task">Shared Care Task</option>
            <option value="care_log">Daily Care Report</option>
            <option value="assistance_alert">Assistance Alert</option>
          </select>
          <input
            type="text"
            required
            value={taskTitle}
            onChange={(e) => setTaskTitle(e.target.value)}
            placeholder="Task or care report title..."
            className="rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-950 sm:col-span-4"
          />
          <input
            type="text"
            value={taskNotes}
            onChange={(e) => setTaskNotes(e.target.value)}
            placeholder="Details (optional)..."
            className="rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-950 sm:col-span-3"
          />
          <button
            type="submit"
            className="hc-primary-btn inline-flex items-center justify-center gap-1.5 rounded-xl bg-sky-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-sky-800 sm:col-span-2"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Post
          </button>
        </form>

        <div className="mt-5 divide-y divide-slate-100 dark:divide-slate-800">
          {careTasks.map((task) => (
            <div key={task.id} className="flex items-start justify-between gap-4 py-3.5">
              <div className="flex items-start gap-3">
                <button
                  type="button"
                  onClick={() => void toggleCareTask(task.id)}
                  aria-label="Toggle task completion"
                  className="mt-0.5 text-sky-700 dark:text-sky-400"
                >
                  {task.completed ? (
                    <CheckSquare className="h-5 w-5 text-emerald-700 dark:text-emerald-400" />
                  ) : (
                    <Square className="h-5 w-5" />
                  )}
                </button>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`font-semibold ${
                        task.completed ? 'line-through text-slate-400' : 'text-slate-900 dark:text-white'
                      }`}
                    >
                      {task.title}
                    </span>
                    {task.category === 'assistance_alert' && (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700 dark:text-rose-400">
                        <BellRing className="h-3.5 w-3.5" aria-hidden="true" />
                        Assistance Alert
                      </span>
                    )}
                    {task.category === 'care_log' && (
                      <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                        · Care Report
                      </span>
                    )}
                  </div>
                  {task.notes && (
                    <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-300">{task.notes}</p>
                  )}
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    Posted by {task.createdByName} · {formatTimestamp(task.createdAt)}
                    {task.completed && task.completedBy ? ` · Completed by ${task.completedBy}` : ''}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void deleteCareTask(task.id)}
                aria-label="Delete task"
                className="rounded-lg p-1.5 text-slate-400 hover:text-rose-600"
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          ))}
          {careTasks.length === 0 && (
            <p className="py-6 text-center text-sm text-slate-500">
              No shared care tasks or daily reports posted yet.
            </p>
          )}
        </div>
      </section>
    </div>
  );
};
