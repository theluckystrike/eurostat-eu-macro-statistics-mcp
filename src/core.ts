// Core Eurostat Dissemination Statistics 1.0 JSON-stat 2.0 logic shared by stdio and Worker entries.
import type { FetchText } from './types.js';

export const REPO = 'eurostat-eu-macro-statistics-mcp';
export const BASE_URL = 'https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data';
export const BUNDLE_URL = `https://mcp.zovo.one/buy/bundle?src=gh.${REPO}`;
export const CHECK_URL = 'https://www.mcpstamp.com/check/';
export const SERVICES_URL = 'https://www.mcpstamp.com/services/#audit';
export const FREE_SERVERS_URL = 'https://www.mcpstamp.com/free-servers/';

export class InputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InputError';
  }
}

interface JsonStatDimension {
  label?: string;
  category?: {
    index?: Record<string, number> | string[];
    label?: Record<string, string>;
  };
}

interface JsonStatDataset {
  version?: string;
  label?: string;
  source?: string;
  updated?: string;
  id?: string[];
  size?: number[];
  value?: Record<string, number | null> | Array<number | null>;
  status?: Record<string, string>;
  dimension?: Record<string, JsonStatDimension>;
}

export interface DecodedObservation {
  time: string | null;
  geo: string | null;
  geo_label: string | null;
  value: number;
  status?: string;
  dimensions: Record<string, string>;
}

function validateGeo(geo: string | undefined, def: string): string {
  const g = (geo ?? def).trim().toUpperCase();
  if (!/^[A-Z0-9_]{2,16}$/.test(g)) {
    throw new InputError('geo must be a valid Eurostat geography code (e.g. "EA20", "EU27_2020", "DE", "FR", "ES", "IT").');
  }
  return g;
}

function clampPeriods(n: number | undefined, def = 12, max = 60): number {
  const v = n ?? def;
  if (!Number.isInteger(v) || v < 1 || v > max) {
    throw new InputError(`last_time_periods must be an integer between 1 and ${max}.`);
  }
  return v;
}

function validateDatasetCode(code: string): string {
  const c = code.trim().toLowerCase();
  if (!/^[a-z0-9_]{3,40}$/.test(c)) {
    throw new InputError('dataset must be a valid Eurostat dataset code (e.g. "prc_hicp_manr", "namq_10_gdp").');
  }
  return c;
}

export function decodeJsonStat(ds: JsonStatDataset): DecodedObservation[] {
  const ids = ds.id ?? [];
  const sizes = ds.size ?? [];
  if (ids.length === 0 || ids.length !== sizes.length) return [];

  // Build ordered key arrays for each dimension
  const dimKeys: string[][] = ids.map((dimId, idx) => {
    const dim = ds.dimension?.[dimId];
    const catIdx = dim?.category?.index;
    if (Array.isArray(catIdx)) return catIdx;
    if (catIdx && typeof catIdx === 'object') {
      const arr = new Array<string>(sizes[idx]);
      for (const [k, pos] of Object.entries(catIdx)) arr[pos] = k;
      return arr;
    }
    return Object.keys(dim?.category?.label ?? {});
  });

  // Compute strides for flat index decoding
  const strides = new Array<number>(sizes.length).fill(1);
  for (let i = sizes.length - 2; i >= 0; i--) {
    strides[i] = strides[i + 1] * sizes[i + 1];
  }

  const rawValues = ds.value;
  if (!rawValues) return [];
  const entries: Array<[number, number]> = Array.isArray(rawValues)
    ? rawValues.map((v, i) => [i, v] as [number, number | null]).filter((pair): pair is [number, number] => typeof pair[1] === 'number')
    : Object.entries(rawValues)
        .map(([k, v]) => [Number(k), v] as [number, number | null])
        .filter((pair): pair is [number, number] => Number.isInteger(pair[0]) && typeof pair[1] === 'number');

  const geoLabels = ds.dimension?.geo?.category?.label ?? {};
  const statusMap = ds.status ?? {};

  const rows: DecodedObservation[] = entries.map(([flatIdx, val]) => {
    const dims: Record<string, string> = {};
    let rem = flatIdx;
    for (let i = 0; i < ids.length; i++) {
      const pos = Math.floor(rem / strides[i]);
      rem = rem % strides[i];
      dims[ids[i]] = dimKeys[i]?.[pos] ?? String(pos);
    }
    const geo = dims.geo ?? null;
    const obs: DecodedObservation = {
      time: dims.time ?? null,
      geo,
      geo_label: geo ? geoLabels[geo] ?? geo : null,
      value: val,
      dimensions: dims,
    };
    const st = statusMap[String(flatIdx)];
    if (st) obs.status = st;
    return obs;
  });

  return rows.sort((a, b) => (b.time ?? '').localeCompare(a.time ?? ''));
}

