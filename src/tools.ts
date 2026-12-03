// Tool registry shared by the stdio and Cloudflare Worker entries.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  getEuGdpGrowth,
  getEuGovernmentDebt,
  getEuInflationHicp,
  getEuUnemployment,
  InputError,
  queryEurostatDataset,
  REPO,
} from './core.js';
import type { FetchText } from './types.js';

export const VERSION = '1.0.0';

export const META = {
  alias: 'eurostat-eu-macro-statistics',
  metaDescription:
    'Live Eurostat Statistics 1.0 MCP server for European Union HICP inflation, quarterly GDP growth, monthly unemployment, general government debt, and custom dataset queries.',
  intro:
    'Live European Union and Euro Area macroeconomic statistics including HICP inflation, quarterly real GDP growth, monthly unemployment rates, general government gross debt, and custom Eurostat dataset queries read directly from the official Eurostat API.',
};

export const TOOL_INFO = [
  {
    name: 'get_eu_inflation_hicp',
    blurb: 'Fetch monthly Eurostat HICP annual inflation rates (prc_hicp_manr) for Euro Area, EU-27, or any EU member state.',
  },
  {
    name: 'get_eu_gdp_growth',
    blurb: 'Retrieve quarterly seasonally adjusted real GDP growth (namq_10_gdp) quarter-over-quarter or year-over-year.',
  },
  {
    name: 'get_eu_unemployment',
    blurb: 'Query monthly seasonally adjusted unemployment rates (une_rt_m) by geography, sex, and age group.',
  },
  {
    name: 'get_eu_government_debt',
    blurb: 'Retrieve annual general government gross debt as percent of GDP (gov_10dd_edpt1) across EU member states.',
  },
  {
    name: 'query_eurostat_dataset',
    blurb: 'Query any public Eurostat Dissemination Statistics 1.0 dataset code with custom dimension filters and JSON-stat decoding.',
  },
];

const RO = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true } as const;

function ok(data: Record<string, unknown> & { summary: string }) {
  return {
    content: [{ type: 'text' as const, text: `${data.summary}\n\n${JSON.stringify(data, null, 2)}` }],
    structuredContent: data,
  };
}

function fail(e: unknown) {
  const msg = e instanceof Error ? e.message : String(e);
  return {
    isError: true,
    content: [{ type: 'text' as const, text: `${e instanceof InputError ? 'Error' : 'Upstream Eurostat API error'}: ${msg}` }],
  };
}

const wrap = <A>(fn: (a: A) => Promise<Record<string, unknown> & { summary: string }>) => async (a: A) => {
  try {
    return ok(await fn(a));
  } catch (e) {
    return fail(e);
  }
};

