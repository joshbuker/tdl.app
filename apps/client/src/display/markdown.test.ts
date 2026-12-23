import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import {
  MAX_RENDER_DEPTH,
  NOTE_PREVIEW_CHARS,
  renderMarkdown,
  safeHref,
  type MdNode,
} from './markdown.ts';

/** The tree written out like HTML, text escaped, so a test can say what it expects in one line. */
function html(nodes: MdNode[]): string {
  return nodes
    .map((node) => {
      if (node.kind === 'text') {
        return node.text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
      }
      const href = node.href === undefined ? '' : ` href="${node.href}"`;
      const start = node.start === undefined ? '' : ` start="${String(node.start)}"`;
      return `<${node.tag}${href}${start}>${html(node.children)}</${node.tag}>`;
    })
    .join('');
}

const render = (source: string): string => html(renderMarkdown(source).nodes);

function links(nodes: MdNode[]): string[] {
  return nodes.flatMap((node) =>
    node.kind === 'text'
      ? []
      : [...(node.href === undefined ? [] : [node.href]), ...links(node.children)],
  );
}

function textOf(nodes: MdNode[]): string {
  return nodes.map((node) => (node.kind === 'text' ? node.text : textOf(node.children))).join('');
}

function depth(nodes: MdNode[]): number {
  let deepest = 0;
  for (const node of nodes) {
    if (node.kind === 'element') deepest = Math.max(deepest, 1 + depth(node.children));
  }
  return deepest;
}

/** Renders `source` and checks it has no link and still shows `visible` as text. */
function expectNoLink(source: string, visible: string): void {
  const { nodes } = renderMarkdown(source);
  expect(links(nodes), source).toEqual([]);
  expect(textOf(nodes), source).toContain(visible);
}

describe('safeHref', () => {
  test('keeps http, https and mailto addresses, in their parsed form', () => {
    expect(safeHref('https://example.com')).toBe('https://example.com/');
    expect(safeHref('HTTP://Example.com/a b')).toBe('http://example.com/a%20b');
    expect(safeHref('mailto:a@b.co')).toBe('mailto:a@b.co');
  });

  test('refuses every other scheme, relative addresses and junk', () => {
    for (const raw of [
      'javascript:alert(1)',
      'JaVaScRiPt:alert(1)',
      ' javascript:alert(1)',
      '\u0001javascript:alert(1)',
      'java\tscript:alert(1)',
      'java\nscript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'data:image/png;base64,AAAA',
      'vbscript:msgbox(1)',
      'file:///etc/passwd',
      'tel:1',
      'ftp://x.example',
      'blob:https://x.example/1',
      'about:blank',
      '/path',
      '//evil.example',
      '\\\\evil.example',
      '#frag',
      'page.html',
      '',
    ]) {
      expect(safeHref(raw), JSON.stringify(raw)).toBeNull();
    }
  });
});

describe('renderMarkdown settings', () => {
  test('raw HTML is shown as text (html: false)', () => {
    expect(render('<b>hi</b>')).toBe('<p>&lt;b&gt;hi&lt;/b&gt;</p>');
  });

  test('quotes and dashes are left as typed (typographer: false)', () => {
    expect(render('"a" -- b (c)')).toBe('<p>"a" -- b (c)</p>');
  });

  test('bare web addresses become links (linkify: true)', () => {
    expect(render('see https://example.com now')).toBe(
      '<p>see <a href="https://example.com/">https://example.com</a> now</p>',
    );
  });

  test('links are checked by safeHref, not markdown-it’s deny-list', () => {
    // markdown-it's own check lets tel: through.
    expectNoLink('[call](tel:123)', '[call](tel:123)');
  });

  test('tables and strikethrough are not CommonMark, so they stay text', () => {
    expect(render('~~gone~~')).toBe('<p>~~gone~~</p>');
    expect(render('| a | b |\n| - | - |\n| 1 | 2 |')).not.toContain('<table');
  });
});

