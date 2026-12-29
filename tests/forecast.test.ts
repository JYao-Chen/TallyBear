import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeForecast, simulateForecast, type ForecastSchedule } from '../src/lib/forecast';
const cash = { owner_id: 'me', archived: false, type: 'cash', id: 'cash', balance: 5000 };
const bill: ForecastSchedule = {
  name: 'Rent',
  frequency: 'monthly',
  interval_count: 1,
  next_date: '2028-01-31',
  anchor_day: 31,
  value: { kind: 'expense', accountId: 'cash', amount: 600 },
};
test('cash projection excludes family, archived wallets, investments, transfers and other users', () => {
  const f = makeForecast(
    '2028-01-31',
    'me',
    [
      cash,
      { ...cash, id: 'family', owner_id: null },
      { ...cash, id: 'other', owner_id: 'you' },
      { ...cash, id: 'archive', archived: true },
      { ...cash, type: 'investment' },
    ],
    [],
    [
      bill,
      { ...bill, value: { ...bill.value, accountId: 'family' } },
      { ...bill, value: { ...bill.value, kind: 'transfer' } },
    ],
  );
  assert.equal(f.cash, 5000);
  assert.deepEqual(
    f.events.map(e => e.date),
    ['2028-01-31', '2028-02-29', '2028-03-31'],
  );
  assert.equal(simulateForecast(f, 30, 1200, 400).available, 2200);
  assert.equal(simulateForecast(f, 30, 4000, 0).shortfall, '2028-02-29');
});
test('do not reserve installment principal twice or charge paid dues', () => {
  const f = makeForecast(
    '2028-01-31',
    'me',
    [cash, { ...cash, type: 'credit', balance: -3000, id: 'card' }],
    [
      {
        name: 'phone',
        account_id: 'card',
        remaining: 2000,
        dues: ['2027-12-31', '2028-01-01', '2028-02-01', '2028-04-01'].map((date, i) => ({
          date,
          principal: 800,
          remaining: [0, 400, 800, 800][i],
          fee: 0,
        })),
      },
    ],
    [],
  );
  assert.equal(f.creditReserve, 1000);
  assert.equal(f.overdue, 400);
  assert.equal(simulateForecast(f, 7, 0, 0).available, 2800);
  assert.equal(simulateForecast(f, 90, 0, 0).available, 2000);
});
test('old repeating bills skip past unconfirmed cycles and retain original cadence', () => {
  const f = makeForecast(
    '2028-01-31',
    'me',
    [cash],
    [],
    [{ ...bill, frequency: 'daily', interval_count: 2, next_date: '2028-01-02' }],
  );
  assert.equal(f.events[0].date, '2028-02-01');
  assert.equal(simulateForecast(f, 7, 0, 0).outgoing, 1800);
});
test('ordinary credit is charged only on its due date, and income scenarios preserve the source forecast', () => {
  const cycle = {
    accountId: 'credit',
    name: 'Card',
    version: 1,
    statementDay: 5,
    paymentDay: 10,
    from: '2026-11-06',
    statement: '2026-12-05',
    next: '2027-01-05',
    due: '2026-12-10',
    nextDue: '2027-01-10',
    billed: 500,
    unbilled: 300,
    outstanding: 800,
    planned: 0,
    closing: -500,
  };
  const f = makeForecast(
    '2026-12-06',
    'me',
    [cash, { ...cash, id: 'credit', type: 'credit', balance: -800 }],
    [],
    [{ ...bill, next_date: '2026-12-08', value: { ...bill.value, kind: 'income', amount: 5000 } }],
    [cycle],
  );
  assert.equal(f.creditReserve, 0);
  assert.equal(simulateForecast(f, 7, 0, 0, 50).available, 7000);
  assert.equal(simulateForecast(f, 7, 0, 0).available, 9500);
  assert.equal(simulateForecast(f, 40, 0, 0).outgoing, 800);
});
