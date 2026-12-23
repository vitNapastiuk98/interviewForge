import type { JobWorkFrom, JobWorkMode } from '../shared/contracts.js';

export interface RemoteClassification {
  workMode: JobWorkMode;
  regions: string[];
  evidence: string;
}

const REMOTE_FEEDS = new Set(['remotive', 'jobicy', 'remoteok', 'workingnomads']);
const GENERIC_WORLDWIDE = /^(worldwide|world wide|global|globally|anywhere|anywhere in the world|work from anywhere|remote anywhere|remote worldwide|all countries|international|everywhere)( only| remote)?$/;

function normalize(value: string): string {
  return value.toLowerCase().replace(/[\u2010-\u2015]/g, '-').replace(/\s+/g, ' ').trim();
}

function has(text: string, pattern: RegExp): boolean {
  return pattern.test(text);
}

export function parseRemoteRegions(locationRaw: string): string[] {
  const text = normalize(locationRaw)
    .replace(/[()]/g, ' ')
    .replace(/\s*,\s*/g, ', ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return [];
  const regions: string[] = [];
  const add = (token: string) => { if (!regions.includes(token)) regions.push(token); };

  if (GENERIC_WORLDWIDE.test(text)) add('worldwide');
  if (has(text, /\b(emea)\b/)) add('emea');
  if (has(text, /\b(european union|eu|eea|european economic area)\b/)) add('eu');
  if (has(text, /\b(europe|european|european timezones?|europe timezones?|cet|cest)\b/)) add('europe');
  if (has(text, /\b(italy|italian|italia|italy timezones?)\b/)) add('italy');
  if (has(text, /\b(latam|latin america|south america)\b/)) add('latam');
  if (has(text, /\b(apac|asia[ -]pacific|asia pacific)\b/)) add('apac');
  if (has(text, /\b(north america|americas)\b/)) add('americas');
  if (has(text, /\b(united states(?: of america)?|usa|u\.s\.?|us)\b/)) add('us');
  if (has(text, /\b(canada)\b/)) add('canada');
  if (has(text, /\b(mexico)\b/)) add('mexico');
  if (has(text, /\b(brazil|brasil)\b/)) add('brazil');
  if (has(text, /\b(united kingdom|uk|u\.k\.|great britain|england)\b/)) add('uk');
  if (has(text, /\b(spain|españa)\b/)) add('spain');
  if (has(text, /\b(ireland)\b/)) add('ireland');
  if (has(text, /\b(germany|deutschland)\b/)) add('germany');
  if (has(text, /\b(france)\b/)) add('france');
  if (has(text, /\b(portugal)\b/)) add('portugal');
  if (has(text, /\b(netherlands)\b/)) add('netherlands');
  if (has(text, /\b(poland)\b/)) add('poland');
  if (has(text, /\b(switzerland)\b/)) add('switzerland');
  if (has(text, /\b(norway)\b/)) add('norway');
  if (has(text, /\b(sweden)\b/)) add('sweden');
  if (has(text, /\b(denmark)\b/)) add('denmark');
  if (has(text, /\b(finland)\b/)) add('finland');
  if (has(text, /\b(austria)\b/)) add('austria');
  if (has(text, /\b(belgium)\b/)) add('belgium');
  if (has(text, /\b(czech republic|czechia)\b/)) add('czechia');
  if (has(text, /\b(romania)\b/)) add('romania');
  if (has(text, /\b(ukraine)\b/)) add('ukraine');
  if (has(text, /\b(india)\b/)) add('india');
  if (has(text, /\b(singapore)\b/)) add('singapore');
  if (has(text, /\b(australia)\b/)) add('australia');
  if (has(text, /\b(japan)\b/)) add('japan');
  if (has(text, /\b(philippines)\b/)) add('philippines');
  if (has(text, /\b(south africa)\b/)) add('south-africa');
  if (has(text, /\b(dominican republic)\b/)) add('dominican-republic');
  if (has(text, /\b(costa rica)\b/)) add('costa-rica');
  if (has(text, /\b(morocco)\b/)) add('morocco');
  if (has(text, /\b(kenya|nigeria)\b/)) add('africa');
  if (has(text, /\b(middle east)\b/)) add('middle-east');

  if (regions.length === 0 && has(text, /\b(anywhere|worldwide|global|globally)\b/) && !has(text, /\b(united states|usa|u\.s\.|canada|mexico|europe|eu|italy|uk|united kingdom|latam|apac|asia)\b/)) {
    add('worldwide');
  }
  return regions;
}

export function isRegionCompatible(regions: string[], workFrom: JobWorkFrom): boolean {
  if (workFrom === 'any') return true;
  if (regions.length === 0) return false;
  if (workFrom === 'worldwide') return regions.includes('worldwide');
  if (regions.includes('worldwide')) return true;
  const broad = ['europe', 'eu', 'eea', 'emea', 'italy'];
  if (workFrom === 'italy' || workFrom === 'eu' || workFrom === 'europe') {
    return broad.some((token) => regions.includes(token));
  }
  return false;
}

export function classifyRemoteListing(input: {
  title: string;
  locationRaw: string;
  description?: string;
  source: string;
}): RemoteClassification {
  const location = input.locationRaw.trim();
  const modeText = normalize(`${input.title} ${location}`);
  let workMode: JobWorkMode;
  if (/\bhybrid\b/.test(modeText)) workMode = 'hybrid';
  else if (/\bon[- ]site\b/.test(modeText)) workMode = 'onsite';
  else if (REMOTE_FEEDS.has(input.source) || /\bremote\b/.test(modeText) || /\b(fully remote|remote[- ]first|100% remote|remote position|remote role|remote job|remote work|remote friendly|work from home|work remotely)\b/.test(normalize((input.description ?? '').slice(0, 600)))) workMode = 'remote';
  else workMode = 'unknown';
  const regions = parseRemoteRegions(location);
  const evidence = location || (workMode === 'remote' ? `${input.source} remote listing` : '');
  return { workMode, regions, evidence };
}

export function normalizeQueryTokens(query: string): string[] {
  return normalize(query).split(/[\s,]+/).map((token) => token.replace(/^["']|["']$/g, '')).filter(Boolean);
}

export function matchesSearchText(text: string, query: string): boolean {
  const tokens = normalizeQueryTokens(query);
  if (tokens.length === 0) return true;
  const haystack = normalize(text);
  return tokens.every((token) => haystack.includes(token));
}

export function matchesWorkFrom(regions: string[], workFrom: JobWorkFrom): boolean {
  return isRegionCompatible(regions, workFrom);
}

export function workFromSql(workFrom: JobWorkFrom): { clause: string; params: string[] } {
  if (workFrom === 'any') return { clause: '', params: [] };
  const tokens = workFrom === 'worldwide' ? ['worldwide'] : ['worldwide', 'europe', 'eu', 'eea', 'emea', 'italy'];
  return {
    clause: `(${tokens.map(() => 'remote_regions_json LIKE ?').join(' OR ')})`,
    params: tokens.map((token) => `%"${token}"%`),
  };
}

export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (character) => `\\${character}`);
}
