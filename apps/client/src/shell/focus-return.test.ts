import { describe, expect, test } from 'vitest';
import { returnFocus, type Focusable } from './focus-return.ts';

function element(name: string, log: string[], connected = true): Focusable {
  return {
    isConnected: connected,
    focus: () => {
      log.push(name);
    },
  };
}

describe('returnFocus', () => {
  test('back to the opener while it is still on the page', () => {
    const log: string[] = [];
    returnFocus(element('opener', log), () => [element('row', log)]);
    expect(log).toEqual(['opener']);
  });

  test('to the first fallback on the page when the opener has gone (e.g. an empty state)', () => {
    const log: string[] = [];
    returnFocus(element('opener', log, false), () => [
      null,
      element('gone', log, false),
      element('row', log),
      element('main', log),
    ]);
    expect(log).toEqual(['row']);
  });

  test('to the first fallback when there was no opener', () => {
    const log: string[] = [];
    returnFocus(null, () => [element('main', log)]);
    expect(log).toEqual(['main']);
  });
});
