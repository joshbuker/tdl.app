import { onBeforeUnmount, type Ref, ref, watch } from 'vue';

/**
 * Which edges of a line that scrolls sideways have more beyond them, to fade it out there in place
 * of a scrollbar. It follows scrolling, resizing and what the line holds. While `line` is null,
 * neither edge has.
 */
export function useFadingEdges(line: Readonly<Ref<HTMLElement | null>>): {
  start: Readonly<Ref<boolean>>;
  end: Readonly<Ref<boolean>>;
} {
  const start = ref(false);
  const end = ref(false);
  let stop = (): void => undefined;

  function follow(element: HTMLElement): void {
    const update = (): void => {
      // Positions can be fractions of a pixel, so the end may never be reached exactly.
      start.value = element.scrollLeft > 1;
      end.value = element.scrollWidth - element.clientWidth - element.scrollLeft > 1;
    };
    const resized = new ResizeObserver(update);
    const watchSizes = (): void => {
      resized.disconnect();
      resized.observe(element);
      for (const child of element.children) resized.observe(child);
    };
    const changed = new MutationObserver(watchSizes);
    changed.observe(element, { childList: true });
    element.addEventListener('scroll', update, { passive: true });
    watchSizes();
    update();
    stop = () => {
      resized.disconnect();
      changed.disconnect();
      element.removeEventListener('scroll', update);
    };
  }

  watch(
    line,
    (element) => {
      stop();
      stop = () => undefined;
      start.value = false;
      end.value = false;
      if (element !== null) follow(element);
    },
    { immediate: true, flush: 'post' },
  );
  onBeforeUnmount(() => {
    stop();
  });
  return { start, end };
}
