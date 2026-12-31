import { beforeEach, describe, expect, test } from 'vitest';
import { shallowRef } from 'vue';
import type { NameOption } from '../forms/name-menu.ts';
import { TitleDraft } from '../forms/title-draft.ts';
import { titleDetails, type TitleDetails } from './useTitleDetails.ts';

const option = (id: string, title: string, owner: string | null = null): NameOption => ({
  id,
  title,
  icon: 'list',
  color: undefined,
  owner,
});
const HOME = option('home', 'Home');
const HOUSE = option('house', 'House');
const BOBS_HOME = option('bobs-home', 'Home', 'Bob');

const lists = shallowRef<NameOption[]>([]);
const recognizes = shallowRef(true);
const createsLists = shallowRef(true);
const schedule = shallowRef<string | null>(null);
let details: TitleDetails;

beforeEach(() => {
  lists.value = [HOME, HOUSE];
  recognizes.value = true;
  createsLists.value = true;
  schedule.value = null;
  details = titleDetails({
    draft: new TitleDraft(),
    lists: () => lists.value,
    tags: () => [option('phone', 'phone')],
    createsLists: () => createsLists.value,
    recognizes: () => recognizes.value,
    repeats: () => true,
    dates: () => ({
      // A Thursday.
      now: Temporal.Instant.from('2026-12-24T12:00:00Z'),
      timeZone: 'Europe/London',
      weekStart: 1,
      schedule: schedule.value,
    }),
  });
});

/** Types a whole text, with the caret after it. */
function type(text: string): void {
  details.type(text, text.length, 'other');
  details.moveCaret(text.length);
}

const counted = (): string[] =>
  details.reading.value.parts.map(({ start, end }) => details.text.value.slice(start, end));
const rows = (): string[] => details.menu.value?.rows.map((row) => row.title) ?? [];

describe('what the title says', () => {
  test('follows the typing, and what is around it', () => {
    expect(details.text.value).toBe('');
    type('Call plumber tomorrow #Garage');
    expect(details.text.value).toBe('Call plumber tomorrow #Garage');
    expect(counted()).toEqual(['tomorrow']);
    // A list that arrives from another device.
    lists.value = [...lists.value, option('garage', 'Garage')];
    expect(counted()).toEqual(['tomorrow', '#Garage']);
    expect(details.reading.value.title).toBe('Call plumber');
  });

  test('"every week" follows the date picked meanwhile', () => {
    type('Mow every week');
    schedule.value = '2026-12-26';
    expect(details.reading.value.parts[0]).toMatchObject({ date: { schedule: '2026-12-26' } });
  });

  test('with the setting off it is all title, without a menu', () => {
    recognizes.value = false;
    type('Call plumber tomorrow #Ho');
    expect(details.reading.value).toEqual({
      parts: [],
      ambiguous: [],
      title: 'Call plumber tomorrow #Ho',
    });
    expect(details.menu.value).toBeNull();
  });

  test('a change says where the caret goes when the app made it, not when it was typed', () => {
    type('Call tomorrow');
    expect(details.change.value).toEqual({ byApp: false, caret: null });
    const [tomorrow] = details.reading.value.parts;
    if (tomorrow === undefined) expect.fail('nothing recognized');
    details.moveCaret(7);
    details.dismiss(tomorrow);
    expect(counted()).toEqual([]);
    expect(details.change.value).toEqual({ byApp: true, caret: 7 });
    details.undo();
    expect(counted()).toEqual(['tomorrow']);
    expect(details.change.value.byApp).toBe(true);
    // A chip picked changes what counts, but moves no caret.
    details.overrule('schedule');
    expect(counted()).toEqual([]);
    expect(details.change.value).toEqual({ byApp: true, caret: null });
  });

  test('undo and redo with nothing to go to change nothing', () => {
    type('Call');
    const { value } = details.change;
    details.redo();
    expect(details.change.value).toBe(value);
  });
});

describe('the menu', () => {
  test('opens while a name is typed, with the first chosen, and closes when the caret leaves', () => {
    type('Sweep #Ho');
    expect(rows()).toEqual(['Home', 'House', 'Ho']);
    expect(details.menu.value).toMatchObject({ kind: 'list', row: 0 });
    details.moveCaret(3);
    expect(details.menu.value).toBeNull();
    details.moveCaret(null);
    expect(details.menu.value).toBeNull();
  });

  test('the row moved to stays chosen when another appears above it, until more is typed', () => {
    type('Sweep #Ho');
    details.move(1);
    expect(details.menu.value?.row).toBe(1);
    lists.value = [HOME, option('hotel', 'Hotel'), HOUSE];
    expect(rows()).toEqual(['Home', 'Hotel', 'House', 'Ho']);
    expect(details.menu.value?.row).toBe(2);
    type('Sweep #Hou');
    expect(details.menu.value?.row).toBe(0);
  });

  test('a row that has gone is no longer chosen', () => {
    type('Sweep #Ho');
    details.move(1);
    lists.value = [HOME];
    expect(details.menu.value?.row).toBe(0);
  });

  test('picking puts the name in the text, with the caret after its space', () => {
    type('Sweep #Hou');
    details.pick(0);
    expect(details.text.value).toBe('Sweep #House ');
    expect(details.change.value).toEqual({ byApp: true, caret: 13 });
    expect(details.reading.value.parts).toMatchObject([{ kind: 'list', name: { id: 'house' } }]);
  });

  test('creating one is a row like the others', () => {
    type('Sweep #Garage');
    expect(details.menu.value).toMatchObject({ rows: [{ kind: 'create' }], row: null });
    expect(counted()).toEqual([]);
    details.move(1);
    details.pick(0);
    expect(details.reading.value.parts).toMatchObject([{ name: { create: 'Garage' } }]);
  });

  test('where no list can be made only a tag is offered to create', () => {
    createsLists.value = false;
    type('Sweep #Attic');
    expect(details.menu.value).toBeNull();
    type('Sweep #Ho');
    expect(rows()).toEqual(['Home', 'House']);
    type('Sweep @Attic');
    expect(rows()).toEqual(['Attic']);
  });

  test('leaving it closes only the menu, and the name still counts', () => {
    type('Sweep #Home');
    details.leaveMenu();
    expect(details.menu.value).toBeNull();
    expect(counted()).toEqual(['#Home']);
  });

  test('leaving it on a name that several have keeps the name as text', () => {
    lists.value = [HOME, BOBS_HOME];
    type('Sweep #Home');
    expect(details.menu.value?.row).toBeNull();
    expect(details.reading.value.ambiguous).toHaveLength(1);
    details.leaveMenu();
    expect(details.menu.value).toBeNull();
    expect(details.reading.value).toMatchObject({ parts: [], ambiguous: [], title: 'Sweep #Home' });
  });

  test('asking which of several is meant opens the menu at that name, though it was closed', () => {
    type('Sweep #Home');
    details.leaveMenu();
    type('Sweep #Home please');
    lists.value = [HOME, BOBS_HOME];
    expect(details.askWhich()).toBe(true);
    expect(details.change.value).toEqual({ byApp: true, caret: 11 });
    details.moveCaret(11);
    expect(rows()).toEqual(['Home', 'Home']);
    details.pick(1);
    expect(details.askWhich()).toBe(false);
    expect(details.reading.value.parts).toMatchObject([{ name: { id: 'bobs-home' } }]);
  });
});
