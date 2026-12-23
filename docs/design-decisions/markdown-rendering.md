# Markdown rendering: markdown-it

## Context

Task notes and link reasons are markdown (CommonMark), shown formatted, with clickable links ([Edit a task](../features/tasks/edit-task.md), [Link tasks](../features/dependencies/link-tasks.md)). Notes run to 100,000 characters and are shared between users, so what one person writes is rendered on another's device: the rendering must never run their markup or open a dangerous link, and hostile text must not freeze the app. Rendering happens on the client, offline, on web, Electron and Android.

Plan 1b evaluated the candidates on 2026-12-23, per `CLAUDE.md`, by desk research only (registry figures, GitHub source, security advisories and issue trackers; nothing was installed or run). Speed was judged from published advisories and issues, not measured; it is investigated only if it shows up in practice (decided by the author, 2026-12-23).

| Library | Weekly downloads | Stars | Forks | Contributors | Advisories (ever) | Raw HTML by default | Dangerous links by default | Notes |
| --- | ---: | ---: | ---: | ---: | ---: | --- | --- | --- |
| **markdown-it** | 42.8M | 22,091 | 1,861 | 92 | 8 | Escaped (`html: false` default) | Deny-list (`javascript`, `vbscript`, `file`, `data`) | CommonMark; token stream; fixes advisories within days |
| marked | 149.6M | 37,379 | 3,984 | 100+ | 13 | Passed through | Passed through | Not fully CommonMark; needs a sanitiser |
| micromark / mdast-util-from-markdown | 110M (mostly through remark) | 2,250 / 300 | 110 / 32 | 20 / 6 | 0 | Encoded / left as `html` nodes | Allow-list / none (raw URLs in the tree) | 100% CommonMark, but 7+ open, unanswered quadratic-time issues (e.g. #281: 128 KB takes 32 s) |
| remark + rehype-sanitize | 95M / 25M | 9,059 / 225 | 385 / – | 100+ / 4 | 0 | Removed by the sanitiser | Schema allow-list | micromark underneath; HTML string; 4–5 packages |
| commonmark.js | 1.3M | 1,574 | 236 | 49 | 0 | `safe` option | `safe` option | No release since 2024; separate types |
| DOMPurify (sanitiser) | 112M | 17,605 | – | 100+ | 35 | – | – | Several 2026 bypasses; not used |
| snarkdown, md4w, Vue wrappers | ≤0.2M | – | – | – | – | – | – | Abandoned, single maintainer, or barely used |

## Decision

- **markdown-it** (chosen by the author on 2026-12-23, "for now") for notes and link reasons.
- **Version:** 15.2.1, pinned exactly and let through the 7-day release-age gate by name (`minimumReleaseAgeExclude`; decided by the author on 2026-12-23, to drop the workaround 15.1.0 would need). 15.2.1 fixes GHSA-fr4w-pm8g-6jv6 (nested images with nested brackets: 64 KB took about 5 s); its changes from 15.1.0 were read before installing (parser fixes only). The exception is removed on 2026-12-30, when 15.2.1 is 7 days old ([Version pins](../../PINS.md)).
- **Settings:** `html: false`, `typographer: false`, `linkify: true` so bare web addresses become links, and `breaks: true` so a single typed line break shows as one (decided by the author on 2026-12-23, as what most people expect; strict CommonMark would show it as a space). Tables and strikethrough are turned off, leaving CommonMark plus linkify. markdown-it's nesting limit stays at its default (100). linkify-it 6 links addresses with a scheme (`https://…`) and email addresses; `www.` addresses link too, as `http://` (ruling R11, 2026-12-23), through a narrow linkify rule for hosts starting with `www.`, still checked by our allow-list. linkify-it's `fuzzyLink` stays off, since it would also link words like `notes.md` or `example.com`.
- **No HTML string.** Our own renderer walks markdown-it's token stream into Vue VNodes; no `v-html`, no `innerHTML`, no sanitiser. Raw HTML shows as text; images show their alt text.
- **Our own link allow-list.** markdown-it's `validateLink` is a deny-list, so it is replaced: `new URL(raw)` with no base, accept only `http:`, `https:` and `mailto:`, render the parsed `href`. Relative and `//host` links render as text. Links open with `target="_blank"` and `rel="noopener noreferrer nofollow ugc"`. On the desktop, the main process hands only `http:`, `https:` and `mailto:` links to the system (`externalLink` in `src-electron/trusted-sender.ts`); on Android, Capacitor hands any address outside the app to the system's browser or mail app.
- **Backstops:** a render depth limit of 32; markdown-it drops content nested past its own limit, so when any token reaches it the whole text shows as one plain paragraph; notes and link reasons over 20,000 characters show a preview with "Show all"; written tests for each known hostile input class with a generous time budget.
- **Behind one module and one component** (`display/markdown.ts`, a pure function from text to a tree of allowed tags, and `NoteText.vue`, which turns the tree into elements), so the library can be swapped without touching screens. A `vue/no-v-html` lint rule and a test that the renderer files never set HTML guard it.
- **Task detail** shows notes formatted and edits them as text: clicking them (not on a link) or Edit notes opens the text box, and leaving it shows them formatted again. Empty notes show the text box straight away. Link reasons show inline under their task.

## Alternatives considered

- **marked: a serious contender if the markdown library is ever revisited** (noted by the author on 2026-12-23). The most used and most starred, with four maintainers. Ruled out for now because it passes raw HTML and `javascript:` links through by default, isn't fully CommonMark, and has had 13 advisories, so it would need a sanitiser or a token walker with the same allow-list.
- **micromark (`mdast-util-from-markdown`) with our own renderer:** the first recommendation before the desk research. Zero advisories and fully CommonMark, but seven or more open, unanswered quadratic-time issues with no released fix, and its README says it isn't hardened against unclosed links and emphasis.
- **remark + rehype-sanitize:** micromark underneath, so the same speed issues, plus an HTML string and more packages.
- **A sanitiser (DOMPurify) as the defence:** 35 advisories, several of them 2026 bypasses; not needed when no HTML string is built.
- **commonmark.js:** the reference implementation, but no release since 2024 and no edge over markdown-it.
- **Plain text for v1:** simplest, but the spec asks for formatted notes with clickable links.

## Consequences

- **The link allow-list is ours,** so a mistake there would be our own security bug. The renderer's tests cover the cases in the evaluation (encoded schemes, mixed case, control characters, references, autolinks, raw HTML, images, titles).
- **Its argument parser's licence:** markdown-it 15 depends on argparse 3, licensed `PSF-2.0` (the Python Software Foundation licence, the core of the already allowed `Python-2.0`, and GPL-compatible), so `licence-policy.json` allows it. Only markdown-it's command-line tool uses it.
- **One npm publisher.** markdown-it has 92 contributors but one person publishes it; watch its advisories, and fall back to marked behind the same component if it stalls.
- **The release-age exception goes on 2026-12-30,** a next step in [Open items](../open-items.md): remove markdown-it from `minimumReleaseAgeExclude` and use a caret range.
- **Advisory cadence:** markdown-it had about one quadratic-time finding a month in 2026, each fixed within days; updates arrive a week later through the release-age gate.
