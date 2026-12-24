import React from 'react';
import { Bell, BellOff, Download, LogOut, Radio, ShieldCheck, User, Wifi, WifiOff } from 'lucide-react';

export function Header({
  matches,
  activeMatchId,
  onSelectMatch,
  wsStatus,
  wsLatencyMs,
  wsInstanceId,
  busMode,
  user,
  onOpenAuth,
  onLogout,
  pushEnabled,
  pushBusy,
  onTogglePush,
  canInstall,
  onInstallPwa,
}) {
  const statusConfig = {
    live: {
      label: wsLatencyMs ? `LIVE · ${wsLatencyMs}ms` : 'LIVE',
      dot: 'bg-emerald-400 animate-live-dot',
      pill: 'bg-emerald-500/12 border-emerald-500/30 text-emerald-300',
      Icon: Wifi,
    },
    connecting: {
      label: 'CONNECTING',
      dot: 'bg-amber-400 animate-pulse',
      pill: 'bg-amber-500/12 border-amber-500/30 text-amber-300',
      Icon: Radio,
    },
    reconnecting: {
      label: 'SYNCING…',
      dot: 'bg-amber-400 animate-pulse',
      pill: 'bg-amber-500/12 border-amber-500/30 text-amber-300',
      Icon: Radio,
    },
    offline: {
      label: 'OFFLINE',
      dot: 'bg-rose-400',
      pill: 'bg-rose-500/15 border-rose-500/35 text-rose-300',
      Icon: WifiOff,
    },
  };
  const sc = statusConfig[wsStatus] || statusConfig.connecting;

  return (
    <header className="sticky top-0 z-40 border-b border-slate-800/80 bg-[#070D14]/90 backdrop-blur-xl">
      <div className="mx-auto max-w-[1440px] px-3 py-2.5 sm:px-5">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          {/* Brand + Live indicator */}
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2">
              <div className="relative flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-400 to-sky-500 p-[1.5px] shadow-lg shadow-emerald-500/20">
                <div className="flex h-full w-full items-center justify-center rounded-[10.5px] bg-[#0B1522]">
                  <span className="font-display text-sm font-extrabold tracking-tight text-emerald-300">KB</span>
                </div>
              </div>
              <div className="leading-none">
                <div className="flex items-center gap-1.5">
                  <span className="font-display text-lg font-extrabold tracking-tight text-white">
                    Krikbuzz
                  </span>
                  <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono-nums text-[10px] font-semibold tracking-wider text-emerald-300 uppercase">
                    Live
                  </span>
                </div>
                <p className="mt-0.5 hidden text-[11px] text-slate-400 sm:block">
                  Real-time match centre · AI commentary
                  {wsInstanceId ? ` · ${wsInstanceId}${busMode === 'redis' ? ' (Redis)' : ''}` : ''}
                </p>
              </div>
            </div>

            <span
              className={`inline-flex items-center gap-2 rounded-full border px-2.5 py-1 font-mono-nums text-[11px] font-semibold tracking-wide transition-all duration-300 ${sc.pill}`}
              aria-live="polite"
              title={`WebSocket status: ${wsStatus}${wsLatencyMs ? ` (${wsLatencyMs}ms fan-out)` : ''}`}
            >
              <span className="relative flex h-2 w-2 items-center justify-center" aria-hidden="true">
                {wsStatus === 'live' && (
                  <span className="animate-radar-ring absolute inline-flex h-full w-full rounded-full bg-emerald-400" />
                )}
                <span className={`relative h-2 w-2 rounded-full ${sc.dot}`} />
              </span>
              {sc.label}
            </span>
          </div>

          {/* Right Actions */}
          <div className="flex items-center gap-2">
            {canInstall && (
              <button
                type="button"
                onClick={onInstallPwa}
                className="btn-tactile inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-sky-500/35 bg-sky-500/10 px-2.5 py-1.5 text-xs font-semibold text-sky-300 hover:bg-sky-500/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
                aria-label="Install Krikbuzz Live app"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Install</span>
              </button>
            )}

            <button
              type="button"
              onClick={onTogglePush}
              disabled={pushBusy}
              className={`btn-tactile inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                pushEnabled
                  ? 'border-amber-500/45 bg-amber-500/16 text-amber-200 shadow-sm shadow-amber-500/15 hover:bg-amber-500/25'
                  : 'border-slate-700/80 bg-slate-900/70 text-slate-300 hover:border-slate-600 hover:text-white'
              }`}
              aria-pressed={pushEnabled}
              aria-label={pushEnabled ? 'Disable wicket alerts' : 'Enable wicket alerts'}
              title="Toggle push notifications for wickets"
            >
              {pushEnabled ? (
                <Bell className="animate-bell-subtle h-3.5 w-3.5 text-amber-300" aria-hidden="true" />
              ) : (
                <BellOff className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span className="hidden md:inline">{pushEnabled ? 'Wicket Alerts On' : 'Wicket Alerts'}</span>
            </button>

            {user ? (
              <div className="animate-panel-enter flex items-center gap-1.5 rounded-lg border border-slate-700/70 bg-slate-900/80 py-1 pl-2.5 pr-1">
                <div className="flex items-center gap-1.5">
                  {user.role === 'admin' ? (
                    <ShieldCheck className="h-3.5 w-3.5 text-amber-300" aria-hidden="true" />
                  ) : (
                    <User className="h-3.5 w-3.5 text-emerald-300" aria-hidden="true" />
                  )}
                  <span className="max-w-[100px] truncate text-xs font-semibold text-slate-100">
                    {user.name}
                  </span>
                  <span
                    className={`hidden rounded px-1.5 py-0.5 font-mono-nums text-[9px] font-bold uppercase sm:inline ${
                      user.role === 'admin'
                        ? 'bg-amber-500/20 text-amber-300'
                        : 'bg-emerald-500/15 text-emerald-300'
                    }`}
                  >
                    {user.role}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={onLogout}
                  className="btn-tactile ml-0.5 inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-slate-800 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
                  aria-label="Log out"
                  title="Log out"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={onOpenAuth}
                className="btn-tactile inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-gradient-to-r from-emerald-400 to-teal-400 px-3.5 py-1.5 text-xs font-bold text-slate-950 shadow-md shadow-emerald-500/25 hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300"
              >
                Sign in
              </button>
            )}
          </div>
        </div>

        {/* Match selector bar */}
        {matches.length > 0 && (
          <nav aria-label="Matches" className="scrollbar-thin mt-2.5 flex items-center gap-2 overflow-x-auto pb-0.5">
            {matches.map((m) => {
              const selected = m.id === activeMatchId;
              const sb = m.scoreboard;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onSelectMatch(m.id)}
                  aria-current={selected ? 'true' : undefined}
                  className={`btn-tactile flex shrink-0 items-center gap-2 rounded-lg border px-3 py-1.5 text-left text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                    selected
                      ? 'border-emerald-400/55 bg-emerald-500/14 text-white shadow-md shadow-emerald-500/12'
                      : 'border-slate-800 bg-slate-900/55 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                  }`}
                >
                  {m.isDemo && (
                    <span className="h-1.5 w-1.5 rounded-full bg-rose-400 animate-live-dot" aria-hidden="true" />
                  )}
                  <span className="font-semibold">{m.shortTitle}</span>
                  {sb && (
                    <span className="font-mono-nums text-[11px] font-medium text-emerald-300">
                      {sb.battingTeam} {sb.runs}/{sb.wickets} ({sb.overs})
                    </span>
                  )}
                  {m.isDemo && (
                    <span className="rounded bg-rose-500/20 px-1.5 py-0.5 font-mono-nums text-[9px] font-bold uppercase text-rose-300">
                      Auto
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        )}
      </div>
    </header>
  );
}
