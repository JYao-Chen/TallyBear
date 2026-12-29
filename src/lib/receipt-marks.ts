import { z } from 'zod';
const axis = z.number().finite().min(0).max(1000);
const rectangle = z
  .tuple([axis, axis, axis, axis])
  .refine(([x, y, right, bottom]) => x < right && y < bottom);
const position = z.object({
  field: z.enum(['amount', 'item', 'order']),
  box: rectangle,
  index: z.number().int().nonnegative().optional(),
});
export const receiptMarks = z
  .array(position.omit({ index: true }).extend({ file: z.string().uuid(), label: z.string().max(200) }))
  .max(420);
export type ReceiptMark = z.infer<typeof receiptMarks>[number];
type Source = { amount: number; orderId: string; lineItems: { name: string }[]; marks?: ReceiptMark[] };
export type ImageSlice = { top: number; height: number; originalHeight: number };

// Model rectangles are relative to a single crop. The attachment comes from the
// authorized request, never a path or URL chosen by the model.
export function locateReceiptFields(input: unknown, entry: Source, slice: ImageSlice, file?: string) {
  if (!file || !Array.isArray(input)) return [];
  const marks: ReceiptMark[] = [];
  for (const raw of input.slice(0, 210)) {
    const spot = position.safeParse(raw);
    if (!spot.success) continue;
    const {
      field,
      index,
      box: [left, top, right, bottom],
    } = spot.data;
    const label =
      field === 'item'
        ? entry.lineItems[index ?? -1]?.name
        : field === 'order'
          ? entry.orderId
          : entry.amount
            ? String(entry.amount)
            : '';
    if (!label) continue;
    const vertical = (n: number) =>
      Math.min(1000, (slice.top * 1000 + n * slice.height) / slice.originalHeight);
    marks.push({ file, field, label, box: [left, vertical(top), right, vertical(bottom)] });
  }
  return marks;
}
export function mergedMarks(entry: Source, parts: Source[]) {
  const marks = parts
    .flatMap(p => p.marks ?? [])
    .filter(mark =>
      mark.field === 'amount'
        ? mark.label === String(entry.amount)
        : mark.field === 'order'
          ? mark.label === entry.orderId
          : entry.lineItems.some(item => item.name === mark.label),
    );
  return marks.length ? { marks: marks.slice(0, 420) } : entry.marks ? { marks: undefined } : {};
}
export const markInstructions =
  'For visible fields only, add positions to each entry: positions:[{field:"amount"|"order"|"item",index:0,box:[left,top,right,bottom]}]. Use the total paid, order ID and individual lineItems rows; index is zero-based for lineItems only. Coordinates are relative to this cropped input, from 0 at top left to 1000 at bottom right. Omit uncertain locations.';
