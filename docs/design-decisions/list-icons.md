# List icons: Material Design Icons

## Context

Each list has an icon, chosen from a predefined set (see [Lists](../features/organization/lists.md)). The icons appear at about 20 px in the sidebar and Browse, tinted with the list's colour, and at about 14 px on the list chips of task rows, often on the list's colour. The set must have an open licence that's compatible with AGPLv3 (see [Licence and pricing](licence-and-pricing.md)) and work the same on the web, Android and desktop.

Plan 1b compared seven sets, each drawing the same 28 list-style icons, on 2026-12-22. Three already ship with Quasar through `@quasar/extras`: Material Icons, Material Symbols and Material Design Icons (MDI). Lucide, Tabler and Phosphor would each be a new dependency.

## Decision

- **List icons come from Material Design Icons (MDI)** (chosen by the author on 2026-12-22, "fine for now"). They're used as SVG through `@quasar/extras/mdi-v7`, which the app already depends on, so this adds no dependency.
- **A curated set of about 40 icons**, chosen for what lists hold (home, work, shopping, travel and so on), plus one default icon. Lists store the icon's name, not its drawing, so changing the set later only needs a mapping from old names to new ones.
- **Tags use the same set** (see [Tags](../features/organization/tags.md)), so there is one icon picker and one mapping of names to drawings. `tag` is the icon of a tag that has none chosen, and lists can choose it too.
- **No brand icons.** MDI's icons are Apache-2.0, but its licence notes that some are redistributed under their own licences. The curated set leaves out logos and brand marks.

## Alternatives considered

- **Material Icons:** what the app's other icons use now, also through Quasar. Google stopped updating it in 2022, and it has fewer icons.
- **Material Symbols:** Material Icons' successor, still updated, through Quasar. A close second.
- **Lucide, Tabler, Phosphor:** well-maintained sets under MIT or ISC, but each is a new dependency. Lucide and Tabler are outline-only (Tabler has some filled icons), and thin outlines read less well at 14 px on a coloured chip. Phosphor has a filled weight.

## Consequences

- Revisit when TDL App gets its own visual style (see [Visual style](visual-style.md)), so that list icons and the app's other icons match.
- MDI v7 releases rarely. If a needed icon is missing, check Material Symbols first, since it also ships with Quasar.
