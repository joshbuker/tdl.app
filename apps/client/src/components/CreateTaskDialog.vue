<template>
  <!-- The create dialog (Create a task spec), over whatever is showing. Wide screens: a dialog with
  the box, the list chip, the possible duplicates and the buttons. Phones: a sheet at the bottom,
  above the keyboard, with the duplicates floating above it. -->
  <q-dialog
    data-back-layer="create"
    :model-value="context !== null"
    :position="phone ? 'bottom' : 'standard'"
    no-route-dismiss
    :aria-label="linkedTo === null ? $t('create.dialog') : linkedTo.heading"
    @update:model-value="(value: boolean) => !value && close()"
    @show="focusTitle"
    @hide="onHidden"
  >
    <div
      class="create column no-wrap"
      :class="phone ? 'phone full-width' : 'wide'"
      @keydown="pressed = false"
    >
      <!-- The whole sheet, the matches above it included, so notices sit above both. -->
      <q-resize-observer v-if="phone" @resize="(size) => (sheetHeight = size.height)" />
      <q-card v-if="phone && menu !== null" flat bordered class="q-mb-sm">
        <NameMenu :id="menuId" :menu="menu" @pick="details.pick" @close="details.leaveMenu" />
      </q-card>
      <q-card v-else-if="phone && duplicates.total > 0" flat bordered class="q-mb-sm">
        <CreateMatches :view="duplicates" :link="candidates" compact @choose="choose" />
      </q-card>

      <q-card class="create-card column no-wrap q-pa-sm q-gutter-y-sm">
        <!-- From task detail: one line says what the new task will be linked to. -->
        <div
          v-if="linkedTo !== null"
          class="linked-to muted ellipsis"
          :class="phone ? 'text-caption' : 'text-subtitle2'"
        >
          {{ phone ? linkedTo.line : linkedTo.heading }}
        </div>
        <div v-if="converting !== null" class="linked-to muted ellipsis text-caption">
          {{ converting }}
        </div>
        <div v-if="link !== null">
          <LinkKindChoice v-model="linkKind" />
        </div>
        <!-- One box: the title, larger, its line, then the notes, smaller. -->
        <div>
          <TitleBox
            ref="titleBox"
            :details="details"
            :label="$t('create.title')"
            :placeholder="$t('create.title')"
            :error="entry.error === null ? null : $t(entry.error)"
            :menu-id="menuId"
            @enter="onTitleEnter"
          />
          <q-input
            ref="notesInput"
            v-model="entry.notes"
            type="textarea"
            autogrow
            filled
            dense
            hide-bottom-space
            input-class="text-body2"
            :placeholder="$t('create.notes')"
            :aria-label="$t('create.notes')"
          />
        </div>
        <!-- In place of the matching tasks, as phones have it above the sheet. -->
        <div v-if="!phone && menu !== null">
          <NameMenu
            :id="menuId"
            :menu="menu"
            class="wide-menu"
            @pick="details.pick"
            @close="details.leaveMenu"
          />
        </div>

        <!-- The chips: the list, the date, the tags, the prioritize date once set and the
        deadline, with ⋯ for the rest. One whose value was typed in the title has a ✕, which leaves the
        words there. Phones: one line that scrolls, with ⋯ on the left and ↑ on the right. Wide
        screens: as many lines as they need. -->
        <div
          v-if="phone || details.text.value !== ''"
          class="chip-bar row no-wrap"
          :class="phone ? 'items-center' : 'items-start'"
        >
          <q-btn
            v-if="phone"
            ref="optionsButton"
            flat
            round
            dense
            icon="more_horiz"
            :aria-label="$t('create.options')"
            aria-haspopup="menu"
          >
            <q-menu>
              <q-list dense style="min-width: 200px">
                <q-item
                  clickable
                  role="menuitemcheckbox"
                  :aria-checked="String(keepOpen)"
                  @click="setKeepOpen(!keepOpen)"
                >
                  <q-item-section>{{ $t('create.keepOpen') }}</q-item-section>
                  <q-item-section side>
                    <q-icon :name="keepOpen ? 'check_box' : 'check_box_outline_blank'" />
                  </q-item-section>
                </q-item>
                <q-item
                  v-close-popup
                  clickable
                  role="menuitem"
                  @click="openPicker('prioritize', optionsAnchor)"
                >
                  <q-item-section>{{ $t('create.prioritize') }}</q-item-section>
                </q-item>
                <q-item
                  v-close-popup
                  clickable
                  role="menuitem"
                  @click="openPicker('schedule', optionsAnchor)"
                >
                  <q-item-section>{{ $t('create.duration') }}</q-item-section>
                </q-item>
              </q-list>
            </q-menu>
          </q-btn>
          <div
            ref="chipRow"
            data-chips
            class="chips col row"
            :class="
              phone ? ['no-wrap scroll-x', { 'fade-start': moreBefore, 'fade-end': moreAfter }] : ''
            "
            @wheel="scrollByWheel"
            @pointerdown="pressed = true"
            @focusin="showFocused"
          >
            <TypedChip
              v-if="listChip !== null"
              :typed="partOf('list')"
              :text="details.text.value"
              @keep="keepAsText"
            >
              <q-btn
                :outline="partOf('list') === null"
                :flat="partOf('list') !== null"
                rounded
                dense
                no-caps
                no-wrap
                padding="2px 10px"
                :aria-label="`${$t('task.list')}: ${listChip.title}`"
                @click="phone && (picking = true)"
              >
                <q-icon :name="listChip.icon" :style="{ color: listChip.color }" size="18px" />
                <span class="q-ml-xs ellipsis">{{ listChip.title }}</span>
                <q-menu v-if="!phone">
                  <q-list dense style="min-width: 200px" :aria-label="$t('create.pickList')">
                    <ListPickerItems :lists="lists" menu @pick="pickList" />
                  </q-list>
                </q-menu>
              </q-btn>
            </TypedChip>
            <template v-for="chip in dateChipList" :key="chip.kind">
              <TypedChip :typed="partOf(chip.kind)" :text="details.text.value" @keep="keepAsText">
                <q-btn
                  :outline="partOf(chip.kind) === null"
                  :flat="partOf(chip.kind) !== null"
                  rounded
                  dense
                  no-caps
                  no-wrap
                  padding="2px 10px"
                  :aria-label="chip.ariaLabel"
                  @click="openPicker(chip.kind, $event.currentTarget as HTMLElement)"
                >
                  <q-icon :name="chip.icon" size="18px" aria-hidden="true" />
                  <span class="q-ml-xs ellipsis">{{ chip.label }}</span>
                  <q-icon v-if="chip.repeats" name="repeat" size="16px" aria-hidden="true" />
                </q-btn>
              </TypedChip>
              <!-- After the date: each chosen tag, with ✕ to take it off, then Tags for the picker. -->
              <template v-if="chip.kind === 'schedule'">
                <span
                  v-for="tag in tagChipList"
                  :key="tag.key"
                  class="chosen-tag row items-center no-wrap"
                  :class="{ typed: tag.typed !== null }"
                  data-chosen-tag
                >
                  <q-icon
                    :name="tag.icon"
                    :style="{ color: tag.color }"
                    size="18px"
                    aria-hidden="true"
                  />
                  <span class="q-ml-xs ellipsis">{{ tag.title }}</span>
                  <q-btn
                    flat
                    round
                    dense
                    icon="close"
                    size="8px"
                    class="remove-tag"
                    :aria-label="
                      tag.typed === null
                        ? $t('tags.remove', { title: tag.title })
                        : renderText($t, keepLabel(details.text.value, tag.typed))
                    "
                    @click="tag.typed === null ? removeTag(tag) : keepAsText(tag.typed)"
                  />
                </span>
                <q-btn
                  ref="tagsButton"
                  outline
                  rounded
                  dense
                  no-caps
                  padding="2px 10px"
                  aria-haspopup="dialog"
                  @click="openTags($event.currentTarget as HTMLElement)"
                >
                  <q-icon name="add" size="18px" aria-hidden="true" />
                  <span class="q-ml-xs">{{ $t('tags.title') }}</span>
                </q-btn>
              </template>
            </template>
          </div>
          <q-btn
            v-if="!phone"
            ref="optionsButton"
            flat
            round
            dense
            icon="more_horiz"
            :aria-label="$t('create.options')"
            aria-haspopup="menu"
          >
            <q-menu>
              <q-list dense style="min-width: 200px">
                <q-item
                  v-close-popup
                  clickable
                  role="menuitem"
                  @click="openPicker('prioritize', optionsAnchor)"
                >
                  <q-item-section>{{ $t('create.prioritize') }}</q-item-section>
                </q-item>
                <q-item
                  v-close-popup
                  clickable
                  role="menuitem"
                  @click="openPicker('schedule', optionsAnchor)"
                >
                  <q-item-section>{{ $t('create.duration') }}</q-item-section>
                </q-item>
              </q-list>
            </q-menu>
          </q-btn>
          <q-btn
            v-if="phone"
            round
            unelevated
            dense
            icon="arrow_upward"
            :color="details.reading.value.title === '' ? 'grey-7' : 'secondary'"
            :aria-label="$t('create.save')"
            @click="submit"
          />
        </div>

        <template v-if="!phone">
          <CreateMatches
            v-if="menu === null && duplicates.total > 0"
            :view="duplicates"
            :link="candidates"
            @choose="choose"
          />
          <div class="row items-center no-wrap q-gutter-x-sm">
            <q-checkbox
              dense
              :model-value="keepOpen"
              :label="$t('create.keepOpen')"
              class="muted"
              @update:model-value="setKeepOpen"
            />
            <q-space />
            <q-btn flat no-caps :label="$t('create.cancel')" @click="close" />
            <q-btn
              unelevated
              no-caps
              color="secondary"
              :label="linkedTo === null ? $t('create.add') : $t('create.addAsNew')"
              @click="submit"
            />
          </div>
        </template>
        <div v-if="settingError !== null" role="alert" class="text-negative text-caption">
          {{ $t(settingError) }}
        </div>
      </q-card>
    </div>

    <DatePicker
      ref="picker"
      :kind="pickerKind"
      :model-value="showing.values[pickerKind]"
      :other-dates="otherDatesOf(showing.values, pickerKind)"
      :repeat="pickerKind === 'schedule' ? (showing.repeat?.rule ?? null) : null"
      :repeatable="repeatable"
      @pick="pick"
      @hidden="pickerHidden"
    />

    <TagPicker ref="tagPicker" @hidden="pickerHidden" />

    <!-- Phones: the list picker in a sheet from the bottom. -->
    <q-dialog v-model="picking" position="bottom" :aria-label="$t('create.pickList')">
      <q-card class="full-width">
        <q-card-section class="text-subtitle1">{{ $t('create.pickList') }}</q-card-section>
        <q-list>
          <ListPickerItems :lists="lists" @pick="pickList" />
        </q-list>
      </q-card>
    </q-dialog>
  </q-dialog>
