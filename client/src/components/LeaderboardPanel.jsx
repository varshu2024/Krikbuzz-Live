import React from 'react';
import { Award, Trophy } from 'lucide-react';

export function LeaderboardPanel({ leaderboard = [], currentUserId }) {
  return (
    <div className="rounded-xl border border-slate-800/90 bg-slate-950/60 p-3.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Trophy className="h-4 w-4 text-amber-400" aria-hidden="true" />
          <h3 className="text-xs font-bold uppercase tracking-wider text-white">Live Leaderboard</h3>
        </div>
        <span className="font-mono-nums text-[10px] text-slate-400">{leaderboard.length} fans</span>
      </div>

      {leaderboard.length === 0 ? (
        <div className="mt-3 rounded-lg border border-dashed border-slate-800 px-3 py-6 text-center text-xs text-slate-500">
          <Award className="mx-auto mb-1.5 h-5 w-5 text-slate-600" aria-hidden="true" />
          Make a prediction on the next over to claim #1!
        </div>
      ) : (
        <ul className="mt-2.5 space-y-1.5 max-h-64 overflow-y-auto scrollbar-thin pr-1" aria-label="Prediction leaderboard">
          {leaderboard.map((row, idx) => {
            const isMe = currentUserId && row.userId === currentUserId;
            const rankBadge =
              row.rank === 1
                ? 'bg-amber-400/20 text-amber-300 ring-amber-400/40'
                : row.rank === 2
                ? 'bg-slate-300/15 text-slate-200 ring-slate-400/35'
                : row.rank === 3
                ? 'bg-orange-500/20 text-orange-300 ring-orange-400/35'
                : 'bg-slate-800/90 text-slate-400 ring-slate-700';

            return (
              <li
                key={row.userId}
                style={{ animationDelay: `${Math.min(idx, 8) * 45}ms` }}
                className={`animate-lb-in flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-xs transition duration-200 hover:translate-x-0.5 ${
                  isMe
                    ? 'border-emerald-400/50 bg-emerald-500/14 shadow-sm shadow-emerald-500/15'
                    : 'border-slate-800/70 bg-slate-900/50 hover:border-slate-700'
                }`}
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md font-mono-nums text-[11px] font-bold ring-1 ${rankBadge}`}
                  >
                    {row.rank}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-slate-100">
                      {row.name}
                      {isMe && <span className="ml-1 text-[10px] font-bold text-emerald-300">(You)</span>}
                    </p>
                    <p className="font-mono-nums text-[10px] text-slate-400">
                      {row.exactHits} exact · {row.closeHits} close · {row.totalPredictions} picks
                    </p>
                  </div>
                </div>
                <span
                  key={`${row.userId}-${row.points}`}
                  className="animate-score-tick shrink-0 font-mono-nums text-sm font-extrabold text-amber-300"
                >
                  {row.points} <span className="text-[10px] font-normal text-slate-400">pts</span>
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