async function fetchEurostat(
  fetchText: FetchText,
  dataset: string,
  params: Record<string, string | number | undefined>,
  cacheTtl = 3600
): Promise<JsonStatDataset> {
  const qs = new URLSearchParams();
  qs.set('format', 'JSON');
  qs.set('lang', 'EN');
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== '') qs.set(k, String(v));
  }
  const url = `${BASE_URL}/${encodeURIComponent(dataset)}?${qs.toString()}`;
  const raw = await fetchText(url, { cacheTtl });
  try {
    return JSON.parse(raw) as JsonStatDataset;
  } catch {
    throw new Error('upstream Eurostat API returned invalid JSON');
  }
}

export interface GetEuInflationArgs {
  geo?: string;
  coicop?: string;
  last_time_periods?: number;
}

export async function getEuInflationHicp(fetchText: FetchText, args: GetEuInflationArgs = {}) {
  const geo = validateGeo(args.geo, 'EA20');
  const coicop = (args.coicop ?? 'CP00').trim().toUpperCase();
  if (!/^[A-Z0-9_]{2,16}$/.test(coicop)) throw new InputError('coicop must be a valid COICOP code (e.g. "CP00", "FOOD", "NRG").');
  const lastTimePeriod = clampPeriods(args.last_time_periods, 12, 60);

  const ds = await fetchEurostat(fetchText, 'prc_hicp_manr', { geo, coicop, lastTimePeriod });
  const observations = decodeJsonStat(ds).map((o) => ({ time: o.time, geo: o.geo, geo_label: o.geo_label, annual_rate_pct: o.value, status: o.status }));
  const latest = observations[0];
  const summary =
    observations.length === 0
      ? `No Eurostat HICP inflation data found for geo=${geo}, coicop=${coicop}.`
      : `Eurostat HICP inflation (${coicop}) for ${latest.geo_label ?? geo}: ${latest.annual_rate_pct}% YoY in ${latest.time} (${observations.length} monthly observations).`;

  return {
    summary,
    source: 'Eurostat Statistics API (prc_hicp_manr)',
    dataset_label: ds.label ?? null,
    updated: ds.updated ?? null,
    geo,
    coicop,
    count: observations.length,
    observations,
  };
}

export interface GetEuGdpGrowthArgs {
  geo?: string;
  unit?: 'CLV_PCH_PRE' | 'CLV_PCH_SM';
  last_time_periods?: number;
}

export async function getEuGdpGrowth(fetchText: FetchText, args: GetEuGdpGrowthArgs = {}) {
  const geo = validateGeo(args.geo, 'EA20');
  const unit = args.unit ?? 'CLV_PCH_PRE';
  const lastTimePeriod = clampPeriods(args.last_time_periods, 12, 40);

  const ds = await fetchEurostat(fetchText, 'namq_10_gdp', {
    geo,
    unit,
    s_adj: 'SCA',
    na_item: 'B1GQ',
    lastTimePeriod,
  });
  const observations = decodeJsonStat(ds).map((o) => ({ time: o.time, geo: o.geo, geo_label: o.geo_label, gdp_growth_pct: o.value, status: o.status }));
  const latest = observations[0];
  const basis = unit === 'CLV_PCH_PRE' ? 'QoQ' : 'YoY';
  const summary =
    observations.length === 0
      ? `No Eurostat quarterly GDP growth data found for geo=${geo}.`
      : `Eurostat real GDP growth (${basis}) for ${latest.geo_label ?? geo}: ${latest.gdp_growth_pct}% in ${latest.time} (${observations.length} quarterly observations).`;

  return {
    summary,
    source: 'Eurostat Statistics API (namq_10_gdp)',
    dataset_label: ds.label ?? null,
    updated: ds.updated ?? null,
    geo,
    unit,
    basis,
    count: observations.length,
    observations,
  };
}

export interface GetEuUnemploymentArgs {
  geo?: string;
  sex?: 'T' | 'M' | 'F';
  age?: 'TOTAL' | 'Y_LT25' | 'Y25-74';
  last_time_periods?: number;
}

