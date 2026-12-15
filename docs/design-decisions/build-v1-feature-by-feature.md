# Build v1 feature by feature, with placeholders

## Context

The thin slice proved sync, auth and sharing end to end. The rest of v1 is about 50 specs, mapped onto screens in the [screen map](../superpowers/specs/2026-12-15-screen-map-design.md). The author switches from Todoist once all of v1 is built, not feature by feature (see [Launch scope](launch-scope.md)), so the build order is about building well, not about being usable sooner. [Lessons from previous attempts](../lessons-from-previous-attempts.md) warns against building infrastructure for a long time before anything is visible.

## Decision

- **One group of related features at a time, end to end.** Each plan takes its features through the spec (settling its open questions and moving it to Specified), acceptance and unit tests, domain logic, sync and screens, as the slice did. The app works after every plan.
- **Placeholders block out what isn't built yet.** The first plan lays out the whole shell from the screen map: every sidebar entry, tab, Browse entry, Settings category, header control and menu item. Anything not built yet is a placeholder: visible where it will be, and saying it isn't built yet when used (e.g. Trash in the sidebar opens a "Not built yet" page). Each later plan replaces its placeholders.
- Placeholders are declared in one place, so they can be listed. A v1 release has none left.

## Alternatives considered

- **Layer by layer** (the domain and sync for every v1 field, then every screen): settles the data model once, but nothing is visible for a long time, and screen problems surface late.
- **Screen by screen,** following the map: screens share most of their features (dates appear in task detail, the List page, the Calendar and the create dialog), so plans would overlap.
- **Without placeholders,** adding entry points as features land: the layout shifts with every plan, and the screen map is only seen whole at the end.

## Consequences

- A later feature sometimes means reworking an earlier screen; placeholders keep that to filling in, rather than rearranging.
- The order is in the [v1 build order](../superpowers/specs/2026-12-15-v1-build-order-design.md).
