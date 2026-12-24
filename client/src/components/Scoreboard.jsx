import React from 'react';
import { CloudOff, Flame, Sparkles, Trophy, Zap } from 'lucide-react';

export function ballBadgeClasses(ball) {
  if (ball.isWicket) return 'bg-gradient-to-br from-rose-500 to-red-600 text-white ring-rose-300/60 shadow-md shadow-rose-500/40';
  if (ball.runsBatter === 6) return 'bg-gradient-to-br from-sky-400 to-cyan-500 text-slate-950 ring-sky-200/70 shadow-md shadow-sky-500/40';
  if (ball.runsBatter === 4) return 'bg-gradient-to-br from-amber-300 to-amber-500 text-slate-950 ring-amber-200/70 shadow-md shadow-amber-500/30';
  if (ball.extrasType) return 'bg-violet-500/25 text-violet-200 ring-violet-400/45';
  if (ball.runs === 0) return 'bg-slate-800/90 text-slate-400 ring-slate-700';
  return 'bg-emerald-500/18 text-emerald-200 ring-emerald-400/40';
}

export function Scoreboard({ snapshot, offlineCachedAt, wsReplayedCount, lastEvent }) {
  if (!snapshot?.scoreboard) {
    return (
      <section className="stadium-card rounded-2xl p-5" aria-busy="true" aria-label="Loading scoreboard">
        <div className="shimmer-bar h-5 w-48 rounded" />
        <div className="mt-4 shimmer-bar h-14 w-56 rounded-lg" />
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
          <div className="shimmer-bar h-12 rounded-xl" />
          <div className="shimmer-bar h-12 rounded-xl" />
          <div className="shimmer-bar h-12 rounded-xl col-span-2 sm:col-span-1" />
        </div>
      </section>
    );
  }

  const { match, scoreboard: sb } = snapshot;
  const maxBalls = sb.maxOvers * 6;
  const progressPct = Math.min(100, Math.round((sb.legalBalls / Math.max(1, maxBalls)) * 100));

  const eventAnimClass =
    lastEvent?.kind === 'wicket'
      ? 'animate-event-wicket border-rose-500/55'
      : lastEvent?.kind === 'six'
      ? 'animate-event-six border-sky-400/55'
      : lastEvent?.kind === 'four'
      ? 'animate-event-four border-amber-400/50'
      : '';

  const sweepGradient =
    lastEvent?.kind === 'wicket'
      ? 'from-transparent via-rose-500/30 to-transparent'
      : lastEvent?.kind === 'six'
      ? 'from-transparent via-sky-400/35 to-transparent'
      : lastEvent?.kind === 'four'
      ? 'from-transparent via-amber-400/30 to-transparent'
      : '';

  return (
    <section
      aria-label="Live scoreboard"
      className={`stadium-card relative overflow-hidden rounded-2xl p-4 sm:p-5 ${eventAnimClass}`}
    >
      {/* Dynamic broadcast sweep beam on WICKET / SIX / FOUR */}
      {lastEvent && sweepGradient && (
        <div
          key={`beam-${lastEvent.seq}`}
          className={`event-sweep-beam pointer-events-none absolute inset-y-0 w-1/2 bg-gradient-to-r ${sweepGradient}`}
          aria-hidden="true"
        />
      )}

      {/* Ambient top glow matching batting team color */}
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-1 transition-all duration-500"
        style={{
          background: `linear-gradient(90deg, transparent, ${sb.battingTeamColor || '#00E59B'}, transparent)`,
        }}
        aria-hidden="true"
      />

      {offlineCachedAt && (
        <div
          role="status"
          className="animate-panel-enter mb-3 flex items-center gap-2 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-1.5 text-xs text-amber-200"
        >
          <CloudOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>
            Offline mode · Showing saved scorecard from{' '}
            {new Date(offlineCachedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
          </span>
        </div>
      )}

      {/* Top metadata row */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-slate-200">{match.title}</span>
          <span className="hidden text-slate-600 sm:inline">•</span>
          <span className="hidden sm:inline">{match.venue}</span>
        </div>
        <div className="flex items-center gap-2 font-mono-nums text-[11px]">
          {lastEvent?.kind === 'wicket' && (
            <span className="animate-pill-pop inline-flex items-center gap-1 rounded-md bg-rose-500/25 px-2 py-0.5 font-bold text-rose-200 ring-1 ring-rose-400/50">
              <Flame className="h-3 w-3" aria-hidden="true" /> WICKET!
            </span>
          )}
          {lastEvent?.kind === 'six' && (
            <span className="animate-pill-pop inline-flex items-center gap-1 rounded-md bg-sky-500/25 px-2 py-0.5 font-bold text-sky-200 ring-1 ring-sky-400/50">
              <Sparkles className="h-3 w-3" aria-hidden="true" /> MAXIMUM 6!
            </span>
          )}
          {lastEvent?.kind === 'four' && (
            <span className="animate-pill-pop inline-flex items-center gap-1 rounded-md bg-amber-500/25 px-2 py-0.5 font-bold text-amber-200 ring-1 ring-amber-400/50">
              FOUR!
            </span>
          )}
          <span className="rounded-md bg-slate-800/90 px-2 py-0.5 text-slate-300">
            Inn {sb.innings} · Cycle #{sb.cycle}
          </span>
          <span
            key={`seq-${sb.lastSeq}`}
            className="animate-score-tick rounded-md bg-slate-800/90 px-2 py-0.5 text-emerald-300"
          >
            Seq #{sb.lastSeq}
          </span>
          {wsReplayedCount > 0 && (
            <span className="hidden rounded-md bg-sky-500/15 px-2 py-0.5 text-sky-300 sm:inline">
              Synced +{wsReplayedCount}
            </span>
          )}
        </div>
      </div>

      {/* Main Scoreline + Rates */}
      <div className="mt-3 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex flex-wrap items-baseline gap-3">
            <div className="flex items-center gap-2.5">
              <span
                className="flex h-11 w-11 items-center justify-center rounded-xl font-display text-sm font-extrabold text-slate-950 shadow-lg transition-transform duration-300 hover:scale-105"
                style={{
                  backgroundColor: sb.battingTeamColor || '#00E59B',
                  boxShadow: `0 8px 24px -8px ${sb.battingTeamColor || '#00E59B'}`,
                }}
              >
                {sb.battingTeam}
              </span>
              <span
                key={`score-${sb.innings}-${sb.runs}-${sb.wickets}`}
                className="animate-score-tick inline-block font-display text-4xl font-extrabold tracking-tight text-white tabular-nums sm:text-5xl"
                aria-label={`Score ${sb.runs} for ${sb.wickets} in ${sb.overs} overs`}
              >
                {sb.runs}/{sb.wickets}
              </span>
            </div>

            <div className="flex flex-wrap items-baseline gap-2.5">
              <span
                key={`ov-${sb.overs}`}
                className="font-mono-nums text-lg font-semibold text-slate-300 sm:text-xl"
              >
                ({sb.overs}
                <span className="text-sm text-slate-500">/{sb.maxOvers}</span> ov)
              </span>
              <span className="rounded-lg border border-slate-700/80 bg-slate-900/90 px-2.5 py-0.5 font-mono-nums text-xs font-semibold text-emerald-300 transition-colors">
                CRR {Number(sb.runRate || 0).toFixed(2)}
              </span>
              {sb.requiredRunRate !== null && !sb.resultText && (
                <span className="rounded-lg border border-amber-500/35 bg-amber-500/14 px-2.5 py-0.5 font-mono-nums text-xs font-semibold text-amber-300">
                  RRR {Number(sb.requiredRunRate).toFixed(2)}
                </span>
              )}
            </div>
          </div>

          {/* Context line: Target / Result / Innings 1 */}
          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs sm:text-sm">
            {sb.resultText ? (
              <span className="animate-pill-pop inline-flex items-center gap-1.5 rounded-full border border-amber-400/45 bg-amber-500/16 px-3 py-1 font-semibold text-amber-200 shadow-sm shadow-amber-500/20">
                <Trophy className="h-3.5 w-3.5 text-amber-300" aria-hidden="true" />
                {sb.resultText}
              </span>
            ) : match.status === 'innings_break' ? (
              <span className="animate-pill-pop inline-flex items-center gap-1.5 rounded-full border border-sky-400/45 bg-sky-500/16 px-3 py-1 font-semibold text-sky-200">
                <Zap className="h-3.5 w-3.5 text-sky-300" aria-hidden="true" />
                Innings Break · {sb.bowlingTeam} set target {sb.target ?? sb.runs + 1}
              </span>
            ) : sb.target !== null ? (
              <span className="font-medium text-amber-200">
                {sb.battingTeamName} need{' '}
                <strong className="font-mono-nums text-white">{sb.runsNeeded}</strong> runs in{' '}
                <strong className="font-mono-nums text-white">{sb.ballsRemaining}</strong> balls (Target {sb.target})
              </span>
            ) : (
              <span className="text-slate-400">
                {match.toss?.text || `${sb.battingTeamName} batting first`}
              </span>
            )}
            {sb.firstInningsSummaryLine && sb.innings === 2 && (
              <span className="font-mono-nums text-xs text-slate-400">
                · 1st inn: {sb.firstInningsSummaryLine}
              </span>
            )}
          </div>

          {/* Animated innings progress bar with moving sheen */}
          <div className="mt-3 h-1.5 w-full max-w-md overflow-hidden rounded-full bg-slate-800/90" aria-hidden="true">
            <div
              className="progress-sheen relative h-full overflow-hidden rounded-full bg-gradient-to-r from-emerald-500 via-teal-400 to-sky-400 transition-all duration-500 ease-out"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>

        {/* Crease & Bowler Broadcast Strips */}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 lg:min-w-[460px]">
          <div className="rounded-xl border border-emerald-500/30 bg-slate-900/75 px-3 py-2 transition duration-200 hover:border-emerald-400/50 hover:bg-slate-900/95">
            <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-emerald-400">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-live-dot" aria-hidden="true" />
                Striker *
              </span>
              <span className="font-mono-nums text-slate-400">SR {sb.striker?.strikeRate ?? 0}</span>
            </div>
            <p className="mt-0.5 truncate text-xs font-bold text-white">{sb.striker?.name || '—'}</p>
            <p
              key={`st-${sb.striker?.runs}-${sb.striker?.balls}`}
              className="animate-score-tick inline-block font-mono-nums text-sm font-bold text-emerald-300"
            >
              {sb.striker?.runs ?? 0}
              <span className="ml-1 text-xs font-normal text-slate-400">({sb.striker?.balls ?? 0})</span>
            </p>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/60 px-3 py-2 transition duration-200 hover:border-slate-700 hover:bg-slate-900/90">
            <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              <span>Non-striker</span>
              <span className="font-mono-nums">SR {sb.nonStriker?.strikeRate ?? 0}</span>
            </div>
            <p className="mt-0.5 truncate text-xs font-semibold text-slate-200">{sb.nonStriker?.name || '—'}</p>
            <p className="font-mono-nums text-sm font-semibold text-slate-200">
              {sb.nonStriker?.runs ?? 0}
              <span className="ml-1 text-xs font-normal text-slate-400">({sb.nonStriker?.balls ?? 0})</span>
            </p>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/60 px-3 py-2 transition duration-200 hover:border-sky-500/35 hover:bg-slate-900/90">
            <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-sky-400">
              <span>Bowler</span>
              <span className="font-mono-nums text-slate-400">Econ {sb.bowler?.economy ?? 0}</span>
            </div>
            <p className="mt-0.5 truncate text-xs font-semibold text-slate-200">{sb.bowler?.name || '—'}</p>
            <p
              key={`bw-${sb.bowler?.wickets}-${sb.bowler?.runs}-${sb.bowler?.overs}`}
              className="animate-score-tick inline-block font-mono-nums text-sm font-semibold text-sky-300"
            >
              {sb.bowler?.wickets ?? 0}/{sb.bowler?.runs ?? 0}
              <span className="ml-1 text-xs font-normal text-slate-400">({sb.bowler?.overs ?? '0.0'})</span>
            </p>
          </div>
        </div>
      </div>

      {/* Recent 12 balls ribbon with spring pop on new delivery */}
      <div className="mt-4 flex items-center gap-2 border-t border-slate-800/80 pt-3">
        <span className="shrink-0 font-mono-nums text-[10px] font-semibold uppercase tracking-wider text-slate-400">
          This spell
        </span>
        <div className="scrollbar-thin flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {sb.recentBalls?.length > 0 ? (
            sb.recentBalls.map((ball, idx) => {
              const isLatest = idx === sb.recentBalls.length - 1;
              return (
                <span
                  key={ball.seq}
                  title={`Ov ${ball.displayOver}: ${ball.batter} vs ${ball.bowler} (${ball.badge})`}
                  className={`inline-flex h-7 min-w-[28px] shrink-0 items-center justify-center rounded-full px-1.5 font-mono-nums text-[11px] font-bold ring-1 transition-transform hover:scale-110 ${ballBadgeClasses(ball)} ${
                    isLatest ? 'animate-pill-pop ring-2' : ''
                  }`}
                >
                  {ball.badge}
                </span>
              );
            })
          ) : (
            <span className="text-xs text-slate-500">Waiting for first ball…</span>
          )}
        </div>
      </div>
    </section>
  );
}
