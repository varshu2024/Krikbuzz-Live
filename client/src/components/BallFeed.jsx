import React from 'react';
import { Sparkles, Trophy } from 'lucide-react';
import { ballBadgeClasses } from './Scoreboard.jsx';

export function InningsSummaryCard({ summary }) {
  if (!summary) return null;
  return (
    <article className="animate-panel-enter mb-3 rounded-xl border border-sky-400/40 bg-gradient-to-br from-sky-500/14 via-slate-900/90 to-emerald-500/10 p-3.5 shadow-lg shadow-sky-500/10">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-sky-500/20 text-sky-300 ring-1 ring-sky-400/35">
            <Trophy className="h-3.5 w-3.5" aria-hidden="true" />
          </span>
          <h3 className="text-xs font-bold uppercase tracking-wider text-sky-200">
            AI Innings {summary.innings} Summary
          </h3>
        </div>
        <span className="rounded bg-slate-800/80 px-1.5 py-0.5 font-mono-nums text-[10px] text-slate-400">
          {summary.aiSource}
        </span>
      </div>
      <p className="mt-2 text-sm font-medium text-white">{summary.summary}</p>
      {Array.isArray(summary.highlights) && summary.highlights.length > 0 && (
        <ul className="mt-2.5 space-y-1.5">
          {summary.highlights.map((h, i) => (
            <li
              key={i}
              style={{ animationDelay: `${i * 75}ms` }}
              className="animate-lb-in flex items-start gap-2 text-xs text-slate-200"
            >
              <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-emerald-500/20 font-mono-nums text-[10px] font-bold text-emerald-300">
                {i + 1}
              </span>
              <span>{h}</span>
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}

export function BallFeed({ balls, inningsSummaries = [], activeCycle, loading }) {
  const latestBalls = [...balls]
    .filter((b) => (activeCycle ? b.cycle === activeCycle : true))
    .sort((a, b) => b.seq - a.seq);

  if (loading && latestBalls.length === 0) {
    return (
      <div className="space-y-2.5 p-1" aria-busy="true">
        {[1, 2, 3, 4].map((n) => (
          <div key={n} className="shimmer-bar h-16 rounded-xl" />
        ))}
      </div>
    );
  }

  if (latestBalls.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-700/80 px-6 py-12 text-center">
        <Sparkles className="h-7 w-7 text-slate-500" aria-hidden="true" />
        <p className="mt-3 text-sm font-semibold text-slate-200">Ready for the first delivery</p>
        <p className="mt-1 max-w-xs text-xs text-slate-400">
          Balls stream live over WebSocket as soon as the bowler runs in. Every delivery gets grounded AI commentary.
        </p>
      </div>
    );
  }

  // Group over totals for neat dividers
  const overStats = new Map();
  for (const b of latestBalls) {
    const key = `${b.innings}-${b.over}`;
    if (!overStats.has(key)) {
      overStats.set(key, { runs: 0, wickets: 0, bowler: b.bowler, legal: 0 });
    }
    const st = overStats.get(key);
    st.runs += b.runs;
    if (b.isWicket) st.wickets += 1;
    if (b.isLegal) st.legal += 1;
  }

  const elements = [];
  let prevOverKey = null;

  for (const summary of [...inningsSummaries].sort((a, b) => b.innings - a.innings)) {
    elements.push(<InningsSummaryCard key={`sum-${summary.cycle}-${summary.innings}`} summary={summary} />);
  }

  for (const ball of latestBalls) {
    const overKey = `${ball.innings}-${ball.over}`;
    if (overKey !== prevOverKey) {
      const st = overStats.get(overKey);
      const bucket = st.runs <= 5 ? '0-5' : st.runs <= 10 ? '6-10' : '11+';
      elements.push(
        <div
          key={`hdr-${overKey}`}
          className="flex items-center justify-between rounded-lg bg-slate-900/90 px-3 py-1.5 text-[11px] font-semibold text-slate-300"
        >
          <span>
            Inn {ball.innings} · Over {ball.over} ({ball.over - 1}.1–{ball.over - 1}.6) · {st.bowler}
          </span>
          <span className="font-mono-nums text-emerald-300">
            {st.runs} runs · {st.wickets} wkt
            {st.legal >= 6 && <span className="ml-1.5 rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300">{bucket}</span>}
          </span>
        </div>
      );
      prevOverKey = overKey;
    }

    elements.push(
      <article
        key={ball.seq}
        className={`animate-ball-in rounded-xl border px-3.5 py-2.5 transition ${
          ball.isWicket
            ? 'border-rose-500/40 bg-rose-500/8'
            : ball.runsBatter === 6
            ? 'border-sky-500/35 bg-sky-500/7'
            : ball.runsBatter === 4
            ? 'border-amber-500/30 bg-amber-500/6'
            : 'border-slate-800/80 bg-slate-900/45 hover:border-slate-700/80'
        }`}
      >
        <div className="flex items-start gap-3">
          <div className="flex flex-col items-center gap-1 pt-0.5">
            <span
              className={`inline-flex h-8 min-w-[34px] items-center justify-center rounded-full px-1.5 font-mono-nums text-xs font-extrabold ring-1 ${ballBadgeClasses(ball)}`}
            >
              {ball.badge}
            </span>
            <span className="font-mono-nums text-[10px] text-slate-500">{ball.displayOver}</span>
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <p className="text-xs font-semibold text-slate-200">
                {ball.bowler} <span className="font-normal text-slate-500">to</span> {ball.batter}
              </p>
              <div className="flex items-center gap-1.5 font-mono-nums text-[10px] text-slate-500">
                <span>#{ball.seq}</span>
                {ball.aiSource && (
                  <span className="inline-flex items-center gap-1 rounded bg-slate-800/80 px-1.5 py-0.5 text-slate-400">
                    <Sparkles className="h-2.5 w-2.5 text-emerald-400" aria-hidden="true" />
                    {ball.aiSource.replace('grounded-', '')}
                  </span>
                )}
              </div>
            </div>

            {ball.commentary ? (
              <p className="animate-panel-enter mt-1 text-xs leading-relaxed text-slate-300">{ball.commentary}</p>
            ) : (
              <div className="mt-1.5 flex items-center gap-2 text-[11px] text-emerald-300/80">
                <span className="inline-flex items-center gap-1" aria-hidden="true">
                  <span className="typing-dot h-1.5 w-1.5 rounded-full bg-emerald-400" />
                  <span className="typing-dot h-1.5 w-1.5 rounded-full bg-emerald-400" />
                  <span className="typing-dot h-1.5 w-1.5 rounded-full bg-emerald-400" />
                </span>
                <span>Generating AI commentary…</span>
              </div>
            )}
          </div>
        </div>
      </article>
    );
  }

  return (
    <div className="space-y-2" aria-live="polite" aria-label="Ball by ball commentary feed">
      {elements}
    </div>
  );
}
