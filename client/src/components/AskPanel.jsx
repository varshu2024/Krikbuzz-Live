import React, { useEffect, useState } from 'react';
import { Mic, MicOff, Send, ShieldCheck, Sparkles, Volume2, VolumeX } from 'lucide-react';
import { api } from '../api.js';
import { useVoiceInput } from '../hooks/useVoiceInput.js';

const SUGGESTED_QUESTIONS = [
  'Who is the top scorer?',
  'Who has taken the most wickets?',
  'What is the highest scoring over?',
  'How many extras have been conceded?',
  'What is the weather at the stadium?',
];

export function AskPanel({ matchId }) {
  const [question, setQuestion] = useState('');
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState([]);
  const [error, setError] = useState('');

  useEffect(() => {
    setHistory([]);
    setError('');
    setQuestion('');
  }, [matchId]);

  const submitQuestion = async (rawQ) => {
    const q = String(rawQ || '').trim();
    if (!q) return;
    setQuestion(q);
    setBusy(true);
    setError('');
    try {
      const res = await api.askMatch(matchId, q);
      setHistory((prev) => [{ id: Date.now(), question: q, ...res }, ...prev]);
      setQuestion('');
    } catch (err) {
      setError(err.message || 'Could not ask the match right now.');
    } finally {
      setBusy(false);
    }
  };

  const voice = useVoiceInput({
    onResult: (transcript) => {
      submitQuestion(transcript);
    },
  });

  return (
    <div className="flex h-[420px] flex-col rounded-xl border border-slate-800/90 bg-slate-950/60 lg:h-[460px]">
      <div className="flex items-center justify-between border-b border-slate-800/80 px-3.5 py-2.5">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-sky-400" aria-hidden="true" />
          <h3 className="text-xs font-bold uppercase tracking-wider text-white">Ask the Match</h3>
        </div>
        <span className="inline-flex items-center gap-1 rounded bg-emerald-500/12 px-1.5 py-0.5 font-mono-nums text-[10px] font-semibold text-emerald-300">
          <ShieldCheck className="h-3 w-3" aria-hidden="true" />
          Zero-hallucination
        </span>
      </div>

      {/* Quick prompt chips */}
      <div className="scrollbar-thin flex items-center gap-1.5 overflow-x-auto border-b border-slate-800/60 px-3 py-2">
        {SUGGESTED_QUESTIONS.map((q) => (
          <button
            key={q}
            type="button"
            onClick={() => submitQuestion(q)}
            disabled={busy}
            className="shrink-0 rounded-full border border-slate-700/80 bg-slate-900/70 px-2.5 py-1 text-[11px] font-medium text-slate-300 transition hover:border-sky-400/50 hover:text-sky-200 disabled:opacity-50"
          >
            {q}
          </button>
        ))}
      </div>

      {/* Answer history */}
      <div className="scrollbar-thin flex-1 space-y-2.5 overflow-y-auto px-3 py-2.5" aria-live="polite">
        {voice.listening && (
          <div className="animate-panel-enter flex items-center gap-3 rounded-xl border border-sky-400/50 bg-sky-500/14 px-3 py-2.5 text-xs text-sky-100 shadow-lg shadow-sky-500/15">
            <span className="inline-flex h-5 items-center gap-1" aria-hidden="true">
              {[1, 2, 3, 4, 5].map((bar) => (
                <span key={bar} className="wave-bar h-4 w-1 rounded-full bg-sky-300" />
              ))}
            </span>
            <span>{voice.interim || 'Listening… ask a question about the match.'}</span>
          </div>
        )}
        {voice.error && (
          <p className="animate-alert-shake rounded-lg border border-amber-500/35 bg-amber-500/10 px-2.5 py-1.5 text-xs text-amber-200">
            {voice.error}
          </p>
        )}
        {error && (
          <p role="alert" className="animate-alert-shake rounded-lg border border-rose-500/35 bg-rose-500/10 px-2.5 py-1.5 text-xs text-rose-200">
            {error}
          </p>
        )}

        {busy && (
          <div className="animate-panel-enter flex items-center gap-2.5 rounded-xl border border-sky-500/25 bg-slate-900/70 p-3 text-xs text-sky-200">
            <span className="inline-flex items-center gap-1" aria-hidden="true">
              <span className="typing-dot h-1.5 w-1.5 rounded-full bg-sky-400" />
              <span className="typing-dot h-1.5 w-1.5 rounded-full bg-sky-400" />
              <span className="typing-dot h-1.5 w-1.5 rounded-full bg-sky-400" />
            </span>
            <span>Checking stored ball-by-ball facts…</span>
          </div>
        )}

        {history.length === 0 && !busy ? (
          <div className="flex h-full flex-col items-center justify-center px-4 text-center text-xs text-slate-500">
            <Sparkles className="mb-2 h-6 w-6 text-sky-500/60" aria-hidden="true" />
            <p className="font-semibold text-slate-300">Grounded Match Q&A + Voice</p>
            <p className="mt-1 max-w-[240px] text-[11px] leading-relaxed">
              Every answer is computed & verified directly from stored ball data. Try asking about weather to watch the refusal guardrail!
            </p>
          </div>
        ) : (
          history.map((item) => (
            <article key={item.id} className="animate-ball-in rounded-xl border border-slate-800/80 bg-slate-900/65 p-3 text-xs transition hover:border-sky-500/30">
              <p className="font-semibold text-sky-300">Q: {item.question}</p>
              <p className="mt-1.5 leading-relaxed text-slate-100">{item.answer}</p>
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-400">
                <div className="flex flex-wrap items-center gap-1.5 font-mono-nums">
                  <span
                    className={`rounded px-1.5 py-0.5 font-semibold ${
                      item.refused
                        ? 'bg-amber-500/18 text-amber-300'
                        : 'bg-emerald-500/15 text-emerald-300'
                    }`}
                  >
                    {item.refused ? 'Refused (out of data)' : 'Verified from DB'}
                  </span>
                  <span className="rounded bg-slate-800 px-1.5 py-0.5">{item.aiSource}</span>
                  {item.factsSummary?.ballsAnalyzed !== undefined && (
                    <span>{item.factsSummary.ballsAnalyzed} balls</span>
                  )}
                </div>

                {voice.ttsSupported && (
                  <button
                    type="button"
                    onClick={() => (voice.speaking ? voice.stopSpeaking() : voice.speak(item.answer))}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-700 px-1.5 py-0.5 text-[10px] text-slate-300 transition hover:border-sky-400 hover:text-sky-200"
                    aria-label={voice.speaking ? 'Stop reading answer' : 'Read answer aloud'}
                  >
                    {voice.speaking ? (
                      <VolumeX className="h-3 w-3" aria-hidden="true" />
                    ) : (
                      <Volume2 className="h-3 w-3" aria-hidden="true" />
                    )}
                    {voice.speaking ? 'Stop' : 'Speak'}
                  </button>
                )}
              </div>
            </article>
          ))
        )}
      </div>

      {/* Input + Voice Mic */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submitQuestion(question);
        }}
        className="border-t border-slate-800/80 p-2.5"
      >
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            maxLength={300}
            placeholder="Ask by text or tap mic…"
            aria-label="Ask the match a question"
            className="min-h-[40px] flex-1 rounded-xl border border-slate-700/80 bg-slate-900/90 px-3 text-xs text-white placeholder-slate-500 focus:border-sky-400 focus:outline-none focus:ring-2 focus:ring-sky-500/25"
          />
          <button
            type="button"
            onClick={() => (voice.listening ? voice.stopListening() : voice.startListening())}
            title={voice.supported ? 'Voice Ask the match' : 'Voice recognition unavailable in this browser'}
            aria-label={voice.listening ? 'Stop voice recording' : 'Ask using voice'}
            aria-pressed={voice.listening}
            className={`btn-tactile relative inline-flex h-[40px] w-[40px] shrink-0 items-center justify-center rounded-xl border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
              voice.listening
                ? 'border-rose-400 bg-rose-500 text-white shadow-lg shadow-rose-500/40'
                : 'border-slate-700 bg-slate-900 text-sky-300 hover:border-sky-400/60'
            }`}
          >
            {voice.listening && (
              <span className="animate-radar-ring pointer-events-none absolute inset-0 rounded-xl border border-rose-400" aria-hidden="true" />
            )}
            {voice.listening ? <MicOff className="h-4 w-4" aria-hidden="true" /> : <Mic className="h-4 w-4" aria-hidden="true" />}
          </button>
          <button
            type="submit"
            disabled={busy || !question.trim()}
            aria-label="Submit question"
            className="btn-tactile inline-flex h-[40px] w-[40px] shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-sky-400 to-cyan-500 text-slate-950 shadow-md shadow-sky-500/20 hover:brightness-110 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300"
          >
            <Send className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </form>
    </div>
  );
}
