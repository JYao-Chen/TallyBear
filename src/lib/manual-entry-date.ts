import { hasScene, type EntryScene } from './entry-scene';
import { recordingDate, validEntryDate } from './entry-time';
type ManualDraft = {
  date?: string;
  amount?: number;
  title?: string;
  payee?: string;
  note?: string;
  product?: string;
  orderId?: string;
  externalId?: string;
  platform?: string;
  scene?: Partial<EntryScene>;
  refundOf?: string | null;
  lineItems?: unknown[];
  photoIds?: string[];
  attachmentIds?: string[];
};
// Empty saved forms contain defaults, not an unfinished transaction. Do not carry their old date into a new entry.
export function hasManualDraft(draft?: ManualDraft) {
  return (
    !!draft &&
    (Number(draft.amount) > 0 ||
      [
        draft.title,
        draft.payee,
        draft.note,
        draft.product,
        draft.orderId,
        draft.externalId,
        draft.platform,
        draft.refundOf,
      ].some(v => typeof v === 'string' && !!v.trim()) ||
      [draft.lineItems, draft.photoIds, draft.attachmentIds].some(v => !!v?.length) ||
      hasScene(draft.scene))
  );
}
export function manualEntryDate(draft?: ManualDraft, today = recordingDate()) {
  return hasManualDraft(draft) && draft?.date && validEntryDate(draft.date) ? draft.date : today;
}
