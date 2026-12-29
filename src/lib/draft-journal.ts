import { newId } from './client-id';

export type LocalDraft<T> = { id: string; version: number; value: T };
export function readPending<T>(key: string): LocalDraft<T> | null {
  try {
    const raw = localStorage.getItem('tallybear:pending:' + key);
    if (!raw) return null;
    const record = JSON.parse(raw);
    if (
      typeof record.id !== 'string' ||
      !Number.isSafeInteger(record.version) ||
      !record.value ||
      typeof record.value !== 'object'
    )
      return null;
    return record;
  } catch {
    return null;
  }
}
export function storePending<T>(key: string, version: number, value: T) {
  const id = newId();
  try {
    localStorage.setItem('tallybear:pending:' + key, JSON.stringify({ id, version, value }));
    return id;
  } catch {
    return '';
  }
}
export function forgetPending(key: string, id: string) {
  // A late acknowledgement must not erase the next edit or another tab's draft.
  if (id && readPending(key)?.id === id) localStorage.removeItem('tallybear:pending:' + key);
}
