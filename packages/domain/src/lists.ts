import type { Id, List } from './model.ts';

/** Twelve mid-tone colours: they tint the dark theme and work as chip backgrounds under `contrastText`. */
export const LIST_PALETTE: readonly string[] = [
  '#ef5350',
  '#ff7043',
  '#ffa726',
  '#ffee58',
  '#9ccc65',
  '#66bb6a',
  '#26a69a',
  '#26c6da',
  '#42a5f5',
  '#5c6bc0',
  '#ab47bc',
  '#ec407a',
];

/** Icon names for lists and tags: each is a Material Design Icons name in kebab case, without the `mdi` prefix. */
export const LIST_ICONS: readonly string[] = [
  'inbox',
  'home',
  'briefcase',
  'cart',
  'basket',
  'airplane',
  'heart-pulse',
  'cash',
  'flower',
  'paw',
  'school',
  'dumbbell',
  'car',
  'music',
  'camera',
  'gift',
  'wrench',
  'account-group',
  'lightbulb-on',
  'target',
  'silverware-fork-knife',
  'cake-variant',
  'baby-face-outline',
  'gamepad-variant',
  'book-open-variant',
  'code-tags',
  'format-list-bulleted',
  'star',
  'bell',
  'calendar-month',
  'laptop',
  'palette',
  'hammer-screwdriver',
  'bike',
  'coffee',
  'beach',
  'tree',
  'pill',
  'bank-outline',
  'map-marker',
  'tag',
];

export const DEFAULT_LIST_ICON = 'format-list-bulleted';

/** FNV-1a: a small stable hash, so a list with no chosen colour always gets the same one. */
function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return h;
}

/** The list's colour, or a palette colour chosen by hashing its ID when none has been chosen. */
export function listColor(list: Pick<List, 'id' | 'color'>): string {
  return list.color !== '' ? list.color : (LIST_PALETTE[hash(list.id) % LIST_PALETTE.length] as string);
}

function channel(value: number): number {
  const c = value / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function luminance(hex: string): number {
  const digits = hex.slice(1);
  const full = digits.length === 3 ? digits.split('').map((d) => d + d).join('') : digits;
  const [r, g, b] = [0, 2, 4].map((i) => channel(parseInt(full.slice(i, i + 2), 16))) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Black or white text, whichever has the higher WCAG contrast on the colour (`#abc` or `#aabbcc`). */
export function contrastText(hex: string): '#000000' | '#ffffff' {
  const l = luminance(hex);
  // Contrast with white is 1.05 / (l + 0.05); with black, (l + 0.05) / 0.05.
  return (l + 0.05) / 0.05 >= 1.05 / (l + 0.05) ? '#000000' : '#ffffff';
}

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** By title ignoring case, then by case, then by ID: the same order on every device and locale. */
function byTitle(a: { id: Id; title: string }, b: { id: Id; title: string }): number {
  return byText(a.title.toLowerCase(), b.title.toLowerCase()) || byText(a.title, b.title) || byText(a.id, b.id);
}

/** Lists in the user's order first; the rest by title. IDs in `order` of lists not passed are ignored. */
export function orderLists<T extends { id: Id; title: string }>(lists: T[], order: readonly Id[]): T[] {
  const position = new Map(order.map((id, i) => [id, i]));
  return [...lists].sort((a, b) => {
    const pa = position.get(a.id);
    const pb = position.get(b.id);
    if (pa !== undefined && pb !== undefined) return pa - pb;
    if (pa !== undefined) return -1;
    if (pb !== undefined) return 1;
    return byTitle(a, b);
  });
}

/**
 * The new saved order after moving `id` to `toIndex` among the lists as `shown` (their order on screen).
 * Lists missing from `order` take the place they are shown in; saved IDs that are not shown stay, after them.
 */
export function moveInOrder(order: readonly Id[], shown: readonly Id[], id: Id, toIndex: number): Id[] {
  if (!shown.includes(id)) return [...order];
  const moved = shown.filter((s) => s !== id);
  moved.splice(Math.max(0, Math.min(toIndex, moved.length)), 0, id);
  const shownSet = new Set(shown);
  return [...moved, ...order.filter((o) => !shownSet.has(o))];
}
