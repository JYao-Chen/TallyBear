import type { DetailSort } from './detail-sort';
import type { ReportRange } from './report-period';
export type ReportView = {
  basis?: 'period_expense' | 'cashflow';
  scope?: 'book' | 'personal_expense' | 'funds';
  owner?: string;
  books?: string[];
  range?: ReportRange;
  filters?: {
    view: string;
    sort: DetailSort;
    q: string;
    account: string;
    category: string[];
    kind: string;
    amounts: { min: string; max: string };
    offset: number;
    dense: boolean;
    calendar: boolean;
    scope: string;
  };
  scroll?: number;
};
