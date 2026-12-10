export type FormatAction =
  | 'bold'
  | 'italic'
  | 'underline'
  | 'small'
  | 'h1'
  | 'h2'
  | 'h3'
  | 'ul'
  | 'ol'
  | 'link'
  | 'blockquote'
  | 'alignLeft'
  | 'alignCenter'
  | 'alignRight'
  | 'color'
  | 'clearColor'
  | 'hr'
  | 'image'
  | 'video'
  | 'mathInline'
  | 'mathBlock'
  | 'calloutNote'
  | 'calloutTip'
  | 'calloutImportant'
  | 'calloutWarning'
  | 'calloutCaution';

export type TextAlign = 'left' | 'center' | 'right';
export type CalloutKind = 'note' | 'tip' | 'important' | 'warning' | 'caution';

export const PRESET_TEXT_COLORS: Array<{ name: string; hex: string }> = [
  { name: 'Deep Plum', hex: '#2d1f3d' },
  { name: 'Blush Rose', hex: '#e8b4c8' },
  { name: 'Ink Black', hex: '#18181B' },
  { name: 'Cobalt Blue', hex: '#2563EB' },
  { name: 'Emerald', hex: '#059669' },
  { name: 'Amber', hex: '#D97706' },
  { name: 'Crimson', hex: '#DC2626' },
  { name: 'Slate Muted', hex: '#64748B' },
];

export interface InlineToken {
  type:
    | 'text'
    | 'bold'
    | 'italic'
    | 'underline'
    | 'small'
    | 'code'
    | 'link'
    | 'image'
    | 'color'
    | 'math_inline'
    | 'br';
  text: string;
  href?: string;
  src?: string;
  alt?: string;
  color?: string;
  children?: InlineToken[];
}

export interface MarkdownListItem {
  tokens: InlineToken[];
  children?: Array<
    | { type: 'ul'; items: MarkdownListItem[] }
    | { type: 'ol'; items: MarkdownListItem[] }
  >;
}

export type MarkdownBlock =
  | {
      type: 'heading';
      level: 1 | 2 | 3;
      tokens: InlineToken[];
      align?: TextAlign;
      paddingLeft?: string;
      textIndent?: string;
    }
  | {
      type: 'paragraph';
      tokens: InlineToken[];
      align?: TextAlign;
      paddingLeft?: string;
      textIndent?: string;
    }
  | { type: 'blockquote'; blocks: MarkdownBlock[] }
  | { type: 'callout'; kind: CalloutKind; blocks: MarkdownBlock[] }
  | { type: 'ul'; items: MarkdownListItem[] }
  | { type: 'ol'; items: MarkdownListItem[] }
  | { type: 'codeblock'; lang: string; code: string }
  | { type: 'math_block'; formula: string }
  | { type: 'image'; src: string; alt: string; align?: TextAlign }
  | {
      type: 'video';
      kind: 'iframe' | 'video';
      src: string;
      title: string;
      align?: TextAlign;
    }
  | {
      type: 'aligned';
      align?: TextAlign;
      paddingLeft?: string;
      textIndent?: string;
      blocks: MarkdownBlock[];
    }
  | { type: 'hr' }
  | { type: 'toc'; rawMarker: string };

export function extractInlinePlainText(tokens: InlineToken[]): string {
  return tokens
    .map((tok) => {
      if (tok.type === 'br') return ' ';
      if (tok.type === 'image') return '';
      if (tok.children && tok.children.length > 0) {
        return extractInlinePlainText(tok.children);
      }
      return tok.text;
    })
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
}

