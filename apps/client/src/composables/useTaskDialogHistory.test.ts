import { describe, expect, test, vi } from 'vitest';
import { reactive } from 'vue';
import type { RouteLocationNormalizedLoaded, Router } from 'vue-router';
import { useTaskDialogHistory } from './useTaskDialogHistory.ts';

const A = '0193f1c2-7a3b-7c4d-8e5f-0a1b2c3d4e5f';
const B = '0193f1c2-7a3b-7c4d-8e5f-ffffffffffff';

/**
 * A router whose history entry holds `state`, on a page with task `A` open. `go` doesn't move until
 * `arrive` is called, as a browser's traversal ends later, with a popstate.
 */
function fakeRouter(state: Record<string, unknown>) {
  const route = reactive({ fullPath: `/presets/inbox/list?task=${A}`, query: { task: A } });
  const afterEach: (() => void)[] = [];
  const go = vi.fn();
  const replace = vi.fn(() => Promise.resolve());
  const router = {
    options: { history: { state } },
    resolve: (path: string) => ({
      query: Object.fromEntries(new URL(path, 'http://x').searchParams),
    }),
    go,
    replace,
    afterEach: (hook: () => void) => {
      afterEach.push(hook);
      return () => afterEach.splice(afterEach.indexOf(hook), 1);
    },
  } as unknown as Router;
  /** The traversal ends on the page without the dialog. */
  const arrive = (): void => {
    route.fullPath = '/presets/inbox/list';
    route.query = {} as { task: string };
    for (const hook of [...afterEach]) hook();
  };
  return { router, route: route as unknown as RouteLocationNormalizedLoaded, go, replace, arrive };
}

const saved = (): Promise<void> => Promise.resolve();

describe('useTaskDialogHistory', () => {
  test("Close goes back past the dialog's entries to the page", async () => {
    const { router, route, go, arrive } = fakeRouter({ dialogDepth: 1, dialogOverPage: true });
    const closed = useTaskDialogHistory(router, route).close(saved);
    await vi.waitFor(() => expect(go).toHaveBeenCalledWith(-2));
    arrive();
    await closed;
  });

  test('two closes in a row go back once', async () => {
    const { router, route, go, arrive } = fakeRouter({ dialogDepth: 1, dialogOverPage: true });
    const { close } = useTaskDialogHistory(router, route);

    const first = close(saved);
    const second = close(saved);
    await vi.waitFor(() => expect(go).toHaveBeenCalled());
    arrive();
    await Promise.all([first, second]);
    // And a close after it, with the dialog gone, does nothing.
    await close(saved);

    expect(go).toHaveBeenCalledTimes(1);
  });

  test('a dialog that came with the address closes by replacing it', async () => {
    const { router, route, go, replace } = fakeRouter({ back: null });
    await useTaskDialogHistory(router, route).close(saved);
    expect(go).not.toHaveBeenCalled();
    expect(replace).toHaveBeenCalledWith({ query: {} });
  });

  test('Back names the task of the entry before, and a linked task goes one deeper', () => {
    const { router, route } = fakeRouter({
      dialogDepth: 1,
      dialogOverPage: true,
      back: `/presets/inbox/list?task=${B}`,
    });
    const history = useTaskDialogHistory(router, route);
    expect(history.back.value).toEqual({ taskId: B });
    expect(history.linkTo(B)).toEqual({
      query: { task: B },
      state: { dialogDepth: 2, dialogOverPage: true },
    });
  });

  test('no Back at the first task', () => {
    const { router, route } = fakeRouter({ dialogDepth: 0, dialogOverPage: true });
    expect(useTaskDialogHistory(router, route).back.value).toBeNull();
  });
});
