import MarkdownIt from 'markdown-it';
import type { Token } from 'markdown-it';

// Notes and link reasons are markdown that other people write, so this turns it into a small tree
// of allowed tags and checked links, never into HTML (see docs/design-decisions/markdown-rendering.md).
// NoteText.vue builds the page from the tree.

export type MdNode =
  | { kind: 'text'; text: string }
  | { kind: 'element'; tag: MdTag; href?: string; start?: number; children: MdNode[] };
export type MdTag =
  | 'p'
  | 'h1'
  | 'h2'
  | 'h3'
  | 'h4'
  | 'h5'
  | 'h6'
  | 'blockquote'
  | 'ul'
  | 'ol'
  | 'li'
  | 'hr'
  | 'pre'
  | 'code'
  | 'em'
  | 'strong'
  | 'br'
  | 'a';

/** How deep the tree goes; anything deeper shows as its text. */
export const MAX_RENDER_DEPTH = 32;
/** How much of a note shows before "Show all". */
export const NOTE_PREVIEW_CHARS = 20_000;

const ALLOWED_PROTOCOLS = new Set(['http:', 'https:', 'mailto:']);

/** The allow-listed href, or null: new URL(raw) with no base; only http:, https:, mailto:; returns u.href. */
export function safeHref(raw: string): string | null {
  let url: URL;
  try {
    // No base, so relative and "//host" addresses throw instead of pointing into the app.
    url = new URL(raw);
  } catch {
    return null;
  }
  return ALLOWED_PROTOCOLS.has(url.protocol) ? url.href : null;
}

const parser = new MarkdownIt({
  html: false,
  typographer: false,
  linkify: true,
  // A line break typed in the text shows as one (the author's call: what most people expect).
  breaks: true,
});
// CommonMark plus bare web addresses: no tables or strikethrough.
parser.disable(['table', 'strikethrough']);
// "www." addresses link too, as http:. linkify-it's fuzzyLink stays off, since it would also link
// words like "notes.md"; this rule only matches a host that starts with "www.".
parser.linkify.add('www.', {
  validate: (text, pos, self) => {
    const validator = self.re.get_http_validator();
    const candidate = `//www.${text.slice(pos)}`;
    validator.lastIndex = 0;
    const length = (validator.exec(candidate)?.[0].length ?? 0) - '//www.'.length;
    return length > 0 ? length : 0;
  },
  normalize: (match) => {
    match.url = `http://${match.url}`;
  },
});
// markdown-it's own check is a deny-list; links that fail ours stay as their source text.
parser.validateLink = (url) => safeHref(url) !== null;

/** Each opening token's tag, by token type. Any other opening token adds no element. */
const BLOCK_TAGS: Record<string, MdTag> = {
  paragraph_open: 'p',
  blockquote_open: 'blockquote',
  bullet_list_open: 'ul',
  ordered_list_open: 'ol',
  list_item_open: 'li',
};
const INLINE_TAGS: Record<string, MdTag> = {
  em_open: 'em',
  strong_open: 'strong',
  link_open: 'a',
};
const HEADINGS = new Set<string>(['h1', 'h2', 'h3', 'h4', 'h5', 'h6']);

type Element = Extract<MdNode, { kind: 'element' }>;

/** Builds the tree from markdown-it's tokens, without recursion, so input depth can't overflow. */
class TreeBuilder {
  readonly root: MdNode[] = [];
  /** The open elements, innermost last; null for an opening token that adds no element. */
  private readonly open: (Element | null)[] = [];
  private depth = 0;
  /** Opening tokens past MAX_RENDER_DEPTH, whose content goes in as text. */
  private overflow = 0;

  private get children(): MdNode[] {
    for (let i = this.open.length - 1; i >= 0; i--) {
      const element = this.open[i];
      if (element != null) return element.children;
    }
    return this.root;
  }

  text(text: string): void {
    if (text === '') return;
    const children = this.children;
    const last = children.at(-1);
    if (last?.kind === 'text') last.text += text;
    else children.push({ kind: 'text', text });
  }

  /** An element with no children (hr, br), or its text past the depth limit. */
  empty(tag: 'hr' | 'br'): void {
    if (this.overflow > 0 || this.depth >= MAX_RENDER_DEPTH) {
      if (tag === 'br') this.text('\n');
      return;
    }
    this.children.push({ kind: 'element', tag, children: [] });
  }

  /** An element holding only text (code). */
  leaf(tag: 'code', text: string): void {
    this.openElement(tag);
    this.text(text);
    this.close();
  }

  openElement(tag: MdTag | null, attributes: { href?: string; start?: number } = {}): void {
    if (this.overflow > 0) {
      this.overflow++;
      return;
    }
    if (tag === null) {
      this.open.push(null);
      return;
    }
    if (this.depth >= MAX_RENDER_DEPTH) {
      this.overflow++;
      return;
    }
    const element: Element = { kind: 'element', tag, ...attributes, children: [] };
    this.children.push(element);
    this.open.push(element);
    this.depth++;
  }

  close(): void {
    if (this.overflow > 0) {
      this.overflow--;
      return;
    }
    const element = this.open.pop();
    if (element != null) this.depth--;
  }
}

