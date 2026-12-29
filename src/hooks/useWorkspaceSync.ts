'use client';
import { useEffect, useRef } from 'react';

type Revisions = { access: string | null; data: string | null; drafts: Record<string, number> };
export function useWorkspaceSync(
  book: string,
  reload: (permissions: boolean) => Promise<void>,
  drafts: Record<string, { sync: (version: number) => void }>,
) {
  const latest = useRef({ reload, drafts });
  latest.current = { reload, drafts };
  useEffect(() => {
    if (!book) return;
    let previous: Revisions | undefined;
    const controller = new AbortController();
    let inFlight = false;
    async function sync() {
      if (document.hidden || inFlight || controller.signal.aborted || !navigator.onLine) return;
      inFlight = true;
      try {
        const res = await fetch('/api/sync?book=' + book, { signal: controller.signal, cache: 'no-store' });
        if (res.status === 401) {
          if (!document.querySelector('dialog[open]')) location.reload();
          return;
        }
        if (!res.ok) return;
        const now: Revisions = await res.json();
        if (controller.signal.aborted) return;
        for (const [key, version] of Object.entries(now.drafts)) latest.current.drafts[key]?.sync(version);
        if (previous && (now.access !== previous.access || now.data !== previous.data)) {
          if (document.querySelector('dialog[open]') && now.access === previous.access) return;
          await latest.current.reload(now.access !== previous.access);
        }
        previous = now;
      } catch {
        // Retain the previous cursor. When connectivity returns we still
        // compare against the last snapshot that actually reached this tab.
      } finally {
        inFlight = false;
      }
    }
    void sync();
    const timer = setInterval(sync, 20000);
    window.addEventListener('focus', sync);
    window.addEventListener('online', sync);
    document.addEventListener('visibilitychange', sync);
    return () => {
      controller.abort();
      clearInterval(timer);
      window.removeEventListener('focus', sync);
      window.removeEventListener('online', sync);
      document.removeEventListener('visibilitychange', sync);
    };
  }, [book]);
}
