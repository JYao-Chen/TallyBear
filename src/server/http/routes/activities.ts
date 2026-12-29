import {
  listActivities,
  changeActivity,
  activityReport,
  assignActivity,
  entryActivity,
} from '@/server/activities';
import { activityPlan, saveActivityPlan, suggestActivityEntries } from '@/server/activity-plans';
import { NextResponse } from 'next/server';
import { type Route, methods } from '../handler';

export const routes: Route[] = [
  {
    pattern: '/activities/:id/plan',
    method: 'GET',
    auth: 'user',
    handler: async ({ user, params }) => NextResponse.json(await activityPlan(user.id, params.id)),
  },
  {
    pattern: '/activities/:id/plan',
    method: 'PUT',
    auth: 'user',
    handler: async ({ user, params, body }) =>
      NextResponse.json(await saveActivityPlan(user.id, params.id, body)),
  },
  {
    pattern: '/activities/:id/suggestions',
    method: 'GET',
    auth: 'user',
    handler: async ({ user, params, query }) =>
      NextResponse.json(await suggestActivityEntries(user.id, params.id, query.get('book') || '')),
  },
  {
    method: 'PUT',
    pattern: '/activities/assign',
    auth: 'user',
    handler: async ({ user: u, body }) => {
      return NextResponse.json(await assignActivity(u.id, body));
    },
  },
  {
    method: 'GET',
    pattern: '/activities/entry',
    auth: 'user',
    handler: async ({ user: u, query }) => {
      return NextResponse.json(await entryActivity(u.id, query.get('book') || '', query.get('id') || ''));
    },
  },
  {
    method: 'GET',
    pattern: '/activities/:id',
    auth: 'user',
    handler: async ({ user: u, query, params }) => {
      return NextResponse.json(await activityReport(u.id, params.id, query));
    },
  },
  {
    method: 'GET',
    pattern: '/activities',
    auth: 'user',
    handler: async ({ user: u }) => {
      return NextResponse.json(await listActivities(u.id));
    },
  },
  ...methods(['POST', 'PUT', 'PATCH', 'DELETE'], {
    pattern: '/activities',
    auth: 'user',
    handler: async ({ user: u, body, req }) => {
      return NextResponse.json(await changeActivity(u.id, req.method, body));
    },
  }),
];
