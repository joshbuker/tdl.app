import type { FilterGroup } from '@tdl/domain';
import {
  filterOf,
  followFilter,
  isTyping,
  sameFilter,
  startDraft,
  type DraftGroup,
} from './filter-builder.ts';
import { createPendingSave } from './pending-save.ts';

/** The advanced filter's builder from when it opens until it closes: what is being built, and when it is stored. */
export interface BuilderSession {
  draft(): DraftGroup;
  /** The user changed it. A choice is stored at once, with any typing before it; typing once it pauses. */
  change(now: DraftGroup): void;
  /** What the preset is filtered by may have changed elsewhere: shows it, unless the user is in the middle of something. */
  follow(): void;
  /** Stores what is waiting. Rejects if it can't be. */
  flush(): Promise<void>;
  /** It has closed: stores what is waiting. If that is refused it is let go, not tried again later over what the user did since. */
  end(): Promise<void>;
}

export function createBuilderSession(options: {
  /** What the preset is filtered by now. */
  filter: () => FilterGroup | null;
  /** Stores what is being built. Whether it could. */
  store: (draft: DraftGroup) => Promise<boolean>;
  /** Another device's change has been taken up. */
  onFollow: () => void;
  /** How long typing pauses before it is stored. */
  pauseMs: number;
}): BuilderSession {
  /** What the draft started from, or was last stored as. With the same conditions finished, there is nothing to store. */
  let known = options.filter();
  let draft = startDraft(known);
  let ended = false;

  const save = createPendingSave<DraftGroup>(async (now) => {
    const stored = await options.store(now);
    if (!stored) throw new Error("the advanced filter couldn't be saved");
    known = options.filter();
    // Once this no longer counts as waiting: another device may have changed the filter meanwhile.
    setTimeout(follow);
  }, options.pauseMs);

  function follow(): void {
    if (ended) return;
    const filter = options.filter();
    const now = followFilter(draft, filter, save.busy());
    if (now === draft) return;
    draft = now;
    known = filter;
    options.onFollow();
  }

  const flush = (): Promise<void> => (ended ? Promise.resolve() : save.flush());

  return {
    draft: () => draft,
    change(now) {
      const typing = isTyping(draft, now);
      draft = now;
      // Only what isn't filled in changed. Storing the rest again could undo another device's change.
      if (!save.busy() && sameFilter(filterOf(now), known)) {
        follow();
        return;
      }
      save.schedule(now);
      // Why it couldn't be stored is already said.
      if (!typing) flush().catch(() => undefined);
    },
    follow,
    flush,
    async end() {
      await flush().catch(() => undefined);
      ended = true;
    },
  };
}
