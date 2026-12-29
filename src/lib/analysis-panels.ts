import { z } from 'zod';
import { validEntryDate } from './entry-time';

export const analysisPanels = [
  'table',
  'scenario',
  'filters',
  'summary',
  'trend',
  'compare',
  'distribution',
  'details',
  'product',
  'report',
] as const;
export type AnalysisPanel = (typeof analysisPanels)[number];
const calls: Record<AnalysisPanel, string> = {
  table: 'Breakdown()',
  scenario: 'Savings()',
  filters: 'Parameters()',
  summary: 'Totals()',
  trend: 'Trend()',
  compare: 'Comparison()',
  distribution: 'Distribution()',
  details: 'Entries()',
  product: 'Products()',
  report: 'Digest()',
};

export function verifiedPanels(input: unknown) {
  if (!Array.isArray(input)) return [];
  return [
    ...new Set(
      input.filter(
        (name): name is AnalysisPanel =>
          typeof name === 'string' && analysisPanels.includes(name as AnalysisPanel),
      ),
    ),
  ];
}

// Model output can select registered components, never supply executable
// programs, URLs, raw data, amounts or actions.
export function analysisProgram(panels: readonly AnalysisPanel[], allowScenario: boolean) {
  const components = ['Plot()'];
  for (const panel of verifiedPanels(panels)) {
    if (panel === 'scenario' && !allowScenario) continue;
    if (panel === 'filters') components.unshift(calls[panel]);
    else components.push(calls[panel]);
  }
  return 'root = Analysis([' + components.join(', ') + '])';
}
const amount = z.number().int().min(0).max(100000000000);
const date = z.string().refine(value => validEntryDate(value) && value >= '1000-01-01');
export const viewSchema = z
  .object({
    panels: z.array(z.enum(analysisPanels)).max(analysisPanels.length),
    range: z
      .object({
        from: date,
        to: date,
        min: amount.optional(),
        max: amount.optional(),
        categories: z.array(z.string().trim().min(1).max(60)).max(100),
      })
      .refine(v => v.to >= v.from && (v.min === undefined || v.max === undefined || v.min <= v.max))
      .optional(),
    search: z.string().max(200).default(''),
    order: z.enum(['original', 'desc', 'asc']).default('original'),
    saving: z.number().int().min(0).max(100).default(10),
    point: z.string().max(500).optional(),
    income: amount.optional(),
    extra: amount.optional(),
    product: z.string().max(160).optional(),
  })
  .strict();
export type AnalysisView = z.infer<typeof viewSchema>;
export type ViewSource = { id: string; kind: 'turn' | 'report'; book: string };
