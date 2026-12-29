import { NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@/server/db';
import { type Route, methods } from '../handler';

export const routes: Route[] = [
  ...methods(['GET', 'PUT', 'POST', 'PATCH', 'DELETE'], {
    pattern: '/queue-settings',
    auth: 'admin',
    handler: async ({ body, req }) => {
      if (req.method === 'PUT') {
        const n = z.number().int().min(1).max(8).parse(body.concurrency);
        const images = z.number().int().min(1).max(8).optional().parse(body.images);
        await db.query(
          'UPDATE ai_queue_settings SET concurrency=$1,image_concurrency=coalesce($2,image_concurrency) WHERE id=1',
          [n, images],
        );
      }
      return NextResponse.json(
        (await db.query('SELECT concurrency,image_concurrency AS images FROM ai_queue_settings WHERE id=1'))
          .rows[0],
      );
    },
  }),
];
