import { shallowRef } from 'vue';

// How much of the window the app's bars cover, for what must know which part of a page is in sight.
// MainLayout, mounted once, measures them.

/** The header's height, with the quick filters in it. */
const header = shallowRef(0);
/** The height of the phone's tab bar, with the system's bar in it; 0 on wide screens. */
const footer = shallowRef(0);

export function useLayoutBars() {
  return { header, footer };
}
