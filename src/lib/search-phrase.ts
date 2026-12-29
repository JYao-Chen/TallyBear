import { monthRange } from './ledger-types';
import { shiftMonth } from './period-insights';

// Turn only explicit conditions into a suggestion. The user can keep the
// literal keyword search or apply and inspect the translated filters.
export function searchPhrase(input: string, today: string, categories: string[]) {
  let text = input.normalize('NFKC').trim();
  const when = /(上个?月|这(?:个)?月|本月|今天|昨天|\b(?:last month|this month|yesterday|today)\b)/i.exec(
    text,
  );
  const limit =
    /(不低于|不少于|至少|大于等于|小于等于|不超过|至多|最多|高于|超过|大于|低于|小于|\b(?:at least|at most|over|above|under|below)\b|>=|<=|>|<)\s*[¥$€£]?\s*(\d{1,10}(?:\.\d{1,2})?)(?![.\d])\s*(?:元|块|CNY|USD)?/i.exec(
      text,
    );
  if (!when && !limit) return null;
  const filters: {
    from?: string;
    to?: string;
    min?: string;
    max?: string;
    category?: string;
    kind?: string;
  } = {};
  if (when) {
    const period = when[0].toLowerCase();
    if (/月|month/.test(period)) {
      const range = monthRange(shiftMonth(today.slice(0, 7), /^上|^last/.test(period) ? -1 : 0));
      filters.from = range.from;
      filters.to = range.to;
    } else {
      const date = /^(昨天|yesterday)$/.test(period)
        ? new Date(Date.parse(today) - 86400000).toISOString().slice(0, 10)
        : today;
      filters.from = filters.to = date;
    }
    text = text.replace(when[0], ' ');
  }
  if (limit) {
    const [whole, fraction = ''] = limit[2].split('.');
    const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
    const op = limit[1].toLowerCase();
    const upper = /^(小于等于|不超过|至多|最多|低于|小于|at most|under|below|<|<=)$/.test(op);
    const strict = /^(高于|超过|大于|低于|小于|over|above|under|below|>|<)$/.test(op);
    const bound = cents + (strict ? (upper ? -1 : 1) : 0);
    if (bound < 0 || bound > 1e11) return null;
    filters[upper ? 'max' : 'min'] = (bound / 100).toFixed(2);
    text = text.replace(limit[0], ' ');
  }
  text = text.replace(/^(请|帮我|查找|查一下|搜索|查看|筛选|(?:show|find|me|my)\b|\s)+/i, '').trim();
  const kind = /(支出|消费|退款|收入|转账|expenses?|spending|refunds?|income|transfers?)$/i.exec(text);
  if (kind) {
    filters.kind = /收入|income/i.test(kind[0])
      ? 'income'
      : /退款|refund/i.test(kind[0])
        ? 'refund'
        : /转账|transfer/i.test(kind[0])
          ? 'transfer'
          : 'expense';
    text = text.slice(0, -kind[0].length).trim();
  }
  text = text
    .replace(/^(的|for\s+)|的$/gi, '')
    .trim()
    .replace(/\s+/g, ' ');
  const exact = categories.find(name => name.toLowerCase() === text.toLowerCase());
  if (exact) filters.category = exact;
  return { ...filters, entity: 'transaction', q: exact ? '' : text };
}
