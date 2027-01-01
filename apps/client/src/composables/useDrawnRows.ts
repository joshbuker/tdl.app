import type { QTree } from 'quasar';
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  shallowRef,
  watch,
  type Ref,
} from 'vue';
import {
  movedFocus,
  rowForKey,
  rowsInSight,
  rowToDrawAround,
  rowToHold,
  rowWhereNoneIsDrawn,
  sameOrder,
  scrolledBy,
  scrollLost,
  type DrawnRow,
  type PlacedRow,
  type RowPosition,
  type Sight,
  type TreeFocus,
  type TreePageView,
} from '../display/tree-display.ts';
import { focusIsLost } from '../shell/focus.ts';
import { useLayoutBars } from './useLayoutBars.ts';

/** How long after the last key that moved focus its row must have it, in ms. */
const SETTLED_MS = 120;
/** How often focus that Quasar takes straight back is given again. */
const TRIES = 5;

/**
 * What Quasar's tree lacks when it draws only the rows near the screen, for the Tree page: rows that
 * are drawn while the page scrolls, not only once it pauses; rows on screen that stay put when others
 * change; and focus that is kept when its row moves, goes or isn't drawn. Where they go is for
 * display/tree-display.ts to say; this does it.
 *
 * It uses the tree's documented `scrollTo`, and finds the rows by their roles, `tree` and `treeitem`.
 * `frame` is the element around the tree, which scrolls sideways. Each row in it has its key in
 * `data-key`, names its controls in `data-control`, and says when it is `drawn` and `gone`.
 */
