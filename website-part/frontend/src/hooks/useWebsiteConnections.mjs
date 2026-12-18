import { useEffect, useReducer, useState } from 'react';
import { requestJSON } from '../lib/apiClient.mjs';

const LOADING = { status: 'loading', items: [] };
const CHECK_TIMEOUT = 5_000;
const REFRESH_INTERVAL = 30_000;

async function checkWebsite(href, signal) {
  // Use the member's proxy route and cookies, but never follow a login redirect
  // or contact a different origin on the member's behalf.
  const options = {
    signal: AbortSignal.any([signal, AbortSignal.timeout(CHECK_TIMEOUT)]),
    mode: 'same-origin', cache: 'no-store', redirect: 'manual',
  };
  try {
    let response = await fetch(href, { ...options, method: 'HEAD' });
    if (response.status === 405 || response.status === 501) {
      response = await fetch(href, options);
      await response.body?.cancel();
    }
    if (response.ok || response.type === 'opaqueredirect') return null;
    if (response.status === 401 || response.status === 403) return 'Access denied';
    if (response.status >= 500) return 'Offline';
    return `HTTP ${response.status}`;
  } catch {
    return 'Offline';
  }
}

export function useWebsiteConnections(open, userId) {
  const [connections, setConnections] = useState(LOADING);
  const [attempt, retry] = useReducer(value => value + 1, 0);

  useEffect(() => {
    setConnections(LOADING);
    if (!open) return;
    const controller = new AbortController();
    const { signal } = controller;
    let timer;
    let items;
    let checking = false;

    async function refresh() {
      if (checking) return;
      checking = true;
      // Publish each result independently so a slow host never holds up a healthy one.
      await Promise.all(items.map(async ({ href }, index) => {
        const issue = await checkWebsite(href, signal);
        if (signal.aborted) return;
        setConnections(current => {
          if (current.items[index].issue === issue) return current;
          const updated = current.items.slice();
          updated[index] = { ...updated[index], issue };
          return { status: 'ready', items: updated };
        });
      }));
      checking = false;
    }

    const refreshVisible = () => {
      if (!document.hidden) refresh();
    };
    requestJSON('/api/connections', { signal }).then(data => {
      if (signal.aborted) return;
      items = (data?.connections || []).map(({ name, slug }) => ({
        name, href: `/connect/${encodeURIComponent(slug)}/`, issue: 'Loading...',
      }));
      setConnections({ status: 'ready', items });
      if (!items.length) return;

      refresh();
      timer = setInterval(refreshVisible, REFRESH_INTERVAL);
      document.addEventListener('visibilitychange', refreshVisible);
    }).catch(() => {
      if (!signal.aborted) setConnections({ status: 'error', items: [] });
    });
    return () => {
      controller.abort();
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshVisible);
    };
  }, [open, userId, attempt]);

  return { connections, retry };
}