/** Opening tokens are open in pairs: a closing token always closes what its pair opened. */
function blockTag(token: Token): MdTag | null {
  // A tight list's paragraphs are hidden: their text sits in the list item.
  if (token.hidden) return null;
  if (token.type === 'heading_open') return HEADINGS.has(token.tag) ? (token.tag as MdTag) : 'p';
  return BLOCK_TAGS[token.type] ?? null;
}

/** An image's alt text: its children's text, images inside it included, without recursion. */
function altText(token: Token): string {
  let text = '';
  const stack: Token[][] = [[...(token.children ?? [])].reverse()];
  while (stack.length > 0) {
    const next = stack.at(-1)!.pop();
    if (next === undefined) {
      stack.pop();
      continue;
    }
    if (next.type === 'image') stack.push([...(next.children ?? [])].reverse());
    else if (next.type === 'softbreak' || next.type === 'hardbreak') text += '\n';
    else if (next.nesting === 0) text += next.content;
  }
  return text;
}

function addInline(builder: TreeBuilder, tokens: Token[]): void {
  for (const token of tokens) {
    switch (token.type) {
      case 'text':
      case 'html_inline':
        builder.text(token.content);
        break;
      case 'softbreak': // breaks: true
      case 'hardbreak':
        builder.empty('br');
        break;
      case 'code_inline':
        builder.leaf('code', token.content);
        break;
      case 'image':
        builder.text(altText(token));
        break;
      case 'link_open': {
        // Checked again here, and the parsed form is what's shown.
        const href = safeHref(String(token.attrGet('href') ?? ''));
        if (href === null) builder.openElement(null);
        else builder.openElement('a', { href });
        break;
      }
      default:
        if (token.nesting === 1) builder.openElement(INLINE_TAGS[token.type] ?? null);
        else if (token.nesting === -1) builder.close();
        else builder.text(token.content);
    }
  }
}

function addBlocks(builder: TreeBuilder, tokens: Token[]): void {
  for (const token of tokens) {
    switch (token.type) {
      case 'inline':
        addInline(builder, token.children ?? []);
        break;
      case 'fence':
      case 'code_block':
        // A fence's language (token.info) is left out.
        builder.openElement('pre');
        builder.leaf('code', token.content);
        builder.close();
        break;
      case 'hr':
        builder.empty('hr');
        break;
      case 'ordered_list_open': {
        const start = Number(token.attrGet('start') ?? 1);
        builder.openElement('ol', Number.isSafeInteger(start) && start !== 1 ? { start } : {});
        break;
      }
      case 'html_block':
        builder.openElement('p');
        builder.text(token.content);
        builder.close();
        break;
      default:
        if (token.nesting === 1) builder.openElement(blockTag(token));
        else if (token.nesting === -1) builder.close();
        else builder.text(token.content);
    }
  }
}

/** Link reasons: each block's inline content, with a line break between blocks. */
function addFlattened(builder: TreeBuilder, tokens: Token[]): void {
  let started = false;
  const separate = (): void => {
    if (started) builder.empty('br');
    started = true;
  };
  for (const token of tokens) {
    switch (token.type) {
      case 'inline':
        separate();
        addInline(builder, token.children ?? []);
        break;
      case 'fence':
      case 'code_block':
        separate();
        builder.leaf('code', token.content.replace(/\n$/, ''));
        break;
      case 'html_block':
        separate();
        builder.text(token.content);
        break;
      default:
      // Block containers and rules add nothing; their inline content still shows.
    }
  }
}

/** Whether any token is nested as deep as markdown-it goes, so something past it was dropped. */
function reachesNestingLimit(tokens: Token[]): boolean {
  const limit = (parser.options.maxNesting ?? 100) - 1;
  return tokens.some(
    (token) => token.level >= limit || (token.children ?? []).some((child) => child.level >= limit),
  );
}

/** The first `maxChars` code units, without splitting a character made of two. */
function cut(source: string, maxChars: number): string {
  if (source.length <= maxChars) return source;
  const end = /[\uD800-\uDBFF]/.test(source.charAt(maxChars - 1)) ? maxChars - 1 : maxChars;
  return source.slice(0, end);
}

/** Parses markdown into a safe tree. `inline` flattens blocks (for link reasons). */
export function renderMarkdown(
  source: string,
  options: { inline?: boolean; maxChars?: number } = {},
): { nodes: MdNode[]; truncated: boolean } {
  const truncated = options.maxChars !== undefined && source.length > options.maxChars;
  const text = options.maxChars === undefined ? source : cut(source, options.maxChars);
  const tokens = parser.parse(text, {});
  // markdown-it drops whatever is nested past its limit, so then the whole text shows plain.
  if (reachesNestingLimit(tokens)) {
    const plain: MdNode = { kind: 'text', text };
    return {
      nodes: options.inline === true ? [plain] : [{ kind: 'element', tag: 'p', children: [plain] }],
      truncated,
    };
  }
  const builder = new TreeBuilder();
  if (options.inline === true) addFlattened(builder, tokens);
  else addBlocks(builder, tokens);
  return { nodes: builder.root, truncated };
}
