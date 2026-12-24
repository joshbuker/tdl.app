import { describe, expect, test } from 'vitest';
import { filterZones, shortLabel, withZone, zoneOptions } from './time-zones.ts';

const winter = Temporal.Instant.from('2026-12-15T12:00:00Z');
const summer = Temporal.Instant.from('2026-07-15T12:00:00Z');

describe('zoneOptions', () => {
  const options = zoneOptions('en-US', winter);
  const find = (id: string) => options.find((o) => o.id === id);

  test('offers the zones this device knows, and UTC', () => {
    expect(find('Europe/Paris')).toEqual({
      id: 'Europe/Paris',
      label: 'Paris (Europe/Paris)',
      offset: '+01:00',
    });
    expect(find('UTC')).toEqual({ id: 'UTC', label: 'UTC', offset: '+00:00' });
    expect(find('America/Sao_Paulo')?.label).toBe('Sao Paulo (America/Sao_Paulo)');
    expect(new Set(options.map((o) => o.id)).size).toBe(options.length);
  });

  test('offsets are those in force at the time given', () => {
    expect(zoneOptions('en-US', summer).find((o) => o.id === 'Europe/Paris')?.offset).toBe(
      '+02:00',
    );
  });

  test('sorted by offset, then label', () => {
    const offsets = options.map((o) => o.offset);
    expect(offsets.indexOf('-05:00')).toBeLessThan(offsets.indexOf('+00:00'));
    const sameOffset = options.filter((o) => o.offset === '+01:00').map((o) => o.label);
    expect(sameOffset).toEqual([...sameOffset].sort((a, b) => a.localeCompare(b, 'en-US')));
  });
});

describe('filterZones', () => {
  const options = zoneOptions('en-US', winter);
  const ids = (query: string): string[] => filterZones(options, query).map((o) => o.id);

  test('finds a city whatever the case', () => {
    expect(ids('paris')).toContain('Europe/Paris');
    expect(ids('PARIS')).toContain('Europe/Paris');
  });

  test('finds by region and ID', () => {
    expect(ids('europe/par')).toEqual(['Europe/Paris']);
    expect(ids('europe')).toContain('Europe/Paris');
  });

  test('ignores accents on either side', () => {
    expect(ids('sao')).toContain('America/Sao_Paulo');
    expect(ids('são')).toContain('America/Sao_Paulo');
  });

  test('an empty query keeps everything; a blank one too', () => {
    expect(filterZones(options, '')).toEqual(options);
    expect(filterZones(options, '  ')).toEqual(options);
  });

  test('no match is an empty list', () => {
    expect(ids('mars')).toEqual([]);
  });
});

describe('withZone', () => {
  const options = zoneOptions('en-US', winter);

  test('leaves the options as they are when the zone is among them', () => {
    expect(withZone(options, 'Europe/Paris', 'en-US', winter)).toBe(options);
  });

  test('adds a zone this list lacks, in its place', () => {
    const lacking = options.filter((o) => o.id !== 'Europe/Paris');
    const result = withZone(lacking, 'Europe/Paris', 'en-US', winter);
    expect(result.map((o) => o.id).sort()).toEqual(options.map((o) => o.id).sort());
  });
});

describe('shortLabel', () => {
  const options = zoneOptions('en-US', winter);
  const short = (id: string): string => shortLabel(options.find((o) => o.id === id)!);

  test('the city and the offset, without the region path', () => {
    expect(short('Europe/Paris')).toBe('Paris (UTC+01:00)');
    expect(short('America/Argentina/Rio_Gallegos')).toBe('Rio Gallegos (UTC-03:00)');
    expect(short('America/North_Dakota/New_Salem')).toBe('New Salem (UTC-06:00)');
  });

  test('the offset is the one in force at the time given (summer)', () => {
    const july = zoneOptions('en-US', summer).find((o) => o.id === 'Europe/Paris')!;
    expect(shortLabel(july)).toBe('Paris (UTC+02:00)');
  });

  test('UTC is just UTC', () => {
    expect(short('UTC')).toBe('UTC');
  });
});