export function createServer(fetchText: FetchText): McpServer {
  const server = new McpServer({ name: REPO, version: VERSION });

  server.registerTool(
    'get_eu_inflation_hicp',
    {
      title: 'Get Eurostat HICP inflation rate',
      description:
        'Fetch monthly Harmonised Index of Consumer Prices (HICP) annual rate of change from Eurostat dataset prc_hicp_manr for Euro Area (EA20), EU-27 (EU27_2020), or individual countries (DE, FR, ES, IT, NL, PL).',
      inputSchema: {
        geo: z.string().optional().describe('Eurostat geo code (default "EA20"; examples: "EU27_2020", "DE", "FR", "ES", "IT", "PL").'),
        coicop: z.string().optional().describe('COICOP category code (default "CP00" for all-items; e.g. "FOOD", "NRG", "SERV").'),
        last_time_periods: z.number().int().min(1).max(60).optional().describe('Number of most recent monthly periods (1 to 60). Default 12.'),
      },
      annotations: { title: 'Get Eurostat HICP inflation rate', ...RO },
    },
    wrap((a: any) => getEuInflationHicp(fetchText, a))
  );

  server.registerTool(
    'get_eu_gdp_growth',
    {
      title: 'Get Eurostat quarterly real GDP growth',
      description:
        'Retrieve quarterly seasonally and calendar adjusted real GDP percentage change from Eurostat dataset namq_10_gdp.',
      inputSchema: {
        geo: z.string().optional().describe('Eurostat geo code (default "EA20"; examples: "EU27_2020", "DE", "FR", "ES", "IT", "NL").'),
        unit: z.enum(['CLV_PCH_PRE', 'CLV_PCH_SM']).optional().describe('"CLV_PCH_PRE" (quarter-over-quarter, default) or "CLV_PCH_SM" (same quarter previous year).'),
        last_time_periods: z.number().int().min(1).max(40).optional().describe('Number of most recent quarters (1 to 40). Default 12.'),
      },
      annotations: { title: 'Get Eurostat quarterly real GDP growth', ...RO },
    },
    wrap((a: any) => getEuGdpGrowth(fetchText, a))
  );

  server.registerTool(
    'get_eu_unemployment',
    {
      title: 'Get Eurostat monthly unemployment rate',
      description:
        'Query monthly seasonally adjusted unemployment rate (% of active population) from Eurostat dataset une_rt_m by geography, sex, and age bracket.',
      inputSchema: {
        geo: z.string().optional().describe('Eurostat geo code (default "EU27_2020"; examples: "DE", "FR", "ES", "IT", "NL", "PL").'),
        sex: z.enum(['T', 'M', 'F']).optional().describe('Sex breakdown: "T" (total, default), "M" (males), "F" (females).'),
        age: z.enum(['TOTAL', 'Y_LT25', 'Y25-74']).optional().describe('Age group: "TOTAL" (default), "Y_LT25" (under 25), "Y25-74".'),
        last_time_periods: z.number().int().min(1).max(60).optional().describe('Number of most recent months (1 to 60). Default 12.'),
      },
      annotations: { title: 'Get Eurostat monthly unemployment rate', ...RO },
    },
    wrap((a: any) => getEuUnemployment(fetchText, a))
  );

  server.registerTool(
    'get_eu_government_debt',
    {
      title: 'Get Eurostat general government debt (% GDP)',
      description:
        'Retrieve annual consolidated general government gross debt as a percentage of GDP from Eurostat dataset gov_10dd_edpt1.',
      inputSchema: {
        geo: z.string().optional().describe('Eurostat geo code (default "EA20"; examples: "EU27_2020", "DE", "FR", "IT", "ES", "EL").'),
        last_time_periods: z.number().int().min(1).max(30).optional().describe('Number of most recent years (1 to 30). Default 10.'),
      },
      annotations: { title: 'Get Eurostat general government debt (% GDP)', ...RO },
    },
    wrap((a: any) => getEuGovernmentDebt(fetchText, a))
  );

  server.registerTool(
    'query_eurostat_dataset',
    {
      title: 'Query any Eurostat Statistics 1.0 dataset',
      description:
        'Run a custom read-only query against any public Eurostat Dissemination Statistics 1.0 dataset code with dimension filters, returning decoded JSON-stat 2.0 observations.',
      inputSchema: {
        dataset: z.string().describe('Eurostat dataset code (e.g. "prc_hicp_manr", "namq_10_gdp", "sts_inpr_m", "ert_bil_eur_m").'),
        filters: z.record(z.string()).optional().describe('Optional map of Eurostat dimension filters (e.g. { "geo": "DE", "coicop": "CP00" }).'),
        last_time_periods: z.number().int().min(1).max(40).optional().describe('Number of most recent time periods (1 to 40). Default 6.'),
        limit: z.number().int().min(1).max(200).optional().describe('Maximum decoded observations to return (1 to 200). Default 50.'),
      },
      annotations: { title: 'Query any Eurostat Statistics 1.0 dataset', ...RO },
    },
    wrap((a: any) => queryEurostatDataset(fetchText, a))
  );

  return server;
}
