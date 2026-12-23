import { expect, test } from 'vitest';
import { isId, newId } from '../src/ids.ts';

test('newId returns a UUIDv7', () => {
  expect(newId()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});

test('IDs made one after another sort in creation order', () => {
  const ids = Array.from({ length: 100 }, () => newId());
  expect([...ids].sort()).toEqual(ids);
});

test('isId accepts the IDs newId makes, and nothing else', () => {
  expect(isId(newId())).toBe(true);
  expect(isId('0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a2b')).toBe(true);
  expect(isId('0190A1B2-C3D4-7E5F-8A6B-7C8D9E0F1A2B')).toBe(false);
  expect(isId('foo')).toBe(false);
  expect(isId('')).toBe(false);
  expect(isId(null)).toBe(false);
});
