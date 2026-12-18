import React, { useMemo, useRef, useState } from 'react';
import { Bot, Mic, MicOff, Send, ShieldCheck, Volume2, VolumeX } from 'lucide-react';
import { useCareCircle } from '../context/CareCircleContext';
import {
  computeScheduleForDate,
  computeWeeklyAdherence,
  getTodayDateKey,
  isSpeechRecognitionSupported,
  speakText,
  stopSpeaking,
} from '../lib/scheduleUtils';
import type { ChatMessage } from '../types/carecircle';

export const AssistantPage: React.FC = () => {
  const {
    mode,
    firebaseUser,
    userAccount,
    activeCircle,
    medications,
    medicationLogs,
    appointments,
    careTasks,
    permissions,
    language,
    notifyToast,
  } = useCareCircle();

  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      content:
        'Hello! I am the CareCircle AI Care Assistant. I can explain your recorded medication schedule, summarize today’s doses or weekly adherence, check upcoming appointments, and guide you on using CareCircle. Please consult your doctor for any medical advice or prescription changes.',
      timestamp: new Date().toISOString(),
    },
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [listening, setListening] = useState(false);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const recognitionRef = useRef<unknown>(null);

  const speechSupported = useMemo(() => isSpeechRecognitionSupported(), []);

  const quickQuestions = [
    'Which medicines are scheduled for me today?',
    'Which doses are still pending?',
    'What is my next doctor appointment?',
    'Give me a summary of my medication adherence this week.',
    'How can I invite my daughter to my CareCircle?',
  ];

  const sendMessage = async (textToSend: string) => {
    const trimmed = textToSend.trim();
    if (!trimmed || loading) return;

    const userMsg: ChatMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      content: trimmed,
      timestamp: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setLoading(true);

    try {
      const todayKey = getTodayDateKey();
      const todaySchedule = computeScheduleForDate(medications, medicationLogs, todayKey);
      const weekly = computeWeeklyAdherence(medications, medicationLogs);

      const contextSnapshot = {
        userRole: permissions.role,
        userName: userAccount?.displayName || 'CareCircle User',
        elderlyName: activeCircle?.elderlyName || 'Patient',
        elderlyAge: activeCircle?.elderlyAge,
        allergies: activeCircle?.allergies || 'None recorded',
        medications: medications
          .filter((m) => !m.archived)
          .map((m) => ({
            name: m.name,
            dosage: m.dosage,
            frequency: m.frequency,
            times: m.times,
            instructions: m.instructions,
            prescribingDoctor: m.prescribingDoctor,
            gracePeriodMinutes: m.gracePeriodMinutes,
          })),
        todaySchedule: todaySchedule.map((s) => ({
          medicationName: s.medication.name,
          dosage: s.medication.dosage,
          scheduledTime: s.scheduledTime,
          status: s.status,
          recordedByName: s.log?.recordedByName,
        })),
        weeklyAdherence: {
          taken: weekly.taken,
          missed: weekly.missed,
          skipped: weekly.skipped,
          eligibleTotal: weekly.eligibleTotal,
          ratePercent: weekly.ratePercent,
        },
        upcomingAppointments: appointments
          .filter((a) => a.status === 'upcoming')
          .map((a) => ({
            doctorName: a.doctorName,
            specialization: a.specialization,
            clinicName: a.clinicName,
            dateTime: a.dateTime,
            notes: a.notes,
          })),
        recentCareNotes: careTasks.slice(0, 5).map((t) => ({
          title: t.title,
          category: t.category,
          createdByName: t.createdByName,
        })),
      };

      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (mode === 'firebase' && firebaseUser) {
        headers.Authorization = `Bearer ${await firebaseUser.getIdToken()}`;
      }

      const res = await fetch('/api/ai/chat', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          message: trimmed,
          history: messages.slice(-6).map((m) => ({ role: m.role, content: m.content })),
          circleId: activeCircle?.id,
          language,
          contextSnapshot,
          demoMode: mode === 'demo',
        }),
      });

      const isJson = (res.headers.get('content-type') || '').includes('application/json');
      const data = isJson ? ((await res.json()) as { reply?: string; error?: string }) : null;
      if (!res.ok || !data?.reply) {
        throw new Error(
          data?.error ||
            'AI Care Assistant requires the CareCircle Node backend server (not available on static-only hosting).'
        );
      }

      const botMsg: ChatMessage = {
        id: `a_${Date.now()}`,
        role: 'assistant',
        content: data.reply,
        timestamp: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, botMsg]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to contact AI Care Assistant.';
      notifyToast('error', msg);
      setMessages((prev) => [
        ...prev,
        {
          id: `err_${Date.now()}`,
          role: 'assistant',
          content: `I could not complete that request right now: ${msg}`,
          timestamp: new Date().toISOString(),
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const toggleVoiceInput = () => {
    if (!speechSupported) {
      notifyToast('info', 'Voice recognition is not supported in this browser.');
      return;
    }

    if (listening && recognitionRef.current) {
      (recognitionRef.current as { stop: () => void }).stop();
      setListening(false);
      return;
    }

    const SpeechRec =
      (window as unknown as Record<string, unknown>).SpeechRecognition ||
      (window as unknown as Record<string, unknown>).webkitSpeechRecognition;

    if (!SpeechRec) return;

    const recognition = new (SpeechRec as new () => {
      lang: string;
      interimResults: boolean;
      maxAlternatives: number;
      onresult: (event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
      onerror: () => void;
      onend: () => void;
      start: () => void;
      stop: () => void;
    })();

    recognition.lang = language === 'hi' ? 'hi-IN' : language === 'bn' ? 'bn-IN' : 'en-US';
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;

    recognition.onresult = (event) => {
      const transcript = event.results[0]?.[0]?.transcript || '';
      if (transcript) {
        setInput(transcript);
      }
    };
    recognition.onerror = () => setListening(false);
    recognition.onend = () => setListening(false);

    recognitionRef.current = recognition;
    setListening(true);
    recognition.start();
  };

  const handleToggleSpeak = (msg: ChatMessage) => {
    if (speakingId === msg.id) {
      stopSpeaking();
      setSpeakingId(null);
    } else {
      const started = speakText(msg.content, language);
      if (started) setSpeakingId(msg.id);
      else notifyToast('info', 'Text-to-speech is unavailable in this browser.');
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white sm:text-3xl">
          AI Care Assistant
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Ask questions about {activeCircle?.elderlyName}’s authorized medications, appointments, adherence, or how to use CareCircle.
        </p>
      </div>

      {/* Medical Safety Guardrail Banner */}
      <div className="hc-surface flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 text-sm text-emerald-950 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200">
        <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
        <p>
          <strong>Safety Boundary:</strong> This assistant uses only authorized CareCircle records and distinguishes recorded data from general guidance. It never diagnoses conditions, prescribes medicines, or changes dosages. Always consult a qualified healthcare professional for medical decisions.
        </p>
      </div>

      {/* Quick Prompts */}
      <div className="flex flex-wrap gap-2">
        {quickQuestions.map((q) => (
          <button
            key={q}
            type="button"
            disabled={loading}
            onClick={() => void sendMessage(q)}
            className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:border-sky-500 hover:bg-sky-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 transition-colors"
          >
            {q}
          </button>
        ))}
      </div>

      {/* Chat Thread */}
      <div className="hc-surface flex flex-col rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="max-h-[460px] space-y-4 overflow-y-auto p-5">
          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                  msg.role === 'user'
                    ? 'hc-primary-btn bg-sky-700 text-white'
                    : 'border border-slate-200 bg-slate-50 text-slate-900 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-100'
                }`}
              >
                <div className="flex items-center justify-between gap-4 pb-1 text-xs opacity-75">
                  <span className="flex items-center gap-1.5 font-semibold">
                    {msg.role === 'assistant' && <Bot className="h-3.5 w-3.5" aria-hidden="true" />}
                    {msg.role === 'user' ? 'You' : 'CareCircle Assistant'}
                  </span>
                  {msg.role === 'assistant' && (
                    <button
                      type="button"
                      onClick={() => handleToggleSpeak(msg)}
                      aria-label={speakingId === msg.id ? 'Stop reading' : 'Read message aloud'}
                      className="inline-flex items-center gap-1 hover:underline"
                    >
                      {speakingId === msg.id ? (
                        <>
                          <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
                          Stop
                        </>
                      ) : (
                        <>
                          <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                          Listen
                        </>
                      )}
                    </button>
                  )}
                </div>
                <div className="whitespace-pre-wrap">{msg.content}</div>
              </div>
            </div>
          ))}

          {loading && (
            <div className="flex justify-start">
              <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">
                Reviewing CareCircle schedule...
              </div>
            </div>
          )}
        </div>

        {/* Input Form */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendMessage(input);
          }}
          className="flex items-center gap-2 border-t border-slate-200 p-4 dark:border-slate-800"
        >
          {speechSupported && (
            <button
              type="button"
              onClick={toggleVoiceInput}
              aria-label={listening ? 'Stop voice input' : 'Start voice input'}
              className={`rounded-xl border px-3.5 py-3 transition-colors ${
                listening
                  ? 'border-rose-500 bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                  : 'border-slate-300 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800'
              }`}
            >
              {listening ? <MicOff className="h-5 w-5" aria-hidden="true" /> : <Mic className="h-5 w-5" aria-hidden="true" />}
            </button>
          )}

          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={
              listening
                ? 'Listening... speak your question'
                : 'Ask about today’s medicines, appointments, or weekly adherence...'
            }
            className="flex-1 rounded-xl border border-slate-300 bg-white px-4 py-3 text-base text-slate-900 focus:border-sky-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
          />

          <button
            type="submit"
            disabled={loading || !input.trim()}
            className="hc-primary-btn inline-flex items-center gap-2 rounded-xl bg-sky-700 px-5 py-3 text-sm font-semibold text-white hover:bg-sky-800 disabled:opacity-50"
          >
            <Send className="h-4 w-4" aria-hidden="true" />
            <span className="hidden sm:inline">Send</span>
          </button>
        </form>
      </div>
    </div>
  );
};
