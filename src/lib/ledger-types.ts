import type { LineItem } from './line-items';
export type LedgerRow = {
  activity_id?: string | null;
  matched_amount?: number;
  category_parts?: { category: string; amount: number }[];
  claim_id?: string;
  claim_sender_name?: string;
  claim_recipient_name?: string;
  wallet_balances?: import('@/components/TransactionBalance').WalletBalance[];
  source_transaction_id?: string;
  source_schedule_id?: string;
  cost_row_key?: string;
  cost_project_id?: string;
  cost_period_end?: string;
  actual_amount?: number;
  book_id?: string;
  book_name?: string;
  family_movement_id?: string;
  movement_family_id?: string;
  movement_status?: string;
  created_at?: string;
  updated_at?: string;
  scene?: import('./entry-scene').EntryScene;
  title?: string;
  verification_reason?: string;
  account_ownership?: import('./accounts').WalletOwnership;
  account_type?: import('./accounts').AccountType;
  account_holder?: string;
  account_institution?: string;
  account_suffix?: string;
  target_name?: string;
  target_account?: import('./accounts').AccountIdentity;
  line_items?: LineItem[];
  event_id?: string | null;
  product?: string;
  platform?: string;
  order_id?: string;
  occurred_at?: string;
  refund_of?: string | null;
  external_id?: string;
  id: string;
  account_id: string;
  target_id: string | null;
  kind: 'income' | 'expense' | 'refund' | 'transfer';
  amount: number;
  date: string;
  payee: string;
  category: string;
  note: string;
  account_name: string;
  creator_name: string;
  version: number;
};
export type ReportGroup = {
  dimension: string;
  name: string;
  expense: number;
  income: number;
  purchases: number;
  gross: number;
};
export type LedgerReport = {
  groups?: ReportGroup[];
  familyContribution?: number;
  excludedCosts?: string[];
  basis?: string;
  rows: LedgerRow[];
  totals: { count: number; income: number; expense: number; refund: number };
  categories: { name: string; value: number }[];
  patterns?: import('./spending-patterns').SpendingPatterns;
  daily: { date: string; income: number; expense: number; count?: number }[];
};
export function monthRange(month: string) {
  const [year, m] = month.split('-').map(Number);
  return {
    from: month + '-01',
    to: month + '-' + new Date(Date.UTC(year, m, 0)).getUTCDate().toString().padStart(2, '0'),
  };
}