describe('renderMarkdown formatting', () => {
  test('blocks and inline formatting', () => {
    expect(render('# One\n\n###### Six')).toBe('<h1>One</h1><h6>Six</h6>');
    expect(render('**bold** and *em* and `code`')).toBe(
      '<p><strong>bold</strong> and <em>em</em> and <code>code</code></p>',
    );
    expect(render('- a\n- b')).toBe('<ul><li>a</li><li>b</li></ul>');
    expect(render('1. a\n2. b')).toBe('<ol><li>a</li><li>b</li></ol>');
    expect(render('3. a\n4. b')).toBe('<ol start="3"><li>a</li><li>b</li></ol>');
    expect(render('- a\n\n- b')).toBe('<ul><li><p>a</p></li><li><p>b</p></li></ul>');
    expect(render('> quoted')).toBe('<blockquote><p>quoted</p></blockquote>');
    expect(render('a\n\n---\n\nb')).toBe('<p>a</p><hr></hr><p>b</p>');
    expect(render('```\nx < y\n```')).toBe('<pre><code>x &lt; y\n</code></pre>');
    expect(render('    indented')).toBe('<pre><code>indented\n</code></pre>');
    expect(render('one  \ntwo')).toBe('<p>one<br></br>two</p>');
    // breaks: true, so a typed line break shows as one.
    expect(render('one\ntwo')).toBe('<p>one<br></br>two</p>');
  });

  test('a link keeps its text', () => {
    expect(render('[site](https://example.com)')).toBe(
      '<p><a href="https://example.com/">site</a></p>',
    );
  });

  test('empty notes render nothing', () => {
    expect(renderMarkdown('')).toEqual({ nodes: [], truncated: false });
  });
});