export function slugifyHeadingId(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export interface TocHeadingItem {
  id: string;
  text: string;
  level: 2 | 3;
}

export function extractPostHeadingsAndToc(blocks: MarkdownBlock[]): {
  headingIds: WeakMap<MarkdownBlock, string>;
  h2Items: TocHeadingItem[];
  hasTocMarker: boolean;
} {
  const headingIds = new WeakMap<MarkdownBlock, string>();
  const h2Items: TocHeadingItem[] = [];
  const usedIds = new Set<string>();
  let hasTocMarker = false;
  let fallbackCounter = 0;

  const nextUniqueId = (rawText: string): string => {
    fallbackCounter += 1;
    const base = slugifyHeadingId(rawText) || `section-${fallbackCounter}`;
    let candidate = base;
    let suffix = 2;
    while (usedIds.has(candidate)) {
      candidate = `${base}-${suffix}`;
      suffix += 1;
    }
    usedIds.add(candidate);
    return candidate;
  };

  const walk = (list: MarkdownBlock[]) => {
    for (const block of list) {
      if (block.type === 'toc') {
        hasTocMarker = true;
        continue;
      }
      if (block.type === 'aligned') {
        walk(block.blocks);
        continue;
      }
      if (block.type === 'heading' && (block.level === 2 || block.level === 3)) {
        const plainText = extractInlinePlainText(block.tokens);
        const id = nextUniqueId(plainText);
        headingIds.set(block, id);
        if (block.level === 2) {
          h2Items.push({
            id,
            text: plainText || id,
            level: 2,
          });
        }
      }
    }
  };

  walk(blocks);
  return { headingIds, h2Items, hasTocMarker };
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function unescapeHtmlEntities(text: string): string {
  return text
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

export function isSafeUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('//')) return false;
  if (trimmed.startsWith('/') || trimmed.startsWith('#')) {
    return !/[\s<>"'`]/.test(trimmed);
  }
  if (/^\.{1,2}\//.test(trimmed)) {
    return !/[\s<>"'`]/.test(trimmed);
  }

  const schemeMatch = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(trimmed);
  if (schemeMatch) {
    const scheme = schemeMatch[1].toLowerCase();
    if (scheme !== 'http' && scheme !== 'https' && scheme !== 'mailto') {
      return false;
    }
    try {
      const parsed = new URL(trimmed);
      return (
        parsed.protocol === 'http:' ||
        parsed.protocol === 'https:' ||
        parsed.protocol === 'mailto:'
      );
    } catch {
      return false;
    }
  }

  // Allow relative file/asset paths from the target blog repository (e.g. "images/weave.jpg", "public/assets/hero.png")
  return !/[\s<>"'`]/.test(trimmed);
}

export function normalizeImageInput(raw: string): string {
  return raw.trim().replace(/\\/g, '/').replace(/ /g, '%20');
}

export function isRepoAssetPath(src: string): boolean {
  const trimmed = src.trim();
  if (!trimmed || !isSafeUrl(trimmed)) return false;
  if (trimmed.startsWith('#')) return false;
  return !/^(?:https?:|mailto:|data:|blob:)/i.test(trimmed);
}

export function isSafeHexColor(color: string): boolean {
  return /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(
    color.trim()
  );
}

export function normalizeColorToHex(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (isSafeHexColor(trimmed)) return trimmed.toLowerCase();

  const rgbMatch = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})/i.exec(
    trimmed
  );
  if (!rgbMatch) return null;
  const r = Math.min(255, Number(rgbMatch[1])).toString(16).padStart(2, '0');
  const g = Math.min(255, Number(rgbMatch[2])).toString(16).padStart(2, '0');
  const b = Math.min(255, Number(rgbMatch[3])).toString(16).padStart(2, '0');
  return `#${r}${g}${b}`;
}

export function resolveVideoEmbed(
  rawUrl: string
): { kind: 'iframe' | 'video'; embedSrc: string } | null {
  const trimmed = rawUrl.trim();
  if (!isSafeUrl(trimmed)) return null;

  if (trimmed.startsWith('/')) {
    return { kind: 'video', embedSrc: trimmed };
  }

  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.replace(/^www\./, '').toLowerCase();

    if (
      host === 'youtube.com' ||
      host === 'm.youtube.com' ||
      host === 'youtube-nocookie.com'
    ) {
      if (parsed.pathname.startsWith('/embed/')) {
        const videoId = parsed.pathname.split('/embed/')[1]?.split(/[/?]/)[0];
        if (videoId) {
          return {
            kind: 'iframe',
            embedSrc: `https://www.youtube.com/embed/${encodeURIComponent(videoId)}`,
          };
        }
      }
      if (parsed.pathname === '/watch') {
        const v = parsed.searchParams.get('v');
        if (v) {
          return {
            kind: 'iframe',
            embedSrc: `https://www.youtube.com/embed/${encodeURIComponent(v)}`,
          };
        }
      }
      if (parsed.pathname.startsWith('/shorts/')) {
        const id = parsed.pathname.split('/shorts/')[1]?.split(/[/?]/)[0];
        if (id) {
          return {
            kind: 'iframe',
            embedSrc: `https://www.youtube.com/embed/${encodeURIComponent(id)}`,
          };
        }
      }
    }

    if (host === 'youtu.be') {
      const id = parsed.pathname.slice(1).split(/[/?]/)[0];
      if (id) {
        return {
          kind: 'iframe',
          embedSrc: `https://www.youtube.com/embed/${encodeURIComponent(id)}`,
        };
      }
    }

    if (host === 'vimeo.com' || host === 'player.vimeo.com') {
      const match = /\/(?:video\/)?(\d+)/.exec(parsed.pathname);
      if (match?.[1]) {
        return {
          kind: 'iframe',
          embedSrc: `https://player.vimeo.com/video/${match[1]}`,
        };
      }
    }

    return { kind: 'video', embedSrc: trimmed };
  } catch {
    return null;
  }
}

export function isAllowedIframeSrc(src: string): boolean {
  try {
    const parsed = new URL(src);
    const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
    return (
      parsed.protocol === 'https:' &&
      ((host === 'youtube.com' && parsed.pathname.startsWith('/embed/')) ||
        (host === 'youtube-nocookie.com' &&
          parsed.pathname.startsWith('/embed/')) ||
        (host === 'player.vimeo.com' && parsed.pathname.startsWith('/video/')))
    );
  } catch {
    return false;
  }
}

export function buildVideoMarkdown(rawUrl: string, title?: string): string | null {
  const resolved = resolveVideoEmbed(rawUrl);
  if (!resolved) return null;
  const safeTitle = (title?.trim() || 'Embedded video').replace(/"/g, '&quot;');
  if (resolved.kind === 'iframe') {
    return `<iframe src="${resolved.embedSrc}" title="${safeTitle}" width="100%" height="400" frameborder="0" allowfullscreen></iframe>`;
  }
  return `<video controls src="${resolved.embedSrc}" title="${safeTitle}"></video>`;
}

function getAttr(attrString: string, name: string): string | null {
  const match = new RegExp(`${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(
    attrString
  );
  return match ? (match[1] ?? match[2] ?? '') : null;
}

function isSmallFontSizeCss(value: string): boolean {
  const s = value.trim().toLowerCase();
  if (s === 'xx-small' || s === 'x-small' || s === 'smaller') return true;
  const emMatch = /^(\d+(?:\.\d+)?)(em|rem)$/.exec(s);
  if (emMatch) return parseFloat(emMatch[1]) <= 0.85;
  const pxMatch = /^(\d+(?:\.\d+)?)px$/.exec(s);
  if (pxMatch) return parseFloat(pxMatch[1]) <= 12.5;
  return false;
}

export function parseInlineMarkdown(text: string, depth = 0): InlineToken[] {
  if (!text) return [];
  if (depth > 8) return [{ type: 'text', text }];

  const tokens: InlineToken[] = [];
  // Precedence order:
  // 1. <br />
  // 2. <span style="...">...</span> (color, text-decoration: underline, and/or small font-size)
  // 3. <small>...</small>
  // 4. <u>...</u>
  // 5. <strong>...</strong> / <b>...</b>
  // 6. <em>...</em> / <i>...</i>
  // 7. ![alt](url)
  // 8. [label](url)
  // 9. `inline code`
  // 10. $inline math$
  // 11. ***bold italic*** or ___bold italic___
  // 12. **bold**
  // 13. _italic_ (primary italic syntax, safe against snake_case identifiers)
  // 14. *italic* (fallback for legacy posts)
  // 15. <img ... /> (inline HTML image tags)
  const pattern =
    /(<br\s*\/?>|<span\s+style=["']([^"']+)["']\s*>|<small\b[^>]*>([\s\S]*?)<\/small>|<u>([\s\S]*?)<\/u>|<(?:strong|b)>([\s\S]*?)<\/(?:strong|b)>|<(?:em|i)>([\s\S]*?)<\/(?:em|i)>|!\[([^\]]*)\]\(([^)\s]+)\)|\[([^\]]+)\]\(([^)\s]+)\)|`([^`]+)`|\$(?!\$)([^\n$]+?)\$|\*\*\*([^\n*]+?)\*\*\*|___([^\n_]+?)___|(?:\*\*([^\n]+?)\*\*)|(?:(?<![\w\\])_([^\n_]+?)_(?!\w))|(?:(?<!\*)\*(?!\*)([^\n*]+?)(?<!\*)\*(?!\*))|<img\s+([^>]+?)\/?>)/gi;

  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({ type: 'text', text: text.slice(lastIndex, match.index) });
    }

    const full = match[0];

    if (/^<br\s*\/?>$/i.test(full)) {
      tokens.push({ type: 'br', text: '' });
    } else if (match[2] !== undefined) {
      const styleStr = match[2];
      const contentStart = pattern.lastIndex;
      const spanTagRe = /<span\b[^>]*>|<\/span>/gi;
      spanTagRe.lastIndex = contentStart;
      let spanDepth = 1;
      let closeStart = -1;
      let closeEnd = -1;
      let tagMatch: RegExpExecArray | null;

      while ((tagMatch = spanTagRe.exec(text)) !== null) {
        if (tagMatch[0].toLowerCase().startsWith('</span')) {
          spanDepth -= 1;
          if (spanDepth === 0) {
            closeStart = tagMatch.index;
            closeEnd = spanTagRe.lastIndex;
            break;
          }
        } else {
          spanDepth += 1;
        }
      }

      const inner =
        closeStart !== -1
          ? text.slice(contentStart, closeStart)
          : text.slice(contentStart);
      pattern.lastIndex = closeEnd !== -1 ? closeEnd : text.length;

      const colorMatch = /color\s*:\s*([^;]+)/i.exec(styleStr);
      const rawColor = colorMatch ? normalizeColorToHex(colorMatch[1]) : null;
      const hasUnderline = /text-decoration(?:-line)?\s*:\s*underline/i.test(styleStr);
      const fontSizeMatch = /font-size\s*:\s*([^;]+)/i.exec(styleStr);
      const hasSmall = fontSizeMatch ? isSmallFontSizeCss(fontSizeMatch[1]) : false;

      let wrappedTokens = parseInlineMarkdown(inner, depth + 1);
      if (hasUnderline) {
        wrappedTokens = [
          {
            type: 'underline',
            text: inner,
            children: wrappedTokens,
          },
        ];
      }
      if (rawColor) {
        wrappedTokens = [
          {
            type: 'color',
            text: inner,
            color: rawColor,
            children: wrappedTokens,
          },
        ];
      }
      if (hasSmall) {
        wrappedTokens = [
          {
            type: 'small',
            text: inner,
            children: wrappedTokens,
          },
        ];
      }

      tokens.push(...wrappedTokens);
    } else if (match[3] !== undefined) {
      tokens.push({
        type: 'small',
        text: match[3],
        children: parseInlineMarkdown(match[3], depth + 1),
      });
    } else if (match[4] !== undefined) {
      tokens.push({
        type: 'underline',
        text: match[4],
        children: parseInlineMarkdown(match[4], depth + 1),
      });
    } else if (match[5] !== undefined) {
      tokens.push({
        type: 'bold',
        text: match[5],
        children: parseInlineMarkdown(match[5], depth + 1),
      });
    } else if (match[6] !== undefined) {
      tokens.push({
        type: 'italic',
        text: match[6],
        children: parseInlineMarkdown(match[6], depth + 1),
      });
    } else if (match[7] !== undefined && match[8] !== undefined) {
      const src = match[8].trim();
      tokens.push({
        type: 'image',
        text: match[7],
        alt: match[7],
        src: isSafeUrl(src) ? src : '',
      });
    } else if (match[9] !== undefined && match[10] !== undefined) {
      const href = match[10].trim();
      tokens.push({
        type: 'link',
        text: match[9],
        href: isSafeUrl(href) ? href : '#',
        children: parseInlineMarkdown(match[9], depth + 1),
      });
    } else if (match[11] !== undefined) {
      tokens.push({ type: 'code', text: match[11] });
    } else if (match[12] !== undefined) {
      tokens.push({ type: 'math_inline', text: match[12].trim() });
    } else if (match[13] !== undefined || match[14] !== undefined) {
      const inner = match[13] ?? match[14];
      tokens.push({
        type: 'bold',
        text: inner,
        children: [
          {
            type: 'italic',
            text: inner,
            children: parseInlineMarkdown(inner, depth + 1),
          },
        ],
      });
    } else if (match[15] !== undefined) {
      tokens.push({
        type: 'bold',
        text: match[15],
        children: parseInlineMarkdown(match[15], depth + 1),
      });
    } else if (match[16] !== undefined || match[17] !== undefined) {
      const inner = match[16] ?? match[17];
      tokens.push({
        type: 'italic',
        text: inner,
        children: parseInlineMarkdown(inner, depth + 1),
      });
    } else if (match[18] !== undefined) {
      const src = unescapeHtmlEntities(getAttr(match[18], 'src') ?? '').trim();
      const alt = unescapeHtmlEntities(getAttr(match[18], 'alt') ?? '');
      tokens.push({
        type: 'image',
        text: alt,
        alt,
        src: isSafeUrl(src) ? src : '',
      });
    }

    lastIndex = pattern.lastIndex;
  }

  if (lastIndex < text.length) {
    tokens.push({ type: 'text', text: text.slice(lastIndex) });
  }

  return tokens.length > 0 ? tokens : [{ type: 'text', text }];
}

function extractAlignFromTag(openTagAttrs: string): TextAlign | null {
  const style = getAttr(openTagAttrs, 'style') ?? '';
  const styleAlign = /text-align\s*:\s*(left|center|right)/i.exec(style);
  if (styleAlign) {
    return styleAlign[1].toLowerCase() as TextAlign;
  }
  const attrAlign = getAttr(openTagAttrs, 'align');
  if (attrAlign && /^(left|center|right)$/i.test(attrAlign.trim())) {
    return attrAlign.trim().toLowerCase() as TextAlign;
  }
  return null;
}

export function isSafeCssLength(value: string): boolean {
  const trimmed = value.trim();
  const match = /^(\d+(?:\.\d+)?)(rem|em|px)$/i.exec(trimmed);
  if (!match) return false;
  return Number(match[1]) > 0;
}

export function parseIndentRem(value: string): number {
  const trimmed = value.trim();
  const match = /^(\d+(?:\.\d+)?)(rem|em|px)$/i.exec(trimmed);
  if (!match) return 0;
  const num = Number(match[1]);
  if (!Number.isFinite(num) || num <= 0) return 0;
  const unit = match[2].toLowerCase();
  if (unit === 'px') return Math.round((num / 16) * 100) / 100;
  return num;
}

function extractBlockStylesFromTag(openTagAttrs: string): {
  align?: TextAlign;
  paddingLeft?: string;
  textIndent?: string;
} {
  const style = getAttr(openTagAttrs, 'style') ?? '';
  const align = extractAlignFromTag(openTagAttrs) ?? undefined;
  const padMatch = /padding-left\s*:\s*([^;]+)/i.exec(style);
  const marginMatch = /margin-left\s*:\s*([^;]+)/i.exec(style);
  const indentMatch = /text-indent\s*:\s*([^;]+)/i.exec(style);

  const rawPad = padMatch?.[1]?.trim() || marginMatch?.[1]?.trim() || '';
  const rawIndent = indentMatch?.[1]?.trim() || '';

  return {
    ...(align ? { align } : {}),
    ...(rawPad && isSafeCssLength(rawPad) ? { paddingLeft: rawPad } : {}),
    ...(rawIndent && isSafeCssLength(rawIndent) ? { textIndent: rawIndent } : {}),
  };
}

function measureLeadingIndent(line: string): number {
  let count = 0;
  for (const ch of line) {
    if (ch === ' ') count += 1;
    else if (ch === '\t') count += 2;
    else break;
  }
  return count;
}

function parseListBlock(
  lines: string[],
  startIdx: number
): {
  block: { type: 'ul' | 'ol'; items: MarkdownListItem[] };
  nextIdx: number;
} {
  const listLineRe = /^(?: *|\t*)(?:([-*+])|(\d+)\.)\s+(.*)$/;
  const firstMatch = listLineRe.exec(lines[startIdx]);
  const baseIndent = measureLeadingIndent(lines[startIdx]);
  const listType: 'ul' | 'ol' = firstMatch?.[1] ? 'ul' : 'ol';
  const items: MarkdownListItem[] = [];
  let i = startIdx;

  while (i < lines.length) {
    const match = listLineRe.exec(lines[i]);
    if (!match) break;

    const indent = measureLeadingIndent(lines[i]);
    const itemType: 'ul' | 'ol' = match[1] ? 'ul' : 'ol';
    const content = match[3] ?? '';

    if (indent < baseIndent) {
      break;
    }

    if (indent > baseIndent) {
      if (items.length > 0) {
        const sub = parseListBlock(lines, i);
        const lastItem = items[items.length - 1];
        if (!lastItem.children) lastItem.children = [];
        lastItem.children.push(sub.block);
        i = sub.nextIdx;
        continue;
      }
      // List starts already indented without a parent item
      items.push({ tokens: parseInlineMarkdown(content.trim()) });
      i++;
      continue;
    }

    if (itemType !== listType) {
      break;
    }

    items.push({ tokens: parseInlineMarkdown(content.trim()) });
    i++;
  }

  return { block: { type: listType, items }, nextIdx: i };
}

function findMatchingClosingTag(
  lines: string[],
  startLineIdx: number,
  tagName: 'div' | 'p',
  afterOpenOnStartLine: string
): { innerMarkdown: string; endLineIdx: number } {
  const openRe = new RegExp(`<${tagName}(?:\\s+[^>]*)?>`, 'gi');
  const closeRe = new RegExp(`<\\/${tagName}>`, 'gi');

  // Helper to scan a single line for depth changes
  const scanLineForClose = (
    text: string,
    initialDepth: number
  ): { nextDepth: number; closeIndex: number } => {
    const events: Array<{ index: number; delta: number }> = [];
    openRe.lastIndex = 0;
    closeRe.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = openRe.exec(text)) !== null) {
      events.push({ index: m.index, delta: 1 });
    }
    while ((m = closeRe.exec(text)) !== null) {
      events.push({ index: m.index, delta: -1 });
    }
    events.sort((a, b) => a.index - b.index);

    let depth = initialDepth;
    for (const ev of events) {
      depth += ev.delta;
      if (depth === 0) {
        return { nextDepth: 0, closeIndex: ev.index };
      }
    }
    return { nextDepth: depth, closeIndex: -1 };
  };

  // Check if closed on the very same opening line
  const sameLineCheck = scanLineForClose(afterOpenOnStartLine, 1);
  if (sameLineCheck.nextDepth === 0) {
    return {
      innerMarkdown: afterOpenOnStartLine.slice(0, sameLineCheck.closeIndex).trim(),
      endLineIdx: startLineIdx,
    };
  }

  let depth = sameLineCheck.nextDepth;
  const collected: string[] = [];
  if (afterOpenOnStartLine.trim()) {
    collected.push(afterOpenOnStartLine);
  }

  let idx = startLineIdx + 1;
  while (idx < lines.length) {
    const line = lines[idx];
    const res = scanLineForClose(line, depth);
    if (res.nextDepth === 0) {
      const beforeClose = line.slice(0, res.closeIndex);
      if (beforeClose.trim()) {
        collected.push(beforeClose);
      }
      return {
        innerMarkdown: collected.join('\n'),
        endLineIdx: idx,
      };
    }
    collected.push(line);
    depth = res.nextDepth;
    idx++;
  }

  return {
    innerMarkdown: collected.join('\n'),
    endLineIdx: lines.length - 1,
  };
}

