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

/** Shows notices: an error notice stays until the user dismisses it. */
export function useNotices(): { error(text: NoticeText): void } {
  const errors = useErrorNotices();
  return {
    error: (text) => {
      errors.show(text);
    },
  };
}
