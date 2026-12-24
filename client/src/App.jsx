import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  ClipboardList,
  MessageSquare,
  Sparkles,
  Target,
} from 'lucide-react';
import { api } from './api.js';
import { useAuth } from './hooks/useAuth.js';
import { useMatchSocket } from './hooks/useMatchSocket.js';
import { usePushNotifications } from './hooks/usePushNotifications.js';
import { Header } from './components/Header.jsx';
import { AdminBar } from './components/AdminBar.jsx';
import { Scoreboard } from './components/Scoreboard.jsx';
import { BallFeed } from './components/BallFeed.jsx';
import { ScorecardView } from './components/ScorecardView.jsx';
import { PredictPanel } from './components/PredictPanel.jsx';
import { LeaderboardPanel } from './components/LeaderboardPanel.jsx';
import { ChatPanel } from './components/ChatPanel.jsx';
import { AskPanel } from './components/AskPanel.jsx';
import { AuthModal } from './components/AuthModal.jsx';
import { WicketToast } from './components/WicketToast.jsx';

const MOBILE_TABS = [
  { id: 'live', label: 'Live', Icon: Activity },
  { id: 'scorecard', label: 'Card', Icon: ClipboardList },
  { id: 'predict', label: 'Predict', Icon: Target },
  { id: 'chat', label: 'Chat', Icon: MessageSquare },
  { id: 'ask', label: 'Ask AI', Icon: Sparkles },
];