export function parseMarkdownBlocks(
  markdown: string,
  options?: { singleLineParagraphs?: boolean }
): MarkdownBlock[] {
  const normalized = markdown.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  const blocks: MarkdownBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Ignore stray unmatched closing wrapper tags
    if (/^<\/(?:div|p)>$/i.test(trimmed)) {
      i++;
      continue;
    }

    // Fenced code block
    if (trimmed.startsWith('```')) {
      const lang = trimmed.slice(3).trim();
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      blocks.push({ type: 'codeblock', lang, code: codeLines.join('\n') });
      continue;
    }

    // Block math $$...$$ (single line or multi-line)
    if (trimmed.startsWith('$$')) {
      const singleLineMatch = /^\$\$([\s\S]+?)\$\$$/.exec(trimmed);
      if (singleLineMatch && trimmed.length > 4) {
        blocks.push({
          type: 'math_block',
          formula: singleLineMatch[1].trim(),
        });
        i++;
        continue;
      }
      const formulaLines: string[] = [];
      const afterOpen = trimmed.slice(2).trim();
      if (afterOpen) formulaLines.push(afterOpen);
      i++;
      while (i < lines.length && !lines[i].trim().endsWith('$$')) {
        formulaLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) {
        const closing = lines[i].trim().slice(0, -2).trim();
        if (closing) formulaLines.push(closing);
        i++;
      }
      blocks.push({
        type: 'math_block',
        formula: formulaLines.join('\n').trim(),
      });
      continue;
    }

    // Styled wrapper <div style="text-align: ...; padding-left: ..."> or <p align="...">
    const styledOpenMatch = /^<(div|p)\s+([^>]+)>(.*)$/i.exec(trimmed);
    if (styledOpenMatch) {
      const tagName = styledOpenMatch[1].toLowerCase() as 'div' | 'p';
      const styles = extractBlockStylesFromTag(styledOpenMatch[2]);
      if (styles.align || styles.paddingLeft || styles.textIndent) {
        const { innerMarkdown, endLineIdx } = findMatchingClosingTag(
          lines,
          i,
          tagName,
          styledOpenMatch[3] ?? ''
        );
        const innerBlocks = parseMarkdownBlocks(innerMarkdown, options);
        if (innerBlocks.length > 0) {
          blocks.push({
            type: 'aligned',
            ...(styles.align ? { align: styles.align } : {}),
            ...(styles.paddingLeft ? { paddingLeft: styles.paddingLeft } : {}),
            ...(styles.textIndent ? { textIndent: styles.textIndent } : {}),
            blocks: innerBlocks,
          });
        }
        i = endLineIdx + 1;
        continue;
      }
    }

    // Video iframe embed
    const iframeMatch = /^<iframe\s+([^>]+)>(?:<\/iframe>)?$/i.exec(trimmed);
    if (iframeMatch) {
      const src = getAttr(iframeMatch[1], 'src') ?? '';
      const title = getAttr(iframeMatch[1], 'title') ?? 'Embedded video';
      if (isAllowedIframeSrc(src)) {
        blocks.push({ type: 'video', kind: 'iframe', src, title });
        i++;
        continue;
      }
    }

    // HTML5 video embed
    const videoMatch = /^<video\s+([^>]+)>(?:<\/video>)?$/i.exec(trimmed);
    if (videoMatch) {
      const src = getAttr(videoMatch[1], 'src') ?? '';
      const title = getAttr(videoMatch[1], 'title') ?? 'Embedded video';
      if (isSafeUrl(src)) {
        blocks.push({ type: 'video', kind: 'video', src, title });
        i++;
        continue;
      }
    }

    // Standalone HTML image block <img src="..." alt="..." />
    const htmlImageBlockMatch = /^<img\s+([^>]+?)\/?>$/i.exec(trimmed);
    if (htmlImageBlockMatch) {
      const src = unescapeHtmlEntities(getAttr(htmlImageBlockMatch[1], 'src') ?? '').trim();
      const alt = unescapeHtmlEntities(getAttr(htmlImageBlockMatch[1], 'alt') ?? '');
      if (src && isSafeUrl(src)) {
        blocks.push({
          type: 'image',
          alt,
          src,
        });
        i++;
        continue;
      }
    }

    // Standalone image block ![alt](url)
    const imageBlockMatch = /^!\[([^\]]*)\]\(([^)\s]+)\)$/.exec(trimmed);
    if (imageBlockMatch) {
      const src = imageBlockMatch[2].trim();
      if (isSafeUrl(src)) {
        blocks.push({
          type: 'image',
          alt: imageBlockMatch[1],
          src,
        });
        i++;
        continue;
      }
    }

    // Table of Contents marker ([toc] or <!-- toc -->)
    if (/^(?:\[toc\]|<!--\s*toc\s*-->)$/i.test(trimmed)) {
      blocks.push({ type: 'toc', rawMarker: trimmed });
      i++;
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push({ type: 'hr' });
      i++;
      continue;
    }

    // Headings H1-H3
    const headingMatch = /^(#{1,3})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      const level = headingMatch[1].length as 1 | 2 | 3;
      blocks.push({
        type: 'heading',
        level,
        tokens: parseInlineMarkdown(headingMatch[2].trim()),
      });
      i++;
      continue;
    }

    // Blockquote & GFM Callouts ([!NOTE], [!TIP], [!IMPORTANT], [!WARNING], [!CAUTION])
    if (trimmed.startsWith('>')) {
      const rawQuoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        rawQuoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i++;
      }

      const firstLine = rawQuoteLines[0]?.trim() ?? '';
      const calloutMatch =
        /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*(.*)$/i.exec(firstLine);
      if (calloutMatch) {
        const kind = calloutMatch[1].toLowerCase() as CalloutKind;
        const remainder = calloutMatch[2]?.trim() ?? '';
        const bodyLines = [
          ...(remainder ? [remainder] : []),
          ...rawQuoteLines.slice(1),
        ];
        const innerBlocks = parseMarkdownBlocks(bodyLines.join('\n'), {
          singleLineParagraphs: true,
        });
        blocks.push({
          type: 'callout',
          kind,
          blocks:
            innerBlocks.length > 0
              ? innerBlocks
              : [{ type: 'paragraph', tokens: [{ type: 'text', text: '' }] }],
        });
        continue;
      }

      const innerBlocks = parseMarkdownBlocks(rawQuoteLines.join('\n'), {
        singleLineParagraphs: true,
      });
      if (innerBlocks.length > 0) {
        blocks.push({ type: 'blockquote', blocks: innerBlocks });
      }
      continue;
    }

    // Unordered or ordered list (with nested indentation support)
    if (/^(?:[-*+]|\d+\.)\s+/.test(trimmed)) {
      const { block, nextIdx } = parseListBlock(lines, i);
      blocks.push(block);
      i = nextIdx;
      continue;
    }

    // Paragraph (collect consecutive plain lines)
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !/^(#{1,3}\s+|>\s?|[-*+]\s+|\d+\.\s+|```|\$\$|!\[[^\]]*\]\([^)\s]+\)$|<img\s+[^>]+?\/?>$|<iframe\s|<video\s|<(?:div|p)\s+[^>]+>|<\/(?:div|p)>$|\[toc\]$|<!--\s*toc\s*-->$|-{3,}$|\*{3,}$)/i.test(
        lines[i].trim()
      )
    ) {
      paraLines.push(lines[i].trim());
      i++;
      if (options?.singleLineParagraphs) break;
    }
    if (paraLines.length > 0) {
      blocks.push({
        type: 'paragraph',
        tokens: parseInlineMarkdown(paraLines.join(' ')),
      });
    }
  }

  return blocks;
}

function inlineTokensToHtml(tokens: InlineToken[]): string {
  return tokens
    .map((tok) => {
      const safe = escapeHtml(tok.text);
      const innerHtml = tok.children ? inlineTokensToHtml(tok.children) : safe;
      switch (tok.type) {
        case 'bold':
          return `<strong>${innerHtml}</strong>`;
        case 'italic':
          return `<em>${innerHtml}</em>`;
        case 'underline':
          return `<u>${innerHtml}</u>`;
        case 'small':
          return `<small>${innerHtml}</small>`;
        case 'code':
          return `<code>${safe}</code>`;
        case 'br':
          return '<br data-explicit-br="true" />';
        case 'math_inline':
          return `$${safe}$`;
        case 'color': {
          const hex = tok.color && isSafeHexColor(tok.color) ? tok.color : '#18181B';
          return `<span style="color: ${hex}">${innerHtml}</span>`;
        }
        case 'image': {
          const safeSrc = tok.src && isSafeUrl(tok.src) ? escapeHtml(tok.src) : '';
          const safeAlt = escapeHtml(tok.alt ?? '');
          return safeSrc ? `<img src="${safeSrc}" alt="${safeAlt}" />` : '';
        }
        case 'link': {
          const safeHref = tok.href && isSafeUrl(tok.href) ? escapeHtml(tok.href) : '#';
          return `<a href="${safeHref}">${innerHtml}</a>`;
        }
        default:
          return safe;
      }
    })
    .join('');
}

