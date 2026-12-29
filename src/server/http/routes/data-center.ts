import { modelUsage } from '@/server/model-usage';
import { z } from 'zod';
import { dataCenter, changeDataPreferences } from '@/server/data-center';
import { requestExport, downloadExport } from '@/server/portable-export';
import { type Route, uuid } from '../handler';
export const routes: Route[] = [
  {
    method: 'GET',
    pattern: '/data/usage',
    auth: 'user',
    handler: async ({ user, query }) => Response.json(await modelUsage(user.id, query)),
  },
  {
    method: 'GET',
    pattern: '/data',
    auth: 'user',
    handler: async ({ user, query }) =>
      Response.json(
        await dataCenter(
          user,
          z.coerce
            .number()
            .int()
            .nonnegative()
            .parse(query.get('offset') || 0),
        ),
        { headers: { 'Cache-Control': 'private, no-store' } },
      ),
  },
  {
    method: 'PUT',
    pattern: '/data',
    auth: 'user',
    handler: async ({ user, body }) => Response.json(await changeDataPreferences(user.id, body)),
  },
  {
    method: 'POST',
    pattern: '/data/export',
    auth: 'user',
    handler: async ({ user, body }) =>
      Response.json(await requestExport(user.id, z.boolean().parse(body.files))),
  },
  {
    method: 'GET',
    pattern: '/data/export/:id',
    auth: 'user',
    handler: async ({ user, params }) => downloadExport(user, uuid.parse(params.id)),
  },
];
