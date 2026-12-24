import { todayIn } from '@tdl/domain';
import { computed, onScopeDispose, shallowRef, type ComputedRef, type Ref } from 'vue';
import { createMinuteClock } from '../shell/clock.ts';
import { useSettings } from './useApp.ts';

/**
 * The current minute and today's date in the account's time zone, kept up to date: the clock's
 * logic is `createMinuteClock`, which this wires to the page's timers and visibility.
 */
export function useClock(): {
  now: Ref<Temporal.Instant>;
  today: ComputedRef<Temporal.PlainDate>;
  timeZone: ComputedRef<string>;
} {
  const settings = useSettings();
  const timeZone = computed(() => settings.value.timeZone);
  const now = shallowRef(Temporal.Now.instant());
  const clock = createMinuteClock({
    zone: () => timeZone.value,
    now: () => Temporal.Now.instant(),
    timers: {
      set: (fn, ms) => setTimeout(fn, ms),
      clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
    },
    onVisible: (listener) => {
      const onChange = (): void => {
        if (document.visibilityState === 'visible') listener();
      };
      document.addEventListener('visibilitychange', onChange);
      return () => document.removeEventListener('visibilitychange', onChange);
    },
    changed: () => {
      now.value = clock.now();
    },
  });
  now.value = clock.now();
  onScopeDispose(() => {
    clock.stop();
  });
  return { now, today: computed(() => todayIn(timeZone.value, now.value)), timeZone };
}