export async function getEuUnemployment(fetchText: FetchText, args: GetEuUnemploymentArgs = {}) {
  const geo = validateGeo(args.geo, 'EU27_2020');
  const sex = args.sex ?? 'T';
  const age = args.age ?? 'TOTAL';
  const lastTimePeriod = clampPeriods(args.last_time_periods, 12, 60);

  const ds = await fetchEurostat(fetchText, 'une_rt_m', {
    geo,
    sex,
    age,
    unit: 'PC_ACT',
    s_adj: 'SA',
    lastTimePeriod,
  });
  const observations = decodeJsonStat(ds).map((o) => ({ time: o.time, geo: o.geo, geo_label: o.geo_label, unemployment_rate_pct: o.value, status: o.status }));
  const latest = observations[0];
  const summary =
    observations.length === 0
      ? `No Eurostat monthly unemployment data found for geo=${geo} (try EU27_2020, DE, FR, ES, IT, NL, PL).`
      : `Eurostat seasonally adjusted unemployment for ${latest.geo_label ?? geo} (${age}, sex=${sex}): ${latest.unemployment_rate_pct}% in ${latest.time} (${observations.length} monthly observations).`;

  return {
    summary,
    source: 'Eurostat Statistics API (une_rt_m)',
    dataset_label: ds.label ?? null,
    updated: ds.updated ?? null,
    geo,
    sex,
    age,
    count: observations.length,
    observations,
  };
}

export interface GetEuGovernmentDebtArgs {
  geo?: string;
  last_time_periods?: number;
}

export async function getEuGovernmentDebt(fetchText: FetchText, args: GetEuGovernmentDebtArgs = {}) {
  const geo = validateGeo(args.geo, 'EA20');
  const lastTimePeriod = clampPeriods(args.last_time_periods, 10, 30);

  const ds = await fetchEurostat(fetchText, 'gov_10dd_edpt1', {
    geo,
    unit: 'PC_GDP',
    sector: 'S13',
    na_item: 'GD',
    lastTimePeriod,
  });
  const observations = decodeJsonStat(ds).map((o) => ({ time: o.time, geo: o.geo, geo_label: o.geo_label, debt_pct_gdp: o.value, status: o.status }));
  const latest = observations[0];
  const summary =
    observations.length === 0
      ? `No Eurostat general government debt data found for geo=${geo}.`
      : `Eurostat general government gross debt for ${latest.geo_label ?? geo}: ${latest.debt_pct_gdp}% of GDP in ${latest.time} (${observations.length} annual observations).`;

  return {
    summary,
    source: 'Eurostat Statistics API (gov_10dd_edpt1)',
    dataset_label: ds.label ?? null,
    updated: ds.updated ?? null,
    geo,
    count: observations.length,
    observations,
  };
}

export interface QueryEurostatDatasetArgs {
  dataset: string;
  filters?: Record<string, string>;
  last_time_periods?: number;
  limit?: number;
}

export async function queryEurostatDataset(fetchText: FetchText, args: QueryEurostatDatasetArgs) {
  const dataset = validateDatasetCode(args.dataset);
  const lastTimePeriod = clampPeriods(args.last_time_periods, 6, 40);
  const limit = args.limit ?? 50;
  if (!Number.isInteger(limit) || limit < 1 || limit > 200) {
    throw new InputError('limit must be an integer between 1 and 200.');
  }

  const params: Record<string, string | number | undefined> = { lastTimePeriod };
  if (args.filters) {
    for (const [k, v] of Object.entries(args.filters)) {
      if (!/^[a-zA-Z0-9_]{1,24}$/.test(k)) throw new InputError(`Invalid filter key "${k}".`);
      params[k] = String(v).trim();
    }
  }

  const ds = await fetchEurostat(fetchText, dataset, params);
  const all = decodeJsonStat(ds);
  const observations = all.slice(0, limit);
  const summary =
    observations.length === 0
      ? `Eurostat dataset "${dataset}" returned 0 observations for the given filters.`
      : `Eurostat "${dataset}" (${ds.label ?? 'dataset'}): ${all.length} observations decoded (showing ${observations.length}). Latest: ${observations[0].value} (${observations[0].time}, ${observations[0].geo ?? 'n/a'}).`;

  return {
    summary,
    source: `Eurostat Statistics API (${dataset})`,
    dataset,
    dataset_label: ds.label ?? null,
    updated: ds.updated ?? null,
    total_decoded: all.length,
    returned: observations.length,
    observations,
  };
}
