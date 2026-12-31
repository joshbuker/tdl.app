import { describe, expect, test } from 'vitest';
import {
  enterAction,
  initialRow,
  menuOpen,
  moveRow,
  nameRows,
  type NameOption,
} from './name-menu.ts';

const option = (title: string, owner: string | null = null): NameOption => ({
  id: owner === null ? title : `${owner}: ${title}`,
  title,
  icon: 'icon',
  color: '#123456',
  owner,
});

const HOME = option('Home');
const HOME_GARAGE = option('Home Garage');
const BOBS_HOME = option('Home', 'Bob');
const LISTS = [option('Work'), HOME_GARAGE, HOME, option('My home')];

/** The rows as text, the offer to create one with a "+". */
const shown = (options: readonly NameOption[], query: string): string[] =>
  nameRows(options, query).map((row) =>
    row.kind === 'create' ? `+${row.title}` : row.owner === null ? row.title : row.id,
  );

/** What the menu does for a name as typed: its rows, the one chosen, and Enter; null while closed. */
const menu = (options: readonly NameOption[], query: string) => {
  const rows = nameRows(options, query);
  if (!menuOpen(rows, query)) return null;
  const row = initialRow(rows, query);
  const title = row === null ? null : rows[row]?.title;
  return { title, enter: enterAction(rows, query, row) };
};

describe('the rows', () => {
  test('no offer to create one where a new one can’t be made', () => {
    expect(shown(LISTS, 'Attic')).toEqual(['+Attic']);
    expect(nameRows(LISTS, 'Attic', false)).toEqual([]);
    expect(nameRows(LISTS, 'Work', false)).toHaveLength(1);
  });

  test('nothing typed yet lists all, in the user’s order', () => {
    const options = [option('Shared', 'Bob'), ...LISTS];
    expect(shown(options, '')).toEqual(['Bob: Shared', 'Work', 'Home Garage', 'Home', 'My home']);
  });

  test('a row has all its option has', () => {
    expect(nameRows([BOBS_HOME], 'ho')[0]).toEqual({ kind: 'existing', ...BOBS_HOME });
  });

  test('own names first, and of those, the ones that start with what was typed', () => {
    const options = [
      option('Home', 'Bob'),
      option('My home'),
      HOME_GARAGE,
      option('At home', 'Al'),
    ];
    expect(shown(options, 'HOM')).toEqual([
      'Home Garage',
      'My home',
      'Bob: Home',
      'Al: At home',
      '+HOM',
    ]);
  });

  test('creating it comes last, unless a name has that title', () => {
    expect(shown(LISTS, 'Ho')).toEqual(['Home Garage', 'Home', 'My home', '+Ho']);
    expect(shown(LISTS, 'home')).toEqual(['Home Garage', 'Home', 'My home']);
    expect(shown([BOBS_HOME], 'home')).toEqual(['Bob: Home']);
    expect(shown(LISTS, 'Attic')).toEqual(['+Attic']);
  });

  test('a title no list can have is not offered', () => {
    expect(shown(LISTS, 'x'.repeat(501))).toEqual([]);
  });

  test('a new name with a space in it is made only from the pickers', () => {
    expect(shown(LISTS, 'Attic ')).toEqual([]);
    expect(shown(LISTS, 'Attic room')).toEqual([]);
    expect(shown(LISTS, 'Home Ga')).toEqual(['Home Garage']);
  });

  test('after a full name, only that one and longer ones', () => {
    const options = [...LISTS, option('My Home Garage')];
    expect(shown(options, 'Home ')).toEqual(['Home Garage', 'Home']);
    expect(shown(options, 'Home ga')).toEqual(['Home Garage']);
    expect(shown(options, 'My home ga')).toEqual(['My Home Garage']);
    expect(shown([option('My Home Garage')], 'home ga')).toEqual(['My Home Garage']);
  });
});

