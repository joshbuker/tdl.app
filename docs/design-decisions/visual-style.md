# Visual style: Quasar, lightly tuned, until the flows are settled

## Context

Quasar's default look is Material 2. Quasar 2 doesn't support Material 3, and its maintainers say that would need Quasar v3, which has no timeline. Material, Apple's guidelines and Fluent are each native to one platform family, while TDL App ships on the web, Android and desktop. The author doesn't treat Google's design guidance as an authority. Attempt #3 used Quasar's default Material look. Findings are in [UI and UX research](../ui-ux-research.md).

How the app should look depends on its flows: which screens exist, what each needs, and which buttons and controls they use. Choosing a look before those are settled means designing for screens that will change.

## Decision

- **While features are built, use Quasar's components, lightly tuned toward the wireframes' look** (decided 2026-12-22): a dark, flat look with one accent colour, a header that matches the page rather than a coloured bar, and flat, compact fields and buttons. The tuning goes only through Quasar's brand colours, Sass variables and component props, never custom CSS on Quasar's classes. The accent is the wireframes' blue, adjusted per theme so it keeps 4.5:1 as text (`primary`); filled buttons use a deeper blue (`secondary`), since white text on the dark theme's brighter accent wouldn't keep 4.5:1. Layout follows the wireframes. Effort still goes mainly into flows, behavior and accessibility (see [Accessibility: WCAG 2.2 AA](accessibility-wcag-aa.md)).
- **Later, TDL App gets its own visual style**, chosen by iterating on mock-ups once the UX and features are settled, **as long as it stays cheap to maintain**:
  - Style through Quasar's Sass variables and our own CSS custom properties (design tokens for colour, type, spacing, radii and elevation), defined in one place.
  - Set component defaults (e.g. flat buttons without all-caps or ripple) in a small set of thin wrapper components, because Quasar can't set props globally.
  - Don't override Quasar's internal class names or DOM structure, don't fork components, and don't add a second component library. These break on Quasar upgrades.
  - If a look would need any of those, change the look rather than fight Quasar.

## Alternatives considered

- **Quasar's untouched default** (blue toolbar, outlined fields, Material 2): what plan 1a was first built with. Next to the wireframes it looked clunky, so it was tuned instead.

- **Choose the look now** (mock-ups of calm, dense and warm directions were started on 2026-11-30): stopped, because the look depends on flows that aren't designed yet.
- **Quasar's Material look for good, themed with our colours and fonts:** the least work, but it looks like Android everywhere, desktop included. Still possible if the later style work finds no reason to go further.
- **Material 3 tokens applied by hand,** with Google's colour library: more work, and it ties the look to Google's design language.

## Consequences

- Screens are built from plain Quasar components, so the tuning and any later restyle touch tokens and, where defaults differ, swaps in wrapper components.
- Accessibility can't wait for the style: contrast, focus and target sizes are checked on the tuned look now, and again when the style changes.
