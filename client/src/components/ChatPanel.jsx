import React, { useEffect, useRef, useState } from 'react';
import { MessageSquare, Send, ShieldAlert } from 'lucide-react';
import { api } from '../api.js';

export function ChatPanel({ matchId, messages = [], user, onOpenAuth, onMessageSent }) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState(null); // { kind: 'moderation' | 'ratelimit' | 'generic', text }
  const [remaining, setRemaining] = useState(5);
  const scrollRef = useRef(null);

  useEffect(() => {
    setError(null);
    setText('');
    setRemaining(5);
  }, [matchId]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages.length]);

  async function handleSubmit(e) {
    e.preventDefault();
    if (!user) {
      onOpenAuth?.();
      return;
    }
    const trimmed = text.trim();
    if (!trimmed) return;

    setSending(true);
    setError(null);
    try {
      const res = await api.sendChat(matchId, trimmed);
      setText('');
      if (typeof res.remainingInWindow === 'number') {
        setRemaining(res.remainingInWindow);
      }
      onMessageSent?.(res.message);
    } catch (err) {
      if (err.status === 422) {
        setError({
          kind: 'moderation',
          text: err.data?.reason || err.message || 'Message blocked by AI moderation.',
        });
      } else if (err.status === 429) {
        setRemaining(0);
        setError({
          kind: 'ratelimit',
          text: err.message || 'Rate limit reached: 5 messages per 10 seconds.',
        });
      } else {
        setError({ kind: 'generic', text: err.message || 'Could not send message.' });
      }
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="flex h-[420px] flex-col rounded-xl border border-slate-800/90 bg-slate-950/60 lg:h-[460px]">
      <div className="flex items-center justify-between border-b border-slate-800/80 px-3.5 py-2.5">
        <div className="flex items-center gap-2">
          <MessageSquare className="h-4 w-4 text-emerald-400" aria-hidden="true" />
          <h3 className="text-xs font-bold uppercase tracking-wider text-white">Live Fan Chat</h3>
        </div>
        <span className="font-mono-nums text-[10px] text-slate-400">AI moderated · 5/10s</span>
      </div>

      <div
        ref={scrollRef}
        className="scrollbar-thin flex-1 space-y-2 overflow-y-auto px-3 py-2.5"
        aria-live="polite"
        aria-label="Fan chat messages"
      >
        {messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center text-center text-xs text-slate-500">
            <MessageSquare className="mb-2 h-6 w-6 text-slate-600" aria-hidden="true" />
            <p className="font-medium text-slate-400">The stands are quiet</p>
            <p className="mt-0.5 max-w-[200px] text-[11px]">Drop the first cheer or prediction call!</p>
          </div>
        ) : (
          messages.map((m) => {
            const isMine = user && m.userId === user.id;
            return (
              <div
                key={m.id}
                className={`rounded-xl px-3 py-2 text-xs ${
                  isMine
                    ? 'animate-chat-mine ml-6 border border-emerald-500/25 bg-emerald-500/12 text-slate-100'
                    : 'animate-chat-peer mr-6 border border-slate-800/80 bg-slate-900/75 text-slate-200'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-white">
                    {m.userName}
                    {m.role === 'admin' && (
                      <span className="rounded bg-amber-500/20 px-1 py-0.5 font-mono-nums text-[9px] font-bold uppercase text-amber-300">
                        Admin
                      </span>
                    )}
                  </span>
                  <span className="font-mono-nums text-[10px] text-slate-500">
                    {new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>
                <p className="mt-0.5 break-words leading-relaxed text-slate-200">{m.text}</p>
              </div>
            );
          })
        )}
      </div>

      {error && (
        <div
          key={`${error.kind}-${error.text}`}
          role="alert"
          className={`animate-alert-shake mx-3 mb-2 flex items-start gap-2 rounded-lg border px-2.5 py-2 text-xs ${
            error.kind === 'moderation'
              ? 'border-rose-500/50 bg-rose-500/16 text-rose-100 shadow-sm shadow-rose-500/20'
              : 'border-amber-500/50 bg-amber-500/16 text-amber-100'
          }`}
        >
          <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <div>
            <span className="font-bold">
              {error.kind === 'moderation'
                ? 'Blocked (HTTP 422): '
                : error.kind === 'ratelimit'
                ? 'Rate limited (HTTP 429): '
                : 'Error: '}
            </span>
            {error.text}
          </div>
        </div>
      )}

      <form onSubmit={handleSubmit} className="border-t border-slate-800/80 p-2.5">
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={400}
            placeholder={user ? 'Cheer your team…' : 'Sign in to join fan chat…'}
            aria-label="Chat message"
            className="min-h-[40px] flex-1 rounded-xl border border-slate-700/80 bg-slate-900/90 px-3 text-xs text-white placeholder-slate-500 transition focus:border-emerald-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/25"
          />
          <button
            type="submit"
            disabled={sending}
            aria-label="Send chat message"
            className="btn-tactile inline-flex h-[40px] w-[40px] shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-400 to-teal-500 text-slate-950 shadow-md shadow-emerald-500/20 hover:brightness-110 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300"
          >
            <Send className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        {user && (
          <div className="mt-1.5 flex items-center justify-between gap-2 px-1">
            <div className="flex items-center gap-1" aria-hidden="true">
              {[1, 2, 3, 4, 5].map((slot) => (
                <span
                  key={slot}
                  className={`h-1 w-4 rounded-full transition-all duration-300 ${
                    slot <= remaining ? 'bg-emerald-400' : 'bg-slate-800'
                  }`}
                />
              ))}
            </div>
            <p className="font-mono-nums text-[10px] text-slate-500">{remaining}/5 left (10s window)</p>
          </div>
        )}
      </form>
    </div>
  );
}