interface BlockHtmlStyleContext {
  align?: TextAlign;
  paddingLeft?: string;
  textIndent?: string;
}

function buildStyleAttr(ctx?: BlockHtmlStyleContext): string {
  if (!ctx) return '';
  const parts: string[] = [];
  if (ctx.align) parts.push(`text-align: ${ctx.align}`);
  if (ctx.paddingLeft) parts.push(`padding-left: ${ctx.paddingLeft}`);
  if (ctx.textIndent) parts.push(`text-indent: ${ctx.textIndent}`);
  return parts.length > 0 ? ` style="${parts.join('; ')}"` : '';
}

function listItemsToHtml(items: MarkdownListItem[]): string {
  return items
    .map((item) => {
      const textHtml = inlineTokensToHtml(item.tokens);
      const childrenHtml = (item.children ?? [])
        .map((child) =>
          child.type === 'ul'
            ? `<ul>${listItemsToHtml(child.items)}</ul>`
            : `<ol>${listItemsToHtml(child.items)}</ol>`
        )
        .join('');
      return `<li>${textHtml}${childrenHtml}</li>`;
    })
    .join('');
}

function blocksToHtml(
  blocks: MarkdownBlock[],
  styleCtx?: BlockHtmlStyleContext
): string {
  const styleAttr = buildStyleAttr(styleCtx);
  return blocks
    .map((block) => {
      switch (block.type) {
        case 'heading':
          return `<h${block.level}${styleAttr}>${inlineTokensToHtml(block.tokens)}</h${block.level}>`;
        case 'paragraph':
          return `<p${styleAttr}>${inlineTokensToHtml(block.tokens)}</p>`;
        case 'blockquote':
          return `<blockquote${styleAttr}>${blocksToHtml(block.blocks)}</blockquote>`;
        case 'callout':
          return `<blockquote data-callout="${block.kind}"${styleAttr}>${blocksToHtml(block.blocks)}</blockquote>`;
        case 'ul':
          return `<ul${styleAttr}>${listItemsToHtml(block.items)}</ul>`;
        case 'ol':
          return `<ol${styleAttr}>${listItemsToHtml(block.items)}</ol>`;
        case 'codeblock':
          return `<pre><code>${escapeHtml(block.code)}</code></pre>`;
        case 'math_block':
          return `<p${styleAttr}>$$${escapeHtml(block.formula)}$$</p>`;
        case 'image': {
          const safeSrc = isSafeUrl(block.src) ? escapeHtml(block.src) : '';
          const safeAlt = escapeHtml(block.alt);
          return safeSrc
            ? `<p${styleAttr}><img src="${safeSrc}" alt="${safeAlt}" /></p>`
            : '';
        }
        case 'video': {
          const safeSrc = escapeHtml(block.src);
          const safeTitle = escapeHtml(block.title);
          return `<figure data-video-embed="true" data-video-kind="${block.kind}" data-video-src="${safeSrc}" data-video-title="${safeTitle}" contenteditable="false"><span>Video: ${safeTitle}</span><span style="color: #71717A; font-family: monospace; font-size: 11px;">${safeSrc}</span></figure>`;
        }
        case 'aligned':
          return blocksToHtml(block.blocks, {
            align: block.align ?? styleCtx?.align,
            paddingLeft: block.paddingLeft ?? styleCtx?.paddingLeft,
            textIndent: block.textIndent ?? styleCtx?.textIndent,
          });
        case 'hr':
          return '<hr />';
        case 'toc':
          return `<div data-toc-marker="true" data-toc-raw="${escapeHtml(block.rawMarker)}" contenteditable="false">Table of Contents (${escapeHtml(block.rawMarker)})</div>`;
      }
    })
    .join('');
}

export function markdownToSafeHtml(markdown: string): string {
  if (!markdown.trim()) return '';
  const blocks = parseMarkdownBlocks(markdown);
  return blocksToHtml(blocks);
}

function serializeInlineNode(node: Node, isLastChild = false): string {
  if (node.nodeType === Node.TEXT_NODE) {
    return (node.textContent ?? '').replace(/\u200B/g, '').replace(/\u00A0/g, ' ');
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return '';

  const el = node as HTMLElement;
  const tag = el.tagName.toLowerCase();

  if (tag === 'br') {
    return el.hasAttribute('data-explicit-br') || !isLastChild ? '<br />' : '';
  }

  if (tag === 'img') {
    const src =
      (el.getAttribute('data-repo-src') || el.getAttribute('src'))?.trim() ?? '';
    const alt = el.getAttribute('alt')?.trim() ?? '';
    return src && isSafeUrl(src) ? `![${alt}](${src})` : '';
  }

  const children = Array.from(el.childNodes);
  const inner = children
    .map((child, idx) => serializeInlineNode(child, idx === children.length - 1))
    .join('');

  switch (tag) {
    case 'strong':
    case 'b':
    case 'em':
    case 'i':
    case 'u':
    case 'small':
    case 'font':
    case 'span': {
      const isSemanticTag = tag !== 'span' && tag !== 'font';
      const trimmed = inner.trim();
      if (!trimmed) return isSemanticTag ? '' : inner;

      const isUnderline =
        tag === 'u' ||
        /underline/i.test(
          el.style?.textDecoration || el.style?.textDecorationLine || ''
        );
      const isItalic =
        tag === 'em' || tag === 'i' || el.style?.fontStyle === 'italic';
      const isBold =
        tag === 'strong' ||
        tag === 'b' ||
        el.style?.fontWeight === 'bold' ||
        Number(el.style?.fontWeight) >= 600;
      const isSmall =
        tag === 'small' ||
        (tag === 'font' && el.getAttribute('size') === '1') ||
        (el.style?.fontSize ? isSmallFontSizeCss(el.style.fontSize) : false);
      const rawColor = el.style?.color || el.getAttribute('color') || '';
      const hex = rawColor ? normalizeColorToHex(rawColor) : null;

      if (!isBold && !isItalic && !isUnderline && !isSmall && !hex) {
        return inner;
      }

      const leading = inner.startsWith(' ') ? ' ' : '';
      const trailing = inner.endsWith(' ') ? ' ' : '';
      let output = trimmed;

      if (isItalic) {
        output = `_${output}_`;
      }
      if (isBold) {
        output = `**${output}**`;
      }
      if (hex && isUnderline) {
        output = `<span style="color: ${hex}; text-decoration: underline;">${output}</span>`;
      } else if (isUnderline) {
        output = `<span style="text-decoration: underline;">${output}</span>`;
      } else if (hex) {
        output = `<span style="color: ${hex}">${output}</span>`;
      }
      if (isSmall) {
        output = `<small>${output}</small>`;
      }

      return `${leading}${output}${trailing}`;
    }
    case 'code': {
      const trimmed = inner.trim();
      return trimmed ? `\`${trimmed}\`` : '';
    }
    case 'a': {
      const href = el.getAttribute('href')?.trim() ?? '';
      const label = inner.trim() || href;
      if (!label) return '';
      return href && isSafeUrl(href) ? `[${label}](${href})` : label;
    }
    default:
      return inner;
  }
}

function getElementAlign(el: HTMLElement): TextAlign | null {
  const alignValue = (el.style?.textAlign || el.getAttribute('align') || '')
    .trim()
    .toLowerCase();
  if (alignValue === 'center' || alignValue === 'right') {
    return alignValue;
  }
  return null;
}

function getElementPaddingLeft(el: HTMLElement): string | null {
  const raw = (el.style?.paddingLeft || el.style?.marginLeft || '').trim();
  if (!raw || !isSafeCssLength(raw)) return null;
  if (/px$/i.test(raw)) {
    const rem = parseIndentRem(raw);
    return rem > 0 ? `${rem}rem` : null;
  }
  return raw;
}

function getElementTextIndent(el: HTMLElement): string | null {
  const raw = (el.style?.textIndent || '').trim();
  if (!raw || !isSafeCssLength(raw)) return null;
  return raw;
}

function parseSingleMarkdownOrHtmlImage(
  raw: string
): { alt: string; src: string } | null {
  let candidate = raw.trim();
  // Unwrap plain <p>...</p> if present around a single image
  const plainPMatch = /^<p>([\s\S]*)<\/p>$/i.exec(candidate);
  if (plainPMatch) {
    candidate = plainPMatch[1].trim();
  }

  const mdMatch = /^!\[([^\]]*)\]\(([^)\s]+)\)$/.exec(candidate);
  if (mdMatch) {
    const src = mdMatch[2].trim();
    if (src && isSafeUrl(src)) {
      return { alt: mdMatch[1], src };
    }
    return null;
  }

  const htmlMatch = /^<img\s+([^>]+?)\/?>$/i.exec(candidate);
  if (htmlMatch) {
    const src = unescapeHtmlEntities(getAttr(htmlMatch[1], 'src') ?? '').trim();
    const alt = unescapeHtmlEntities(getAttr(htmlMatch[1], 'alt') ?? '');
    if (src && isSafeUrl(src)) {
      return { alt, src };
    }
  }
  return null;
}

function wrapStyledMarkdown(
  styles: {
    align?: TextAlign | null;
    paddingLeft?: string | null;
    textIndent?: string | null;
  },
  content: string,
  insideBlockquote = false
): string {
  if (!content) return '';
  if (
    styles.align &&
    styles.align !== 'left' &&
    !styles.paddingLeft &&
    !styles.textIndent
  ) {
    const singleImg = parseSingleMarkdownOrHtmlImage(content);
    if (singleImg) {
      return `<p align="${styles.align}"><img src="${escapeHtml(singleImg.src)}" alt="${escapeHtml(singleImg.alt)}" /></p>`;
    }
    if (insideBlockquote) {
      return `<div align="${styles.align}">\n\n${content}\n\n</div>`;
    }
  }
  const parts: string[] = [];
  if (styles.align && styles.align !== 'left') {
    parts.push(`text-align: ${styles.align}`);
  }
  if (styles.paddingLeft) {
    parts.push(`padding-left: ${styles.paddingLeft}`);
  }
  if (styles.textIndent) {
    parts.push(`text-indent: ${styles.textIndent}`);
  }
  if (parts.length === 0) return content;
  return `<div style="${parts.join('; ')}">\n\n${content}\n\n</div>`;
}

