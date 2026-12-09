// Ryuu Capital (2026-12-09): automatic ETF flows from SoSoValue: answers turned into the rows the /etf page reads.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const { rowsFromSoso } = await import(pathToFileURL(path.resolve('functions/_lib/etf-sync.js')).href);

test('SoSoValue ETF answers become US$ million rows, oldest first; unsettled days left out; cumulative from the newest settled day', () => {
  const summary = [
    { date: '2026-12-08', total_net_inflow: null, cum_net_inflow: null },
    { date: '2026-12-05', total_net_inflow: 120_450_000, cum_net_inflow: 57_000_000_000 },
    { date: '2026-12-04', total_net_inflow: -55_066_297, cum_net_inflow: 56_879_550_000 },
  ];
  const histories = {
    IBIT: [{ date: '2026-12-08', net_inflow: null }, { date: '2026-12-05', net_inflow: 100_000_000, cum_inflow: 61_000_000_000 }, { date: '2026-12-04', net_inflow: -10_000_000, cum_inflow: 60_900_000_000 }],
    FBTC: [{ date: '2026-12-05', net_inflow: 20_450_000, cum_inflow: 12_000_000_000 }],
  };
  const { rows, cumulative } = rowsFromSoso(summary, histories);
  assert.deepEqual(rows.map((r: { d: string }) => r.d), ['2026-12-04', '2026-12-05']);
  assert.equal(rows[1].total, 120.5);
  assert.equal(rows[0].total, -55.1);
  assert.deepEqual(rows[1].funds, { IBIT: 100, FBTC: 20.5 });
  assert.deepEqual(cumulative, { asof: '2026-12-05', total: 57000, funds: { IBIT: 61000, FBTC: 12000 } });
});
