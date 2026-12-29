import { NextResponse } from 'next/server';
import { z } from 'zod';
import { candidateRules, type CategoryRule } from '@/lib/category-rules';
import { listCategories } from '@/server/categories';
import { learningEvidence } from '@/server/receipt-preferences';
import { memoryEnabled } from '@/server/memory';
import { db, transaction } from '@/server/db';
import { Failure } from '@/server/access';
import { type Route, methods } from '../handler';

const key = z.object({ merchant: z.string().trim().min(1).max(120), version: z.number().int().positive() });
const rule = key.extend({
  version: key.shape.version.optional(),
  enabled: z.boolean(),
  category: z.string().trim().min(1).max(60),
});
export const routes: Route[] = [
  ...methods(['GET', 'PUT', 'DELETE'], {
    pattern: '/category-rules',
    auth: 'user',
    handler: async ({ user, body, req }) => {
      if (req.method === 'GET') {
        const rules = (
          await db.query<CategoryRule>(
            'SELECT merchant,category,enabled,version FROM category_rules WHERE user_id=$1 ORDER BY merchant',
            [user.id],
          )
        ).rows;
        const enabled = await memoryEnabled(user.id);
        const active = new Set((await listCategories(user.id)).filter(c => !c.archived).map(c => c.name));
        return NextResponse.json({
          rules,
          enabled,
          candidates: enabled ? candidateRules(await learningEvidence(null, user.id), rules, active) : [],
        });
      }
      await transaction(async c => {
        await c.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [user.id]);
        if (req.method === 'DELETE') {
          const v = key.parse(body);
          const result = await c.query(
            'DELETE FROM category_rules WHERE user_id=$1 AND merchant=$2 AND version=$3',
            [user.id, v.merchant, v.version],
          );
          if (!result.rowCount) throw new Failure('规则已变化，请刷新', 409);
          return;
        }
        const v = rule.parse(body);
        if (v.enabled && !(await listCategories(user.id, c)).some(x => x.name === v.category && !x.archived))
          throw new Failure('分类不存在或已停用');
        if (!v.version) {
          await c.query('INSERT INTO category_rules(user_id,merchant,category,enabled) VALUES($1,$2,$3,$4)', [
            user.id,
            v.merchant,
            v.category,
            v.enabled,
          ]);
        } else {
          const result = await c.query(
            'UPDATE category_rules SET category=$3,enabled=$4,version=version+1 WHERE user_id=$1 AND merchant=$2 AND version=$5',
            [user.id, v.merchant, v.category, v.enabled, v.version],
          );
          if (!result.rowCount) throw new Failure('规则已变化，请刷新', 409);
        }
      });
      return NextResponse.json({ ok: true });
    },
  }),
];
