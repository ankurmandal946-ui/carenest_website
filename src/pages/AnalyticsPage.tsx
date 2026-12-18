import React, { useMemo, useState } from 'react';
import { Activity, Info, Lightbulb } from 'lucide-react';
import { useCareCircle } from '../context/CareCircleContext';
import {
  computeWeeklyAdherence,
  formatTimestamp,
  generateSmartInsights,
} from '../lib/scheduleUtils';

export const AnalyticsPage: React.FC = () => {
  const { medications, medicationLogs, appointments, activityLogs } = useCareCircle();
  const [selectedDayIdx, setSelectedDayIdx] = useState<number | null>(null);

  const weekly = useMemo(
    () => computeWeeklyAdherence(medications, medicationLogs),
    [medications, medicationLogs]
  );

  const insights = useMemo(
    () => generateSmartInsights(medications, medicationLogs, appointments),
    [medications, medicationLogs, appointments]
  );

  const maxDayTotal = useMemo(
    () => Math.max(1, ...weekly.days.map((d) => d.taken + d.missed + d.skipped)),
    [weekly.days]
  );

  const activeDay = selectedDayIdx !== null ? weekly.days[selectedDayIdx] : null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white sm:text-3xl">
          Reports, Adherence &amp; Activity Timeline
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Transparent adherence calculation across eligible scheduled doses, weekly charts, informational care insights, and audit logs.
        </p>
      </div>

      {/* Summary KPIs */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="hc-surface rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">7-Day Adherence Rate</p>
          <p className="mt-2 font-mono text-3xl font-bold text-sky-700 dark:text-sky-400 tabular-nums">
            {weekly.ratePercent}%
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {weekly.taken} taken / {weekly.eligibleTotal} eligible
          </p>
        </div>
        <div className="hc-surface rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Taken Doses (7d)</p>
          <p className="mt-2 font-mono text-3xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
            {weekly.taken}
          </p>
        </div>
        <div className="hc-surface rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Missed Doses (7d)</p>
          <p className="mt-2 font-mono text-3xl font-bold text-rose-700 dark:text-rose-400 tabular-nums">
            {weekly.missed}
          </p>
        </div>
        <div className="hc-surface rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Skipped Doses (7d)</p>
          <p className="mt-2 font-mono text-3xl font-bold text-slate-700 dark:text-slate-300 tabular-nums">
            {weekly.skipped}
          </p>
        </div>
      </section>

      {/* Weekly Adherence Bar Chart (SVG + Accessible Breakdown) */}
      <section className="hc-surface rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              Weekly Medication Adherence Chart
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Select any day bar to inspect exact counts. Future doses still within their grace window are excluded from missed calculations.
            </p>
          </div>
          <div className="flex items-center gap-4 text-xs font-medium">
            <span className="text-emerald-700 dark:text-emerald-400">■ Taken</span>
            <span className="text-rose-700 dark:text-rose-400">■ Missed</span>
            <span className="text-slate-500 dark:text-slate-400">■ Skipped</span>
          </div>
        </div>

        <div className="mt-6 grid grid-cols-7 items-end gap-3 h-48 pt-4">
          {weekly.days.map((day, idx) => {
            const total = day.taken + day.missed + day.skipped;
            const takenH = (day.taken / maxDayTotal) * 140;
            const missedH = (day.missed / maxDayTotal) * 140;
            const skippedH = (day.skipped / maxDayTotal) * 140;
            const isSelected = selectedDayIdx === idx;

            return (
              <button
                key={day.dateKey}
                type="button"
                onClick={() => setSelectedDayIdx(isSelected ? null : idx)}
                className={`flex flex-col items-center justify-end gap-2 rounded-xl p-2 transition-colors ${
                  isSelected
                    ? 'bg-sky-50 ring-2 ring-sky-600 dark:bg-sky-950/50'
                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                }`}
              >
                <div className="flex w-full max-w-[36px] flex-col-reverse overflow-hidden rounded-lg bg-slate-100 dark:bg-slate-800">
                  {day.taken > 0 && (
                    <div
                      style={{ height: `${Math.max(8, takenH)}px` }}
                      className="w-full bg-emerald-600 dark:bg-emerald-500"
                      title={`Taken: ${day.taken}`}
                    />
                  )}
                  {day.skipped > 0 && (
                    <div
                      style={{ height: `${Math.max(6, skippedH)}px` }}
                      className="w-full bg-slate-400 dark:bg-slate-500"
                      title={`Skipped: ${day.skipped}`}
                    />
                  )}
                  {day.missed > 0 && (
                    <div
                      style={{ height: `${Math.max(8, missedH)}px` }}
                      className="w-full bg-rose-600 dark:bg-rose-500"
                      title={`Missed: ${day.missed}`}
                    />
                  )}
                  {total === 0 && <div className="h-2 w-full bg-slate-200 dark:bg-slate-700" />}
                </div>
                <span className="font-mono text-xs font-semibold text-slate-700 dark:text-slate-300">
                  {day.label}
                </span>
              </button>
            );
          })}
        </div>

        {activeDay && (
          <div className="mt-4 flex flex-wrap items-center gap-4 border-t border-slate-200 pt-4 text-sm dark:border-slate-800">
            <span className="font-mono font-semibold">{activeDay.dateKey}</span>
            <span className="text-emerald-700 dark:text-emerald-400">Taken: {activeDay.taken}</span>
            <span className="text-rose-700 dark:text-rose-400">Missed: {activeDay.missed}</span>
            <span className="text-slate-600 dark:text-slate-400">Skipped: {activeDay.skipped}</span>
            <span className="text-amber-700 dark:text-amber-400">Pending: {activeDay.pending}</span>
          </div>
        )}
      </section>

      {/* Smart Care Insights */}
      <section className="hc-surface rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-2">
          <Lightbulb className="h-5 w-5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
            Smart Care Insights
          </h2>
        </div>
        <p className="mt-1 flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
          <Info className="h-3.5 w-3.5" aria-hidden="true" />
          Informational summaries derived solely from recorded CareCircle logs (not clinical predictions).
        </p>

        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
          {insights.map((ins) => (
            <div
              key={ins.id}
              className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950"
            >
              <p
                className={`text-xs font-semibold uppercase ${
                  ins.severity === 'attention'
                    ? 'text-amber-700 dark:text-amber-400'
                    : ins.severity === 'positive'
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-sky-700 dark:text-sky-400'
                }`}
              >
                {ins.severity}
              </p>
              <h3 className="mt-1 font-semibold text-slate-900 dark:text-white">{ins.title}</h3>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{ins.detail}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Full CareCircle Activity Timeline */}
      <section className="hc-surface rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-2">
          <Activity className="h-5 w-5 text-sky-700 dark:text-sky-400" aria-hidden="true" />
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
            CareCircle Activity Timeline
          </h2>
        </div>

        <div className="mt-4 divide-y divide-slate-100 dark:divide-slate-800">
          {activityLogs.map((act) => (
            <div
              key={act.id}
              className="flex flex-col justify-between gap-2 py-3 sm:flex-row sm:items-center"
            >
              <div>
                <p className="text-sm text-slate-900 dark:text-white">
                  <span className="font-semibold">{act.actorName}</span>{' '}
                  <span className="text-xs capitalize text-slate-500">({act.actorRole})</span> ·{' '}
                  <span className="font-medium text-sky-800 dark:text-sky-300">{act.action}</span> —{' '}
                  <span className="font-semibold">{act.targetName}</span>
                </p>
                {act.details && (
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{act.details}</p>
                )}
              </div>
              <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                {formatTimestamp(act.createdAt)}
              </span>
            </div>
          ))}
          {activityLogs.length === 0 && (
            <p className="py-6 text-center text-sm text-slate-500">No activity recorded yet.</p>
          )}
        </div>
      </section>
    </div>
  );
};