function serializeListNode(listEl: HTMLElement, depth = 0): string {
  const tag = listEl.tagName.toLowerCase();
  const isOrdered = tag === 'ol';
  const indent = '  '.repeat(depth);
  const lines: string[] = [];
  let itemIndex = 0;

  for (const child of Array.from(listEl.children)) {
    const childTag = child.tagName.toLowerCase();
    if (childTag === 'ul' || childTag === 'ol') {
      const nested = serializeListNode(child as HTMLElement, depth + 1);
      if (nested) lines.push(nested);
      continue;
    }
    if (childTag !== 'li') continue;

    itemIndex += 1;
    const inlineNodes: Node[] = [];
    const nestedLists: HTMLElement[] = [];

    for (const liChild of Array.from(child.childNodes)) {
      if (liChild.nodeType === Node.ELEMENT_NODE) {
        const subTag = (liChild as HTMLElement).tagName.toLowerCase();
        if (subTag === 'ul' || subTag === 'ol') {
          nestedLists.push(liChild as HTMLElement);
          continue;
        }
      }
      inlineNodes.push(liChild);
    }

    const text = inlineNodes
      .map((c, idx) => serializeInlineNode(c, idx === inlineNodes.length - 1))
      .join('')
      .trim();

    if (text) {
      const prefix = isOrdered ? `${itemIndex}. ` : '- ';
      lines.push(`${indent}${prefix}${text}`);
    }

    for (const sub of nestedLists) {
      const nested = serializeListNode(sub, depth + 1);
      if (nested) lines.push(nested);
    }
  }

  return lines.join('\n');
}