export default function App() {
  const { user, isAdmin, login, signup, logout } = useAuth();
  const [matches, setMatches] = useState([]);
  const [activeMatchId, setActiveMatchId] = useState(() => {
    const param = new URLSearchParams(window.location.search).get('match');
    return param || 'demo';
  });
  const [snapshot, setSnapshot] = useState(null);
  const [balls, setBalls] = useState([]);
  const [leaderboard, setLeaderboard] = useState([]);
  const [myPredictions, setMyPredictions] = useState([]);
  const [chatMessages, setChatMessages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [authOpen, setAuthOpen] = useState(false);

  const [mobileTab, setMobileTab] = useState('live');
  const [leftTab, setLeftTab] = useState('feed'); // feed | scorecard
  const [rightTab, setRightTab] = useState('chat'); // chat | ask

  const [toast, setToast] = useState(null);
  const [lastEvent, setLastEvent] = useState(null);
  const toastTimerRef = useRef(null);
  const eventTimerRef = useRef(null);

  // PWA install prompt support
  const [installPrompt, setInstallPrompt] = useState(null);
  useEffect(() => {
    const onPrompt = (e) => {
      e.preventDefault();
      setInstallPrompt(e);
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    return () => window.removeEventListener('beforeinstallprompt', onPrompt);
  }, []);

  const push = usePushNotifications(activeMatchId);

  const showToast = useCallback((nextToast) => {
    clearTimeout(toastTimerRef.current);
    setToast(nextToast);
    toastTimerRef.current = setTimeout(() => setToast(null), 4200);
  }, []);

  useEffect(() => {
    if (push.statusMessage) {
      showToast({ kind: 'summary', title: 'Wicket Alerts', body: push.statusMessage });
    }
  }, [push.statusMessage, showToast]);

  const loadAllForMatch = useCallback(async (matchId, { silent = false } = {}) => {
    if (!silent) {
      setLoading(true);
      setLoadError('');
    }
    try {
      const [matchListRes, snapRes] = await Promise.all([
        api.listMatches().catch(() => null),
        api.getMatch(matchId),
      ]);
      if (matchListRes?.matches) setMatches(matchListRes.matches);
      setSnapshot(snapRes);

      if (!snapRes._offlineCachedAt) {
        const [ballsRes, lbRes, chatRes] = await Promise.all([
          api.getBallsSince(matchId, 0).catch(() => ({ balls: [] })),
          api.leaderboard(matchId).catch(() => ({ leaderboard: [] })),
          api.chatHistory(matchId, 50).catch(() => ({ messages: [] })),
        ]);
        setBalls(ballsRes.balls || []);
        setLeaderboard(lbRes.leaderboard || []);
        setChatMessages(chatRes.messages || []);
      } else {
        setBalls(snapRes.scoreboard?.recentBalls || []);
      }
    } catch (err) {
      setLoadError(err.message || 'Unable to reach match server.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAllForMatch(activeMatchId);
  }, [activeMatchId, loadAllForMatch]);

  // Refresh personal predictions whenever user or match changes
  const refreshMyPredictions = useCallback(async () => {
    if (!user) {
      setMyPredictions([]);
      return;
    }
    try {
      const res = await api.myPredictions(activeMatchId);
      setMyPredictions(res.predictions || []);
    } catch {
      // ignore offline
    }
  }, [activeMatchId, user]);

  useEffect(() => {
    refreshMyPredictions();
  }, [refreshMyPredictions]);

  // Refresh match snapshot silently on live ball events (for full batting/bowling tables)
  const snapshotRefreshRef = useRef(null);
  const scheduleSnapshotRefresh = useCallback(() => {
    clearTimeout(snapshotRefreshRef.current);
    snapshotRefreshRef.current = setTimeout(() => {
      api
        .getMatch(activeMatchId)
        .then((res) => setSnapshot(res))
        .catch(() => {});
      api
        .listMatches()
        .then((res) => res?.matches && setMatches(res.matches))
        .catch(() => {});
    }, 180);
  }, [activeMatchId]);

  const ws = useMatchSocket(activeMatchId, snapshot?.match?.lastSeq || 0, {
    onBall: (ball) => {
      setBalls((prev) => {
        if (prev.some((b) => b.seq === ball.seq)) return prev;
        return [...prev, ball];
      });
      if (ball.scoreboard) {
        setSnapshot((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            match: {
              ...prev.match,
              lastSeq: Math.max(prev.match.lastSeq || 0, ball.seq),
              status: ball.matchStatus || prev.match.status,
              cycle: ball.cycle,
            },
            scoreboard: ball.scoreboard,
            predictionWindow: ball.predictionWindow ?? prev.predictionWindow,
          };
        });
      }
      scheduleSnapshotRefresh();

      if (!ball.replayed) {
        if (ball.isWicket) {
          clearTimeout(eventTimerRef.current);
          setLastEvent({ kind: 'wicket', seq: ball.seq });
          eventTimerRef.current = setTimeout(() => setLastEvent(null), 2200);
          const title = `WICKET! ${ball.dismissedBatter || ball.batter}`;
          const body = `${ball.wicketType || 'out'} b ${ball.bowler} (${ball.displayOver})`;
          showToast({ kind: 'wicket', title, body });
          push.notifyLocalWicket(title, body);
        } else if (ball.runsBatter === 6) {
          clearTimeout(eventTimerRef.current);
          setLastEvent({ kind: 'six', seq: ball.seq });
          eventTimerRef.current = setTimeout(() => setLastEvent(null), 2200);
          showToast({
            kind: 'six',
            title: `SIX! ${ball.batter}`,
            body: `Launched off ${ball.bowler} on ${ball.displayOver}!`,
          });
        } else if (ball.runsBatter === 4) {
          clearTimeout(eventTimerRef.current);
          setLastEvent({ kind: 'four', seq: ball.seq });
          eventTimerRef.current = setTimeout(() => setLastEvent(null), 1800);
        }
      }
    },
    onCommentary: (ev) => {
      setBalls((prev) =>
        prev.map((b) => (b.seq === ev.seq ? { ...b, commentary: ev.commentary, aiSource: ev.aiSource } : b))
      );
    },
    onChat: (ev) => {
      if (!ev?.message) return;
      setChatMessages((prev) => {
        if (prev.some((m) => m.id === ev.message.id)) return prev;
        return [...prev, ev.message].slice(-120);
      });
    },
    onPredictionScored: (ev) => {
      if (ev.leaderboard) setLeaderboard(ev.leaderboard);
      refreshMyPredictions();
      if (ev.scoredCount > 0) {
        showToast({
          kind: 'score',
          title: `Over ${ev.over} Scored · ${ev.actualRuns} runs`,
          body: `Winning bucket: ${ev.actualBucket} (${ev.scoredCount} fan pick${ev.scoredCount === 1 ? '' : 's'} settled).`,
        });
      }
    },
    onInningsSummary: (ev) => {
      setSnapshot((prev) => {
        if (!prev) return prev;
        const existing = (prev.inningsSummaries || []).filter(
          (s) => !(s.cycle === ev.cycle && s.innings === ev.innings)
        );
        return { ...prev, inningsSummaries: [...existing, ev] };
      });
      showToast({
        kind: 'summary',
        title: `Innings ${ev.innings} Complete`,
        body: ev.summary,
      });
    },
    onMatchReset: (ev) => {
      showToast({
        kind: 'summary',
        title: `New Demo Match · Cycle #${ev.cycle}`,
        body: `Sequence continues seamlessly from #${ev.lastSeq}.`,
      });
      loadAllForMatch(activeMatchId, { silent: true });
      refreshMyPredictions();
    },
  });

  const handleInstallPwa = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    setInstallPrompt(null);
  };

  const handleSelectMatch = (id) => {
    if (id === activeMatchId) return;
    setSnapshot(null);
    setBalls([]);
    setLeaderboard([]);
    setChatMessages([]);
    setMyPredictions([]);
    setActiveMatchId(id);
    const url = new URL(window.location.href);
    url.searchParams.set('match', id);
    window.history.replaceState({}, '', url);
  };

  const handleTabKeyDown = (e, tabs, currentId, setter) => {
    const idx = tabs.findIndex((t) => t.id === currentId);
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      setter(tabs[(idx + 1) % tabs.length].id);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setter(tabs[(idx - 1 + tabs.length) % tabs.length].id);
    }
  };

  const activeCycle = snapshot?.match?.cycle;

  return (
    <div className="min-h-screen pb-20 lg:pb-8">
      <Header
        matches={matches}
        activeMatchId={activeMatchId}
        onSelectMatch={handleSelectMatch}
        wsStatus={ws.status}
        wsLatencyMs={ws.lastLatencyMs}
        wsInstanceId={ws.instanceId}
        busMode={ws.busMode}
        user={user}
        onOpenAuth={() => setAuthOpen(true)}
        onLogout={logout}
        pushEnabled={push.enabled}
        pushBusy={push.busy}
        onTogglePush={push.toggle}
        canInstall={Boolean(installPrompt)}
        onInstallPwa={handleInstallPwa}
      />

      <main className="mx-auto max-w-[1440px] px-3 pt-3 sm:px-5 sm:pt-4">
        {isAdmin && (
          <AdminBar
            matchId={activeMatchId}
            onSimulated={() => scheduleSnapshotRefresh()}
          />
        )}

        {loadError && !snapshot && (
          <div
            role="alert"
            className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-500/40 bg-rose-500/12 px-4 py-3 text-sm text-rose-100"
          >
            <span>{loadError}</span>
            <button
              type="button"
              onClick={() => loadAllForMatch(activeMatchId)}
              className="rounded-lg bg-rose-500 px-3 py-1.5 text-xs font-bold text-white hover:bg-rose-400"
            >
              Retry
            </button>
          </div>
        )}

        <Scoreboard
          snapshot={snapshot}
          offlineCachedAt={snapshot?._offlineCachedAt}
          wsReplayedCount={ws.replayedCount}
          lastEvent={lastEvent}
        />

        {/* Desktop 3-column broadcast stadium layout */}
        <div className="mt-4 hidden gap-4 lg:grid lg:grid-cols-12">
          {/* Left: Ball-by-Ball Feed & Scorecard */}
          <section className="stadium-card col-span-5 rounded-2xl p-4" aria-label="Commentary and Scorecard">
            <div className="mb-3 flex items-center gap-2 border-b border-slate-800/80 pb-2.5" role="tablist">
              {[
                { id: 'feed', label: 'Ball-by-Ball', Icon: Activity },
                { id: 'scorecard', label: 'Full Scorecard', Icon: ClipboardList },
              ].map((t) => {
                const active = leftTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setLeftTab(t.id)}
                    className={`btn-tactile inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold ${
                      active
                        ? 'bg-emerald-500/18 text-emerald-200 ring-1 ring-emerald-500/35'
                        : 'text-slate-400 hover:bg-slate-800/60 hover:text-white'
                    }`}
                  >
                    <t.Icon className="h-3.5 w-3.5" aria-hidden="true" />
                    {t.label}
                  </button>
                );
              })}
            </div>

            <div key={leftTab} className="animate-panel-enter scrollbar-thin max-h-[540px] overflow-y-auto pr-1">
              {leftTab === 'feed' ? (
                <BallFeed
                  balls={balls}
                  inningsSummaries={snapshot?.inningsSummaries || []}
                  activeCycle={activeCycle}
                  loading={loading}
                />
              ) : (
                <ScorecardView snapshot={snapshot} />
              )}
            </div>
          </section>

          {/* Center: Predictions + Live Leaderboard */}
          <section className="stadium-card col-span-3 space-y-3 rounded-2xl p-4" aria-label="Predictions and leaderboard">
            <PredictPanel
              matchId={activeMatchId}
              cycle={activeCycle}
              predictionWindow={snapshot?.predictionWindow}
              myPredictions={myPredictions}
              user={user}
              onOpenAuth={() => setAuthOpen(true)}
              onPredictionCreated={(pred) => setMyPredictions((prev) => [pred, ...prev])}
            />
            <LeaderboardPanel leaderboard={leaderboard} currentUserId={user?.id} />
          </section>

          {/* Right: Fan Chat + Ask the Match */}
          <section className="stadium-card col-span-4 rounded-2xl p-4" aria-label="Fan chat and AI assistant">
            <div className="mb-3 flex items-center gap-2 border-b border-slate-800/80 pb-2.5" role="tablist">
              {[
                { id: 'chat', label: 'Fan Chat', Icon: MessageSquare },
                { id: 'ask', label: 'Ask the Match (AI)', Icon: Sparkles },
              ].map((t) => {
                const active = rightTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setRightTab(t.id)}
                    className={`btn-tactile inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold ${
                      active
                        ? 'bg-sky-500/18 text-sky-200 ring-1 ring-sky-500/35'
                        : 'text-slate-400 hover:bg-slate-800/60 hover:text-white'
                    }`}
                  >
                    <t.Icon className="h-3.5 w-3.5" aria-hidden="true" />
                    {t.label}
                  </button>
                );
              })}
            </div>

            <div key={rightTab} className="animate-panel-enter">
              {rightTab === 'chat' ? (
                <ChatPanel
                  matchId={activeMatchId}
                  messages={chatMessages}
                  user={user}
                  onOpenAuth={() => setAuthOpen(true)}
                  onMessageSent={(msg) =>
                    setChatMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]))
                  }
                />
              ) : (
                <AskPanel matchId={activeMatchId} />
              )}
            </div>
          </section>
        </div>

        {/* Mobile-first single focused tab surface */}
        <div key={mobileTab} className="animate-panel-enter mt-4 lg:hidden">
          {mobileTab === 'live' && (
            <section className="stadium-card rounded-2xl p-3.5" aria-label="Live ball feed">
              <BallFeed
                balls={balls}
                inningsSummaries={snapshot?.inningsSummaries || []}
                activeCycle={activeCycle}
                loading={loading}
              />
            </section>
          )}
          {mobileTab === 'scorecard' && (
            <section className="stadium-card rounded-2xl p-3.5" aria-label="Scorecard">
              <ScorecardView snapshot={snapshot} />
            </section>
          )}
          {mobileTab === 'predict' && (
            <section className="stadium-card space-y-3 rounded-2xl p-3.5" aria-label="Predictions and leaderboard">
              <PredictPanel
                matchId={activeMatchId}
                cycle={activeCycle}
                predictionWindow={snapshot?.predictionWindow}
                myPredictions={myPredictions}
                user={user}
                onOpenAuth={() => setAuthOpen(true)}
                onPredictionCreated={(pred) => setMyPredictions((prev) => [pred, ...prev])}
              />
              <LeaderboardPanel leaderboard={leaderboard} currentUserId={user?.id} />
            </section>
          )}
          {mobileTab === 'chat' && (
            <section className="stadium-card rounded-2xl p-3" aria-label="Fan chat">
              <ChatPanel
                matchId={activeMatchId}
                messages={chatMessages}
                user={user}
                onOpenAuth={() => setAuthOpen(true)}
                onMessageSent={(msg) =>
                  setChatMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]))
                }
              />
            </section>
          )}
          {mobileTab === 'ask' && (
            <section className="stadium-card rounded-2xl p-3" aria-label="Ask the match">
              <AskPanel matchId={activeMatchId} />
            </section>
          )}
        </div>
      </main>

      {/* Mobile bottom tab bar */}
      <nav
        aria-label="Mobile sections"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-800/90 bg-[#070D14]/95 backdrop-blur-xl lg:hidden"
      >
        <div
          role="tablist"
          className="mx-auto grid max-w-md grid-cols-5 px-1 pb-[env(safe-area-inset-bottom)]"
        >
          {MOBILE_TABS.map((tab) => {
            const active = mobileTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setMobileTab(tab.id)}
                onKeyDown={(e) => handleTabKeyDown(e, MOBILE_TABS, tab.id, setMobileTab)}
                className={`btn-tactile relative flex min-h-[56px] flex-col items-center justify-center gap-1 text-[10px] font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-400 ${
                  active ? 'text-emerald-300' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {active && (
                  <span className="animate-pill-pop absolute top-0 h-0.5 w-8 rounded-full bg-emerald-400 shadow-sm shadow-emerald-400/60" aria-hidden="true" />
                )}
                <tab.Icon
                  className={`h-4 w-4 transition-transform duration-200 ${active ? 'scale-110' : ''}`}
                  aria-hidden="true"
                />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      <AuthModal open={authOpen} onClose={() => setAuthOpen(false)} onLogin={login} onSignup={signup} />
      <WicketToast toast={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}
