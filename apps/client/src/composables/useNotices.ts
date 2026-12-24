import type { NoticeText } from '@tdl/app-core';
import { inject, type InjectionKey } from 'vue';
import type { ErrorNotices } from '../shell/notices.ts';

/** The error notices waiting to be shown, provided by the `app` boot file; NoticeHost shows them. */
export const errorNoticesKey: InjectionKey<ErrorNotices> = Symbol('error-notices');

export function useErrorNotices(): ErrorNotices {
  const errors = inject(errorNoticesKey);
  if (errors === undefined) throw new Error('error-notices-not-provided');
  return errors;
}

/**
 * Shows notices without Undo: an error notice stays until the user dismisses it; a plain one
 * (e.g. "Restored") goes after the user's notification duration.
 */
export function useNotices(): { error(text: NoticeText): void; plain(text: NoticeText): void } {
  const errors = useErrorNotices();
  return {
    error: (text) => {
      errors.show(text, 'error');
    },
    plain: (text) => {
      errors.show(text, 'plain');
    },
  };
}
