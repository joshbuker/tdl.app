# Visual style: Quasar's default until the flows are settled

## Context

Quasar's default look is Material 2. Quasar 2 doesn't support Material 3, and its maintainers say that would need Quasar v3, which has no timeline. Material, Apple's guidelines and Fluent are each native to one platform family, while TDL App ships on the web, Android and desktop. The author doesn't treat Google's design guidance as an authority. Attempt #3 used Quasar's default Material look. Findings are in [UI and UX research](../ui-ux-research.md).

How the app should look depends on its flows: which screens exist, what each needs, and which buttons and controls they use. Choosing a look before those are settled means designing for screens that will change.

## Decision

- **While features are built, use Quasar's default look and feel.** Effort goes into flows, behavior and accessibility (see [Accessibility: WCAG 2.2 AA](accessibility-wcag-aa.md)). Small touches that make a screen clearer or nicer are fine as needed, through Quasar's own props and Sass variables.
- **Later, TDL App gets its own visual style**, chosen by iterating on mock-ups once the UX and features are settled, **as long as it stays cheap to maintain**:
  - Style through Quasar's Sass variables and our own CSS custom properties (design tokens for colour, type, spacing, radii and elevation), defined in one place.
  - Set component defaults (e.g. flat buttons without all-caps or ripple) in a small set of thin wrapper components, because Quasar can't set props globally.
  - Don't override Quasar's internal class names or DOM structure, don't fork components, and don't add a second component library. These break on Quasar upgrades.
  - If a look would need any of those, change the look rather than fight Quasar.

## Alternatives considered

- **Choose the look now** (mock-ups of calm, dense and warm directions were started on 2026-11-30): stopped, because the look depends on flows that aren't designed yet.
- **Quasar's Material look for good, themed with our colours and fonts:** the least work, but it looks like Android everywhere, desktop included. Still possible if the later style work finds no reason to go further.
- **Material 3 tokens applied by hand,** with Google's colour library: more work, and it ties the look to Google's design language.

## Consequences

- Screens are built from plain Quasar components, so restyling later touches tokens and, where defaults differ, swaps in wrapper components.
- Accessibility can't wait for the style: contrast, focus and target sizes are checked on Quasar's defaults now, and again when the style changes.
