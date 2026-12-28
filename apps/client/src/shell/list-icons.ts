import {
  mdiInbox,
  mdiHome,
  mdiBriefcase,
  mdiCart,
  mdiBasket,
  mdiAirplane,
  mdiHeartPulse,
  mdiCash,
  mdiFlower,
  mdiPaw,
  mdiSchool,
  mdiDumbbell,
  mdiCar,
  mdiMusic,
  mdiCamera,
  mdiGift,
  mdiWrench,
  mdiAccountGroup,
  mdiLightbulbOn,
  mdiTarget,
  mdiSilverwareForkKnife,
  mdiCakeVariant,
  mdiBabyFaceOutline,
  mdiGamepadVariant,
  mdiBookOpenVariant,
  mdiCodeTags,
  mdiFormatListBulleted,
  mdiStar,
  mdiBell,
  mdiCalendarMonth,
  mdiLaptop,
  mdiPalette,
  mdiHammerScrewdriver,
  mdiBike,
  mdiCoffee,
  mdiBeach,
  mdiTree,
  mdiPill,
  mdiBankOutline,
  mdiMapMarker,
  mdiTag,
} from '@quasar/extras/mdi-v7';
import { DEFAULT_LIST_ICON, DEFAULT_TAG_ICON } from '@tdl/domain';

// The drawings of the list and tag icons (LIST_ICONS in @tdl/domain stores their names): MDI's SVG paths,
// which q-icon's `name` takes as they are. Imported one by one, so the build keeps only these.

const ICONS: Record<string, string> = {
  inbox: mdiInbox,
  home: mdiHome,
  briefcase: mdiBriefcase,
  cart: mdiCart,
  basket: mdiBasket,
  airplane: mdiAirplane,
  'heart-pulse': mdiHeartPulse,
  cash: mdiCash,
  flower: mdiFlower,
  paw: mdiPaw,
  school: mdiSchool,
  dumbbell: mdiDumbbell,
  car: mdiCar,
  music: mdiMusic,
  camera: mdiCamera,
  gift: mdiGift,
  wrench: mdiWrench,
  'account-group': mdiAccountGroup,
  'lightbulb-on': mdiLightbulbOn,
  target: mdiTarget,
  'silverware-fork-knife': mdiSilverwareForkKnife,
  'cake-variant': mdiCakeVariant,
  'baby-face-outline': mdiBabyFaceOutline,
  'gamepad-variant': mdiGamepadVariant,
  'book-open-variant': mdiBookOpenVariant,
  'code-tags': mdiCodeTags,
  'format-list-bulleted': mdiFormatListBulleted,
  star: mdiStar,
  bell: mdiBell,
  'calendar-month': mdiCalendarMonth,
  laptop: mdiLaptop,
  palette: mdiPalette,
  'hammer-screwdriver': mdiHammerScrewdriver,
  bike: mdiBike,
  coffee: mdiCoffee,
  beach: mdiBeach,
  tree: mdiTree,
  pill: mdiPill,
  'bank-outline': mdiBankOutline,
  'map-marker': mdiMapMarker,
  tag: mdiTag,
};

/** A list icon's SVG, for q-icon's `name`: the default icon for '' (none chosen) or a name not in the set. */
export function listIcon(name: string): string {
  return ICONS[name] ?? (ICONS[DEFAULT_LIST_ICON] as string);
}

/** A tag icon's SVG: as `listIcon`, with the tag icon as the default. */
export function tagIcon(name: string): string {
  return ICONS[name] ?? (ICONS[DEFAULT_TAG_ICON] as string);
}

/** An icon's name for people, e.g. 'heart pulse' for 'heart-pulse'. */
export function iconLabel(name: string): string {
  return name.replaceAll('-', ' ');
}
