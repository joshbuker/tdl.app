import { copyToClipboard, useQuasar } from 'quasar';

/** Copies text, then says so (`message`, already translated) in a short notice. */
export function useCopy(): (text: string, message: string) => Promise<void> {
  const $q = useQuasar();
  return async (text, message) => {
    await copyToClipboard(text);
    $q.notify({ message, position: 'bottom', timeout: 1500 });
  };
}
