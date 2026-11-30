# Own visual style on Quasar

## Context

Quasar's default look is Material 2. Quasar 2 doesn't support Material 3, and its maintainers say that would need Quasar v3, which has no timeline. Material, Apple's guidelines and Fluent are each native to one platform family, while TDL App ships on the web, Android and desktop. The author doesn't treat Google's design guidance as an authority. Attempt #3 used Quasar's default Material look. Findings are in [UI and UX research](../ui-ux-research.md).

## Decision

TDL App has **its own visual style**, built on Quasar's components, **as long as it stays cheap to maintain**:

- Style through Quasar's Sass variables and our own CSS custom properties (design tokens for colour, type, spacing, radii and elevation), defined in one place.
- Set component defaults (e.g. flat buttons without all-caps or ripple) in a small set of thin wrapper components, because Quasar can't set props globally.
- Don't override Quasar's internal class names or DOM structure, don't fork components, and don't add a second component library. These break on Quasar upgrades.
- If a look would need any of those, change the look rather than fight Quasar.

**The visual direction itself is still open:** it's chosen by iterating on wireframes and mock-ups (see [Open items](../open-items.md)).

## Alternatives considered

- **Quasar's Material look, themed with our colours and fonts:** the least work, but it looks like Android everywhere, desktop included.
- **Material 3 tokens applied by hand,** with Google's colour library: more work, and it ties the look to Google's design language.

## Consequences

- The wrapper components are the first UI work, and later screens use them rather than Quasar's components directly where a default differs.
- A move to Quasar v3, or away from Quasar, touches the tokens and wrappers rather than every screen.
