import type { Id } from './model.ts';

export interface Person {
  id: Id;
  username: string;
  givenName: string;
  familyName: string;
}

/** "Alice Smith". */
export function fullName(p: Person): string {
  return `${p.givenName} ${p.familyName}`;
}

/** The label for a person: with room, "Alice Smith (@alice)"; short on room, "Alice Smith". */
export function personLabel(p: Person, room: 'full' | 'short'): string {
  return room === 'full' ? `${fullName(p)} (@${p.username})` : fullName(p);
}
