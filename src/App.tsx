import React from 'react';
import { X } from 'lucide-react';
import { AppShell } from './components/AppShell';
import { CareCircleProvider, useCareCircle } from './context/CareCircleContext';
import { AnalyticsPage } from './pages/AnalyticsPage';
import { AppointmentsPage } from './pages/AppointmentsPage';
import { AssistantPage } from './pages/AssistantPage';
import { AuthPage } from './pages/AuthPage';
import { DashboardPage } from './pages/DashboardPage';
import { LandingPage } from './pages/LandingPage';
import { MedicationsPage } from './pages/MedicationsPage';
import { MembersPage } from './pages/MembersPage';
import { NotificationsPage } from './pages/NotificationsPage';
import { OnboardingPage } from './pages/OnboardingPage';
import { SettingsPage } from './pages/SettingsPage';
import { TrackerPage } from './pages/TrackerPage';

const CareCircleRouter: React.FC = () => {
  const { mode, authReady, currentPage, activeCircle, userCircles, toasts, dismissToast } =
    useCareCircle();

  let content: React.ReactNode;

  if (!authReady) {
    content = (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 dark:bg-slate-950">
        <div className="text-center">
          <p className="font-display text-2xl font-bold text-sky-700 dark:text-sky-400">CareCircle</p>
          <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">Loading your care workspace...</p>
        </div>
      </div>
    );
  } else if (mode === 'none') {
    content = currentPage === 'auth' ? <AuthPage /> : <LandingPage />;
  } else if (currentPage === 'onboarding' || (mode === 'firebase' && userCircles.length === 0)) {
    content = <OnboardingPage />;
  } else if (mode === 'firebase' && !activeCircle) {
    content = (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 dark:bg-slate-950">
        <div className="text-center">
          <p className="font-display text-2xl font-bold text-sky-700 dark:text-sky-400">CareCircle</p>
          <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">Loading CareCircle profile...</p>
        </div>
      </div>
    );
  } else {
    const inner = (() => {
      switch (currentPage) {
        case 'medications':
          return <MedicationsPage />;
        case 'tracker':
          return <TrackerPage />;
        case 'appointments':
          return <AppointmentsPage />;
        case 'members':
          return <MembersPage />;
        case 'assistant':
          return <AssistantPage />;
        case 'analytics':
          return <AnalyticsPage />;
        case 'notifications':
          return <NotificationsPage />;
        case 'settings':
          return <SettingsPage />;
        case 'dashboard':
        default:
          return <DashboardPage />;
      }
    })();

    content = <AppShell>{inner}</AppShell>;
  }

  return (
    <>
      {content}
      {/* Toast Notifications */}
      <div
        aria-live="polite"
        className="fixed bottom-4 right-4 z-50 flex max-w-sm flex-col gap-2"
      >
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm font-medium shadow-lg ${
              toast.type === 'error'
                ? 'border-rose-300 bg-rose-50 text-rose-900 dark:border-rose-800 dark:bg-rose-950 dark:text-rose-100'
                : toast.type === 'success'
                ? 'border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-100'
                : 'border-sky-300 bg-white text-slate-900 dark:border-sky-800 dark:bg-slate-900 dark:text-slate-100'
            }`}
          >
            <span>{toast.text}</span>
            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              aria-label="Dismiss notification"
              className="shrink-0 opacity-70 hover:opacity-100"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        ))}
      </div>
    </>
  );
};

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; errorMessage: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, errorMessage: error?.message || 'Unexpected application error.' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
          <div className="max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <h1 className="font-display text-xl font-bold text-sky-700 dark:text-sky-400">
              CareCircle
            </h1>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
              Something interrupted loading the page: {this.state.errorMessage}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-4 rounded-xl bg-sky-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-sky-800"
            >
              Reload CareCircle
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  return (
    <AppErrorBoundary>
      <CareCircleProvider>
        <CareCircleRouter />
      </CareCircleProvider>
    </AppErrorBoundary>
  );
}
