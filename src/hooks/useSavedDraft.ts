'use client';
import { useEffect, useRef, useState, type SetStateAction } from 'react';
import { readPending, storePending, forgetPending } from '@/lib/draft-journal';
type Session<T> = {
  key: string;
  value: T;
  version: number;
  restoreKey: number;
  ready: boolean;
  dirty: boolean;
  saving: boolean;
  error: string;
  localId: string;
  conflict: boolean;
  remoteVersion?: number;
  edit: (value: SetStateAction<T>) => void;
  save: (replace?: boolean) => Promise<void>;
  load: (mode: 'first' | 'reload' | 'sync') => Promise<void>;
};
export function useSavedDraft<T>(
  book: string,
  user: string,
  section: 'intake' | 'images' | 'manual',
  initial: T,
) {
  const [, render] = useState(0),
    ref = useRef<Session<T> | null>(null),
    defaults = useRef(initial);
  const key = user + '/' + book + '/' + section;
  useEffect(() => {
    if (!book || !user) {
      ref.current = null;
      return;
    }
    const path = '/api/books/' + book + '/drafts';
    let disposed = false,
      loading = false,
      seq = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let pending: Promise<void> | undefined;
    const s: Session<T> = {
      key,
      value: defaults.current,
      version: 0,
      restoreKey: 0,
      ready: false,
      dirty: false,
      saving: false,
      error: '',
      localId: '',
      conflict: false,
      edit,
      save,
      load,
    };
    ref.current = s;
    function notify() {
      if (!disposed) render(n => n + 1);
    }
    function checkpoint() {
      s.localId = storePending(key, s.version, s.value);
      if (!s.localId) s.error = '本机存储空间不足或不可用，离开前请完成同步';
    }
    function edit(value: SetStateAction<T>) {
      if (!s.ready || disposed) return;
      s.value = typeof value === 'function' ? (value as (old: T) => T)(s.value) : value;
      seq++;
      s.dirty = true;
      checkpoint();
      if (!navigator.onLine && s.localId) s.error = '已暂存在本机，联网后继续同步';
      clearTimeout(timer);
      if (!s.conflict) timer = setTimeout(() => void save(), 600);
      notify();
    }
    async function save(replace = false) {
      if (pending) return pending;
      if (!s.ready || !s.dirty || (!replace && s.conflict)) return;
      if (!navigator.onLine) {
        if (s.localId) s.error = '已暂存在本机，联网后继续同步';
        notify();
        return;
      }
      s.saving = true;
      s.error = '';
      notify();
      pending = (async () => {
        try {
          if (replace) {
            if (s.remoteVersion === undefined) throw Error('请重新加载后再选择要保留的版本');
            s.version = s.remoteVersion;
            s.conflict = false;
            s.remoteVersion = undefined;
          }
          while (s.dirty) {
            const sent = seq;
            const response = await fetch(path, {
              method: 'PUT',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ section, version: s.version, value: s.value }),
            });
            const result = await response.json();
            if (!response.ok) {
              if (response.status === 409) {
                s.conflict = true;
                const remote = await fetch(path + '?section=' + section);
                if (remote.ok) s.remoteVersion = (await remote.json()).version;
              }
              throw Error(result.error || '草稿未保存，请重试');
            }
            s.version = result.version;
            if (sent === seq) {
              s.dirty = false;
              forgetPending(key, s.localId);
              s.localId = '';
              broadcast?.postMessage({ key, version: s.version });
            } else checkpoint();
          }
        } catch (e) {
          s.error =
            e instanceof TypeError && s.localId ? '已暂存在本机，联网后继续同步' : (e as Error).message;
        } finally {
          s.saving = false;
          notify();
        }
      })();
      try {
        await pending;
      } finally {
        pending = undefined;
      }
    }
    async function load(mode: 'first' | 'reload' | 'sync') {
      if (loading || s.saving || disposed || (mode === 'sync' && s.dirty)) return;
      const at = seq;
      loading = true;
      try {
        const r = await fetch(path + '?section=' + section);
        const data = await r.json();
        if (!r.ok) throw Error(data.error || '草稿读取失败');
        if (disposed || at !== seq || s.saving) return;
        if (mode === 'sync' && s.ready && data.version === s.version) return;
        const local = mode === 'first' ? readPending<T>(key) : null;
        s.version = data.version;
        s.ready = true;
        s.restoreKey++;
        if (local) {
          s.value = local.value;
          s.localId = local.id;
          s.dirty = true;
          s.conflict = local.version !== data.version;
          s.version = local.version;
          if (s.conflict) s.remoteVersion = data.version;
          s.error = s.conflict ? '本机草稿与云端版本不同，请选择保留的版本' : '';
          if (!s.conflict) void save();
        } else {
          if (mode === 'reload') {
            clearTimeout(timer);
            forgetPending(key, s.localId);
          }
          s.value = data.value ?? defaults.current;
          s.localId = '';
          s.dirty = false;
          s.error = '';
          s.conflict = false;
          s.remoteVersion = undefined;
        }
      } catch (e) {
        if (mode !== 'sync') s.error = (e as Error).message;
      } finally {
        loading = false;
        notify();
      }
    }
    const broadcast =
      typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('tallybear:drafts') : null;
    if (broadcast)
      broadcast.onmessage = e => {
        if (e.data?.key === key && e.data.version > s.version && !s.dirty) void load('sync');
      };
    void load('first');
    const beforeUnload = (e: BeforeUnloadEvent) => {
      if (s.dirty && !s.localId) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    const online = () => {
      if (!s.ready) void load('first');
      else if (s.dirty) void save();
      else void load('sync');
    };
    const visibility = () => {
      if (document.hidden) void save();
      else online();
    };
    window.addEventListener('beforeunload', beforeUnload);
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('online', online);
    return () => {
      clearTimeout(timer);
      disposed = true;
      void save(false).finally(() => broadcast?.close());
      window.removeEventListener('beforeunload', beforeUnload);
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('online', online);
    };
  }, [key, book, user, section]);
  const current = ref.current?.key === key ? ref.current : null;
  return {
    restoreKey: current?.restoreKey || 0,
    value: current?.ready ? current.value : initial,
    setValue: (value: SetStateAction<T>) => {
      if (ref.current?.key === key) ref.current.edit(value);
    },
    ready: !!current?.ready,
    error: current?.error || '',
    saving: !!current?.saving,
    dirty: !!current?.dirty,
    conflict: !!current?.conflict,
    flush: async () => {
      await current?.save();
      if (current?.dirty) throw Error(current.error || '草稿尚未保存，请重试');
    },
    sync: (version: number) => {
      if (current?.ready && !current.dirty && version > current.version) void current.load('sync');
    },
    overwrite: () => current?.save(true),
    reload: () => current?.load('reload'),
  };
}
