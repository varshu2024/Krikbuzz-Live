import React, { useState } from 'react';
import { FastForward, Play, RotateCcw, ShieldCheck, SkipForward } from 'lucide-react';
import { api } from '../api.js';

export function AdminBar({ matchId, onSimulated }) {
  const [busy, setBusy] = useState('');
  const [feedback, setFeedback] = useState('');

  async function trigger(action, label) {
    setBusy(action);
    setFeedback('');
    try {
      await api.simulate(matchId, { action });
      setFeedback(`Triggered: ${label}`);
      onSimulated?.();
    } catch (err) {
      setFeedback(err.message || 'Simulation failed');
    } finally {
      setBusy('');
    }
  }

  return (
    <section
      aria-label="Admin simulation controls"
      className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/30 bg-amber-500/8 px-3.5 py-2"
    >
      <div className="flex items-center gap-2 text-xs font-semibold text-amber-200">
        <ShieldCheck className="h-4 w-4 text-amber-400" aria-hidden="true" />
        <span>Admin Simulator Controls</span>
        {feedback && <span className="font-mono-nums text-[11px] text-amber-300/90">· {feedback}</span>}
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          disabled={Boolean(busy)}
          onClick={() => trigger('ball', 'Bowl 1 ball')}
          className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-amber-400/35 bg-amber-500/15 px-2.5 py-1 text-xs font-semibold text-amber-100 transition hover:bg-amber-500/25 disabled:opacity-50"
        >
          <Play className="h-3 w-3" aria-hidden="true" />
          Bowl Ball
        </button>
        <button
          type="button"
          disabled={Boolean(busy)}
          onClick={() => trigger('over', 'Finish over')}
          className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900/70 px-2.5 py-1 text-xs font-semibold text-slate-200 transition hover:border-amber-400/40 disabled:opacity-50"
        >
          <FastForward className="h-3 w-3" aria-hidden="true" />
          Finish Over
        </button>
        <button
          type="button"
          disabled={Boolean(busy)}
          onClick={() => trigger('innings', 'Finish innings')}
          className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900/70 px-2.5 py-1 text-xs font-semibold text-slate-200 transition hover:border-amber-400/40 disabled:opacity-50"
        >
          <SkipForward className="h-3 w-3" aria-hidden="true" />
          End Innings
        </button>
        <button
          type="button"
          disabled={Boolean(busy)}
          onClick={() => trigger('reset', 'New cycle')}
          className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-rose-500/35 bg-rose-500/12 px-2.5 py-1 text-xs font-semibold text-rose-200 transition hover:bg-rose-500/22 disabled:opacity-50"
        >
          <RotateCcw className="h-3 w-3" aria-hidden="true" />
          New Cycle
        </button>
      </div>
    </section>
  );
}