</template>

<script setup lang="ts">
import {
  type Id,
  type LinkKind,
  type LinkRejection,
  type Person,
  type TitlePart,
  type TitlePartKind,
} from '@tdl/domain';
import { useQuasar, type QBtn, type QInput } from 'quasar';
import { computed, markRaw, nextTick, reactive, ref, shallowRef, useId, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';
import CreateMatches from '@/components/CreateMatches.vue';
import DatePicker from '@/components/DatePicker.vue';
import LinkKindChoice from '@/components/LinkKindChoice.vue';
import ListPickerItems from '@/components/ListPickerItems.vue';
import NameMenu from '@/components/NameMenu.vue';
import TagPicker from '@/components/TagPicker.vue';
import TitleBox from '@/components/TitleBox.vue';
import TypedChip from '@/components/TypedChip.vue';
import { useApp, useDevice, usePeople, useSettings } from '@/composables/useApp.ts';
import { useClock } from '@/composables/useClock.ts';
import { useCreateDialog } from '@/composables/useCreateDialog.ts';
import { useFadingEdges } from '@/composables/useFadingEdges.ts';
import { useTitleDetails } from '@/composables/useTitleDetails.ts';
import {
  createDefaults,
  createListOptions,
  duplicateRows,
  initialTitle,
  linkCandidates,
  subtaskPrefill,
  type CreateContext,
  type DuplicatesView,
  type LinkSide,
} from '@/display/create-display.ts';
import { hiddenOnPreset } from '@/display/preset-display.ts';
import type { DetailList } from '@/display/task-detail-display.ts';
import { allTagChips } from '@/display/task-display.ts';
import { keepLabel } from '@/display/title-parts.ts';
import { errorKey } from '@/forms/account-forms.ts';
import {
  CreateEntry,
  createTask,
  linkTask,
  listChipOf,
  pickShown,
  typedList,
  withTyped,
  type CreateDates,
  type CreateTarget,
} from '@/forms/create-task.ts';
import {
  createDateFields,
  otherDatesOf,
  dateChips,
  pickerValueOf,
  pickerValuesOf,
  storedDate,
  type PickerKind,
  type PickerResult,
} from '@/forms/date-picker.ts';
import { hour12Of, renderText } from '@/display/date-text.ts';
import { changeSettings } from '@/forms/setting-changes.ts';
import {
  ChosenTags,
  chosenTagChips,
  withTypedTags,
  type ChosenTagChip,
} from '@/forms/tag-picker.ts';
import { TitleDraft } from '@/forms/title-draft.ts';
import { openedState, withDialog } from '@/shell/dialogs.ts';
import { returnFocus } from '@/shell/focus-return.ts';
import { parsePresetRoute } from '@/shell/navigation.ts';

// Mounted once in the layout, opened through useCreateDialog. Each task added is held with an Undo
// notice naming it; the dialog then stays open for the next, or closes, as the setting says.
const { state, controller } = useApp();
const device = useDevice();
const settings = useSettings();
const route = useRoute();
const router = useRouter();
const $q = useQuasar();
const phone = computed(() => $q.screen.lt.sm);
const dialog = useCreateDialog();
const { context, sheetHeight } = dialog;

const ready = computed(() => (state.value.kind === 'ready' ? state.value : null));

/** Matches shown: three on phones, where they float above the sheet; more on wide screens. */
const MATCHES_SHOWN = { phone: 3, wide: 5 };
/** How many matches are counted, for "+N more". */
const MATCHES_COUNTED = 100;

// The title being typed, and what's recognized in it.
const details = useTitleDetails({
  draft: new TitleDraft(),
  lists: () => lists.value,
  schedule: () => {
    const stored = storedDate(picked.value.values.schedule, timeZone.value);
    return stored.ok ? stored.value : null;
  },
  repeats: () => repeatable.value,
});
const { menu } = details;
const menuId = useId();

/** What is recognized in the title as `kind`, if anything. */
const partOf = (kind: TitlePartKind): TitlePart | null =>
  details.reading.value.parts.find((part) => part.kind === kind) ?? null;

/** Leaves a part's words in the title: its ✕ goes, so focus moves there. */
function keepAsText(part: TitlePart): void {
  details.dismiss(part);
  focusTitle();
}

/** The preset and page showing, or null on any other page. */
function presetShowing(): ReturnType<typeof parsePresetRoute> {
  const { presetId, page } = route.params;
  return typeof presetId === 'string' && typeof page === 'string'
    ? parsePresetRoute(presetId, page)
    : null;
}

const typing = markRaw({
  get text(): string {
    return details.text.value;
  },
  snapshot: details.snapshot,
  reset: details.reset,
  restore: details.restore,
});
const entry = reactive(
  new CreateEntry<CreateTarget>(typing, async (title, notes, target) => {
    const current = ready.value;
    if (current === null) return { ok: false, errors: [{ field: 'listId', code: 'forbidden' }] };
    /** Asked once the task is there, so the page is the one showing then. */
    const hiddenHere = (id: Id): boolean => {
      const showing = presetShowing();
      if (showing === null) return false;
      const clock = { timeZone: timeZone.value, now: Temporal.Now.instant() };
      return hiddenOnPreset(
        current.replica.state(),
        current.me,
        settings.value,
        showing.preset,
        clock,
        id,
        showing.page,
      );
    };
    return createTask(
      current.undo,
      current.replica,
      target,
      title,
      notes,
      presetShowing() === null ? undefined : hiddenHere,
    );
  }),
);

// At once, as a failed add restores the title before it gives the error.
watch(
  details.change,
  () => {
    entry.typed();
  },
  { flush: 'sync' },
);

const settingError = ref<string | null>(null);

// The dates for the next task, from the pickers: the date (schedule), the deadline and, from ⋯,
// the prioritize date and duration, with the schedule's repeat, which is set with the task in the
// same action (forms/create-task.ts keeps the two together). They clear once the task is added,
// like the box.
const { now, today, timeZone } = useClock();
const noDates = (): CreateDates => ({
  values: {
    schedule: pickerValueOf(null, null, timeZone.value),
    deadline: pickerValueOf(null, null, timeZone.value),
    prioritize: pickerValueOf(null, null, timeZone.value),
  },
  repeat: null,
});
const picked = shallowRef<CreateDates>(noDates());
/** What the chips show and what will be saved: those typed in the title, over those picked. */
const showing = computed(() =>
  withTyped(picked.value, details.reading.value.parts, {
    now: now.value,
    timeZone: timeZone.value,
  }),
);

/** A picker's change: a date, or the repeat. What was typed for it in the title is text now. */
function pick(result: PickerResult): void {
  const ctx = { now: Temporal.Now.instant(), timeZone: timeZone.value };
  picked.value = pickShown(picked.value, showing.value, pickerKind.value, result, ctx);
  details.overrule(pickerKind.value);
}
const pickerKind = ref<PickerKind>('schedule');
const picker = ref<InstanceType<typeof DatePicker> | null>(null);
const optionsButton = ref<QBtn | null>(null);
const optionsAnchor = computed(
  () => (optionsButton.value?.$el as HTMLElement | undefined) ?? document.body,
);

const { t, locale } = useI18n();

/** The date and deadline chips, and the prioritize date's once it is set. */
const dateChipList = computed(() =>
  dateChips(
    showing.value.values,
    {
      locale: locale.value,
      timeZone: timeZone.value,
      hour12: hour12Of(settings.value.timeFormat),
      today: today.value,
    },
    t,
    showing.value.repeat?.rule ?? null,
  ),
);

/** Opens the picker for `kind` next to `anchor`. */
function openPicker(kind: PickerKind, anchor: HTMLElement): void {
  pickerOpener = anchor;
  pickerKind.value = kind;
  void nextTick(() => picker.value?.open(anchor));
}

// The tags for the next task: they clear with the dates once it's added, but for the tag of the
// page the dialog was opened from and those it filters for (forms/tag-picker.ts).
const chosenTags = reactive(new ChosenTags());
const tagPicker = ref<InstanceType<typeof TagPicker> | null>(null);
// In a v-for, so an array.
const tagsButton = ref<QBtn[]>([]);

/** The tags chosen or typed for the next task. */
const tagChipList = computed(() =>
  device.value === null
    ? []
    : chosenTagChips(
        allTagChips(device.value, settings.value.tagOrder),
        chosenTags.changes(),
        details.reading.value.parts,
      ),
);

const chipRow = ref<HTMLElement | null>(null);
const { start: moreBefore, end: moreAfter } = useFadingEdges(
  computed(() => (phone.value ? chipRow.value : null)),
);

/** A mouse's wheel scrolls the line of chips, as it has no scrollbar to drag. */
function scrollByWheel(event: WheelEvent): void {
  const row = chipRow.value;
  if (row === null || row.scrollWidth <= row.clientWidth) return;
  if (Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return; // it scrolls sideways already
  event.preventDefault();
  row.scrollLeft += event.deltaY;
}

/** Scrolls the whole chip that `element` is in, or is, into view. */
function showChip(element: Element): void {
  void nextTick(() => {
    [...(chipRow.value?.children ?? [])]
      .find((chip) => chip.contains(element))
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  });
}

/**
 * Whether a chip was pressed since the last key. A press focuses too, and scrolling then would move
 * what's pressed out from under the finger, losing the click. `:focus-visible` can't tell: after
 * typing, a tapped button matches it.
 */
const pressed = ref(false);

function showFocused(event: FocusEvent): void {
  if (!pressed.value) showChip(event.target as Element);
}

/** The chip, or ⋯, that opened the date or tag picker last. */
let pickerOpener: HTMLElement | null = null;

/**
 * The picker closed and gave focus back to its chip: that may have been pressed while cut off, or
 * pushed out of view by the tags chosen.
 */
function pickerHidden(): void {
  if (pickerOpener?.contains(document.activeElement) === true) showChip(pickerOpener);
}

function openTags(anchor: HTMLElement): void {
  pickerOpener = anchor;
  tagPicker.value?.open(anchor, {
    selection: chosenTags.selection(details.reading.value.parts),
    save: (changes) => {
      for (const part of chosenTags.choose(changes, details.reading.value.parts)) {
        details.dismiss(part);
      }
      return Promise.resolve(true);
    },
  });
}

/** Takes a tag off. Its ✕ goes with it, so focus moves to Tags. */
function removeTag(tag: ChosenTagChip): void {
  if (tag.tagId === null) chosenTags.drop(tag.title);
  else chosenTags.remove(tag.tagId);
  (tagsButton.value[0]?.$el as HTMLElement | undefined)?.focus();
}

// The list the next task goes to: the defaults each time the dialog opens, then as picked.
const listId = ref<Id | null>(null);
// What had focus when the dialog opened, to go back to when it closes.
let opener: HTMLElement | null = null;

// What it was opened with: it stays while the dialog closes, so it doesn't change as it fades.
const shown = shallowRef<CreateContext | null>(null);

watch(context, (opened) => {
  if (opened !== null) {
    opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    shown.value = opened;
  }
  if (opened === null || ready.value === null || device.value === null) return;
  entry.reset();
  picked.value = noDates();
  details.reset(initialTitle(opened), false);
  // Converting a subtask: its title and the original's dates and tags, all still editable.
  const prefill = subtaskPrefill(opened, device.value);
  if (prefill !== null) {
    // It was there before, so nothing in it counts until it's typed.
    details.reset(prefill.title, true);
    picked.value = { values: pickerValuesOf(prefill.dates, timeZone.value), repeat: null };
  }
  settingError.value = null;
  linkKind.value = 'hard';
  const defaults = createDefaults(opened, device.value, ready.value.me, settings.value);
  listId.value = defaults.listId;
  chosenTags.reset(defaults.tagIds, prefill?.tagIds ?? []);
});

// Shared lists say who owns them, by the names the app core knows (task detail asks for them).
const person = usePeople();
const lists = computed<DetailList[]>(() => {
  if (ready.value === null || device.value === null) return [];
  const people = new Map<Id, Person>();
  for (const { ownerId } of device.value.lists.values()) {
    const found = person.value(ownerId);
    if (found !== null) people.set(ownerId, found);
  }
  return createListOptions(device.value, ready.value.me, people);
});
const listChip = computed(() => listChipOf(lists.value, listId.value, details.reading.value.parts));
const picking = ref(false);

function pickList(chosen: DetailList): void {
  listId.value = chosen.id;
  details.overrule('list');
  picking.value = false;
}

/** Opened from task detail: the task and side a new or chosen task is linked to. */
const link = computed(() => {
  const opened = shown.value;
  return opened?.kind === 'linked' ? { taskId: opened.taskId, side: opened.side } : null;
});
/** Whether it's linked as hard or soft. It stays while the dialog does, for the next task too. */
const linkKind = ref<LinkKind>('hard');
/** Opened to convert a subtask: the original task and the subtask, or null. */
const converted = computed(() => {
  const opened = shown.value;
  return opened?.kind === 'fromSubtask'
    ? { taskId: opened.taskId, subtaskId: opened.subtaskId }
    : null;
});
/** Whether the task can repeat: not one that is linked, as a converted subtask is too. */
const repeatable = computed(() => link.value === null && converted.value === null);
/** The line saying what is being converted, or null. */
const converting = computed(() =>
  converted.value === null
    ? null
    : t('create.convertingSubtask', {
        title: device.value?.tasks.get(converted.value.taskId)?.title ?? '',
      }),
);
/** What the dialog says it links to: its name and heading (wide screens), or a line (phones). */
const linkedTo = computed(() => {
  if (link.value === null) return null;
  const title = device.value?.tasks.get(link.value.taskId)?.title ?? '';
  return link.value.side === 'prerequisite'
    ? {
        heading: t('create.addingPrerequisite', { title }),
        line: t('create.prerequisiteOf', { title }),
      }
    : {
        heading: t('create.addingPostrequisite', { title }),
        line: t('create.postrequisiteOf', { title }),
      };
});

// Recomputed as the title changes, and on every change the controller announces: tasks changing,
// and the search index finishing a large batch (searches made before then scan titles only).
const hits = computed(() => {
  void state.value;
  return ready.value === null
    ? []
    : ready.value.search.titles(details.reading.value.title, MATCHES_COUNTED);
});
const duplicates = computed<DuplicatesView>(() => {
  if (device.value === null) return { rows: [], total: 0, more: 0 };
  const limit = phone.value ? MATCHES_SHOWN.phone : MATCHES_SHOWN.wide;
  return duplicateRows(hits.value, device.value, limit);
});
/** Linking: which matches can't be linked, and why. Only those shown are checked. */
const candidates = computed<{
  side: LinkSide;
  disabled: ReadonlyMap<Id, LinkRejection['code'] | null>;
} | null>(() => {
  const opened = shown.value;
  if (opened?.kind !== 'linked' || ready.value === null || device.value === null) return null;
  const rows = new Set(duplicates.value.rows.map((row) => row.taskId));
  const checked = linkCandidates(
    hits.value.filter((hit) => rows.has(hit.taskId)),
    opened,
    device.value,
    ready.value.me,
  );
  return {
    side: opened.side,
    disabled: new Map(checked.map((candidate) => [candidate.taskId, candidate.disabled])),
  };
});

const keepOpen = computed(() => settings.value.keepCreateOpen);

async function setKeepOpen(value: boolean): Promise<void> {
  settingError.value = await changeSettings(controller, [{ field: 'keepCreateOpen', value }]);
}

const titleBox = ref<InstanceType<typeof TitleBox> | null>(null);
const notesInput = ref<QInput | null>(null);

function focusTitle(): void {
  titleBox.value?.focus();
}

/** Enter adds the task; Shift+Enter moves to the notes, as Tab does. */
function onTitleEnter(event: KeyboardEvent): void {
  if (event.shiftKey) {
    notesInput.value?.focus();
    return;
  }
  void submit();
}

async function submit(): Promise<void> {
  if (listId.value === null) return;
  // Several lists or tags have a name typed: the menu opens there, and nothing is added yet.
  const isWaiting = details.askWhich();
  // Focus stays in the box (the phone's ↑ and Add would take it), ready for the next task.
  focusTitle();
  if (isWaiting) return;
  const { parts, title } = details.reading.value;
  const added = picked.value;
  const { values, repeat } = showing.value;
  picked.value = noDates();
  const chosen = chosenTags.take();
  const tags = withTypedTags(chosen, parts);
  const list = typedList(parts);
  const from = converted.value;
  const result = await entry.submit(title, {
    listId: list !== null && 'id' in list ? list.id : listId.value,
    ...(list !== null && 'create' in list ? { newList: list.create } : {}),
    // The new task is a prerequisite of the original.
    link: from === null ? link.value : { taskId: from.taskId, side: 'prerequisite' },
    linkKind: linkKind.value,
    dates: createDateFields(values, timeZone.value),
    ...(tags === null ? {} : { tags }),
    ...(repeat === null
      ? {}
      : { repeat: { ...repeat, ctx: { now: Temporal.Now.instant(), timeZone: timeZone.value } } }),
    ...(from === null ? {} : { fromSubtask: from.subtaskId }),
  });
  // Not added: the dates come back with the title, unless new ones were set meanwhile.
  if (
    result !== 'created' &&
    Object.keys(createDateFields(picked.value.values, timeZone.value)).length === 0 &&
    picked.value.repeat === null
  ) {
    picked.value = added;
  }
  if (result !== 'created') chosenTags.restore(chosen);
  // Converting is one task: the dialog closes, whatever the keep-open setting says.
  if (result === 'created' && (!keepOpen.value || from !== null)) close();
}

/**
 * Once closed, Quasar puts focus back on what opened the dialog. If that has left the page (the
 * empty state's + Add task, gone once the first task is added), focus would be lost: it goes to
 * the first link on the page (the first task), or the page itself. Not if focus is elsewhere
 * already, e.g. in task detail after choosing a match.
 */
function onHidden(): void {
  const active = document.activeElement;
  if (active !== null && active !== document.body) return;
  returnFocus(opener, () => {
    const main = document.querySelector<HTMLElement>('main');
    if (main !== null && !main.hasAttribute('tabindex')) main.setAttribute('tabindex', '-1');
    return [document.querySelector<HTMLElement>('main a[href]'), main];
  });
  opener = null;
}

function close(): void {
  picking.value = false;
  dialog.close();
}

/**
 * Opens a possible duplicate in task detail instead of creating a task; from task detail, links
 * it instead, then stays open for the next or closes, as after creating one.
 */
async function choose(taskId: Id): Promise<void> {
  const current = ready.value;
  if (link.value !== null) {
    if (current === null) return;
    const result = await linkTask(
      current.undo,
      current.replica,
      link.value,
      taskId,
      linkKind.value,
    );
    if (!result.ok) {
      entry.error = errorKey(result.rejection.code);
      return;
    }
    if (!keepOpen.value) {
      close();
      return;
    }
    entry.reset();
    focusTitle();
    return;
  }
  close();
  await nextTick();
  await router.push({
    query: withDialog(route.query, { kind: 'task', taskId }),
    state: openedState(),
  });
}
</script>

<style scoped>
.create {
  /* For the resize observer inside it. */
  position: relative;
}

.create.wide {
  width: 560px;
  max-width: 90vw;
}

/* On phones, the sheet and the matches above it fill the width; the dialog's own padding goes. */
.create.phone {
  max-width: 100vw;
}

.chip-bar {
  gap: 4px;
}

.chips {
  gap: 8px;
  padding: 10px 0;
}

/* The chips keep their size. */
.chips > * {
  flex: none;
  max-width: min(14rem, 100%);
}

/* Beside the first line of chips, however many there are. */
.chip-bar.items-start > .q-btn {
  margin-top: 8px;
}

/* On phones: one line, which fades out where there are more chips instead of having a scrollbar. */
.scroll-x {
  --fade: 36px;
  --fade-start: 0px;
  --fade-end: 0px;
  overflow-x: auto;
  scrollbar-width: none;
  /* A chip scrolled to clears the fade. */
  scroll-padding-inline: var(--fade);
  mask-image: linear-gradient(
    to right,
    transparent,
    #000 var(--fade-start),
    #000 calc(100% - var(--fade-end)),
    transparent
  );
}

.fade-start {
  --fade-start: var(--fade);
}

.fade-end {
  --fade-end: var(--fade);
}

/* As the outlined chips beside it, with room for its ✕. */
.chosen-tag {
  border: 1px solid currentColor;
  border-radius: 28px;
  padding: 0 2px 0 10px;
}

/* Typed in the title, as TypedChip.vue has the others. */
.chosen-tag.typed {
  border-color: var(--q-primary);
}

/* Under the box, as in the wireframes. */
.wide-menu {
  max-width: 340px;
  border: 1px solid rgb(128 128 128 / 40%);
  border-radius: 8px;
}

/* At least 24 px to tap (WCAG 2.2). */
.remove-tag {
  min-width: 24px;
  min-height: 24px;
}

/* The line naming the task it links to, over the box, as in the wireframes. */
.linked-to {
  padding: 2px 4px 0;
}
</style>
