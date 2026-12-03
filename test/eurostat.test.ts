import { describe, expect, it } from 'vitest';
import {
  decodeJsonStat,
  getEuGdpGrowth,
  getEuGovernmentDebt,
  getEuInflationHicp,
  getEuUnemployment,
  InputError,
  queryEurostatDataset,
} from '../src/core.js';
import worker, { normalizeProtocolVersion } from '../src/worker.js';
import type { FetchText } from '../src/types.js';

function makeJsonStat(geo: string, geoLabel: string, periods: string[], values: number[]) {
  const timeIdx: Record<string, number> = {};
  const valMap: Record<string, number> = {};
  periods.forEach((p, i) => {
    timeIdx[p] = i;
    valMap[String(i)] = values[i];
  });
  return {
    version: '2.0',
    label: 'Sample Eurostat Dataset',
    updated: '2026-11-30T11:00:00+0100',
    id: ['geo', 'time'],
    size: [1, periods.length],
    value: valMap,
    dimension: {
      geo: { category: { index: { [geo]: 0 }, label: { [geo]: geoLabel } } },
      time: { category: { index: timeIdx } },
    },
  };
}

const mockFetch = (payload: unknown): FetchText => async () => JSON.stringify(payload);

describe('Eurostat core tools', () => {
  it('decodes multi-dimensional JSON-stat 2.0 and sorts newest time first', () => {
    const rows = decodeJsonStat(makeJsonStat('EA20', 'Euro area - 20 countries', ['2026-08', '2026-09'], [2.1, 2.0]));
    expect(rows).toHaveLength(2);
    expect(rows[0].time).toBe('2026-09');
    expect(rows[0].value).toBe(2.0);
    expect(rows[0].geo_label).toBe('Euro area - 20 countries');
  });

  it('fetches HICP inflation and validates geo/coicop inputs', async () => {
    await expect(getEuInflationHicp(mockFetch({}), { geo: 'bad geo!' })).rejects.toThrow(InputError);
    await expect(getEuInflationHicp(mockFetch({}), { coicop: 'bad!' })).rejects.toThrow(InputError);

    const res = await getEuInflationHicp(
      mockFetch(makeJsonStat('DE', 'Germany', ['2026-09', '2026-10'], [2.3, 2.1])),
      { geo: 'de', coicop: 'CP00', last_time_periods: 2 }
    );
    expect(res.geo).toBe('DE');
    expect(res.observations[0].annual_rate_pct).toBe(2.1);
    expect(res.summary).toContain('Germany');
  });

  it('fetches quarterly GDP growth QoQ and YoY', async () => {
    let seenUrl = '';
    const fetchText: FetchText = async (url) => {
      seenUrl = url;
      return JSON.stringify(makeJsonStat('EA20', 'Euro area', ['2026-Q2', '2026-Q3'], [0.4, 0.5]));
    };
    const res = await getEuGdpGrowth(fetchText, { geo: 'EA20', unit: 'CLV_PCH_SM', last_time_periods: 2 });
    expect(seenUrl).toContain('namq_10_gdp');
    expect(seenUrl).toContain('unit=CLV_PCH_SM');
    expect(res.basis).toBe('YoY');
    expect(res.observations[0].gdp_growth_pct).toBe(0.5);
  });

  it('fetches monthly unemployment rates', async () => {
    const res = await getEuUnemployment(
      mockFetch(makeJsonStat('EU27_2020', 'European Union - 27 countries', ['2026-09', '2026-10'], [6.0, 5.9])),
      { geo: 'EU27_2020', sex: 'T', age: 'TOTAL' }
    );
    expect(res.observations[0].unemployment_rate_pct).toBe(5.9);
  });

  it('fetches annual general government debt as % of GDP', async () => {
    const res = await getEuGovernmentDebt(
      mockFetch(makeJsonStat('EA20', 'Euro area', ['2024', '2025'], [87.4, 88.1])),
      { geo: 'EA20' }
    );
    expect(res.observations[0].debt_pct_gdp).toBe(88.1);
  });

  it('queries arbitrary Eurostat datasets and validates dataset code', async () => {
    await expect(queryEurostatDataset(mockFetch({}), { dataset: 'bad dataset!' })).rejects.toThrow(InputError);

    const res = await queryEurostatDataset(
      mockFetch(makeJsonStat('FR', 'France', ['2026-10'], [104.2])),
      { dataset: 'sts_inpr_m', filters: { geo: 'FR' }, last_time_periods: 1 }
    );
    expect(res.dataset).toBe('sts_inpr_m');
    expect(res.observations[0].value).toBe(104.2);
  });

  it('throws on invalid JSON from upstream', async () => {
    await expect(getEuGovernmentDebt(async () => 'bad-json', {})).rejects.toThrow(/invalid JSON/i);
  });
});

describe('Worker HTTP and MCP protocol', () => {
  it('normalizes future MCP protocol version 2026-07-28 to 2025-11-25', () => {
    const req = new Request('https://example.com/mcp', {
      method: 'POST',
      headers: { 'mcp-protocol-version': '2026-07-28' },
    });
    expect(normalizeProtocolVersion(req).headers.get('mcp-protocol-version')).toBe('2025-11-25');
  });

  it('serves /health, /, OPTIONS, and 405 on GET /mcp', async () => {
    const health = await worker.fetch(new Request('https://example.com/health'));
    expect(health.status).toBe(200);
    expect(((await health.json()) as { name: string }).name).toBe('eurostat-eu-macro-statistics-mcp');

    const home = await worker.fetch(new Request('https://example.com/'));
    expect(home.status).toBe(200);

    const opt = await worker.fetch(new Request('https://example.com/mcp', { method: 'OPTIONS' }));
    expect(opt.status).toBe(204);

    const getMcp = await worker.fetch(new Request('https://example.com/mcp', { method: 'GET' }));
    expect(getMcp.status).toBe(405);
  });

  it('handles initialize and tools/list over Streamable HTTP with Grade A annotations', async () => {
    const initRes = await worker.fetch(
      new Request('https://example.com/mcp', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          'mcp-protocol-version': '2026-07-28',
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'initialize',
          params: { protocolVersion: '2026-07-28', capabilities: {}, clientInfo: { name: 'vitest', version: '1.0' } },
        }),
      })
    );
    expect(initRes.status).toBe(200);

    const listRes = await worker.fetch(
      new Request('https://example.com/mcp', {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }),
      })
    );
    expect(listRes.status).toBe(200);
    const listJson = (await listRes.json()) as { result: { tools: Array<{ annotations?: { readOnlyHint?: boolean } }> } };
    expect(listJson.result.tools).toHaveLength(5);
    expect(listJson.result.tools.every((t) => t.annotations?.readOnlyHint === true)).toBe(true);
  });
});
