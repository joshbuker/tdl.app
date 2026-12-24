import { describe, expect, test } from 'vitest';
import { MemoryKeyValue } from '../src/platform.ts';
import { DISMISSED_ZONES_KEY, TimeZoneOffer } from '../src/time-zone-offer.ts';

async function loaded(keyValue = new MemoryKeyValue()): Promise<{ offer: TimeZoneOffer; keyValue: MemoryKeyValue }> {
  const offer = new TimeZoneOffer();
  await offer.load(keyValue);
  return { offer, keyValue };
}

describe('TimeZoneOffer', () => {
  test("offers the device's zone when it differs from the account's", async () => {
    const { offer } = await loaded();
    expect(offer.offer('Asia/Tokyo', 'Europe/Paris')).toBe('Europe/Paris');
  });

  test('offers nothing when the zones are the same', async () => {
    const { offer } = await loaded();
    expect(offer.offer('Europe/Paris', 'Europe/Paris')).toBeNull();
  });

  test('offers nothing for a dismissed zone, and the dismissal is stored before the offer changes', async () => {
    const { offer, keyValue } = await loaded();
    const dismissing = offer.dismiss('Europe/Paris');
    // Not yet stored: still offered.
    expect(offer.offer('Asia/Tokyo', 'Europe/Paris')).toBe('Europe/Paris');
    await dismissing;
    expect(await keyValue.get(DISMISSED_ZONES_KEY)).toEqual(['Europe/Paris']);
    expect(offer.offer('Asia/Tokyo', 'Europe/Paris')).toBeNull();
    expect(offer.offer('Asia/Tokyo', 'America/New_York')).toBe('America/New_York');
  });

  test('a dismissal survives a reload', async () => {
    const { offer, keyValue } = await loaded();
    await offer.dismiss('Europe/Paris');
    const { offer: again } = await loaded(keyValue);
    expect(again.offer('Asia/Tokyo', 'Europe/Paris')).toBeNull();
  });

  test('reset forgets what is in memory, and later dismissals are not stored', async () => {
    const { offer, keyValue } = await loaded();
    await offer.dismiss('Europe/Paris');
    offer.reset();
    expect(offer.offer('Asia/Tokyo', 'Europe/Paris')).toBe('Europe/Paris');
    await offer.dismiss('Europe/Paris');
    expect(await keyValue.get(DISMISSED_ZONES_KEY)).toEqual(['Europe/Paris']);
  });

  test('ignores a stored value of the wrong shape', async () => {
    const keyValue = new MemoryKeyValue();
    await keyValue.set(DISMISSED_ZONES_KEY, { not: 'a list' });
    const { offer } = await loaded(keyValue);
    expect(offer.offer('Asia/Tokyo', 'Europe/Paris')).toBe('Europe/Paris');
  });
});
