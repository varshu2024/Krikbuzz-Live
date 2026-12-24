import React from 'react';
import { Flame, Sparkles, Trophy, X } from 'lucide-react';

export function WicketToast({ toast, onDismiss }) {
  if (!toast) return null;

  const palette = {
    wicket: {
      box: 'border-rose-400/65 bg-rose-950/94 text-rose-50 shadow-rose-600/40',
      bar: 'bg-rose-400',
    },
    six: {
      box: 'border-sky-400/65 bg-sky-950/94 text-sky-50 shadow-sky-600/35',
      bar: 'bg-sky-400',
    },
    summary: {
      box: 'border-emerald-400/55 bg-emerald-950/94 text-emerald-50 shadow-emerald-600/30',
      bar: 'bg-emerald-400',
    },
    score: {
      box: 'border-amber-400/55 bg-amber-950/94 text-amber-50 shadow-amber-600/30',
      bar: 'bg-amber-400',
    },
  };
  const style = palette[toast.kind] || palette.score;
  const Icon = toast.kind === 'wicket' ? Flame : toast.kind === 'six' ? Sparkles : Trophy;

  return (
    <div
      role="alert"
      aria-live="assertive"
      className="pointer-events-none fixed bottom-20 left-1/2 z-50 w-[92vw] max-w-sm -translate-x-1/2 sm:bottom-6 sm:left-auto sm:right-6 sm:translate-x-0"
    >
      <div
        key={`${toast.kind}-${toast.title}-${toast.body}`}
        className={`animate-toast-pop pointer-events-auto relative overflow-hidden rounded-2xl border px-4 py-3 shadow-2xl backdrop-blur-xl ${style.box}`}
      >
        <div className="flex items-start gap-3">
          <div className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white/10">
            <Icon className="h-4.5 w-4.5" aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="font-display text-sm font-extrabold tracking-wide uppercase">{toast.title}</p>
            <p className="mt-0.5 text-xs opacity-90">{toast.body}</p>
          </div>
          <button
            type="button"
            onClick={onDismiss}
            className="btn-tactile rounded-md p-1 opacity-70 hover:bg-white/10 hover:opacity-100"
            aria-label="Dismiss notification"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        {/* Animated countdown strip */}
        <div className="absolute inset-x-0 bottom-0 h-0.5 bg-white/10" aria-hidden="true">
          <div className={`animate-toast-countdown h-full ${style.bar}`} />
        </div>
      </div>
    </div>
  );
}