describe('renderMarkdown safety', () => {
  test('javascript: links in every spelling render as text', () => {
    for (const source of [
      '[x](javascript:alert(1))',
      '[x](JaVaScRiPt:alert(1))',
      '[x](<javascript:alert(1)>)',
      '[x](java&#x09;script:alert(1))',
      '[x](java&#x0A;script:alert(1))',
      '[x](java&#x0D;script:alert(1))',
      '[x](java&Tab;script:alert(1))',
      '[x](java&NewLine;script:alert(1))',
      '[x](&#106;avascript:alert(1))',
      '[x](&#x6A;avascript&colon;alert(1))',
      '[x](\u0001javascript:alert(1))',
      '[x](javascript\\:alert(1))',
      '[x](\\javascript:alert(1))',
    ]) {
      expectNoLink(source, 'x');
    }
    // Whitespace before the destination is allowed; whitespace inside needs <...>.
    expectNoLink('[x](  javascript:alert(1))', 'x');
  });

  test('data:, vbscript:, file: and other schemes render as text', () => {
    for (const source of [
      '[x](data:text/html,<script>alert(1)</script>)',
      '[x](data:image/png;base64,AAAA)',
      '[x](vbscript:msgbox(1))',
      '[x](file:///etc/passwd)',
      '[x](tel:1)',
      '[x](ftp://x.example)',
      '[x](about:blank)',
    ]) {
      expectNoLink(source, 'x');
    }
    // Refused, so it stays as its source, where the https address inside is linked on its own.
    expect(links(renderMarkdown('[x](blob:https://x.example/1)').nodes)).toEqual([
      'https://x.example/1',
    ]);
  });

  test('relative and protocol-relative links render as text', () => {
    for (const source of [
      '[x](/path)',
      '[x](//evil.example)',
      '[x](\\\\evil.example)',
      '[x](#frag)',
      '[x](page.html)',
    ]) {
      expectNoLink(source, 'x');
    }
  });

  test('autolinks and bare addresses link only to allowed schemes', () => {
    expectNoLink('<javascript:alert(1)>', 'javascript:alert(1)');
    expect(links(renderMarkdown('<https://ok.example>').nodes)).toEqual(['https://ok.example/']);
    expect(links(renderMarkdown('<a@b.co>').nodes)).toEqual(['mailto:a@b.co']);
    expect(links(renderMarkdown('mail a@b.co').nodes)).toEqual(['mailto:a@b.co']);
    expect(render('see www.example.com now')).toBe(
      '<p>see <a href="http://www.example.com/">www.example.com</a> now</p>',
    );
    expect(links(renderMarkdown('WWW.Example.com/a?b=1').nodes)).toEqual([
      'http://www.example.com/a?b=1',
    ]);
    // Only "www." hosts: other words with a dot are left alone.
    expectNoLink('see notes.md and example.com', 'notes.md and example.com');
    expectNoLink('www.', 'www.');
    expectNoLink('javascript://www.example.com%0Aalert(1)', 'javascript:');
    const script = renderMarkdown('www.example.com/<script>');
    expect(links(script.nodes)).toEqual(['http://www.example.com/']);
    expect(textOf(script.nodes)).toContain('<script>');
  });

  test('reference links are checked like inline ones', () => {
    expectNoLink('[x][a]\n\n[a]: javascript:alert(1)', 'x');
    expectNoLink('[a]\n\n[a]: javascript:alert(1)', 'a');
    expect(links(renderMarkdown('[x][a]\n\n[a]: https://ok.example').nodes)).toEqual([
      'https://ok.example/',
    ]);
    expect(links(renderMarkdown('[a][]\n\n[a]: https://ok.example').nodes)).toEqual([
      'https://ok.example/',
    ]);
    expect(links(renderMarkdown('[a]\n\n[A]: https://ok.example').nodes)).toEqual([
      'https://ok.example/',
    ]);
    expect(render('[x][missing]')).toBe('<p>[x][missing]</p>');
    expect(links(renderMarkdown('[a]\n\n> [a]: https://ok.example').nodes)).toEqual([
      'https://ok.example/',
    ]);
    expect(
      links(renderMarkdown('[a]\n\n[a]: https://first.example\n[a]: https://second.example').nodes),
    ).toEqual(['https://first.example/']);
  });

  test('titles are dropped', () => {
    expect(render('[x](https://ok.example "\\" onmouseover=\\"alert(1)")')).toBe(
      '<p><a href="https://ok.example/">x</a></p>',
    );
    expect(render('[x][a]\n\n[a]: https://ok.example "<b>\'t\'</b>"')).toBe(
      '<p><a href="https://ok.example/">x</a></p>',
    );
  });

  test('images show only their alt text', () => {
    expect(render('![a cat](https://x.example/y.png)')).toBe('<p>a cat</p>');
    expect(render('![a](javascript:alert(1))')).toContain('a');
    expect(links(renderMarkdown('![a](javascript:alert(1))').nodes)).toEqual([]);
    expect(render('![a][ref]\n\n[ref]: https://x.example/y.png')).toBe('<p>a</p>');
    expect(render('![<script>"x"](https://x.example/y.png)')).toBe('<p>&lt;script&gt;"x"</p>');
    expect(render('![a ![b](https://x.example/c) d](https://x.example/e)')).toBe('<p>a b d</p>');
  });

  test('raw HTML, blocks and inline, renders as literal text', () => {
    for (const source of [
      '<script>alert(1)</script>',
      '<img src=x onerror=alert(1)>',
      '<a href="javascript:alert(1)">x</a>',
      '<!-- hidden -->',
      '<![CDATA[ x ]]>',
      '<div>\nblock\n</div>',
      'inline <span onclick="alert(1)">x</span> html',
    ]) {
      const { nodes } = renderMarkdown(source);
      expect(textOf(nodes), source).toContain(source.split('\n')[0]);
      expect(links(nodes), source).toEqual([]);
    }
  });

  test('a fence’s language never becomes part of the tree', () => {
    expect(render('```"><script>alert(1)</script>\nx\n```')).toBe('<pre><code>x\n</code></pre>');
  });

  test('only allowed tags are ever produced', () => {
    const allowed = new Set([
      ...['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'ul', 'ol', 'li'],
      ...['hr', 'pre', 'code', 'em', 'strong', 'br', 'a'],
    ]);
    const tags = (nodes: MdNode[]): string[] =>
      nodes.flatMap((node) => (node.kind === 'text' ? [] : [node.tag, ...tags(node.children)]));
    const source = [
      '# h',
      '<script>x</script>',
      '| a | b |\n| - | - |\n| 1 | 2 |',
      '~~s~~',
      '![i](https://x.example/i.png)',
      '[l](https://x.example) *e* **s** `c`',
      '- a\n  1. b\n     > c',
      '***',
      '```js\nx\n```',
    ].join('\n\n');
    for (const tag of tags(renderMarkdown(source).nodes)) expect(allowed).toContain(tag);
  });
});

describe('renderMarkdown limits', () => {
  test('beyond MAX_RENDER_DEPTH the rest is text', () => {
    // 40 quotes go past 32; the formatting and link inside them show as text.
    const source = '>'.repeat(40) + ' ***deep [link](https://x.example)***';
    const { nodes } = renderMarkdown(source);
    expect(depth(nodes)).toBe(MAX_RENDER_DEPTH);
    expect(textOf(nodes)).toContain('deep link');
    expect(links(nodes)).toEqual([]);
  });

  test('maxChars renders only the start and says it was cut', () => {
    expect(renderMarkdown('**abcdef**', { maxChars: 5 })).toEqual({
      nodes: [{ kind: 'element', tag: 'p', children: [{ kind: 'text', text: '**abc' }] }],
      truncated: true,
    });
    expect(renderMarkdown('abc', { maxChars: 3 }).truncated).toBe(false);
    expect(
      renderMarkdown('a'.repeat(NOTE_PREVIEW_CHARS + 1), { maxChars: NOTE_PREVIEW_CHARS }),
    ).toMatchObject({ truncated: true });
  });

  test('maxChars doesn’t split a character made of two code units', () => {
    expect(textOf(renderMarkdown('ab😀', { maxChars: 3 }).nodes)).toBe('ab');
  });

  test('inline flattens blocks into inline nodes', () => {
    const inlineTags = new Set(['em', 'strong', 'code', 'a', 'br']);
    const { nodes } = renderMarkdown(
      '# Head\n\nSome *em*\n\n- one\n- two\n\n> quote\n\n```\ncode\n```\n\n---\n\n[a](https://x.example)',
      { inline: true },
    );
    const tags = (list: MdNode[]): string[] =>
      list.flatMap((node) => (node.kind === 'text' ? [] : [node.tag, ...tags(node.children)]));
    for (const tag of tags(nodes)) expect(inlineTags).toContain(tag);
    expect(html(nodes)).toBe(
      'Head<br></br>Some <em>em</em><br></br>one<br></br>two<br></br>quote<br></br><code>code</code><br></br><a href="https://x.example/">a</a>',
    );
  });

  test('inline keeps a single paragraph as it is', () => {
    expect(html(renderMarkdown('Need the *right* color', { inline: true }).nodes)).toBe(
      'Need the <em>right</em> color',
    );
  });
});

// Written cases for each known slow input, not benchmarks: each must finish well inside 2 s.
describe('renderMarkdown on hostile input', () => {
  const size = 20_000;
  const fill = (unit: string): string => unit.repeat(Math.ceil(size / unit.length)).slice(0, size);
  const cases: Record<string, string> = {
    'unclosed brackets then closers': fill('[x').slice(0, size / 2) + ']'.repeat(size / 2),
    'unmatched emphasis': fill('a* '),
    'many blockquotes': fill('> a\n\n'),
    // Allowed addresses, so markdown-it parses every image rather than refusing it early.
    'nested images in alt text': '!['.repeat(800) + 'a' + '](https://x.example/i)'.repeat(800),
    'nested images with brackets':
      fill('![[a]').slice(0, size / 2) + fill('](https://x.example/i)').slice(0, size / 2),
    'one reference used many times':
      '[r]: https://example.com/' + 'a'.repeat(1000) + '\n\n' + fill('[r] '),
    'unclosed multi-line definition title': '[a]: /u "\n' + fill('line\n'),
    '10,000 nested quotes': '>'.repeat(10_000) + ' deep',
    '10,000 nested lists': '- '.repeat(10_000) + 'deep',
  };
  for (const [name, source] of Object.entries(cases)) {
    test(name, { timeout: 10_000 }, () => {
      const started = performance.now();
      const { nodes } = renderMarkdown(source);
      expect(performance.now() - started).toBeLessThan(2000);
      expect(depth(nodes)).toBeLessThanOrEqual(MAX_RENDER_DEPTH);
    });
  }

  test('text nested past markdown-it’s limit still shows, as plain text', () => {
    for (const source of ['>'.repeat(10_000) + ' deep', '- '.repeat(10_000) + 'deep']) {
      const { nodes } = renderMarkdown(source);
      expect(nodes).toEqual([
        { kind: 'element', tag: 'p', children: [{ kind: 'text', text: source }] },
      ]);
      expect(renderMarkdown(source, { inline: true }).nodes).toEqual([
        { kind: 'text', text: source },
      ]);
    }
  });
});

describe('renderer files', () => {
  test('never set HTML directly', () => {
    for (const file of ['./markdown.ts', '../components/NoteText.vue']) {
      const source = readFileSync(new URL(file, import.meta.url), 'utf8');
      for (const banned of ['innerHTML', 'v-html', 'domProps', 'outerHTML', 'insertAdjacentHTML']) {
        expect(source, `${file} contains ${banned}`).not.toContain(banned);
      }
    }
  });
});
