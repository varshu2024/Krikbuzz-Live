import { useEffect, useRef, useState } from 'react';

export function useMatchSocket(matchId, initialSeq = 0, handlers = {}) {
  const [status, setStatus] = useState('connecting'); // connecting | live | reconnecting | offline
  const [meta, setMeta] = useState({
    instanceId: '',
    busMode: '',
    replayedCount: 0,
    lastLatencyMs: null,
    lastSeq: initialSeq,
  });

  const lastSeqRef = useRef(initialSeq);
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;

  useEffect(() => {
    lastSeqRef.current = initialSeq;
    setMeta((prev) => ({ ...prev, lastSeq: initialSeq }));
  }, [matchId]);

  useEffect(() => {
    if (initialSeq > lastSeqRef.current) {
      lastSeqRef.current = initialSeq;
      setMeta((prev) => ({ ...prev, lastSeq: initialSeq }));
    }
  }, [initialSeq]);

  useEffect(() => {
    if (!matchId) return undefined;

    let cancelled = false;
    let ws = null;
    let retryTimer = null;
    let attempt = 0;

    function buildUrl(sinceSeq) {
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      return `${proto}//${window.location.host}/ws?matchId=${encodeURIComponent(matchId)}&since=${encodeURIComponent(sinceSeq)}`;
    }

    function connect() {
      if (cancelled) return;
      if (!navigator.onLine) {
        setStatus('offline');
        return;
      }

      setStatus(attempt > 0 ? 'reconnecting' : 'connecting');
      const socket = new WebSocket(buildUrl(lastSeqRef.current));
      ws = socket;

      socket.onopen = () => {
        if (cancelled) {
          socket.close();
          return;
        }
        attempt = 0;
        setStatus('live');
      };

      socket.onmessage = (event) => {
        let msg;
        try {
          msg = JSON.parse(event.data);
        } catch {
          return;
        }

        if (msg.type === 'hello') {
          setMeta((prev) => ({
            ...prev,
            instanceId: msg.instanceId || prev.instanceId,
            busMode: msg.busMode || prev.busMode,
            replayedCount: msg.replayCount || 0,
            lastSeq: Math.max(prev.lastSeq, lastSeqRef.current),
          }));
          handlersRef.current.onHello?.(msg);
          return;
        }

        if (msg.type === 'ball') {
          const seq = Number(msg.seq);
          if (seq > lastSeqRef.current) {
            lastSeqRef.current = seq;
          }
          let latencyMs = null;
          if (!msg.replayed && msg.publishedAt) {
            latencyMs = Math.max(1, Math.round(Date.now() - Number(msg.publishedAt)));
          }
          setMeta((prev) => ({
            ...prev,
            lastSeq: Math.max(prev.lastSeq, seq),
            lastLatencyMs: latencyMs ?? prev.lastLatencyMs,
          }));
          handlersRef.current.onBall?.(msg);
          return;
        }

        if (msg.type === 'commentary') {
          handlersRef.current.onCommentary?.(msg);
          return;
        }
        if (msg.type === 'chat') {
          handlersRef.current.onChat?.(msg);
          return;
        }
        if (msg.type === 'prediction_scored') {
          handlersRef.current.onPredictionScored?.(msg);
          return;
        }
        if (msg.type === 'innings_summary') {
          handlersRef.current.onInningsSummary?.(msg);
          return;
        }
        if (msg.type === 'match_reset') {
          handlersRef.current.onMatchReset?.(msg);
        }
      };

      socket.onclose = () => {
        if (cancelled) return;
        if (!navigator.onLine) {
          setStatus('offline');
          return;
        }
        setStatus('reconnecting');
        attempt += 1;
        const delay = Math.min(8000, Math.round(700 * Math.pow(1.6, attempt - 1) + Math.random() * 250));
        retryTimer = setTimeout(connect, delay);
      };

      socket.onerror = () => {
        socket.close();
      };
    }

    function handleOnline() {
      attempt = 0;
      clearTimeout(retryTimer);
      connect();
    }

    function handleOffline() {
      clearTimeout(retryTimer);
      setStatus('offline');
      ws?.close();
    }

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    connect();

    return () => {
      cancelled = true;
      clearTimeout(retryTimer);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      ws?.close();
    };
  }, [matchId]);

  return { status, ...meta };
}