export function useDrawnRows(o: {
  view: () => TreePageView;
  frame: Ref<HTMLElement | null>;
  tree: Ref<QTree | null>;
}) {
  const { header, footer } = useLayoutBars();

  /** Quasar's list of the drawn rows. It has the focus of a row that isn't drawn. */
  const list = (): HTMLElement | null =>
    o.frame.value?.querySelector<HTMLElement>('[role="tree"]') ?? null;

  const keyOf = (item: Element): string | undefined =>
    item.querySelector<HTMLElement>('[data-key]')?.dataset['key'];

  const itemOf = (key: string): HTMLElement | null =>
    o.frame.value
      ?.querySelector(`[data-key="${CSS.escape(key)}"]`)
      ?.closest<HTMLElement>('[role="treeitem"]') ?? null;

  function drawnRows(): DrawnRow[] {
    const items = o.frame.value?.querySelectorAll('[role="treeitem"]') ?? [];
    return [...items].flatMap((item) => {
      const key = keyOf(item);
      const { top, bottom } = item.getBoundingClientRect();
      return key === undefined ? [] : [{ key, top, bottom }];
    });
  }

  const sight = (): Sight => ({ top: header.value, bottom: window.innerHeight - footer.value });

  // --- The rows on screen stay where they are.

  /** What was in sight before the rows changed, among all rows in their order then. */
  interface Held {
    order: readonly RowPosition[];
    rows: readonly PlacedRow[];
    /** Where the page is scrolled to until it is put in its place. */
    scrolled: number;
  }
  /**
   * Kept from the rows' first change until the page is in its place again, in the next frame: they can
   * change again until then, many times in a hidden tab, which has no frames.
   */
  let held: Held | null = null;
  /** A row, and where its top should be: null if nothing is in sight, so that the page can stay where it is. */
  interface Placing {
    key: string;
    top: number | null;
  }
  /** The row being put in its place. */
  let placing: Placing | null = null;
  /** How far the user has scrolled since `held`, while the row is put in its place: that goes along. */
  let along = 0;

  /** How far the page can be scrolled. */
  const most = (): number => document.documentElement.scrollHeight - window.innerHeight;
  const scrolledSince = (since: Held): number => scrolledBy(since.scrolled, window.scrollY, most());

  /** Draws the rows around this one, and puts it where it says, before the next frame shows. */
  function keepInPlace(row: Placing, { scrolled: at }: Held): void {
    placing = row;
    along = 0;
    const before = most();
    o.tree.value?.scrollTo(row.key, 'start-force');
    // After Quasar's own, which it asked for just now.
    requestAnimationFrame(() => {
      if (placing !== row) return;
      if (row.top === null) {
        // As far from the end it was scrolled towards: on the way down the page gets longer, as rows
        // are higher than the space left for them, and a jump to its end would fall short.
        window.scrollTo(0, at + along + (down ? most() - before : 0));
      } else {
        const top = itemOf(row.key)?.getBoundingClientRect().top;
        const off = top === undefined ? 0 : top - (row.top - along);
        if (Math.abs(off) > 0.5) window.scrollBy(0, off);
      }
      placing = null;
      held = null;
      seen = drawnRange(drawnRows());
      scrolled = window.scrollY;
    });
  }

  watch(
    o.view,
    async (after, before) => {
      // The page still shows what was there before.
      const keep = holding || leaving !== null;
      if (leaving !== null && !after.rows.has(leaving)) leaving = null;
      // At the very top nothing is held, so that new first rows show.
      const settled = held === null;
      if (held === null || scrolledSince(held) !== 0) {
        const rows = window.scrollY > 0 ? rowsInSight(drawnRows(), sight()) : [];
        held = { order: before.order, rows, scrolled: window.scrollY };
      }
      const { order, rows } = held;
      if (focus.value !== null) focus.value = movedFocus(before.order, after, focus.value);
      await nextTick();
      // Focus first: Quasar takes care of it only if it is in a row when other rows are drawn.
      if (keep) giveBack();
      const row = rowToHold(order, rows, after.order);
      placing = null;
      held = null;
      if (row === null) return;
      // Often only what the rows say has changed, and they are where they were: Quasar moves nothing.
      if (settled && sameOrder(order, after.order)) {
        const top = itemOf(row.key)?.getBoundingClientRect().top;
        if (top !== undefined && Math.abs(top - row.top) <= 0.5) return;
      }
      held = { order, rows, scrolled: window.scrollY };
      keepInPlace(row, held);
    },
    { flush: 'pre' },
  );

  // --- Rows are drawn while the page scrolls.

  /** Where the page was scrolled to last. */
  let scrolled = 0;
  /** Which way it went then. */
  let down = true;
  /** The first and the last row drawn then. */
  let seen = '';
  const drawnRange = (drawn: readonly DrawnRow[]): string =>
    `${drawn[0]?.key ?? ''} ${drawn.at(-1)?.key ?? ''}`;

  /**
   * Quasar redraws by itself 35 ms after a scroll: in the middle of a fling, if a frame takes that
   * long. It puts the page in its place in the next frame, by where it was before that frame's scroll,
   * which took rows on screen back by up to 190 px on Android. This adds that scroll again.
   */
  function keepUp(before: number, at: number): void {
    // After Quasar's own, which it asked for before this frame.
    requestAnimationFrame(() => {
      // Unless the page was moved on purpose since.
      if (placing !== null || arriving !== undefined || scrolled !== at) return;
      const lost = scrollLost(before, at, window.scrollY);
      if (lost === 0) return;
      window.scrollBy(0, lost);
      scrolled = window.scrollY;
    });
  }

  function onScroll(): void {
    const before = scrolled;
    scrolled = window.scrollY;
    if (scrolled !== before) down = scrolled > before;
    if (placing !== null) {
      if (held !== null) along = scrolledSince(held);
      return;
    }
    keepUp(before, scrolled);
    const drawn = drawnRows();
    const range = drawnRange(drawn);
    if (range !== seen) {
      // Quasar has just drawn others, and may not have put the page in its place yet.
      seen = range;
      return;
    }
    const { order } = o.view();
    const rows = rowsInSight(drawn, sight());
    let row: Placing | null = rowToDrawAround(drawn, order, sight(), down);
    if (rows.length === 0) {
      // None to hold: the page stays where the scroll took it.
      const tree = (o.tree.value?.$el as HTMLElement | undefined)?.getBoundingClientRect();
      const key = tree === undefined ? null : rowWhereNoneIsDrawn(drawn, order, sight(), tree);
      row = key === null ? null : { key, top: null };
    }
    if (row === null) return;
    held = { order, rows, scrolled };
    keepInPlace(row, held);
  }
  onMounted(() => {
    scrolled = window.scrollY;
    window.addEventListener('scroll', onScroll, { passive: true });
  });
  onBeforeUnmount(() => {
    window.removeEventListener('scroll', onScroll);
  });

  // --- Focus.

  /** What had focus in the tree last. Its row is the tree's one Tab stop. */
  const focus = shallowRef<TreeFocus | null>(null);
  /** The tree has focus, or had it until its row went: not once the user has left. */
  let holding = false;
  /** The row on which the user does something that may take it away, until that is done. */
  let leaving: string | null = null;
  /** Keys moved to a row that wasn't drawn: it comes on screen once it is. */
  let comeOnScreen = false;

  /** Nothing has focus, or only the list has it, in place of a row. */
  const focusIsAway = (): boolean => focusIsLost() || document.activeElement === list();

  function onFocusIn({ target }: FocusEvent): void {
    holding = true;
    const element = target as HTMLElement;
    const item = element.closest<HTMLElement>('[role="treeitem"]');
    const key = item === null ? undefined : keyOf(item);
    if (item === null || key === undefined) return;
    const control = element.closest<HTMLElement>('[data-control]')?.dataset['control'] ?? null;
    focus.value = { key, control };
    // Pressing a control moves Quasar's Tab stop to its row too, which only focus on the row does.
    if (element !== item && item.tabIndex !== 0) {
      item.focus({ preventScroll: true });
      element.focus({ preventScroll: true });
    }
  }

  function onFocusOut({ target }: FocusEvent): void {
    // Once it is known where focus went, and whether what had it is still there.
    queueMicrotask(() => {
      const stays = o.frame.value?.contains(document.activeElement) === true;
      if ((target as Node).isConnected && !stays) holding = false;
    });
  }

  /** Focuses what `wanted` says. Whether its row is drawn. */
  function focusDrawn(wanted: TreeFocus, scroll: boolean, tries = TRIES): boolean {
    const item = itemOf(wanted.key);
    if (item === null) return false;
    const control =
      wanted.control === null
        ? null
        : item.querySelector<HTMLElement>(`[data-control="${wanted.control}"]`);
    const target = control ?? item;
    target.focus({ preventScroll: !scroll });
    // Just after other rows are drawn, Quasar takes focus back to its list, until its timer has run.
    if (document.activeElement !== target && tries > 0) {
      setTimeout(() => {
        const { key, control } = focus.value ?? {};
        if (key !== wanted.key || control !== wanted.control || !focusIsAway()) return;
        focusDrawn(wanted, scroll, tries - 1);
      });
    }
    return true;
  }

  /** Gives lost focus back to what had it. Until its row is drawn, the list has it, for the keys. */
  function giveBack(): void {
    if (focus.value === null || !focusIsAway() || focusDrawn(focus.value, false)) return;
    list()?.focus({ preventScroll: true });
  }

  /** A row was drawn: if it should have focus, it gets it. */
  function drawn(key: string): void {
    if (!holding || focus.value?.key !== key || !focusIsAway()) return;
    focusDrawn(focus.value, comeOnScreen);
    comeOnScreen = false;
  }

  /** A row goes off the page, drawn no more or there no more. */
  function gone(key: string): void {
    if (leaving === key) leaving = null;
    if (!holding || focus.value?.key !== key) return;
    void nextTick(() => {
      // Quasar sees to it only if it draws all its new rows at once.
      if (holding && focusIsLost()) list()?.focus({ preventScroll: true });
    });
  }

  /** The user does something to this row that may take it away: focus then moves on. */
  function leave(key: string): void {
    leaving = key;
    if (focus.value?.key !== key) focus.value = { key, control: null };
  }

  /** That is done, or didn't happen: if the row goes now, something else took it. */
  function settle(key: string): void {
    if (leaving === key) leaving = null;
  }

  // --- Moving by keyboard.

  /** Set while keys move focus: the row they reach has it once this has run. */
  let arriving: ReturnType<typeof setTimeout> | undefined;
  onBeforeUnmount(() => {
    clearTimeout(arriving);
  });

  /** Focuses a row, and brings it on screen. */
  function focusRow(key: string): void {
    focus.value = { key, control: null };
    clearTimeout(arriving);
    arriving = setTimeout(arrive, SETTLED_MS);
    comeOnScreen = !focusDrawn(focus.value, true);
    if (!comeOnScreen) return;
    list()?.focus({ preventScroll: true });
    o.tree.value?.scrollTo(key);
  }

  /** Keys can come faster than rows are drawn: once they stop, the row they reached has focus, on screen. */
  function arrive(): void {
    arriving = undefined;
    if (focus.value === null || !holding) return;
    const { key, control } = focus.value;
    if (focusIsAway()) focusRow(key);
    else if (control === null) itemOf(key)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  /** Focuses the row that had focus last, drawn or not. Whether there is one. */
  function focusCurrent(): boolean {
    if (focus.value === null) return false;
    focusRow(focus.value.key);
    return true;
  }

  /**
   * A key was pressed in the tree, before Quasar sees it: moves from row to row, and brings the row
   * with focus back if it isn't drawn. Folding and unfolding stay Quasar's. Whether it was for this.
   */
  function onKeydown(event: KeyboardEvent): boolean {
    const target = event.target as Element;
    const away = target === list();
    if (!away && target.getAttribute('role') !== 'treeitem') return false;
    if (event.ctrlKey || event.metaKey || event.altKey) {
      // The browser's, such as Alt+Left for Back. Quasar would move or fold as without the other key.
      if (!/^(Arrow.*|Home|End)$/.test(event.key)) return false;
      event.stopPropagation();
      return true;
    }
    if (focus.value === null) return false;
    // It leaves the tree.
    if (event.key === 'Tab' && event.shiftKey) return false;
    const to = rowForKey(o.view(), focus.value.key, event.key);
    if (to === null || (to === focus.value.key && !away)) return false;
    event.preventDefault();
    event.stopPropagation();
    focusRow(to);
    return true;
  }

  // --- Sideways, the tree stays as wide as the widest row drawn so far, or the page would slip as that goes.

  const widest = ref(0);
  let room = 0;
  const sizes = new ResizeObserver((entries) => {
    for (const { target, contentRect } of entries) {
      if (target === o.frame.value) room = contentRect.width;
      else if (contentRect.width > room + 0.5)
        widest.value = Math.max(widest.value, contentRect.width);
    }
  });
  /** Starts again from nothing: what is observed anew is measured at once. */
  function measureAnew(): void {
    widest.value = 0;
    sizes.disconnect();
    if (o.frame.value !== null) sizes.observe(o.frame.value);
    const element = o.tree.value?.$el as HTMLElement | undefined;
    if (element !== undefined) sizes.observe(element);
  }
  onMounted(measureAnew);
  onBeforeUnmount(() => {
    sizes.disconnect();
  });

  return {
    /** The key of the row that is the tree's Tab stop, if it had focus before. */
    current: computed(() => focus.value?.key ?? null),
    /** The tree's least width. */
    minWidth: computed(() => (widest.value === 0 ? undefined : `max(100%, ${widest.value}px)`)),
    onFocusIn,
    onFocusOut,
    onKeydown,
    drawn,
    gone,
    leave,
    settle,
    giveBack,
    focusCurrent,
  };
}
