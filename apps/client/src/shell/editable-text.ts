// Reading and drawing the title's box (TitleBox.vue): an editable element that holds plain text,
// some of it in cells. Places in it are indexes into its text, as a text box's are.

/** A piece of the text, in a cell or not. */
export interface Run {
  text: string;
  cell: boolean;
}

/** From where the selection was started to where it is now; the same twice for a caret. */
export interface Selected {
  anchor: number;
  focus: number;
}

/** The box's text. Emptied, some browsers leave a line break in it, which isn't text. */
export function textOf(box: HTMLElement): string {
  const text = box.textContent;
  return text === '\n' ? '' : text;
}

/** The selection in the box, or null when it's elsewhere. */
export function selectedIn(box: HTMLElement): Selected | null {
  const { anchorNode, anchorOffset, focusNode, focusOffset } = getSelection() ?? {};
  if (!anchorNode || !focusNode || !box.contains(anchorNode) || !box.contains(focusNode)) {
    return null;
  }
  return {
    anchor: indexOf(box, anchorNode, anchorOffset ?? 0),
    focus: indexOf(box, focusNode, focusOffset ?? 0),
  };
}

function indexOf(box: HTMLElement, node: Node, offset: number): number {
  const before = document.createRange();
  before.selectNodeContents(box);
  before.setEnd(node, offset);
  return before.toString().length;
}

/** Selects text in the box. */
export function selectIn(box: HTMLElement, { anchor, focus }: Selected): void {
  getSelection()?.setBaseAndExtent(...placeOf(box, anchor), ...placeOf(box, focus));
}

/** The node and offset at an index. Between two runs, that's the end of the first. */
function placeOf(box: HTMLElement, index: number): [Node, number] {
  const texts = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
  let left = index;
  let last: Node | null = null;
  for (let node = texts.nextNode(); node !== null; node = texts.nextNode()) {
    const { length } = node.textContent ?? '';
    if (left <= length) return [node, left];
    left -= length;
    last = node;
  }
  return last === null ? [box, 0] : [last, last.textContent?.length ?? 0];
}

/**
 * Scrolls the caret's whole line into the box, the cells on it included: browsers scroll only to its
 * letters, and not at all for a caret put there by a script.
 */
export function showCaret(box: HTMLElement): void {
  const selection = getSelection();
  if (selection === null || selection.focusNode === null) return;
  const caret = document.createRange();
  caret.setStart(selection.focusNode, selection.focusOffset);
  const letters = caret.getClientRects()[0];
  if (letters === undefined) return;
  const around = (Number.parseFloat(getComputedStyle(box).lineHeight) - letters.height) / 2;
  const view = box.getBoundingClientRect();
  const above = view.top - (letters.top - around);
  const below = letters.bottom + around - view.bottom;
  if (above > 0) box.scrollTop -= above;
  else if (below > 0) box.scrollTop += below;
}

/**
 * Draws the runs, unless they're what is there already: drawing moves the caret, and ends the
 * word a phone's keyboard is composing. Says whether it drew.
 */
export function drawRuns(box: HTMLElement, runs: readonly Run[]): boolean {
  const nodes = [...box.childNodes];
  const isDrawn =
    nodes.length === runs.length &&
    runs.every(({ text, cell }, i) => {
      const node = nodes[i];
      const isCell = node?.nodeName === 'MARK';
      return node?.textContent === text && (isCell ? cell : !cell && node.nodeName === '#text');
    });
  if (isDrawn) return false;
  box.replaceChildren(
    ...runs.map(({ text, cell }) => {
      if (!cell) return text;
      const mark = document.createElement('mark');
      mark.textContent = text;
      return mark;
    }),
  );
  return true;
}

/** Which cell a point on the screen is in, counted from the first; -1 for none. */
export function cellAt(box: HTMLElement, { clientX: x, clientY: y }: MouseEvent): number {
  return [...box.querySelectorAll('mark')].findIndex((cell) =>
    [...cell.getClientRects()].some(
      ({ left, right, top, bottom }) => left <= x && x <= right && top <= y && y <= bottom,
    ),
  );
}

/** The index in the box's text at a point on the screen, or null outside it. */
export function indexAt(box: HTMLElement, { clientX, clientY }: MouseEvent): number | null {
  const [node, offset] = placeAt(clientX, clientY) ?? [null, 0];
  return node !== null && box.contains(node) ? indexOf(box, node, offset) : null;
}

/** Safari has only the older of the two before 26.2. */
function placeAt(x: number, y: number): [Node, number] | null {
  if ('caretPositionFromPoint' in document) {
    const place = document.caretPositionFromPoint(x, y);
    return place && [place.offsetNode, place.offset];
  }
  const range = (document as Document).caretRangeFromPoint(x, y);
  return range && [range.startContainer, range.startOffset];
}

/**
 * The text with `typed` put in place of what is selected, or at `to` when what's selected was
 * dragged there. `caret` is after it.
 */
export function replaceSelected(
  text: string,
  { anchor, focus }: Selected,
  typed: string,
  to: number | null = null,
): { text: string; caret: number } {
  const start = Math.min(anchor, focus);
  const end = Math.max(anchor, focus);
  if (to !== null && start < to && to < end) return { text, caret: to };
  const rest = text.slice(0, start) + text.slice(end);
  const at = to === null || to <= start ? (to ?? start) : to - (end - start);
  return { text: rest.slice(0, at) + typed + rest.slice(at), caret: at + typed.length };
}
