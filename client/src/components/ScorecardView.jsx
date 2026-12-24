import React, { useEffect, useState } from 'react';
import { BarChart3 } from 'lucide-react';

function OverRunsChart({ overSummaries, maxOvers }) {
  if (!overSummaries?.length) {
    return (
      <div className="rounded-xl border border-dashed border-slate-800 p-4 text-center text-xs text-slate-500">
        Over-by-over chart appears as soon as deliveries are bowled.
      </div>
    );
  }

  const maxRuns = Math.max(16, ...overSummaries.map((o) => o.runs));
  const chartH = 120;
  const barSlot = 44;
  const totalSlots = Math.max(overSummaries.length, Math.min(maxOvers, 8));
  const svgW = Math.max(280, totalSlots * barSlot + 32);

  return (
    <div className="rounded-xl border border-slate-800/90 bg-slate-950/60 p-3">
      <div className="mb-2 flex items-center justify-between text-[11px]">
        <span className="inline-flex items-center gap-1.5 font-semibold text-slate-300">
          <BarChart3 className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
          Runs per Over & Buckets
        </span>
        <span className="font-mono-nums text-[10px] text-slate-500">lines: 5 / 10 runs</span>
      </div>
      <div className="scrollbar-thin overflow-x-auto">
        <svg viewBox={`0 0 ${svgW} ${chartH + 34}`} className="h-36 w-full min-w-[260px]" role="img" aria-label="Over by over runs bar chart">
          {/* Bucket threshold lines at 5 and 10 */}
          {[5, 10].map((val) => {
            const y = chartH - (val / maxRuns) * (chartH - 18) + 8;
            return (
              <g key={val}>
                <line x1="20" x2={svgW - 8} y1={y} y2={y} stroke="rgba(148,163,184,0.22)" strokeDasharray="4 4" />
                <text x="4" y={y + 3} fontSize="9" fill="#64748B" fontFamily="JetBrains Mono">{val}</text>
              </g>
            );
          })}

          {overSummaries.map((ov, i) => {
            const barH = Math.max(4, (ov.runs / maxRuns) * (chartH - 18));
            const x = 28 + i * barSlot;
            const y = chartH - barH + 8;
            const fill = ov.runs >= 11 ? '#38BDF8' : ov.runs >= 6 ? '#F59E0B' : '#10B981';
            return (
              <g key={ov.over}>
                <rect
                  x={x}
                  y={y}
                  width="26"
                  height={barH}
                  rx="5"
                  fill={fill}
                  style={{ animationDelay: `${i * 55}ms` }}
                  className="animate-bar-grow transition-all duration-300 hover:brightness-125"
                />
                <text x={x + 13} y={y - 4} textAnchor="middle" fontSize="10" fontWeight="700" fill="#F1F5F9" fontFamily="JetBrains Mono">
                  {ov.runs}
                </text>
                {ov.wickets > 0 && (
                  <circle cx={x + 13} cy={Math.min(chartH + 2, y + barH - 7)} r="5" fill="#EF4444" stroke="#070D14" strokeWidth="1.5" className="animate-pill-pop" />
                )}
                <text x={x + 13} y={chartH + 24} textAnchor="middle" fontSize="10" fill="#94A3B8" fontFamily="JetBrains Mono">
                  O{ov.over}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

export function ScorecardView({ snapshot }) {
  const defaultInn = snapshot?.scoreboard?.innings || 1;
  const matchId = snapshot?.match?.id;
  const [selectedInn, setSelectedInn] = useState(defaultInn);

  useEffect(() => {
    setSelectedInn(defaultInn);
  }, [matchId]);

  const inn = snapshot?.innings?.[selectedInn] || snapshot?.innings?.[1];

  if (!snapshot?.innings) {
    return <div className="shimmer-bar h-64 rounded-xl" />;
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        {[1, 2].map((num) => {
          const data = snapshot.innings[num];
          const active = selectedInn === num;
          return (
            <button
              key={num}
              type="button"
              onClick={() => setSelectedInn(num)}
              className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                active
                  ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-200'
                  : 'border-slate-800 bg-slate-900/60 text-slate-400 hover:text-white'
              }`}
            >
              {data.battingTeam} · Inn {num}{' '}
              <span className="ml-1 font-mono-nums text-[11px]">{data.runs}/{data.wickets} ({data.overs})</span>
            </button>
          );
        })}
      </div>

      {!inn || (inn.batting.length === 0 && inn.bowling.length === 0) ? (
        <div className="rounded-xl border border-dashed border-slate-800 px-4 py-10 text-center text-xs text-slate-400">
          Innings {selectedInn} has not started yet.
        </div>
      ) : (
        <>
          <OverRunsChart overSummaries={inn.overSummaries} maxOvers={snapshot.match.maxOvers} />

          {/* Batting table */}
          <div className="overflow-x-auto rounded-xl border border-slate-800/90 bg-slate-950/50">
            <table className="w-full min-w-[440px] text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 bg-slate-900/80 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  <th className="px-3 py-2">Batter</th>
                  <th className="px-2 py-2 text-right">R</th>
                  <th className="px-2 py-2 text-right">B</th>
                  <th className="px-2 py-2 text-right">4s</th>
                  <th className="px-2 py-2 text-right">6s</th>
                  <th className="px-3 py-2 text-right">SR</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {inn.batting.map((b) => (
                  <tr key={b.name} className="hover:bg-slate-900/40">
                    <td className="px-3 py-2">
                      <p className={`font-semibold ${b.isOut ? 'text-slate-300' : 'text-white'}`}>
                        {b.name}
                        {!b.isOut && <span className="ml-1 text-emerald-400">*</span>}
                      </p>
                      <p className="text-[11px] text-slate-500">{b.dismissal}</p>
                    </td>
                    <td className="px-2 py-2 text-right font-mono-nums font-bold text-white">{b.runs}</td>
                    <td className="px-2 py-2 text-right font-mono-nums text-slate-400">{b.balls}</td>
                    <td className="px-2 py-2 text-right font-mono-nums text-amber-300/90">{b.fours}</td>
                    <td className="px-2 py-2 text-right font-mono-nums text-sky-300/90">{b.sixes}</td>
                    <td className="px-3 py-2 text-right font-mono-nums text-slate-300">{b.strikeRate}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-slate-700/80 bg-slate-900/60 text-xs">
                  <td className="px-3 py-2 text-slate-300" colSpan={6}>
                    <span className="font-semibold text-white">Extras:</span>{' '}
                    <span className="font-mono-nums text-emerald-300">{inn.extras.total}</span>{' '}
                    <span className="text-slate-400">
                      (wd {inn.extras.wides}, nb {inn.extras.noBalls}, b {inn.extras.byes}, lb {inn.extras.legByes})
                    </span>
                    <span className="mx-2 text-slate-700">|</span>
                    <span className="font-semibold text-white">Total:</span>{' '}
                    <span className="font-mono-nums font-bold text-white">
                      {inn.runs}/{inn.wickets} ({inn.overs} ov, RR {inn.runRate})
                    </span>
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>

          {/* Fall of wickets */}
          {inn.fallOfWickets.length > 0 && (
            <div className="rounded-xl border border-slate-800/80 bg-slate-950/40 p-3">
              <h4 className="text-[11px] font-semibold uppercase tracking-wider text-rose-300">Fall of Wickets</h4>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {inn.fallOfWickets.map((f) => (
                  <span
                    key={`${f.wicket}-${f.over}`}
                    className="rounded-md border border-rose-500/25 bg-rose-500/10 px-2 py-1 font-mono-nums text-[11px] text-rose-200"
                  >
                    {f.score}/{f.wicket} {f.batter} ({f.over})
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Bowling table */}
          <div className="overflow-x-auto rounded-xl border border-slate-800/90 bg-slate-950/50">
            <table className="w-full min-w-[420px] text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 bg-slate-900/80 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  <th className="px-3 py-2">Bowler</th>
                  <th className="px-2 py-2 text-right">O</th>
                  <th className="px-2 py-2 text-right">M</th>
                  <th className="px-2 py-2 text-right">R</th>
                  <th className="px-2 py-2 text-right">W</th>
                  <th className="px-2 py-2 text-right">WD/NB</th>
                  <th className="px-3 py-2 text-right">Econ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {inn.bowling.map((bw) => (
                  <tr key={bw.name} className="hover:bg-slate-900/40">
                    <td className="px-3 py-2 font-semibold text-slate-100">{bw.name}</td>
                    <td className="px-2 py-2 text-right font-mono-nums text-slate-300">{bw.overs}</td>
                    <td className="px-2 py-2 text-right font-mono-nums text-slate-400">{bw.maidens}</td>
                    <td className="px-2 py-2 text-right font-mono-nums text-slate-200">{bw.runs}</td>
                    <td className="px-2 py-2 text-right font-mono-nums font-bold text-rose-300">{bw.wickets}</td>
                    <td className="px-2 py-2 text-right font-mono-nums text-slate-400">{bw.wides}/{bw.noBalls}</td>
                    <td className="px-3 py-2 text-right font-mono-nums text-sky-300">{bw.economy}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
