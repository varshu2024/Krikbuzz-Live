import React, { useEffect, useState } from 'react';
import { CheckCircle2, Lock, Target } from 'lucide-react';
import { api } from '../api.js';

const BUCKET_OPTIONS = [
  { id: '0-5', label: '0–5', hint: 'Tight over', accent: 'hover:border-emerald-400/60 hover:bg-emerald-500/10' },
  { id: '6-10', label: '6–10', hint: 'Balanced', accent: 'hover:border-amber-400/60 hover:bg-amber-500/10' },
  { id: '11+', label: '11+', hint: 'Big over', accent: 'hover:border-sky-400/60 hover:bg-sky-500/10' },
];

export function PredictPanel({
  matchId,
  cycle,
  predictionWindow,
  myPredictions = [],
  user,
  onOpenAuth,
  onPredictionCreated,
}) {
  const [selectedBucket, setSelectedBucket] = useState('6-10');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    setError('');
    setSuccess('');
  }, [matchId, cycle, predictionWindow?.innings, predictionWindow?.over]);

  const existingForWindow = predictionWindow
    ? myPredictions.find(
        (p) =>
          p.cycle === cycle &&
          p.innings === predictionWindow.innings &&
          p.over === predictionWindow.over
      )
    : null;

  async function handleSubmit() {
    if (!user) {
      onOpenAuth?.();
      return;
    }
    if (!predictionWindow) return;

    setSubmitting(true);
    setError('');
    setSuccess('');
    try {
      const res = await api.predict(matchId, {
        innings: predictionWindow.innings,
        over: predictionWindow.over,
        bucket: selectedBucket,
      });
      setSuccess(`Locked in ${selectedBucket} runs for Inn ${predictionWindow.innings} Over ${predictionWindow.over}!`);
      onPredictionCreated?.(res.prediction);
    } catch (err) {
      setError(err.message || 'Could not submit prediction.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-slate-800/90 bg-slate-950/60 p-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Target className="h-4 w-4 text-emerald-400" aria-hidden="true" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-white">Predict Next Over</h3>
          </div>
          <span className="font-mono-nums text-[10px] text-slate-400">
            Exact <strong className="text-emerald-300">+10</strong> · Close <strong className="text-amber-300">+3</strong>
          </span>
        </div>

        {!predictionWindow ? (
          <div className="mt-3 flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-900/60 px-3 py-3 text-xs text-slate-400">
            <Lock className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
            <span>No upcoming overs open for prediction right now. Next window opens automatically.</span>
          </div>
        ) : existingForWindow ? (
          <div className="mt-3 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3.5 py-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-emerald-200">
              <CheckCircle2 className="h-4 w-4 text-emerald-400" aria-hidden="true" />
              <span>
                Predicted for Inn {predictionWindow.innings} · Over {predictionWindow.over} ({predictionWindow.displayRange})
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-300">
              Your pick:{' '}
              <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 font-mono-nums font-bold text-emerald-200">
                {existingForWindow.bucket} runs
              </span>{' '}
              · Auto-scored once the 6th legal ball is bowled.
            </p>
          </div>
        ) : (
          <div className="mt-3">
            <p className="text-xs text-slate-300">
              How many runs in{' '}
              <strong className="text-white">
                Innings {predictionWindow.innings}, Over {predictionWindow.over}
              </strong>{' '}
              <span className="font-mono-nums text-[11px] text-slate-400">({predictionWindow.displayRange})</span>?
            </p>

            <div className="mt-2.5 grid grid-cols-3 gap-2" role="radiogroup" aria-label="Runs bucket prediction">
              {BUCKET_OPTIONS.map((opt) => {
                const active = selectedBucket === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => setSelectedBucket(opt.id)}
                    className={`btn-tactile flex min-h-[58px] flex-col items-center justify-center rounded-xl border px-2 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                      active
                        ? 'scale-[1.03] border-emerald-400 bg-gradient-to-b from-emerald-500/24 to-emerald-500/10 text-white shadow-lg shadow-emerald-500/20'
                        : `border-slate-800 bg-slate-900/70 text-slate-300 ${opt.accent}`
                    }`}
                  >
                    <span className="font-display text-base font-extrabold tabular-nums">{opt.label}</span>
                    <span className="text-[10px] text-slate-400">{opt.hint}</span>
                  </button>
                );
              })}
            </div>

            {error && (
              <p role="alert" className="animate-alert-shake mt-2 rounded-lg border border-rose-500/35 bg-rose-500/10 px-2.5 py-1.5 text-xs text-rose-200">
                {error}
              </p>
            )}
            {success && (
              <p role="status" className="animate-pill-pop mt-2 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1.5 text-xs text-emerald-200">
                {success}
              </p>
            )}

            <button
              type="button"
              onClick={handleSubmit}
              disabled={submitting}
              className="btn-tactile mt-3 flex min-h-[42px] w-full items-center justify-center rounded-xl bg-gradient-to-r from-emerald-400 to-teal-400 px-4 py-2 text-xs font-extrabold uppercase tracking-wide text-slate-950 shadow-lg shadow-emerald-500/25 hover:brightness-110 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300"
            >
              {user
                ? submitting
                  ? 'Locking prediction…'
                  : `Lock ${selectedBucket} Runs · Over ${predictionWindow.over}`
                : 'Sign in to Predict'}
            </button>
            <p className="mt-1.5 text-center text-[10px] text-slate-500">
              Locks immediately when the first ball of Over {predictionWindow.over} is bowled · One pick per over.
            </p>
          </div>
        )}
      </div>

      {/* Personal history */}
      {user && (
        <div className="rounded-xl border border-slate-800/80 bg-slate-950/40 p-3">
          <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Your Recent Picks</h4>
          {myPredictions.length === 0 ? (
            <p className="mt-2 text-xs text-slate-500">No predictions yet for this match. Pick the next over above!</p>
          ) : (
            <ul className="mt-2 space-y-1.5 max-h-48 overflow-y-auto scrollbar-thin pr-1">
              {myPredictions.slice(0, 8).map((p) => (
                <li
                  key={p.id}
                  className="flex items-center justify-between rounded-lg bg-slate-900/70 px-2.5 py-1.5 text-xs"
                >
                  <div className="flex items-center gap-2">
                    <span className="font-mono-nums text-[11px] text-slate-400">
                      C{p.cycle}·I{p.innings}·O{p.over}
                    </span>
                    <span className="font-semibold text-white">{p.bucket}</span>
                  </div>
                  {p.scored ? (
                    <span
                      className={`rounded px-1.5 py-0.5 font-mono-nums text-[10px] font-bold ${
                        p.points === 10
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : p.points === 3
                          ? 'bg-amber-500/20 text-amber-300'
                          : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      +{p.points} ({p.actualRuns}r)
                    </span>
                  ) : (
                    <span className="rounded bg-sky-500/15 px-1.5 py-0.5 font-mono-nums text-[10px] font-semibold text-sky-300">
                      PENDING
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
