import { copyToClipboard, useQuasar } from 'quasar';
import { notices } from '@/shell/notices.ts';
import { useNotices } from './useNotices.ts';

/** Copies text, then says so (`message`, already translated) in a short notice, or that it failed in an error notice. */
export function useCopy(): (text: string, message: string) => Promise<void> {
  const $q = useQuasar();
  const showNotice = useNotices();
  return async (text, message) => {
    try {
      await copyToClipboard(text);
    } catch (error) {
      console.error(error);
      showNotice.error(notices.notCopied());
      return;
    }
    $q.notify({ message, position: 'bottom', timeout: 1500 });
  };
}
