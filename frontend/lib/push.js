'use client';

// Web Notifications API helpers (no service worker, no server push)

export const PUSH_OPT_IN_KEY = 'pl_push_optin';
export const PUSH_LAST_SEEN_KEY = 'pl_push_last_seen';

export function pushSupported() {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export function pushPermission() {
  if (!pushSupported()) return 'unsupported';
  return Notification.permission; // 'default' | 'granted' | 'denied'
}

export function pushOptedIn() {
  if (!pushSupported()) return false;
  return Notification.permission === 'granted' && localStorage.getItem(PUSH_OPT_IN_KEY) === '1';
}

export async function requestPushPermission() {
  if (!pushSupported()) return 'unsupported';
  let perm = Notification.permission;
  if (perm === 'default') {
    try {
      perm = await Notification.requestPermission();
    } catch (_) {
      perm = Notification.permission;
    }
  }
  if (perm === 'granted') {
    localStorage.setItem(PUSH_OPT_IN_KEY, '1');
    // Seed last-seen so we don't blast a backlog of historic notifications
    localStorage.setItem(PUSH_LAST_SEEN_KEY, new Date().toISOString());
  }
  return perm;
}

export function disablePush() {
  localStorage.setItem(PUSH_OPT_IN_KEY, '0');
}

export function showBrowserNotification(title, options = {}) {
  if (!pushOptedIn()) return null;
  if (typeof document !== 'undefined' && document.visibilityState === 'visible' && options.skipWhenVisible) {
    return null;
  }
  try {
    const n = new Notification(title, {
      icon: '/favicon.ico',
      badge: '/favicon.ico',
      ...options,
    });
    if (options.url) {
      n.onclick = () => {
        try { window.focus(); } catch (err) { console.debug('window.focus blocked:', err?.message); }
        try { window.location.href = options.url; } catch (err) { console.warn('Notification nav failed:', err?.message); }
        n.close();
      };
    }
    return n;
  } catch (_) {
    return null;
  }
}

// Compare incoming notification list against last-seen marker and fire OS notifications
// for any newer-than-last-seen entries. Returns the list of new notifications.
export function firePushForNewNotifications(notifs) {
  if (!pushOptedIn()) return [];
  if (!Array.isArray(notifs) || notifs.length === 0) return [];
  const lastSeenIso = localStorage.getItem(PUSH_LAST_SEEN_KEY);
  const lastSeen = lastSeenIso ? new Date(lastSeenIso).getTime() : 0;
  const fresh = notifs
    .filter((n) => !n.read)
    .filter((n) => {
      const t = new Date(n.createdAt || 0).getTime();
      return t > lastSeen;
    })
    .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
  // Cap to 3 to avoid blasting after a backlog
  for (const n of fresh.slice(-3)) {
    showBrowserNotification(n.title || 'Punchlistings', {
      body: n.body || '',
      tag: n.id, // tag prevents duplicate stacking
      url: n.link || '/notifications',
    });
  }
  if (fresh.length > 0) {
    const newest = fresh[fresh.length - 1].createdAt;
    if (newest) localStorage.setItem(PUSH_LAST_SEEN_KEY, new Date(newest).toISOString());
  }
  return fresh;
}
