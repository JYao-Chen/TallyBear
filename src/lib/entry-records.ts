import { z } from 'zod';
import { validEntryDate } from './entry-time';

export const fxSchema = z.object({
  currency: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/),
  amount: z
    .string()
    .trim()
    .regex(/^\d{1,13}(?:\.\d{1,6})?$/),
  rate: z
    .string()
    .trim()
    .regex(/^\d{1,12}(?:\.\d{1,10})?$/),
});
export type ForeignAmount = z.infer<typeof fxSchema>;
// The deployment stores hundredths. Never round either input before multiplying.
export function convertForeign(input: ForeignAmount) {
  const parsed = fxSchema.safeParse(input);
  if (!parsed.success) return null;
  const decimal = (v: string) => {
    const [whole, fraction = ''] = v.split('.');
    return { digits: BigInt(whole + fraction), scale: 10n ** BigInt(fraction.length) };
  };
  const value = decimal(parsed.data.amount),
    rate = decimal(parsed.data.rate);
  const scale = value.scale * rate.scale;
  const cents = (value.digits * rate.digits * 100n + scale / 2n) / scale;
  return cents > 0n && cents <= 100000000000n ? Number(cents) : null;
}
export const reimbursementLabels = {
  none: '不需报销',
  pending: '待报销',
  submitted: '已提交',
  received: '已到账',
} as const;
export const recordSchema = z.object({
  id: z.string().uuid(),
  version: z.number().int().nonnegative(),
  favorite: z.boolean(),
  asset: z.string().trim().max(120),
  warranty: z.string().refine(d => !d || validEntryDate(d), '保修日期无效'),
  reimbursement: z.enum(['none', 'pending', 'submitted', 'received']),
  invoice: z.string().trim().max(120),
  file: z.string().uuid().nullable(),
  foreign: fxSchema.nullable(),
});
export type EntryRecord = z.infer<typeof recordSchema>;
export type ListedRecord = EntryRecord & {
  title: string;
  payee: string;
  kind: string;
  date: string;
  amount: number;
  category: string;
};
export type RecordFilter = 'all' | 'favorite' | 'warranty' | 'invoice' | 'reimburse' | 'foreign';
export type Related = {
  id: string;
  date: string;
  amount: number;
  title: string;
  payee: string;
  category: string;
};
