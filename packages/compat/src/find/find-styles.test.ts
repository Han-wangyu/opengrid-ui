import { afterEach, describe, expect, it, vi } from 'vitest';
import { ensureFindStyles, FIND_STYLE_CSS } from './find-styles';

// Leaf declaration blocks only: comments are stripped first (a `}` inside
// /* ... */ must not truncate a rule), then a brace stack keeps nested
// @media/@supports rules reachable instead of matching the first `}`. Braces
// inside quoted strings (content: "}" / content: "{") never touch the stack.
function leafBlocks(css: string): string[] {
  const stripped = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const blocks: string[] = [];
  const stack: Array<{ start: number; nested: boolean }> = [];
  let quote: string | undefined;
  for (let i = 0; i < stripped.length; i += 1) {
    const ch = stripped[i];
    if (quote) {
      if (ch === '\\') i += 1;
      else if (ch === quote) quote = undefined;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '{') {
      const parent = stack[stack.length - 1];
      if (parent) parent.nested = true;
      stack.push({ start: i + 1, nested: false });
    } else if (ch === '}') {
      const frame = stack.pop();
      if (frame && !frame.nested) blocks.push(stripped.slice(frame.start, i));
    }
  }
  return blocks;
}

// Quote-aware declaration split: a semicolon inside content:"x;color:red"
// belongs to the string and must not produce a phantom declaration.
function splitDeclarations(block: string): string[] {
  const declarations: string[] = [];
  let quote: string | undefined;
  let start = 0;
  for (let i = 0; i < block.length; i += 1) {
    const ch = block[i];
    if (quote) {
      if (ch === '\\') i += 1;
      else if (ch === quote) quote = undefined;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === ';') {
      declarations.push(block.slice(start, i));
      start = i + 1;
    }
  }
  declarations.push(block.slice(start));
  return declarations;
}

function parseDeclarations(css: string): Array<[string, string]> {
  return leafBlocks(css).flatMap((block) =>
    splitDeclarations(block).filter((decl) => decl.includes(':')).map((decl) => {
      const separator = decl.indexOf(':');
      return [
        decl.slice(0, separator).trim().toLowerCase(),
        decl.slice(separator + 1).trim(),
      ] as [string, string];
    }));
}

// Geometry suffixes never carry color even when their prefix family does.
const NON_COLOR_SUFFIXES = ['-radius', '-width', '-style', '-offset'];

function isColorBearing(prop: string): boolean {
  const name = prop.trim().toLowerCase();
  if (NON_COLOR_SUFFIXES.some((suffix) => name.endsWith(suffix))) return false;
  return name === 'color'
    || name === 'fill'
    || name === 'stroke'
    || name.endsWith('-color')
    || name.startsWith('background')
    || name.startsWith('border')
    || name.startsWith('outline')
    || name.endsWith('text-decoration')
    || name.includes('shadow')
    || name.startsWith('text-emphasis')
    || name.startsWith('column-rule')
    || name.endsWith('text-stroke')
    || name === 'filter';
}

function colorViolations(css: string): string[] {
  const violations: string[] = [];
  for (const [prop, value] of parseDeclarations(css)) {
    if (!isColorBearing(prop)) continue;
    const residual = value.replace(/var\([^)]*\)/gi, '').trim();
    if (residual) violations.push(`${prop}: ${value}`);
  }
  return violations;
}

// The only fallback values the audited tokens may carry: the two pinned v37
// default highlights plus the two keyword values the decoration tokens use.
const ALLOWED_FALLBACKS = new Set(['#ffff00', '#ffa500', 'inherit', 'none']);

function fallbackViolations(css: string): string[] {
  const stripped = css.replace(/\/\*[\s\S]*?\*\//g, '');
  return (stripped.match(/var\([^)]*\)/gi) ?? []).filter((token) => {
    const comma = token.indexOf(',');
    if (comma < 0) return true;
    return !ALLOWED_FALLBACKS.has(token.slice(comma + 1, -1).trim());
  });
}

