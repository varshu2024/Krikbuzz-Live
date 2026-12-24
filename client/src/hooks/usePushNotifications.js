import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function usePushNotifications(matchId) {
  const supported = typeof window !== 'undefined' && 'Notification' in window;
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');

  useEffect(() => {
    let active = true;
    async function checkExisting() {
      if (!supported) return;
      if (Notification.permission === 'granted' && 'serviceWorker' in navigator) {
        try {
          const reg = await navigator.serviceWorker.getRegistration();
          const sub = await reg?.pushManager?.getSubscription();
          if (active && sub) setEnabled(true);
        } catch {
          // ignore
        }
      }
      const savedPref = localStorage.getItem('krikbuzz_wicket_alerts');
      if (active && savedPref === '1' && Notification.permission === 'granted') {
        setEnabled(true);
      }
    }
    checkExisting();
    return () => {
      active = false;
    };
  }, [supported]);

  const toggle = useCallback(async () => {
    if (!supported) {
      setStatusMessage('Notifications are not supported in this browser.');
      return;
    }
    setBusy(true);
    setStatusMessage('');

    try {
      if (enabled) {
        if ('serviceWorker' in navigator) {
          const reg = await navigator.serviceWorker.getRegistration();
          const sub = await reg?.pushManager?.getSubscription();
          if (sub) {
            await api.unsubscribePush(sub.endpoint).catch(() => {});
            await sub.unsubscribe().catch(() => {});
          }
        }
        localStorage.removeItem('krikbuzz_wicket_alerts');
        setEnabled(false);
        setStatusMessage('Wicket alerts turned off.');
        return;
      }

      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        setStatusMessage('Notification permission denied by browser.');
        return;
      }

      // Attempt full Web Push subscription via Service Worker + VAPID
      let subscribedServerPush = false;
      if ('serviceWorker' in navigator && 'PushManager' in window) {
        try {
          const keyRes = await api.getVapidKey();
          if (keyRes?.enabled && keyRes.publicKey) {
            const reg = await navigator.serviceWorker.ready;
            let sub = await reg.pushManager.getSubscription();
            if (!sub) {
              sub = await reg.pushManager.subscribe({
                userVisibleOnly: true,
                applicationServerKey: urlBase64ToUint8Array(keyRes.publicKey),
              });
            }
            await api.subscribePush(matchId, sub.toJSON());
            subscribedServerPush = true;
          }
        } catch {
          // Graceful fallback to local Notification API when Push service unavailable
        }
      }

      localStorage.setItem('krikbuzz_wicket_alerts', '1');
      setEnabled(true);
      setStatusMessage(
        subscribedServerPush
          ? 'Wicket push alerts active (background Web Push enabled).'
          : 'Wicket alerts active while tab is open.'
      );
    } finally {
      setBusy(false);
    }
  }, [enabled, matchId, supported]);

  const notifyLocalWicket = useCallback(
    (title, body) => {
      if (!enabled || !supported || Notification.permission !== 'granted') return;
      if (document.visibilityState === 'visible') return; // In-app toast already shows
      try {
        new Notification(title, { body, icon: '/icons/icon.svg', tag: `wicket-${Date.now()}` });
      } catch {
        // Some browsers only allow notifications via Service Worker
        navigator.serviceWorker?.getRegistration?.().then((reg) => {
          reg?.showNotification?.(title, { body, icon: '/icons/icon.svg' });
        });
      }
    },
    [enabled, supported]
  );

  return { supported, enabled, busy, statusMessage, toggle, notifyLocalWicket };
}
