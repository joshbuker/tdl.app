import { describe, expect, test } from 'vitest';
import { timeZoneBarText, timeZoneOutOfDateText } from './time-zone-bar.ts';

describe('timeZoneBarText', () => {
  test('names the device and account zones by city', () => {
    expect(timeZoneBarText('Asia/Tokyo', 'Europe/Paris')).toEqual({
      key: 'timeZone.offer',
      params: { device: 'Paris', account: 'Tokyo' },
    });
  });

  test('a city with underscores reads as words; UTC stays UTC', () => {
    expect(timeZoneBarText('UTC', 'America/Sao_Paulo').params).toEqual({
      device: 'Sao Paulo',
      account: 'UTC',
    });
    expect(timeZoneBarText('America/Argentina/Rio_Gallegos', 'UTC').params).toEqual({
      device: 'UTC',
      account: 'Rio Gallegos',
    });
  });
});

describe('timeZoneOutOfDateText', () => {
  test("names the device's zone by city", () => {
    expect(timeZoneOutOfDateText('Europe/Paris')).toEqual({
      key: 'timeZone.outOfDate',
      params: { zone: 'Paris' },
    });
  });
});
