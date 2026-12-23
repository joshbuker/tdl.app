import { describe, expect, test } from 'vitest';
import { fullName, personLabel, type Person } from '../src/people.ts';

const alice: Person = { id: 'u1', username: 'alice', givenName: 'Alice', familyName: 'Smith' };

describe('people', () => {
  test('fullName joins the given and family names', () => {
    expect(fullName(alice)).toBe('Alice Smith');
  });

  test('personLabel adds the username when there is room', () => {
    expect(personLabel(alice, 'full')).toBe('Alice Smith (@alice)');
  });

  test('personLabel gives just the name when short on room', () => {
    expect(personLabel(alice, 'short')).toBe('Alice Smith');
  });
});