describe('open or closed', () => {
  test('open while a name is typed, even when it can only be created', () => {
    for (const query of ['', 'H', 'Home', 'Attic']) expect(menu(LISTS, query)).not.toBeNull();
  });

  test('closed with nothing to show', () => {
    expect(menu([], '')).toBeNull();
  });

  test('"Fix #Home sink tomorrow" closes it after "#Home "', () => {
    for (const query of [
      'Home ',
      'Home s',
      'Home sink ',
      'Home sink tomorrow',
      'Home,',
      'Home, ',
    ]) {
      expect(menu([HOME, option('My home')], query)).toBeNull();
    }
  });

  test('unless a longer name matches', () => {
    expect(menu(LISTS, 'Home ')).not.toBeNull();
    expect(menu(LISTS, 'Home Ga')).toEqual({ title: 'Home Garage', enter: 'pick' });
    expect(menu(LISTS, 'Home Garage')).not.toBeNull();
    expect(menu(LISTS, 'Home Garage ')).toBeNull();
    expect(menu(LISTS, 'Home Gas')).toBeNull();
  });

  test('a space after what is no name closes it', () => {
    expect(menu(LISTS, 'Attic ')).toBeNull();
    expect(menu(LISTS, 'Attic room')).toBeNull();
  });
});

describe('what Enter does', () => {
  test('picks the first name while part of it is typed', () => {
    expect(menu(LISTS, 'Ho')).toEqual({ title: 'Home Garage', enter: 'pick' });
  });

  test('adds the task once the full name of one is typed, a space after it or not', () => {
    for (const query of ['Home', 'home', 'Home ']) {
      expect(menu(LISTS, query)).toEqual({ title: null, enter: 'submit' });
    }
  });

  test('adds the task when only creating is offered, unless the user moved there', () => {
    expect(menu(LISTS, 'Attic')).toEqual({ title: null, enter: 'submit' });
    expect(enterAction(nameRows(LISTS, 'Attic'), 'Attic', 0)).toBe('pick');
  });

  test('waits while several have the name typed, until the user moves to one', () => {
    const options = [HOME, HOME_GARAGE, BOBS_HOME];
    for (const query of ['Home', 'Home ']) {
      expect(menu(options, query)).toEqual({ title: null, enter: 'wait' });
    }
    expect(enterAction(nameRows(options, 'Home'), 'Home', 1)).toBe('pick');
  });
});

describe('two with the name of the first row', () => {
  const twoHomes = [HOME, option('Homework'), BOBS_HOME];

  const typed = ['Hom', 'H', '', 'Home', 'Home '];
  const rowsFor = (query: string) => nameRows([...twoHomes, HOME_GARAGE], query);

  test.each(typed)('“%s” chooses none', (query) => {
    expect(initialRow(rowsFor(query), query)).toBeNull();
  });

  test.each(typed)('Enter after “%s” waits, until the user moves to one', (query) => {
    expect(enterAction(rowsFor(query), query, null)).toBe('wait');
    expect(enterAction(rowsFor(query), query, 0)).toBe('pick');
  });

  test('however the names are written', () => {
    const rows = nameRows([option('CAFÉ'), option('cafe\u0301')], 'ca');
    expect(initialRow(rows, 'ca')).toBeNull();
    expect(enterAction(rows, 'ca', null)).toBe('wait');
  });

  test('two that share a name further down leave the first row chosen', () => {
    const options = [HOME_GARAGE, HOME, BOBS_HOME];
    for (const query of ['Ho', '']) {
      expect(menu(options, query)).toEqual({ title: 'Home Garage', enter: 'pick' });
    }
  });

  test('the full name of only one still adds the task', () => {
    const options = [HOME_GARAGE, option('Home Garage', 'Bob'), HOME];
    expect(menu(options, 'Home')).toEqual({ title: null, enter: 'submit' });
  });
});

describe('moving through the rows', () => {
  const rows = nameRows(LISTS, 'Ho');

  test('from none, to the first or the last', () => {
    expect(moveRow(rows, null, 1)).toBe(0);
    expect(moveRow(rows, null, -1)).toBe(3);
  });

  test('one at a time, stopping at both ends', () => {
    expect(moveRow(rows, 0, 1)).toBe(1);
    expect(moveRow(rows, 2, -1)).toBe(1);
    expect(moveRow(rows, 0, -1)).toBe(0);
    expect(moveRow(rows, 3, 1)).toBe(3);
  });
});
