import { fxSchema } from '@/lib/entry-records';
import { itemCategoryError } from '@/lib/item-categories';
import { recordingDate } from '@/lib/entry-time';
import { z } from 'zod';
import { details } from './intake';
export const entry = z
  .object({
    ...details,
    foreign: fxSchema.optional().nullable(),
    claimRecipientId: z.string().uuid().nullable().optional(),
    id: z.string().uuid(),
    activityId: z.string().uuid().nullable().optional(),
    accountId: z.string().uuid(),
    targetId: z.string().uuid().nullable().optional(),
    kind: z.enum(['income', 'expense', 'transfer', 'refund']),
    amount: z.number().int().positive().max(100000000000),
    date: z.preprocess(
      v => (v == null || v === '' ? recordingDate() : v),
      z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .refine(
          s => !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s,
          '日期无效',
        ),
    ),
    payee: z.string().max(120).default(''),
    category: z.string().trim().min(1).max(60).default('其他'),
    note: z.string().max(2000).default(''),
    externalId: z
      .string()
      .max(200)
      .nullish()
      .transform(value => value ?? undefined),
  })
  .superRefine((x, c) => {
    if (x.installment) {
      if (x.kind !== 'expense')
        c.addIssue({ code: 'custom', path: ['installment'], message: '只有支出可以建立分期' });
      if (
        x.installment.fees == null ||
        !x.installment.terms ||
        !/^\d{4}-\d{2}-\d{2}$/.test(x.installment.firstDate)
      )
        c.addIssue({
          code: 'custom',
          path: ['installment'],
          message: '请补充分期期数、首次还款日期和总手续费',
        });
    }
    const categoryError = itemCategoryError(x.lineItems, x.amount, x.category);
    if (categoryError) c.addIssue({ code: 'custom', path: ['lineItems'], message: categoryError });
    if (x.kind === 'transfer' && (!x.targetId || x.targetId === x.accountId))
      c.addIssue({ code: 'custom', message: '转账需要不同的转入账户' });
  });
export function amountToCents(value: string) {
  if (!/^\d+(\.\d{1,2})?$/.test(value)) throw new Error('金额最多保留两位小数');
  const [a, b = ''] = value.split('.');
  const result = Number(a) * 100 + Number(b.padEnd(2, '0'));
  if (!Number.isSafeInteger(result)) throw new Error('金额过大');
  return result;
}