function serializeBlockNode(node: Node, insideBlockquote = false): string {
  if (node.nodeType === Node.TEXT_NODE) {
    return (node.textContent ?? '').replace(/\u00A0/g, ' ').trim();
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return '';

  const el = node as HTMLElement;
  const tag = el.tagName.toLowerCase();

  if (tag === 'hr') return '---';

  if (tag === 'div' && el.getAttribute('data-toc-marker') === 'true') {
    return el.getAttribute('data-toc-raw') || '[toc]';
  }

  if (tag === 'figure' && el.getAttribute('data-video-embed') === 'true') {
    const kind = el.getAttribute('data-video-kind') === 'iframe' ? 'iframe' : 'video';
    const src = el.getAttribute('data-video-src') ?? '';
    const title = (el.getAttribute('data-video-title') ?? 'Embedded video').replace(
      /"/g,
      '&quot;'
    );
    if (!src) return '';
    if (kind === 'iframe' && isAllowedIframeSrc(src)) {
      return `<iframe src="${src}" title="${title}" width="100%" height="400" frameborder="0" allowfullscreen></iframe>`;
    }
    if (kind === 'video' && isSafeUrl(src)) {
      return `<video controls src="${src}" title="${title}"></video>`;
    }
    return '';
  }

  const align = getElementAlign(el);
  const paddingLeft = getElementPaddingLeft(el);
  const textIndent = getElementTextIndent(el);
  const blockStyles = { align, paddingLeft, textIndent };
  const blockHex = el.style?.color ? normalizeColorToHex(el.style.color) : null;
  const applyBlockColor = (text: string): string =>
    text && blockHex ? `<span style="color: ${blockHex}">${text}</span>` : text;

  if (tag === 'h1' || tag === 'h2' || tag === 'h3') {
    const level = Number(tag[1]);
    const children = Array.from(el.childNodes);
    const text = applyBlockColor(
      children
        .map((c, idx) => serializeInlineNode(c, idx === children.length - 1))
        .join('')
        .trim()
    );
    const md = text ? `${'#'.repeat(level)} ${text}` : '';
    return wrapStyledMarkdown(blockStyles, md, insideBlockquote);
  }

  if (tag === 'blockquote') {
    const calloutAttr = el.getAttribute('data-callout')?.toLowerCase();
    const calloutTag =
      calloutAttr === 'note' ||
      calloutAttr === 'tip' ||
      calloutAttr === 'important' ||
      calloutAttr === 'warning' ||
      calloutAttr === 'caution'
        ? calloutAttr.toUpperCase()
        : null;

    const childBlocks = Array.from(el.childNodes)
      .map((child) => serializeBlockNode(child, true))
      .filter(Boolean)
      .join('\n');
    const children = Array.from(el.childNodes);
    const fallback =
      childBlocks ||
      children
        .map((c, idx) => serializeInlineNode(c, idx === children.length - 1))
        .join('')
        .trim();

    if (!fallback && !calloutTag) return '';

    const bodyLines = (fallback || '')
      .split('\n')
      .map((line) => (line.trim() ? `> ${line.trim()}` : '> '));
    const md = calloutTag
      ? [`> [!${calloutTag}]`, ...bodyLines].join('\n')
      : bodyLines.join('\n');
    return wrapStyledMarkdown(blockStyles, md, false);
  }

  if (tag === 'ul' || tag === 'ol') {
    const serialized = serializeListNode(el, 0);
    return wrapStyledMarkdown(blockStyles, serialized, insideBlockquote);
  }

  if (tag === 'pre') {
    const codeText = el.textContent ?? '';
    return `\`\`\`\n${codeText.replace(/\n+$/, '')}\n\`\`\``;
  }

  if (tag === 'p' || tag === 'div') {
    const hasNestedBlocks = Array.from(el.children).some((child) =>
      [
        'p',
        'div',
        'h1',
        'h2',
        'h3',
        'ul',
        'ol',
        'blockquote',
        'pre',
        'hr',
        'figure',
      ].includes(child.tagName.toLowerCase())
    );
    if (hasNestedBlocks) {
      const inner = Array.from(el.childNodes)
        .map((child) => serializeBlockNode(child, insideBlockquote))
        .filter(Boolean)
        .join('\n\n');
      return wrapStyledMarkdown(blockStyles, inner, insideBlockquote);
    }
    const children = Array.from(el.childNodes);
    const text = applyBlockColor(
      children
        .map((c, idx) => serializeInlineNode(c, idx === children.length - 1))
        .join('')
        .trim()
    );
    return wrapStyledMarkdown(blockStyles, text, insideBlockquote);
  }

  const children = Array.from(el.childNodes);
  return children
    .map((c, idx) => serializeInlineNode(c, idx === children.length - 1))
    .join('')
    .trim();
}

export function domToMarkdown(root: HTMLElement): string {
  const blocks: string[] = [];
  let inlineBuffer = '';

  const flushInlineBuffer = () => {
    const cleaned = inlineBuffer.trim();
    if (cleaned) blocks.push(cleaned);
    inlineBuffer = '';
  };

  for (const child of Array.from(root.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) {
      inlineBuffer += (child.textContent ?? '')
        .replace(/\u200B/g, '')
        .replace(/\u00A0/g, ' ');
      continue;
    }

    if (child.nodeType === Node.ELEMENT_NODE) {
      const tag = (child as HTMLElement).tagName.toLowerCase();
      const isBlock = [
        'p',
        'div',
        'h1',
        'h2',
        'h3',
        'ul',
        'ol',
        'blockquote',
        'pre',
        'hr',
        'figure',
      ].includes(tag);

      if (isBlock) {
        flushInlineBuffer();
        const serialized = serializeBlockNode(child, false);
        if (serialized) blocks.push(serialized);
      } else {
        inlineBuffer += serializeInlineNode(child, false);
      }
    }
  }

  flushInlineBuffer();

  return blocks
    .join('\n\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function stripBlockquotePrefix(line: string, maxLevels = 1): string {
  let out = line;
  for (let i = 0; i < maxLevels; i++) {
    const next = out.replace(/^[ \t]*> ?/, '');
    if (next === out) break;
    out = next;
  }
  return out;
}

function detectBlockquoteLines(lines: string[]): {
  isBlockquote: boolean;
  quotePrefix: string;
  unprefixed: string[];
} {
  const nonEmpty = lines.filter((l) => l.trim().length > 0);
  if (nonEmpty.length === 0 || !nonEmpty.every((l) => /^[ \t]*>/.test(l))) {
    return { isBlockquote: false, quotePrefix: '', unprefixed: lines };
  }
  const match = /^([ \t]*(?:> ?)+)/.exec(nonEmpty[0]);
  const rawPrefix = match?.[1] ?? '> ';
  const quotePrefix = rawPrefix.endsWith(' ') || rawPrefix.endsWith('\t')
    ? rawPrefix
    : `${rawPrefix} `;
  const levels = Math.max(1, (rawPrefix.match(/>/g) || []).length);
  const unprefixed = lines.map((line) =>
    line.trim().length === 0 && !/^[ \t]*>/.test(line)
      ? ''
      : stripBlockquotePrefix(line, levels)
  );
  return { isBlockquote: true, quotePrefix, unprefixed };
}

function findSingleOuterWrapper(text: string): {
  tag: 'div' | 'p';
  attrs: string;
  inner: string;
} | null {
  const trimmed = text.trim();
  const openMatch = /^<(div|p)\s+([^>]+)>/i.exec(trimmed);
  if (!openMatch) return null;

  const tag = openMatch[1].toLowerCase() as 'div' | 'p';
  const tagRe = new RegExp(`<${tag}(?:\\s+[^>]*)?>|<\\/${tag}>`, 'gi');
  let depth = 0;
  let finalCloseStart = -1;
  let finalCloseEnd = -1;
  let m: RegExpExecArray | null;

  while ((m = tagRe.exec(trimmed)) !== null) {
    if (m[0].toLowerCase().startsWith(`</${tag}`)) {
      depth -= 1;
      if (depth === 0) {
        finalCloseStart = m.index;
        finalCloseEnd = tagRe.lastIndex;
        break;
      }
    } else {
      depth += 1;
    }
  }

  if (finalCloseStart === -1 || finalCloseEnd !== trimmed.length) {
    return null;
  }

  return {
    tag,
    attrs: openMatch[2],
    inner: trimmed.slice(openMatch[0].length, finalCloseStart).trim(),
  };
}

function applyRawAlignmentFormat(
  value: string,
  selectionStart: number,
  selectionEnd: number,
  targetAlign: TextAlign
): { nextValue: string; nextStart: number; nextEnd: number } {
  const allLines = value.split('\n');
  const lineStarts: number[] = [];
  const lineEnds: number[] = [];
  let cursor = 0;
  for (let idx = 0; idx < allLines.length; idx++) {
    lineStarts.push(cursor);
    const end = cursor + allLines[idx].length;
    lineEnds.push(end);
    cursor = end + 1;
  }

  const findLineIndex = (offset: number): number => {
    for (let idx = 0; idx < lineEnds.length; idx++) {
      if (offset <= lineEnds[idx]) return idx;
    }
    return Math.max(0, allLines.length - 1);
  };

  const selStartLine = findLineIndex(selectionStart);
  const effectiveEndOffset =
    selectionEnd > selectionStart && value[selectionEnd - 1] === '\n'
      ? selectionEnd - 1
      : selectionEnd;
  const selEndLine = Math.max(selStartLine, findLineIndex(effectiveEndOffset));

  // Scan for complete multi-line alignment wrappers so inner selections unwrap/update cleanly
  const completeWrappers: Array<{ startLine: number; endLine: number }> = [];
  const stack: Array<{ tag: 'div' | 'p'; lineIdx: number; hasStyleWrapper: boolean }> = [];

  for (let idx = 0; idx < allLines.length; idx++) {
    const stripped = allLines[idx].replace(/^[ \t]*(?:> ?)+/, '').trim();
    if (!stripped) continue;

    const tagRe = /<(div|p)(?:\s+([^>]+))?>|<\/(div|p)>/gi;
    let m: RegExpExecArray | null;
    while ((m = tagRe.exec(stripped)) !== null) {
      if (m[1]) {
        const tag = m[1].toLowerCase() as 'div' | 'p';
        const attrs = m[2] ?? '';
        const styles = attrs ? extractBlockStylesFromTag(attrs) : {};
        const hasStyleWrapper = Boolean(
          styles.align || styles.paddingLeft || styles.textIndent
        );
        stack.push({ tag, lineIdx: idx, hasStyleWrapper });
      } else if (m[3]) {
        const closingTag = m[3].toLowerCase() as 'div' | 'p';
        for (let s = stack.length - 1; s >= 0; s--) {
          if (stack[s].tag === closingTag) {
            const opened = stack.splice(s, 1)[0];
            if (opened.hasStyleWrapper && opened.lineIdx < idx) {
              completeWrappers.push({ startLine: opened.lineIdx, endLine: idx });
            }
            break;
          }
        }
      }
    }
  }

  // Pick the innermost enclosing wrapper containing the selection
  let rangeStartLine = selStartLine;
  let rangeEndLine = selEndLine;
  let bestSpan = Infinity;
  for (const w of completeWrappers) {
    if (w.startLine <= selStartLine && w.endLine >= selEndLine) {
      const span = w.endLine - w.startLine;
      if (span < bestSpan) {
        bestSpan = span;
        rangeStartLine = w.startLine;
        rangeEndLine = w.endLine;
      }
    }
  }

  const rangeStart = lineStarts[rangeStartLine];
  const rangeEnd = lineEnds[rangeEndLine];
  const targetLines = allLines.slice(rangeStartLine, rangeEndLine + 1);

  let { isBlockquote, quotePrefix, unprefixed } = detectBlockquoteLines(targetLines);
  let unprefixedText = unprefixed.join('\n').trim();

  let existingAlign: TextAlign | null = null;
  let paddingLeft: string | undefined;
  let textIndent: string | undefined;

  const outerWrapper = findSingleOuterWrapper(unprefixedText);
  if (outerWrapper) {
    const styles = extractBlockStylesFromTag(outerWrapper.attrs);
    if (styles.align || styles.paddingLeft || styles.textIndent) {
      existingAlign = styles.align ?? null;
      paddingLeft = styles.paddingLeft;
      textIndent = styles.textIndent;
      unprefixedText = outerWrapper.inner;

      // Also recover blockquote prefix if a broken wrapper had been placed outside `>`
      if (!isBlockquote && unprefixedText) {
        const innerQuote = detectBlockquoteLines(unprefixedText.split('\n'));
        if (innerQuote.isBlockquote) {
          isBlockquote = true;
          quotePrefix = innerQuote.quotePrefix;
          unprefixedText = innerQuote.unprefixed.join('\n').trim();
        }
      }
    }
  }

  // Keep callout header (> [!TIP], etc.) outside alignment wrapper if included in selection
  let calloutHeader = '';
  if (isBlockquote && unprefixedText) {
    const bodySplit = unprefixedText.split('\n');
    if (
      bodySplit.length > 1 &&
      /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*$/i.test(bodySplit[0].trim())
    ) {
      calloutHeader = bodySplit[0].trim();
      unprefixedText = bodySplit.slice(1).join('\n').trim();
    }
  }

  const singleImg = parseSingleMarkdownOrHtmlImage(unprefixedText);
  const isToggleOff =
    targetAlign === 'left' ||
    (existingAlign !== null && existingAlign === targetAlign);
  const nextAlign: TextAlign | null = isToggleOff ? null : targetAlign;

  let formattedBody: string;
  if (singleImg && !paddingLeft && !textIndent) {
    formattedBody = nextAlign
      ? `<p align="${nextAlign}"><img src="${escapeHtml(singleImg.src)}" alt="${escapeHtml(singleImg.alt)}" /></p>`
      : `![${singleImg.alt}](${singleImg.src})`;
  } else {
    const body = unprefixedText || 'Aligned text';
    if (!nextAlign && !paddingLeft && !textIndent) {
      formattedBody = body;
    } else if (nextAlign && !paddingLeft && !textIndent && isBlockquote) {
      formattedBody = `<div align="${nextAlign}">\n\n${body}\n\n</div>`;
    } else {
      const styleParts: string[] = [];
      if (nextAlign) styleParts.push(`text-align: ${nextAlign}`);
      if (paddingLeft) styleParts.push(`padding-left: ${paddingLeft}`);
      if (textIndent) styleParts.push(`text-indent: ${textIndent}`);
      formattedBody = `<div style="${styleParts.join('; ')}">\n\n${body}\n\n</div>`;
    }
  }

  const combinedRaw = calloutHeader
    ? `${calloutHeader}\n${formattedBody}`
    : formattedBody;

  const replacement = isBlockquote
    ? combinedRaw
        .split('\n')
        .map((line) => (line.length > 0 ? `${quotePrefix}${line}` : quotePrefix))
        .join('\n')
    : combinedRaw;

  const nextValue =
    value.slice(0, rangeStart) + replacement + value.slice(rangeEnd);
  return {
    nextValue,
    nextStart: rangeStart,
    nextEnd: rangeStart + replacement.length,
  };
}

export function applyRawMarkdownFormat(
  value: string,
  selectionStart: number,
  selectionEnd: number,
  action: FormatAction,
  options?: {
    url?: string;
    label?: string;
    color?: string;
    formula?: string;
  }
): { nextValue: string; nextStart: number; nextEnd: number } {
  const selected = value.slice(selectionStart, selectionEnd);

  if (action === 'bold') {
    const inner = selected || 'bold text';
    const inserted = `**${inner}**`;
    const nextValue =
      value.slice(0, selectionStart) + inserted + value.slice(selectionEnd);
    return {
      nextValue,
      nextStart: selectionStart + 2,
      nextEnd: selectionStart + 2 + inner.length,
    };
  }

  if (action === 'italic') {
    const inner = selected || 'italic text';
    const inserted = `_${inner}_`;
    const nextValue =
      value.slice(0, selectionStart) + inserted + value.slice(selectionEnd);
    return {
      nextValue,
      nextStart: selectionStart + 1,
      nextEnd: selectionStart + 1 + inner.length,
    };
  }

  if (action === 'underline') {
    const unwrapMatch =
      /^<span\s+style=["']\s*text-decoration\s*:\s*underline\s*;?\s*["']\s*>([\s\S]*)<\/span>$/i.exec(
        selected
      );
    if (unwrapMatch) {
      const unwrapped = unwrapMatch[1];
      const nextValue =
        value.slice(0, selectionStart) + unwrapped + value.slice(selectionEnd);
      return {
        nextValue,
        nextStart: selectionStart,
        nextEnd: selectionStart + unwrapped.length,
      };
    }
    const inner = selected || 'underlined text';
    const prefix = '<span style="text-decoration: underline;">';
    const inserted = `${prefix}${inner}</span>`;
    const nextValue =
      value.slice(0, selectionStart) + inserted + value.slice(selectionEnd);
    return {
      nextValue,
      nextStart: selectionStart + prefix.length,
      nextEnd: selectionStart + prefix.length + inner.length,
    };
  }

  if (action === 'small') {
    const unwrapMatch = /^<small\b[^>]*>([\s\S]*)<\/small>$/i.exec(selected);
    if (unwrapMatch) {
      const unwrapped = unwrapMatch[1];
      const nextValue =
        value.slice(0, selectionStart) + unwrapped + value.slice(selectionEnd);
      return {
        nextValue,
        nextStart: selectionStart,
        nextEnd: selectionStart + unwrapped.length,
      };
    }

    const openBefore = /<small\b[^>]*>$/i.exec(value.slice(0, selectionStart));
    const closeAfter = /^<\/small>/i.exec(value.slice(selectionEnd));
    if (openBefore && closeAfter) {
      const openLen = openBefore[0].length;
      const closeLen = closeAfter[0].length;
      const nextValue =
        value.slice(0, selectionStart - openLen) +
        selected +
        value.slice(selectionEnd + closeLen);
      return {
        nextValue,
        nextStart: selectionStart - openLen,
        nextEnd: selectionEnd - openLen,
      };
    }

    const inner = selected || 'small text';
    const prefix = '<small>';
    const inserted = `${prefix}${inner}</small>`;
    const nextValue =
      value.slice(0, selectionStart) + inserted + value.slice(selectionEnd);
    return {
      nextValue,
      nextStart: selectionStart + prefix.length,
      nextEnd: selectionStart + prefix.length + inner.length,
    };
  }

  if (action === 'link') {
    const label = (options?.label?.trim() || selected || 'link text').trim();
    const url = (options?.url?.trim() || 'https://').trim();
    const inserted = `[${label}](${url})`;
    const nextValue =
      value.slice(0, selectionStart) + inserted + value.slice(selectionEnd);
    return {
      nextValue,
      nextStart: selectionStart + inserted.length,
      nextEnd: selectionStart + inserted.length,
    };
  }

  if (action === 'image') {
    const alt = (options?.label?.trim() || selected || 'Image description').trim();
    const url = options?.url ? normalizeImageInput(options.url) : 'https://';
    const inserted = `![${alt}](${url || 'https://'})`;
    const nextValue =
      value.slice(0, selectionStart) + inserted + value.slice(selectionEnd);
    return {
      nextValue,
      nextStart: selectionStart + inserted.length,
      nextEnd: selectionStart + inserted.length,
    };
  }

  if (action === 'video') {
    const embed =
      buildVideoMarkdown(options?.url ?? '', options?.label) ||
      `<video controls src="${options?.url?.trim() || ''}"></video>`;
    const prefix = selectionStart > 0 && value[selectionStart - 1] !== '\n' ? '\n\n' : '';
    const suffix = selectionEnd < value.length && value[selectionEnd] !== '\n' ? '\n\n' : '';
    const inserted = `${prefix}${embed}${suffix}`;
    const nextValue =
      value.slice(0, selectionStart) + inserted + value.slice(selectionEnd);
    return {
      nextValue,
      nextStart: selectionStart + inserted.length,
      nextEnd: selectionStart + inserted.length,
    };
  }

  if (action === 'color') {
    const hex =
      options?.color && isSafeHexColor(options.color)
        ? options.color.toLowerCase()
        : '#2d1f3d';
    const cleanSelected = selected.replace(
      /^<span\s+style=["']\s*color:\s*#[0-9a-fA-F]{3,8}\s*;?\s*["']\s*>([\s\S]*)<\/span>$/i,
      '$1'
    );
    const inner = cleanSelected || 'colored text';
    const inserted = `<span style="color: ${hex}">${inner}</span>`;
    const nextValue =
      value.slice(0, selectionStart) + inserted + value.slice(selectionEnd);
    const prefixLen = `<span style="color: ${hex}">`.length;
    return {
      nextValue,
      nextStart: selectionStart + prefixLen,
      nextEnd: selectionStart + prefixLen + inner.length,
    };
  }

  if (action === 'clearColor') {
    const stripped = selected.replace(
      /<span\s+style=["']\s*color:\s*#[0-9a-fA-F]{3,8}\s*;?\s*["']\s*>([\s\S]*?)<\/span>/gi,
      '$1'
    );
    const nextValue =
      value.slice(0, selectionStart) + stripped + value.slice(selectionEnd);
    return {
      nextValue,
      nextStart: selectionStart,
      nextEnd: selectionStart + stripped.length,
    };
  }

  if (action === 'hr') {
    const prefix = selectionStart > 0 && value[selectionStart - 1] !== '\n' ? '\n\n' : '';
    const inserted = `${prefix}---\n\n`;
    const nextValue =
      value.slice(0, selectionStart) + inserted + value.slice(selectionEnd);
    return {
      nextValue,
      nextStart: selectionStart + inserted.length,
      nextEnd: selectionStart + inserted.length,
    };
  }

  if (action === 'mathInline') {
    const inner = (options?.formula ?? selected) || 'E = mc^2';
    const inserted = `$${inner}$`;
    const nextValue =
      value.slice(0, selectionStart) + inserted + value.slice(selectionEnd);
    return {
      nextValue,
      nextStart: selectionStart + 1,
      nextEnd: selectionStart + 1 + inner.length,
    };
  }

  if (action === 'mathBlock') {
    const inner =
      (options?.formula ?? selected) ||
      '\\int_0^\\infty e^{-x^2}\\,dx = \\frac{\\sqrt{\\pi}}{2}';
    const prefix = selectionStart > 0 && value[selectionStart - 1] !== '\n' ? '\n\n' : '';
    const suffix = selectionEnd < value.length && value[selectionEnd] !== '\n' ? '\n\n' : '';
    const inserted = `${prefix}$$\n${inner}\n$$${suffix}`;
    const nextValue =
      value.slice(0, selectionStart) + inserted + value.slice(selectionEnd);
    const offset = prefix.length + 3;
    return {
      nextValue,
      nextStart: selectionStart + offset,
      nextEnd: selectionStart + offset + inner.length,
    };
  }

  // Line/block-based transformations: headings, lists, blockquotes, alignment
  const lineStart = value.lastIndexOf('\n', Math.max(0, selectionStart - 1)) + 1;
  const lineEndIndex = value.indexOf('\n', selectionEnd);
  const lineEnd = lineEndIndex === -1 ? value.length : lineEndIndex;
  const blockSlice = value.slice(lineStart, lineEnd);

  if (
    action === 'alignLeft' ||
    action === 'alignCenter' ||
    action === 'alignRight'
  ) {
    const targetAlign: TextAlign =
      action === 'alignLeft'
        ? 'left'
        : action === 'alignCenter'
          ? 'center'
          : 'right';
    return applyRawAlignmentFormat(value, selectionStart, selectionEnd, targetAlign);
  }

  const lines = blockSlice.split('\n');
  let transformedLines: string[] = lines;

  if (action === 'h1' || action === 'h2' || action === 'h3') {
    const prefix = action === 'h1' ? '# ' : action === 'h2' ? '## ' : '### ';
    transformedLines = lines.map((line) => {
      const stripped = line.replace(/^#{1,6}\s+/, '');
      return `${prefix}${stripped || 'Heading'}`;
    });
  } else if (action === 'ul') {
    transformedLines = lines.map((line) => {
      const stripped = line.replace(/^([-*+]|\d+\.)\s+/, '');
      return `- ${stripped || 'List item'}`;
    });
  } else if (action === 'ol') {
    transformedLines = lines.map((line, idx) => {
      const stripped = line.replace(/^([-*+]|\d+\.)\s+/, '');
      return `${idx + 1}. ${stripped || 'List item'}`;
    });
  } else if (action === 'blockquote') {
    transformedLines = lines.map((line) => {
      const stripped = line.replace(/^>\s?/, '');
      return `> ${stripped || 'Quote'}`;
    });
  } else if (
    action === 'calloutNote' ||
    action === 'calloutTip' ||
    action === 'calloutImportant' ||
    action === 'calloutWarning' ||
    action === 'calloutCaution'
  ) {
    const tag =
      action === 'calloutNote'
        ? 'NOTE'
        : action === 'calloutTip'
          ? 'TIP'
          : action === 'calloutImportant'
            ? 'IMPORTANT'
            : action === 'calloutWarning'
              ? 'WARNING'
              : 'CAUTION';
    const placeholder =
      action === 'calloutNote'
        ? 'Useful information readers should know.'
        : action === 'calloutTip'
          ? 'Helpful advice for doing things better or more easily.'
          : action === 'calloutImportant'
            ? 'Key information readers need to know.'
            : action === 'calloutWarning'
              ? 'Urgent info that needs immediate attention to avoid problems.'
              : 'Advises about risks or negative outcomes of certain actions.';
    const cleaned = lines
      .map((line) =>
        line
          .replace(/^>\s*/, '')
          .replace(/^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*/i, '')
          .trim()
      )
      .filter(Boolean);
    const bodyLines = cleaned.length > 0 ? cleaned : [placeholder];
    const replacement = `> [!${tag}]\n${bodyLines.map((l) => `> ${l}`).join('\n')}`;
    const nextValue =
      value.slice(0, lineStart) + replacement + value.slice(lineEnd);
    return {
      nextValue,
      nextStart: lineStart + `> [!${tag}]\n> `.length,
      nextEnd: lineStart + replacement.length,
    };
  }

  const replacement = transformedLines.join('\n');
  const nextValue =
    value.slice(0, lineStart) + replacement + value.slice(lineEnd);
  return {
    nextValue,
    nextStart: lineStart,
    nextEnd: lineStart + replacement.length,
  };
}

export function applyRawTabIndent(
  value: string,
  selectionStart: number,
  selectionEnd: number,
  isShift: boolean
): { nextValue: string; nextStart: number; nextEnd: number; handled: boolean } {
  const lineStart = value.lastIndexOf('\n', Math.max(0, selectionStart - 1)) + 1;
  const lineEndIndex = value.indexOf('\n', selectionEnd);
  const lineEnd = lineEndIndex === -1 ? value.length : lineEndIndex;

  // Check if inside a fenced code block (``` ... ```)
  const beforeCursor = value.slice(0, lineStart);
  const fenceMatches = beforeCursor.match(/^```/gm);
  const inFencedCode = Boolean(fenceMatches && fenceMatches.length % 2 === 1);

  const selectedBlock = value.slice(lineStart, lineEnd);
  const selectedLines = selectedBlock.split('\n');
  const listLineRe = /^(?: *|\t*)(?:[-*+]|\d+\.)\s+/;
  const nonEmptyLines = selectedLines.filter((l) => l.trim().length > 0);
  const isListSelection =
    nonEmptyLines.length > 0 && nonEmptyLines.every((l) => listLineRe.test(l));

  // 1. Inside fenced code block OR on list item line(s): 2-space indent/outdent
  if (inFencedCode || isListSelection) {
    if (!isShift) {
      const indented = selectedLines
        .map((l) => (l.length > 0 || selectedLines.length === 1 ? `  ${l}` : l))
        .join('\n');
      const nextValue =
        value.slice(0, lineStart) + indented + value.slice(lineEnd);
      const addedChars = indented.length - selectedBlock.length;
      const firstLineShift =
        selectedLines[0].length > 0 || selectedLines.length === 1 ? 2 : 0;
      return {
        nextValue,
        nextStart: selectionStart + firstLineShift,
        nextEnd: selectionEnd + addedChars,
        handled: true,
      };
    } else {
      let removedFirst = 0;
      let removedTotal = 0;
      const outdented = selectedLines
        .map((l, idx) => {
          const m = /^( {1,2}|\t)/.exec(l);
          if (!m) return l;
          const len = m[1].length;
          if (idx === 0) removedFirst = len;
          removedTotal += len;
          return l.slice(len);
        })
        .join('\n');
      if (removedTotal === 0) {
        return {
          nextValue: value,
          nextStart: selectionStart,
          nextEnd: selectionEnd,
          handled: true,
        };
      }
      const nextValue =
        value.slice(0, lineStart) + outdented + value.slice(lineEnd);
      const nextStart = Math.max(lineStart, selectionStart - removedFirst);
      const nextEnd = Math.max(nextStart, selectionEnd - removedTotal);
      return { nextValue, nextStart, nextEnd, handled: true };
    }
  }

  // 2. Check if cursor/selection is inside or on an existing <div style="..."> or <p style="...">
  const findEnclosingStyledWrapper = (): {
    tag: 'div' | 'p';
    openStart: number;
    openEnd: number;
    attrs: string;
    closeStart: number;
    closeEnd: number;
  } | null => {
    // Check if the selected slice itself starts with an open wrapper and ends with its close tag
    const selfOpen = /^<(div|p)\s+([^>]+)>/i.exec(selectedBlock.trim());
    if (selfOpen) {
      const tag = selfOpen[1].toLowerCase() as 'div' | 'p';
      const leadingWs = selectedBlock.length - selectedBlock.trimStart().length;
      const openStart = lineStart + leadingWs;
      const openEnd = openStart + selfOpen[0].length;
      const closeRe = new RegExp(`</${tag}>\\s*$`, 'i');
      const closeM = closeRe.exec(selectedBlock);
      if (closeM) {
        const closeStart = lineStart + closeM.index;
        const closeEnd = lineEnd;
        return {
          tag,
          openStart,
          openEnd,
          attrs: selfOpen[2],
          closeStart,
          closeEnd,
        };
      }
    }

    // Otherwise scan backwards for an unclosed <div style="..."> or <p style="...">
    const prefixText = value.slice(0, selectionStart);
    const tagRe = /<(div|p)(?:\s+([^>]+))?>|<\/(div|p)>/gi;
    const stack: Array<{
      tag: 'div' | 'p';
      openStart: number;
      openEnd: number;
      attrs: string;
    }> = [];
    let m: RegExpExecArray | null;
    while ((m = tagRe.exec(prefixText)) !== null) {
      if (m[1]) {
        stack.push({
          tag: m[1].toLowerCase() as 'div' | 'p',
          openStart: m.index,
          openEnd: tagRe.lastIndex,
          attrs: m[2] ?? '',
        });
      } else if (m[3]) {
        const closingTag = m[3].toLowerCase();
        for (let s = stack.length - 1; s >= 0; s--) {
          if (stack[s].tag === closingTag) {
            stack.splice(s, 1);
            break;
          }
        }
      }
    }

    for (let s = stack.length - 1; s >= 0; s--) {
      const candidate = stack[s];
      if (!candidate.attrs) continue;
      const closeTagRe = new RegExp(`</${candidate.tag}>`, 'i');
      const afterSel = value.slice(selectionEnd);
      const closeMatch = closeTagRe.exec(afterSel);
      if (!closeMatch) continue;
      return {
        tag: candidate.tag,
        openStart: candidate.openStart,
        openEnd: candidate.openEnd,
        attrs: candidate.attrs,
        closeStart: selectionEnd + closeMatch.index,
        closeEnd: selectionEnd + closeMatch.index + closeMatch[0].length,
      };
    }

    return null;
  };

  const updateIndentInAttrs = (
    attrs: string,
    applyIndent: boolean
  ): { nextTagAttrs: string | null; changed: boolean } => {
    const existingStyle = getAttr(attrs, 'style') ?? '';
    const decls: Array<[string, string]> = [];
    for (const part of existingStyle.split(';')) {
      const colonIdx = part.indexOf(':');
      if (colonIdx === -1) continue;
      const prop = part.slice(0, colonIdx).trim().toLowerCase();
      const val = part.slice(colonIdx + 1).trim();
      if (prop && val) decls.push([prop, val]);
    }

    const indentIdx = decls.findIndex(([prop]) => prop === 'text-indent');
    let changed = false;

    if (applyIndent) {
      if (indentIdx !== -1) {
        if (decls[indentIdx][1] !== '2em') {
          decls[indentIdx] = ['text-indent', '2em'];
          changed = true;
        }
      } else {
        decls.push(['text-indent', '2em']);
        changed = true;
      }
    } else {
      for (let idx = decls.length - 1; idx >= 0; idx--) {
        const prop = decls[idx][0];
        if (prop === 'text-indent' || prop === 'padding-left' || prop === 'margin-left') {
          decls.splice(idx, 1);
          changed = true;
        }
      }
      if (!changed) {
        return { nextTagAttrs: attrs, changed: false };
      }
    }

    if (!changed) {
      return { nextTagAttrs: attrs, changed: false };
    }

    const remainingAttrs = attrs
      .replace(/style\s*=\s*(?:"[^"]*"|'[^']*')/i, '')
      .trim();

    if (decls.length === 0) {
      if (!remainingAttrs) {
        return { nextTagAttrs: null, changed: true };
      }
      return { nextTagAttrs: remainingAttrs, changed: true };
    }

    const nextStyle = decls.map(([k, v]) => `${k}: ${v}`).join('; ');
    const nextAttrs = remainingAttrs
      ? `${remainingAttrs} style="${nextStyle}"`
      : `style="${nextStyle}"`;
    return { nextTagAttrs: nextAttrs, changed: true };
  };

  const wrapper = findEnclosingStyledWrapper();
  if (wrapper) {
    const { nextTagAttrs, changed } = updateIndentInAttrs(wrapper.attrs, !isShift);
    if (!changed) {
      return {
        nextValue: value,
        nextStart: selectionStart,
        nextEnd: selectionEnd,
        handled: true,
      };
    }

    if (nextTagAttrs === null) {
      // Unwrap the <div style="...">...</div> cleanly
      const rawInner = value.slice(wrapper.openEnd, wrapper.closeStart);
      const leadingTrimMatch = /^\n{1,2}/.exec(rawInner);
      const trailingTrimMatch = /\n{1,2}$/.exec(rawInner);
      const leadLen = leadingTrimMatch ? leadingTrimMatch[0].length : 0;
      const trailLen = trailingTrimMatch ? trailingTrimMatch[0].length : 0;
      const inner = rawInner.slice(leadLen, rawInner.length - trailLen);

      const nextValue =
        value.slice(0, wrapper.openStart) + inner + value.slice(wrapper.closeEnd);
      const removedBefore = wrapper.openEnd - wrapper.openStart + leadLen;
      const nextStart = Math.max(wrapper.openStart, selectionStart - removedBefore);
      const nextEnd = Math.max(nextStart, selectionEnd - removedBefore);
      return { nextValue, nextStart, nextEnd, handled: true };
    }

    const nextOpenTag = `<${wrapper.tag} ${nextTagAttrs}>`;
    const oldOpenLen = wrapper.openEnd - wrapper.openStart;
    const diff = nextOpenTag.length - oldOpenLen;
    const nextValue =
      value.slice(0, wrapper.openStart) +
      nextOpenTag +
      value.slice(wrapper.openEnd);

    const nextStart =
      selectionStart >= wrapper.openEnd ? selectionStart + diff : selectionStart;
    const nextEnd =
      selectionEnd >= wrapper.openEnd ? selectionEnd + diff : selectionEnd;
    return { nextValue, nextStart, nextEnd, handled: true };
  }

  // 3. Plain paragraph without wrapper
  if (isShift) {
    return {
      nextValue: value,
      nextStart: selectionStart,
      nextEnd: selectionEnd,
      handled: true,
    };
  }

  // Expand to full contiguous non-empty paragraph if cursor is collapsed inside plain lines
  let paraStart = lineStart;
  let paraEnd = lineEnd;
  if (selectionStart === selectionEnd && selectedBlock.trim().length > 0) {
    while (paraStart > 0) {
      const prevNl = value.lastIndexOf('\n', paraStart - 2);
      const prevLineStart = prevNl === -1 ? 0 : prevNl + 1;
      const prevLine = value.slice(prevLineStart, paraStart - 1);
      if (
        prevLine.trim() === '' ||
        /^(#{1,3}\s+|>\s?|[-*+]\s+|\d+\.\s+|```|\$\$|<\/?(?:div|p|iframe|video)|-{3,}$|\*{3,}$)/.test(
          prevLine.trim()
        )
      ) {
        break;
      }
      paraStart = prevLineStart;
    }
    while (paraEnd < value.length) {
      const nextNl = value.indexOf('\n', paraEnd + 1);
      const nextLineEnd = nextNl === -1 ? value.length : nextNl;
      const nextLine = value.slice(paraEnd + 1, nextLineEnd);
      if (
        nextLine.trim() === '' ||
        /^(#{1,3}\s+|>\s?|[-*+]\s+|\d+\.\s+|```|\$\$|<\/?(?:div|p|iframe|video)|-{3,}$|\*{3,}$)/.test(
          nextLine.trim()
        )
      ) {
        break;
      }
      paraEnd = nextLineEnd;
    }
  }

  const paraContent = value.slice(paraStart, paraEnd);
  const openTag = '<div style="text-indent: 2em">\n\n';
  const closeTag = '\n\n</div>';

  if (paraContent.trim() === '') {
    const inserted = `${openTag}${closeTag}`;
    const nextValue = value.slice(0, paraStart) + inserted + value.slice(paraEnd);
    const caret = paraStart + openTag.length;
    return { nextValue, nextStart: caret, nextEnd: caret, handled: true };
  }

  const inserted = `${openTag}${paraContent}${closeTag}`;
  const nextValue = value.slice(0, paraStart) + inserted + value.slice(paraEnd);
  return {
    nextValue,
    nextStart: selectionStart + openTag.length,
    nextEnd: selectionEnd + openTag.length,
    handled: true,
  };
}

export function applyRawEnterReset(
  value: string,
  selectionStart: number,
  selectionEnd: number
): { nextValue: string; nextStart: number; nextEnd: number; handled: boolean } {
  const prefixText = value.slice(0, selectionStart);
  const tagRe = /<(div|p)(?:\s+([^>]+))?>|<\/(div|p)>/gi;
  const stack: Array<{
    tag: 'div' | 'p';
    openStart: number;
    openEnd: number;
    attrs: string;
  }> = [];
  let m: RegExpExecArray | null;

  while ((m = tagRe.exec(prefixText)) !== null) {
    if (m[1]) {
      stack.push({
        tag: m[1].toLowerCase() as 'div' | 'p',
        openStart: m.index,
        openEnd: tagRe.lastIndex,
        attrs: m[2] ?? '',
      });
    } else if (m[3]) {
      const closingTag = m[3].toLowerCase();
      for (let s = stack.length - 1; s >= 0; s--) {
        if (stack[s].tag === closingTag) {
          stack.splice(s, 1);
          break;
        }
      }
    }
  }

  if (stack.length === 0) {
    return { nextValue: value, nextStart: selectionStart, nextEnd: selectionEnd, handled: false };
  }

  const candidate = stack[stack.length - 1];
  if (!candidate.attrs) {
    return { nextValue: value, nextStart: selectionStart, nextEnd: selectionEnd, handled: false };
  }
  const styles = extractBlockStylesFromTag(candidate.attrs);
  if (!styles.textIndent && !styles.paddingLeft) {
    return { nextValue: value, nextStart: selectionStart, nextEnd: selectionEnd, handled: false };
  }

  const closeTagRe = new RegExp(`</${candidate.tag}>`, 'i');
  const afterSel = value.slice(selectionEnd);
  const closeMatch = closeTagRe.exec(afterSel);
  if (!closeMatch) {
    return { nextValue: value, nextStart: selectionStart, nextEnd: selectionEnd, handled: false };
  }

  const closeStart = selectionEnd + closeMatch.index;
  const closeEnd = closeStart + closeMatch[0].length;
  const beforeCaret = value.slice(candidate.openEnd, selectionStart);
  const afterCaret = value.slice(selectionEnd, closeStart);

  const rawClose =
    candidate.tag === 'div'
      ? `${beforeCaret.replace(/\s+$/, '')}\n\n</div>`
      : `${beforeCaret.replace(/\s+$/, '')}</p>`;

  const trailingRest = value.slice(closeEnd).replace(/^\n+/, '');
  const nextStyleParts: string[] = [];
  if (styles.align && styles.align !== 'left') {
    nextStyleParts.push(`text-align: ${styles.align}`);
  }
  const hasRemainingWrapper = nextStyleParts.length > 0;
  const nextOpen = hasRemainingWrapper
    ? `<${candidate.tag} style="${nextStyleParts.join('; ')}">${candidate.tag === 'div' ? '\n\n' : ''}`
    : '';
  const nextClose = hasRemainingWrapper
    ? `${candidate.tag === 'div' ? '\n\n' : ''}</${candidate.tag}>`
    : '';

  const afterTrimmed = afterCaret.trim();
  const separator = '\n\n';
  const afterSection = afterTrimmed
    ? `${nextOpen}${afterTrimmed}${nextClose}`
    : `${nextOpen}${nextClose}`;

  const suffix = trailingRest ? `\n\n${trailingRest}` : '';
  const replacement = `${rawClose}${separator}${afterSection}${suffix}`;
  const nextValue = value.slice(0, candidate.openEnd) + replacement;

  const caretOffset = candidate.openEnd + rawClose.length + separator.length + nextOpen.length;
  return {
    nextValue,
    nextStart: caretOffset,
    nextEnd: caretOffset,
    handled: true,
  };
}

export function calculateReadingStats(markdown: string): {
  words: number;
  minutes: number;
} {
  const plain = markdown
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\[toc\]/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[#>*_`[\]()$-]/g, ' ')
    .trim();
  if (!plain) return { words: 0, minutes: 0 };
  const words = plain.split(/\s+/).filter(Boolean).length;
  const minutes = Math.max(1, Math.ceil(words / 220));
  return { words, minutes };
}
