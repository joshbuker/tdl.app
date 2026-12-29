import type { PresetId } from '@tdl/domain';
import { useRoute, useRouter } from 'vue-router';
import { resetPreset } from '../forms/setting-changes.ts';
import { presetOfRoute } from '../shell/navigation.ts';
import { useApp } from './useApp.ts';

/**
 * Puts a preset back to its defaults, then goes to its default page if that wasn't the one it
 * remembered: unless the user has moved to another preset by then. Returns why it couldn't be
 * stored (a translation key), or null.
 */
export function useResetPreset(): (preset: PresetId) => Promise<string | null> {
  const { controller } = useApp();
  const route = useRoute();
  const router = useRouter();
  return async (preset) => {
    const { error, path } = await resetPreset(controller, preset);
    const stayed = presetOfRoute(route.params) === preset;
    if (path !== null && stayed && route.path !== path) await router.push(path);
    return error;
  };
}
