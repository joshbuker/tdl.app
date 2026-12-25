import type { RouteRecordRaw } from 'vue-router';
import MainLayout from '@/layouts/MainLayout.vue';
import BrowsePage from '@/pages/BrowsePage.vue';
import CouldntSyncPage from '@/pages/CouldntSyncPage.vue';
import ErrorNotFound from '@/pages/ErrorNotFound.vue';
import IndexPage from '@/pages/IndexPage.vue';
import InvitationsPage from '@/pages/InvitationsPage.vue';
import LoginPage from '@/pages/LoginPage.vue';
import PlaceholderPage from '@/pages/PlaceholderPage.vue';
import PresetPage from '@/pages/PresetPage.vue';
import SettingsPage from '@/pages/SettingsPage.vue';
import SignUpPage from '@/pages/SignUpPage.vue';
import TrashPage from '@/pages/TrashPage.vue';
import { isPlaceholderKey, PLACEHOLDERS } from '@/shell/placeholders.ts';

// Pages are imported, not loaded when first opened, so that once the app has loaded every page
// opens offline too (docs/features/app/offline.md).
// Pages are open only when logged in, unless their meta says `public` (see guards.ts).
const routes: RouteRecordRaw[] = [
  {
    path: '/',
    component: MainLayout,
    children: [
      // The guard sends the home page where the app opens (the start setting).
      { path: '', component: IndexPage, meta: { home: true } },
      { path: 'presets/:presetId/:page', component: PresetPage, props: true },
      // The slice's address of a list: the guard sends it to the list's preset.
      { path: 'lists/:listId', component: IndexPage, meta: { listRedirect: true } },
      { path: 'browse', component: BrowsePage },
      {
        path: 'placeholder/:key',
        component: PlaceholderPage,
        props: (route) => {
          const key = String(route.params.key);
          return isPlaceholderKey(key) ? PLACEHOLDERS[key] : { labelKey: null, plan: null };
        },
      },
      // A task's link: the guard opens the task's dialog over the page the app opens on.
      { path: 'tasks/:taskId', component: IndexPage, meta: { taskRedirect: true } },
      { path: 'couldnt-sync', component: CouldntSyncPage },
      { path: 'trash', component: TrashPage },
      { path: 'invitations', component: InvitationsPage },
      // The slice's Devices page is now part of Settings → Account.
      { path: 'settings/devices', redirect: '/settings/account' },
      {
        path: 'settings/:category?',
        component: SettingsPage,
        props: (route) => ({
          category: typeof route.params.category === 'string' ? route.params.category : null,
        }),
      },
      // Only for logged-out users: the guard takes a logged-in user to their tasks.
      { path: 'login', component: LoginPage, meta: { public: true, guest: true } },
      { path: 'signup', component: SignUpPage, meta: { public: true, guest: true } },
    ],
  },

  // Always leave this as last one
  { path: '/:catchAll(.*)*', component: ErrorNotFound },
];

export default routes;
