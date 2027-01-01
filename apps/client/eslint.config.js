import js from '@eslint/js';
import globals from 'globals';
import pluginVue from 'eslint-plugin-vue';
import pluginVueI18n from '@intlify/eslint-plugin-vue-i18n';
import pluginQuasar from '@quasar/app-vite/eslint';
import { defineConfigWithVueTs, vueTsConfigs } from '@vue/eslint-config-typescript';
import prettierSkipFormatting from '@vue/eslint-config-prettier/skip-formatting';

export default defineConfigWithVueTs(
  {
    /**
     * Ignore the following files.
     * Please note that pluginQuasar.configs.recommended() already ignores
     * the "node_modules" folder for you (and all other Quasar project
     * relevant folders and files).
     *
     * ESLint requires "ignores" key to be the only one in this object
     */
    // ignores: []
  },

  pluginQuasar.configs.recommended(),
  js.configs.recommended,

  /**
   * https://eslint.vuejs.org
   *
   * pluginVue.configs.base
   *   -> Settings and rules to enable correct ESLint parsing.
   * pluginVue.configs[ 'flat/essential']
   *   -> base, plus rules to prevent errors or unintended behavior.
   * pluginVue.configs["flat/strongly-recommended"]
   *   -> Above, plus rules to considerably improve code readability and/or dev experience.
   * pluginVue.configs["flat/recommended"]
   *   -> Above, plus rules to enforce subjective community defaults to ensure consistency.
   */
  pluginVue.configs['flat/essential'],

  {
    files: ['**/*.ts', '**/*.vue'],
    rules: {
      '@typescript-eslint/consistent-type-imports': ['error', { prefer: 'type-imports' }],
    },
  },
  // https://github.com/vuejs/eslint-config-typescript
  vueTsConfigs.recommendedTypeChecked,

  {
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',

      globals: {
        ...globals.browser,
        ...globals.node, // SSR, Electron, config files
        process: 'readonly', // process.env.*
        ga: 'readonly', // Google Analytics
        cordova: 'readonly',
        Capacitor: 'readonly',
        chrome: 'readonly', // BEX related
        browser: 'readonly', // BEX related
      },
    },

    // add your custom rules here
    rules: {
      'prefer-promise-reject-errors': 'off',
      // slots use the "#" shorthand everywhere, as in the Quasar docs
      'vue/v-slot-style': ['warn', 'shorthand'],
      // Text other people write (notes, link reasons) is never turned into HTML: NoteText.vue builds
      // elements from a checked tree (docs/design-decisions/markdown-rendering.md).
      'vue/no-v-html': 'error',

      // allow debugger during development only
      'no-debugger': process.env.NODE_ENV === 'production' ? 'error' : 'off',
    },
  },

  // https://eslint-plugin-vue-i18n.intlify.dev
  pluginVueI18n.configs.recommended,
  {
    files: ['**/*.json'],
    extends: [vueTsConfigs.disableTypeChecked],
  },
  {
    rules: {
      '@intlify/vue-i18n/no-missing-keys': 'error',
      // Keys built from codes (errors.<code>, status.<status>, share.roles.<role>, presets.<preset>,
      // pages.<page>, empty.<preset> named by preset-display.ts, and couldntSync.setting, named by
      // sync-display.ts as SETTING_TITLE_KEY) are checked by
      // src/i18n/keys.test.ts; the nav.*, layout.lists, layout.newList and placeholders.* keys named only in src/shell/*.ts by its tests;
      // settings.categories.*, settings.device.* and the choices' names (SETTING_CHOICES), and settings.navigation.unknown*, tagName and savedName, named by
      // settings-display.ts, by keys.test.ts; share.you, share.someone, history.byYou and
      // history.byOther, named by sharing-display.ts, by keys.test.ts; activity.* and the other history.*
      // keys, named by display/activity/ (ACTIVITY_KEYS, SECTION_KEYS), by keys.test.ts; the rule texts'
      // repeat.* keys (listed one by one, so the picker's own are still checked), named by
      // display/recurrence-text.ts (RECURRENCE_KEYS), by keys.test.ts; undo.*, notices.noAccount and notices.defaultListNotDeleted,
      // named by shell/notices.ts (NOTICE_KEYS), by keys.test.ts; listStyle.colorInvalid, named by
      // forms/list-style.ts, by keys.test.ts; create.cantLink.*, named by create-display.ts
      // (CANT_LINK_KEYS), by keys.test.ts; closeWarning.*, read by the Electron main process from
      // the JSON itself; commands.*, named by shell/commands.ts, by its
      // test; list.deadline, .deadlineImplied, .overdue and .overdueImplied, named by
      // display/row-dates.ts, by its test; search's group headings, named by display/search-display.ts, by its test; dates.*, named
      // by display/date-text.ts, by its test; datePicker.title, .quick, .none and .unit, named by
      // template strings in DatePicker.vue; datePicker.repeat.quick.*, .range, .on and .onThe, named
      // by forms/repeat-picker.ts (REPEAT_MENU_KEYS), and datePicker.typed.repeat, named by
      // forms/date-picker.ts (TYPED_REPEAT_KEY), by keys.test.ts; task.schedule and .deadline, named by the date
      // kinds in TaskDates.vue; notices.linkKept, .titleNotSaved, .restored, .restoredCount and .restoredWithList, by NOTICE_KEYS; trash.you,
      // .someone and .cantRestore*, named by display/trash-display.ts, and trash.groups.*, named
      // by group key in TrashPage.vue, by keys.test.ts; task.notSavedInTrash, named by
      // display/task-detail-display.ts (NOT_SAVED_IN_TRASH_KEY), by keys.test.ts; quickFilters.*, named by
      // display/filter-display.ts (FILTER_KEYS), by keys.test.ts; sorts.*, named by
      // display/sort-display.ts (SORT_TEXT_KEYS), by keys.test.ts; advancedFilter.*, named by
      // display/advanced-filter-display.ts (ADVANCED_FILTER_KEYS), by keys.test.ts;
      // titleParts.*, named by display/title-parts.ts (TITLE_PART_KEYS), by keys.test.ts; what a tree row's
      // name says, in display/tree-display.ts (TREE_ROW_KEYS), by keys.test.ts.
      '@intlify/vue-i18n/no-unused-keys': [
        'error',
        {
          extensions: ['.ts', '.vue'],
          ignores: [
            '/^activity\\./',
            '/^errors\\./',
            '/^dates\\./',
            '/^datePicker\\.(title|quick|none|unit)\\./',
            '/^datePicker\\.repeat\\.(quick\\..+|range|on|onThe)$/',
            '/^datePicker\\.typed\\.repeat$/',
            '/^task\\.(schedule|deadline)$/',
            '/^(share\\.(you|someone)|history\\.(byYou|byOther))$/',
            '/^status\\./',
            '/^share\\.roles\\./',
            '/^couldntSync\\.setting$/',
            '/^presets\\./',
            '/^pages\\./',
            '/^empty\\.(inbox|today|upcoming|shared|all|list|tag)$/',
            '/^layout\\.(lists|newList)$/',
            '/^list\\.(deadline|deadlineImplied|overdue|overdueImplied)$/',
            '/^nav\\.(savedFilters|newSavedFilter|tags|newTag|invitations|trash|settings|editTabs|browse)$/',
            '/^placeholders\\.(showInGraph|comments|settings\\..+)$/',
            '/^listStyle\\.colorInvalid$/',
            '/^create\\.cantLink\\./',
            '/^quickFilters\\./',
            '/^sorts\\./',
            '/^advancedFilter\\./',
            '/^settings\\.(categories|device)\\./',
            '/^settings\\.navigation\\.(savedName|tagName|unknownList|unknownTag|unknownSaved)$/',
            '/^undo\\./',
            '/^history\\.subtask/',
            '/^history\\.(createTask|notes|completed|uncompleted|completedOccurrence|completedOccurrenceAt|completedForever|skipped|repeatSet|repeatStopped|linkChanged|other)$/',
            '/^repeat\\.(every|everyInline|count|dated|interval|weekdays|weekly|weeklyEvery|monthDay|monthLast|monthNth|yearly|after|atTime|(unit|units)\\.(day|week|month|year)|nth\\.(first|second|third|fourth|last)|ordinal\\.(one|two|few|other))$/',
            '/^commands\\./',
            '/^search\\.(recent|recentTasks|recentCommands|tasks|tasksCount|lists|tags|saved|commands|noTasks)$/',
            '/^notices\\.(noAccount|defaultListNotDeleted|linkKept|notCopied|restored|restoredCount|restoredWithList|tagsNotSaved|titleNotSaved)$/',
            '/^trash\\.(you|someone|cantRestoreList|cantRestoreTask|groups\\..+)$/',
            '/^task\\.notSavedInTrash$/',
            '/^closeWarning\\./',
            '/^titleParts\\./',
            '/^tree\\.(after|alsoTop|alsoUnder|alsoUnderMore|before|completed|idealAfterMore|nextUp|outside|scheduled|waiting)$/',
            '/^settings\\.(appearance\\.(themes|textScales|backgrounds|noticeDurations)|language\\.(timeFormats|weekStarts))\\./',
          ],
        },
      ],
    },
    settings: {
      'vue-i18n': {
        localeDir: './src/i18n/*.json',
        messageSyntaxVersion: '^11.0.0',
      },
    },
  },

  {
    files: ['e2e/**/*.ts', 'e2e-electron/**/*.ts'],
    rules: {
      // Playwright reads a fixture's dependencies from its destructured first parameter, even when empty.
      'no-empty-pattern': 'off',
    },
  },

  {
    files: ['src-pwa/sw/**/*.ts'],
    languageOptions: {
      globals: {
        ...globals.serviceworker,
      },
    },
  },

  prettierSkipFormatting,
);
