import { expect, it } from 'vitest';
import { classifyRemoteListing, isRegionCompatible, matchesSearchText, parseRemoteRegions } from '../../backend/src/opportunities/remote-eligibility.js';

it('matches remote eligibility only when the stated scope includes the work-from region', () => {
  const europe = parseRemoteRegions('Europe, EMEA, Germany, European timezones');
  expect(europe).toContain('europe');
  expect(europe).toContain('emea');
  expect(europe).not.toContain('worldwide');
  expect(isRegionCompatible(europe, 'italy')).toBe(true);
  expect(isRegionCompatible(europe, 'europe')).toBe(true);
  expect(isRegionCompatible(europe, 'worldwide')).toBe(false);

  expect(isRegionCompatible(parseRemoteRegions('European Union'), 'italy')).toBe(true);
  expect(isRegionCompatible(parseRemoteRegions('Italy'), 'italy')).toBe(true);
  expect(isRegionCompatible(parseRemoteRegions('Italy'), 'worldwide')).toBe(false);
  expect(isRegionCompatible(parseRemoteRegions('Worldwide'), 'italy')).toBe(true);
  expect(isRegionCompatible(parseRemoteRegions('Worldwide'), 'worldwide')).toBe(true);

  const spain = parseRemoteRegions('Spain');
  expect(spain).toContain('spain');
  expect(isRegionCompatible(spain, 'italy')).toBe(false);
  expect(isRegionCompatible(spain, 'europe')).toBe(false);
  expect(isRegionCompatible(spain, 'any')).toBe(true);

  const us = parseRemoteRegions('Anywhere in PT, MT, CT, ET in the United States');
  expect(us).toContain('us');
  expect(us).not.toContain('worldwide');
  expect(isRegionCompatible(us, 'italy')).toBe(false);
  expect(isRegionCompatible(parseRemoteRegions(''), 'italy')).toBe(false);
  expect(isRegionCompatible([], 'any')).toBe(true);
});

it('classifies work mode and matches query terms case-insensitively', () => {
  expect(classifyRemoteListing({ title: 'Hybrid Angular Developer', locationRaw: 'Italy', source: 'jobicy' }).workMode).toBe('hybrid');
  expect(classifyRemoteListing({ title: 'Angular Developer', locationRaw: 'Europe', source: 'jobicy' }).workMode).toBe('remote');
  expect(classifyRemoteListing({ title: 'Developer', locationRaw: '', source: 'manual', description: 'No remote option' }).workMode).toBe('unknown');
  expect(classifyRemoteListing({ title: 'Developer', locationRaw: '', source: 'manual', description: 'Remote role in Europe' }).workMode).toBe('remote');
  expect(matchesSearchText('Senior Angular Developer at EU Tech', 'angular')).toBe(true);
  expect(matchesSearchText('Senior Angular Developer at EU Tech', 'angular typescript')).toBe(false);
  expect(matchesSearchText('Angular with TypeScript', 'angular typescript')).toBe(true);
});
