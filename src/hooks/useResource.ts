'use client';
import { useEffect, useState } from 'react';
import { api } from '@/lib/client-api';

// Discard stale responses when the user switches books or dates. Keep the
// prior result visible only while revalidating the same resource.
export function useResource<T>(path: string | null, revision: unknown = 0, delay = 0) {
  const [turn, reload] = useState(0);
  const [result, set] = useState<{
    path: string;
    data?: T;
    error?: string;
    turn: number;
    revision: unknown;
  }>();
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    const load = () =>
      api<T>(path, 'GET', undefined, controller.signal)
        .then(data => {
          if (!controller.signal.aborted) set({ path, data, turn, revision });
        })
        .catch(e => {
          if (!controller.signal.aborted) set({ path, error: (e as Error).message, turn, revision });
        });
    const timer = setTimeout(load, delay);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [path, revision, turn, delay]);
  const current = result?.path === path ? result : undefined;
  return {
    data: current?.data,
    error: current?.error,
    pending: !!path && (!current || turn !== current.turn || revision !== current.revision),
    retry: () => reload(n => n + 1),
  };
}