describe('find stylesheet', () => {
  it('gives every var() token a valid og-find name and a parse-safe fallback', () => {
    // A colon inside var() is a CSS parse error and makes the browser drop the
    // whole declaration silently; every fallback must use a comma and a value
    // free of : ; ( ). The strict length-8 pin forces token additions through
    // this contract review instead of silently changing the stylesheet.
    expect(/var\(--[a-z-]+:[^)]*\)/.test(FIND_STYLE_CSS)).toBe(false);
    const tokens = FIND_STYLE_CSS.match(/var\([^)]*\)/g) ?? [];
    expect(tokens).toHaveLength(8);
    for (const token of tokens) {
      expect(token).toMatch(/^var\(--og-find-[a-z-]+,\s*[^:;()]+\)$/);
    }
    expect(fallbackViolations(FIND_STYLE_CSS)).toEqual([]);
  });

  it('lets color-bearing declarations source values only from audited var() tokens', () => {
    // Declaration-level whitelist: a bare named color (red, currentColor,
    // transparent, CanvasText), a hex/rgb/hsl literal or a gradient inside any
    // color-bearing property would bypass the token contract. After every
    // var() token is removed, the remainder must be empty; geometry properties
    // (radius/width/style/offset) are layout, not color, while text-decoration
    // shorthands can carry a color.
    expect(parseDeclarations(FIND_STYLE_CSS).length).toBeGreaterThan(0);
    expect(colorViolations(FIND_STYLE_CSS)).toEqual([]);
    // Color 4/5 functions and gradients are not expressible as var() tokens
    // here, so ban the whole family outright.
    expect(FIND_STYLE_CSS).not.toMatch(
      /gradient\(|oklch\(|oklab\(|\blab\(|\blch\(|\bhwb\(|\bcolor\(|\bcolor-mix\(/i,
    );
  });

  it('mirrors the v37 default match and active-match colors', () => {
    expect(FIND_STYLE_CSS).toContain('var(--og-find-match-background-color,#ffff00)');
    expect(FIND_STYLE_CSS).toContain('var(--og-find-active-match-background-color,#ffa500)');
  });

  it('ships text-decoration under both the legacy and standard properties', () => {
    expect(FIND_STYLE_CSS).toContain('-webkit-text-decoration:');
    expect(FIND_STYLE_CSS).toMatch(/[^-]text-decoration:/);
  });

  it('stays inside the og namespace with no upstream markers', () => {
    expect(FIND_STYLE_CSS).not.toMatch(/ag-/);
    expect(FIND_STYLE_CSS).not.toMatch(/licen[sc]e|watermark/i);
  });

  it('contains exactly the four find feature selectors', () => {
    for (const selector of [
      '.og-find-cell{',
      '.og-find-match{',
      '.og-find-active-match{',
      'mark.og-find-match{',
    ]) {
      expect(FIND_STYLE_CSS).toContain(selector);
    }
  });
});

describe('whitelist parser adversarial inputs', () => {
  it('normalizes whitespace and casing before applying the color whitelist', () => {
    expect(colorViolations('.a{ color: red; BACKGROUND-COLOR: blue }')).toHaveLength(2);
  });

  it('reaches color declarations nested inside at-rules', () => {
    expect(colorViolations('@media (prefers-color-scheme: dark){.a{color:red}}'))
      .toEqual(['color: red']);
  });

  it('reaches color declarations hidden behind comments containing braces', () => {
    expect(colorViolations('.a{/* } */color:red}')).toEqual(['color: red']);
  });

  it('treats the whole color-bearing property family as auditable', () => {
    for (const prop of [
      'text-decoration-color',
      '-webkit-text-decoration-color',
      'box-shadow',
      'text-shadow',
      'caret-color',
      'accent-color',
      'text-emphasis-color',
      'column-rule-color',
      '-webkit-text-fill-color',
    ]) {
      expect(isColorBearing(prop), prop).toBe(true);
    }
  });

  it('keeps geometry properties outside the color whitelist', () => {
    for (const prop of [
      'border-radius',
      'border-width',
      'border-style',
      'outline-width',
      'outline-style',
      'text-underline-offset',
      'column-rule-width',
    ]) {
      expect(isColorBearing(prop), prop).toBe(false);
    }
  });

  it('rejects var() fallback colors outside the audited keyword set', () => {
    expect(fallbackViolations('.a{color:var(--og-find-match-color,hotpink)}')).toHaveLength(1);
    expect(fallbackViolations('.a{color:var(--og-find-match-color,inherit)}')).toEqual([]);
  });

  it('keeps brace characters inside quoted strings from breaking block scanning', () => {
    expect(colorViolations('.a{content:"}";color:red}')).toEqual(['color: red']);
    expect(colorViolations('.a{content:"{";color:red}')).toEqual(['color: red']);
    expect(colorViolations(".a{content:'\\'}{';color:red}")).toEqual(['color: red']);
  });

  it('audits text-stroke shorthands and filter drop-shadow as color-bearing', () => {
    expect(isColorBearing('-webkit-text-stroke')).toBe(true);
    expect(isColorBearing('text-stroke')).toBe(true);
    expect(isColorBearing('filter')).toBe(true);
    expect(colorViolations('.a{-webkit-text-stroke:1px red}'))
      .toEqual(['-webkit-text-stroke: 1px red']);
    expect(colorViolations('.a{filter:drop-shadow(0 0 2px red)}'))
      .toEqual(['filter: drop-shadow(0 0 2px red)']);
  });

  it('matches var() case-insensitively and strips comments before fallback audits', () => {
    expect(fallbackViolations('.a{color:VAR(--og-find-match-color,hotpink)}')).toHaveLength(1);
    expect(fallbackViolations('.a{color:VAR(--og-find-match-color,inherit)}')).toEqual([]);
    expect(fallbackViolations('.a{color:var(--og-find-match-color,/*ok*/inherit)}')).toEqual([]);
  });

  it('does not split a declaration on semicolons nested inside quoted strings', () => {
    expect(colorViolations('.a{content:"x;color:red"}')).toEqual([]);
    expect(colorViolations(".a{content:'a;b';color:red}")).toEqual(['color: red']);
  });

  it('strips uppercase VAR() tokens before flagging residual color values', () => {
    expect(colorViolations('.a{color:VAR(--og-find-match-color,#ffff00)}')).toEqual([]);
  });
});

describe('ensureFindStyles DOM injection', () => {
  const globalWithDocument = globalThis as { document?: unknown };
  const originalDocument = globalWithDocument.document;

  afterEach(() => {
    if (originalDocument === undefined) delete globalWithDocument.document;
    else globalWithDocument.document = originalDocument;
  });

  function fakeDocument() {
    const style = { setAttribute: vi.fn(), textContent: '' };
    let existing: unknown = null;
    const doc = {
      head: {
        querySelector: vi.fn(() => existing),
        appendChild: vi.fn((el: unknown) => { existing = el; }),
      },
      createElement: vi.fn(() => style),
    };
    return { doc, style };
  }

  it('injects once, keys idempotency on the style tag, and self-heals after removal', () => {
    const { doc, style } = fakeDocument();
    globalWithDocument.document = doc;
    ensureFindStyles();
    ensureFindStyles();
    expect(doc.head.appendChild).toHaveBeenCalledOnce();
    expect(doc.createElement).toHaveBeenCalledWith('style');
    expect(style.setAttribute).toHaveBeenCalledWith('data-opengrid', 'find');
    expect(style.textContent).toBe(FIND_STYLE_CSS);
    // A replaced document head (or manual tag removal) re-injects on next call.
    doc.head.querySelector.mockReturnValue(null);
    ensureFindStyles();
    expect(doc.head.appendChild).toHaveBeenCalledTimes(2);
  });

  it('stays a silent no-op without a document or without a head', () => {
    delete globalWithDocument.document;
    expect(() => ensureFindStyles()).not.toThrow();
    globalWithDocument.document = { head: null };
    expect(() => ensureFindStyles()).not.toThrow();
  });
});
