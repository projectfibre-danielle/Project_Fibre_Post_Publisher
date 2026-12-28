export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function unescapeHtmlEntities(text: string): string {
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
  if (/[\u0000-\u001F\u007F]/.test(trimmed)) return false;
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

const VOID_HTML_TAGS = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
]);

const DROP_SUBTREE_TAGS = new Set([
  'script',
  'style',
  'noscript',
  'template',
  'object',
  'embed',
  'applet',
  'base',
  'link',
  'meta',
  'title',
  'head',
  'svg',
  'math',
  'form',
  'input',
  'textarea',
  'select',
  'button',
  'option',
  'optgroup',
  'xml',
]);

const ALLOWED_AUTHOR_TAGS = new Set([
  'address',
  'article',
  'aside',
  'audio',
  'a',
  'abbr',
  'b',
  'blockquote',
  'br',
  'caption',
  'cite',
  'code',
  'col',
  'colgroup',
  'dd',
  'del',
  'details',
  'div',
  'dl',
  'dt',
  'em',
  'figcaption',
  'figure',
  'footer',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'header',
  'hr',
  'i',
  'iframe',
  'img',
  'ins',
  'kbd',
  'li',
  'main',
  'mark',
  'nav',
  'ol',
  'p',
  'pre',
  'q',
  's',
  'samp',
  'section',
  'small',
  'source',
  'span',
  'strike',
  'strong',
  'sub',
  'summary',
  'sup',
  'table',
  'tbody',
  'td',
  'tfoot',
  'th',
  'thead',
  'time',
  'tr',
  'u',
  'ul',
  'var',
  'video',
  'wbr',
]);

const PASTE_KEEP_TAGS = new Set([
  'a',
  'b',
  'blockquote',
  'br',
  'caption',
  'code',
  'col',
  'colgroup',
  'dd',
  'del',
  'details',
  'div',
  'dl',
  'dt',
  'em',
  'figcaption',
  'figure',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'hr',
  'i',
  'img',
  'ins',
  'kbd',
  'li',
  'mark',
  'ol',
  'p',
  'pre',
  'q',
  's',
  'section',
  'aside',
  'article',
  'small',
  'span',
  'strike',
  'strong',
  'sub',
  'summary',
  'sup',
  'table',
  'tbody',
  'td',
  'tfoot',
  'th',
  'thead',
  'tr',
  'u',
  'ul',
]);

const SAFE_AUTHOR_STYLE_PROPS = new Set([
  'align-items',
  'background',
  'background-color',
  'border',
  'border-bottom',
  'border-collapse',
  'border-color',
  'border-left',
  'border-radius',
  'border-right',
  'border-top',
  'color',
  'display',
  'font-family',
  'font-size',
  'font-style',
  'font-weight',
  'gap',
  'height',
  'justify-content',
  'letter-spacing',
  'line-height',
  'list-style-type',
  'margin',
  'margin-bottom',
  'margin-left',
  'margin-right',
  'margin-top',
  'max-height',
  'max-width',
  'min-width',
  'padding',
  'padding-bottom',
  'padding-left',
  'padding-right',
  'padding-top',
  'table-layout',
  'text-align',
  'text-decoration',
  'text-decoration-line',
  'text-indent',
  'vertical-align',
  'white-space',
  'width',
]);

const SAFE_COMMON_ATTRS = new Set([
  'align',
  'alt',
  'aria-label',
  'class',
  'colspan',
  'controls',
  'datetime',
  'height',
  'id',
  'loading',
  'loop',
  'muted',
  'open',
  'playsinline',
  'rel',
  'reversed',
  'role',
  'rowspan',
  'scope',
  'start',
  'target',
  'title',
  'type',
  'width',
]);

const MAX_SANITIZE_DEPTH = 48;
const MAX_SANITIZE_NODES = 25000;

export function sanitizeCssStyle(
  rawStyle: string,
  mode: 'paste' | 'author' = 'author'
): string {
  if (!rawStyle) return '';
  const cleanedRaw = rawStyle.replace(/\/\*[\s\S]*?\*\//g, '').trim();
  if (!cleanedRaw) return '';
  if (/(?:url\s*\(|expression\s*\(|javascript:|vbscript:|@import|behavior\s*:|-moz-binding)/i.test(cleanedRaw)) {
    return '';
  }

  const out: string[] = [];
  for (const decl of cleanedRaw.split(';')) {
    const colonIdx = decl.indexOf(':');
    if (colonIdx === -1) continue;
    const prop = decl.slice(0, colonIdx).trim().toLowerCase();
    const val = decl.slice(colonIdx + 1).trim();
    if (!prop || !val) continue;

    if (mode === 'paste') {
      if (prop === 'color') {
        const hex = normalizeColorToHex(val);
        if (hex && hex !== '#000000' && hex !== '#18181b') {
          out.push(`color: ${hex}`);
        }
      } else if (prop === 'text-align') {
        const lower = val.toLowerCase();
        if (lower === 'left' || lower === 'center' || lower === 'right') {
          out.push(`text-align: ${lower}`);
        }
      } else if (prop === 'text-decoration' || prop === 'text-decoration-line') {
        if (/underline/i.test(val)) {
          out.push('text-decoration: underline');
        }
      } else if (prop === 'padding-left' && isSafeCssLength(val)) {
        out.push(`padding-left: ${val}`);
      } else if (prop === 'text-indent' && isSafeCssLength(val)) {
        out.push(`text-indent: ${val}`);
      } else if (prop === 'font-weight') {
        const num = Number(val);
        if (val.toLowerCase() === 'bold' || (Number.isFinite(num) && num >= 600)) {
          out.push('font-weight: bold');
        }
      } else if (prop === 'font-style' && val.toLowerCase() === 'italic') {
        out.push('font-style: italic');
      } else if (prop === 'font-size') {
        const s = val.toLowerCase();
        const isSmall =
          s === 'xx-small' ||
          s === 'x-small' ||
          s === 'smaller' ||
          (/^\d+(?:\.\d+)?(em|rem)$/.test(s) && parseFloat(s) <= 0.85) ||
          (/^\d+(?:\.\d+)?px$/.test(s) && parseFloat(s) <= 12.5);
        if (isSmall) out.push(`font-size: ${val}`);
      } else if (prop === 'background-color') {
        const lower = val.toLowerCase();
        if (
          !/[<>]/.test(val) &&
          lower !== 'transparent' &&
          lower !== 'inherit' &&
          lower !== 'initial' &&
          lower !== 'rgba(0, 0, 0, 0)' &&
          lower !== '#ffffff' &&
          lower !== 'rgb(255, 255, 255)' &&
          lower !== 'white'
        ) {
          out.push(`background-color: ${val}`);
        }
      }
      continue;
    }

    if (!SAFE_AUTHOR_STYLE_PROPS.has(prop)) continue;
    if (/[<>]/.test(val)) continue;
    out.push(`${prop}: ${val}`);
  }

  return out.join('; ');
}

export function stripHeavyPasteNoise(rawHtml: string): string {
  if (!rawHtml) return '';
  let out = rawHtml;
  // Remove massive non-content head/style/script/comment blocks before DOM parsing
  if (/<(?:script|style|head|noscript|template|xml)\b|<!--/i.test(out)) {
    out = out
      .replace(/<head\b[^>]*>[\s\S]*?<\/head>/gi, '')
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
      .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '')
      .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, '')
      .replace(/<template\b[^>]*>[\s\S]*?<\/template>/gi, '')
      .replace(/<xml\b[^>]*>[\s\S]*?<\/xml>/gi, '')
      .replace(/<!--[\s\S]*?-->/g, '');
  }
  // Drop giant inline data: URIs before DOMParser builds huge attribute strings
  if (out.length > 8192 && /data:/i.test(out)) {
    out = out.replace(/(["'])data:[^"']{256,}\1/gi, '$1$1');
  }
  return out;
}

function copySafeAttributes(
  sourceEl: HTMLElement,
  targetEl: HTMLElement,
  tag: string,
  mode: 'paste' | 'author'
): boolean {
  if (tag === 'a') {
    const href = sourceEl.getAttribute('href')?.trim() ?? '';
    if (href && isSafeUrl(href)) {
      targetEl.setAttribute('href', href);
      const target = sourceEl.getAttribute('target')?.trim();
      if (target === '_blank') {
        targetEl.setAttribute('target', '_blank');
        targetEl.setAttribute('rel', 'noopener noreferrer');
      }
    }
  }

  if (tag === 'img') {
    const src = (
      sourceEl.getAttribute('data-repo-src') ||
      sourceEl.getAttribute('src') ||
      ''
    ).trim();
    if (!src || !isSafeUrl(src)) return false;
    if (mode === 'paste' && isRepoAssetPath(src)) {
      targetEl.setAttribute('data-repo-src', src);
    }
    targetEl.setAttribute('src', src);
    targetEl.setAttribute('alt', sourceEl.getAttribute('alt') ?? '');
  }

  if (tag === 'video' || tag === 'audio' || tag === 'source') {
    const src = (sourceEl.getAttribute('src') ?? '').trim();
    if (src) {
      if (!isSafeUrl(src)) return false;
      targetEl.setAttribute('src', src);
    }
    const poster = (sourceEl.getAttribute('poster') ?? '').trim();
    if (poster && isSafeUrl(poster)) {
      targetEl.setAttribute('poster', poster);
    }
  }

  if (tag === 'iframe') {
    const src = (sourceEl.getAttribute('src') ?? '').trim();
    if (!src || !isAllowedIframeSrc(src)) return false;
    targetEl.setAttribute('src', src);
    const title = sourceEl.getAttribute('title');
    if (title) targetEl.setAttribute('title', title);
    const width = sourceEl.getAttribute('width');
    const height = sourceEl.getAttribute('height');
    if (width && /^\d{1,4}%?$/.test(width.trim())) {
      targetEl.setAttribute('width', width.trim());
    }
    if (height && /^\d{1,4}%?$/.test(height.trim())) {
      targetEl.setAttribute('height', height.trim());
    }
    if (sourceEl.hasAttribute('allowfullscreen')) {
      targetEl.setAttribute('allowfullscreen', '');
    }
    return true;
  }

  if (tag === 'blockquote') {
    const callout = sourceEl.getAttribute('data-callout');
    if (
      callout &&
      /^(note|tip|important|warning|caution)$/i.test(callout.trim())
    ) {
      targetEl.setAttribute('data-callout', callout.trim().toLowerCase());
    }
  }

  const styleRaw = sourceEl.getAttribute('style') ?? '';
  const safeStyle = sanitizeCssStyle(styleRaw, mode);
  if (safeStyle) {
    targetEl.setAttribute('style', safeStyle);
  }

  if (mode === 'paste') {
    const align = (
      sourceEl.getAttribute('align') ||
      sourceEl.style?.textAlign ||
      ''
    )
      .trim()
      .toLowerCase();
    if (
      (tag === 'p' || tag === 'div' || tag === 'h1' || tag === 'h2' || tag === 'h3') &&
      (align === 'left' || align === 'center' || align === 'right')
    ) {
      targetEl.style.textAlign = align;
    }
    for (const attrName of ['colspan', 'rowspan', 'scope', 'start', 'reversed', 'open', 'title', 'alt', 'width', 'height']) {
      if (sourceEl.hasAttribute(attrName)) {
        const val = sourceEl.getAttribute(attrName) ?? '';
        if (val.length <= 200) targetEl.setAttribute(attrName, val);
      }
    }
    return true;
  }

  for (const attr of Array.from(sourceEl.attributes)) {
    const name = attr.name.toLowerCase();
    if (
      name === 'style' ||
      name === 'src' ||
      name === 'href' ||
      name === 'poster' ||
      name === 'target' ||
      name === 'rel'
    ) {
      continue;
    }
    if (name.startsWith('on') || name === 'srcdoc' || name === 'formaction') {
      continue;
    }
    if (name === 'data-repo-src' || name === 'data-resolved-key' || name === 'contenteditable') {
      continue;
    }
    if (SAFE_COMMON_ATTRS.has(name) || /^data-[a-z0-9-]+$/.test(name)) {
      targetEl.setAttribute(name, attr.value);
    }
  }
  return true;
}

export function sanitizeHtmlToFragment(
  rawHtml: string,
  mode: 'paste' | 'author' = 'paste'
): DocumentFragment {
  const doc = document;
  const fragment = doc.createDocumentFragment();
  if (!rawHtml.trim()) return fragment;

  const cleanedInput = stripHeavyPasteNoise(rawHtml);
  const parser = new DOMParser();
  const parsedDoc = parser.parseFromString(cleanedInput, 'text/html');
  const allowedTags = mode === 'paste' ? PASTE_KEEP_TAGS : ALLOWED_AUTHOR_TAGS;

  interface Frame {
    sourceChildren: ChildNode[];
    index: number;
    targetParent: Node;
    depth: number;
  }

  const stack: Frame[] = [
    {
      sourceChildren: Array.from(parsedDoc.body.childNodes),
      index: 0,
      targetParent: fragment,
      depth: 0,
    },
  ];

  let processedNodes = 0;

  while (stack.length > 0 && processedNodes < MAX_SANITIZE_NODES) {
    const top = stack[stack.length - 1];
    if (top.index >= top.sourceChildren.length) {
      stack.pop();
      continue;
    }

    const child = top.sourceChildren[top.index++];
    processedNodes += 1;

    if (child.nodeType === Node.TEXT_NODE) {
      const textVal = child.textContent ?? '';
      if (textVal) {
        top.targetParent.appendChild(doc.createTextNode(textVal));
      }
      continue;
    }

    if (child.nodeType !== Node.ELEMENT_NODE) continue;

    const sourceEl = child as HTMLElement;
    let tag = sourceEl.tagName.toLowerCase();

    if (DROP_SUBTREE_TAGS.has(tag)) {
      continue;
    }

    if (tag === 'center') {
      tag = 'div';
    }

    // If depth exceeds cap or tag isn't kept, flatten children into current parent
    if (top.depth >= MAX_SANITIZE_DEPTH || !allowedTags.has(tag)) {
      if (sourceEl.childNodes.length > 0) {
        stack.push({
          sourceChildren: Array.from(sourceEl.childNodes),
          index: 0,
          targetParent: top.targetParent,
          depth: top.depth,
        });
      }
      continue;
    }

    // In paste mode, unwrap empty decorative <span> wrappers cleanly
    if (
      mode === 'paste' &&
      tag === 'span' &&
      (!sourceEl.getAttribute('style') ||
        !sanitizeCssStyle(sourceEl.getAttribute('style') ?? '', 'paste'))
    ) {
      if (sourceEl.childNodes.length > 0) {
        stack.push({
          sourceChildren: Array.from(sourceEl.childNodes),
          index: 0,
          targetParent: top.targetParent,
          depth: top.depth,
        });
      }
      continue;
    }

    const cleanEl = doc.createElement(tag);
    if (sourceEl.tagName.toLowerCase() === 'center') {
      cleanEl.setAttribute('align', 'center');
      if (mode === 'paste') cleanEl.style.textAlign = 'center';
    }

    const ok = copySafeAttributes(sourceEl, cleanEl, tag, mode);
    if (!ok) continue;

    top.targetParent.appendChild(cleanEl);

    if (sourceEl.childNodes.length > 0 && !VOID_HTML_TAGS.has(tag)) {
      stack.push({
        sourceChildren: Array.from(sourceEl.childNodes),
        index: 0,
        targetParent: cleanEl,
        depth: top.depth + 1,
      });
    }
  }

  return fragment;
}

export function sanitizeAuthorHtml(rawHtml: string): string {
  if (!rawHtml.trim()) return '';
  const stripped = stripHeavyPasteNoise(rawHtml);

  if (typeof DOMParser !== 'undefined' && typeof document !== 'undefined') {
    const frag = sanitizeHtmlToFragment(stripped, 'author');
    const wrapper = document.createElement('div');
    wrapper.appendChild(frag);
    return wrapper.innerHTML;
  }

  // Fallback for non-DOM environments (Node unit tests)
  return stripped
    .replace(/<(script|style|iframe|object|embed|svg|form)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|src)\s*=\s*(["'])\s*(?:javascript|vbscript|data):[^"']*\2/gi, '$1=$2#$2');
}

export function serializeSanitizedHtmlElement(rootEl: HTMLElement): string {
  const serializeNode = (node: Node, depth: number): string => {
    if (depth > MAX_SANITIZE_DEPTH) {
      return escapeHtml(node.textContent ?? '');
    }
    if (node.nodeType === Node.TEXT_NODE) {
      return escapeHtml((node.textContent ?? '').replace(/\u200B/g, ''));
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return '';

    const el = node as HTMLElement;
    const tag = el.tagName.toLowerCase();
    if (DROP_SUBTREE_TAGS.has(tag)) return '';
    if (!ALLOWED_AUTHOR_TAGS.has(tag)) {
      return Array.from(el.childNodes)
        .map((c) => serializeNode(c, depth + 1))
        .join('');
    }

    const attrs: string[] = [];
    if (tag === 'img') {
      const src = (
        el.getAttribute('data-repo-src') ||
        el.getAttribute('src') ||
        ''
      ).trim();
      if (!src || !isSafeUrl(src)) return '';
      attrs.push(`src="${escapeHtml(src)}"`);
      attrs.push(`alt="${escapeHtml(el.getAttribute('alt') ?? '')}"`);
    } else if (tag === 'a') {
      const href = (el.getAttribute('href') ?? '').trim();
      if (href && isSafeUrl(href)) {
        attrs.push(`href="${escapeHtml(href)}"`);
        if (el.getAttribute('target')?.trim() === '_blank') {
          attrs.push('target="_blank"');
          attrs.push('rel="noopener noreferrer"');
        }
      }
    } else if (tag === 'iframe') {
      const src = (el.getAttribute('src') ?? '').trim();
      if (!src || !isAllowedIframeSrc(src)) return '';
      attrs.push(`src="${escapeHtml(src)}"`);
    } else if (tag === 'video' || tag === 'audio' || tag === 'source') {
      const src = (el.getAttribute('src') ?? '').trim();
      if (src) {
        if (!isSafeUrl(src)) return '';
        attrs.push(`src="${escapeHtml(src)}"`);
      }
    }

    const styleVal = sanitizeCssStyle(el.getAttribute('style') ?? '', 'author');
    if (styleVal) {
      attrs.push(`style="${escapeHtml(styleVal)}"`);
    }

    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      if (
        name === 'style' ||
        name === 'src' ||
        name === 'href' ||
        name === 'alt' ||
        name === 'target' ||
        name === 'rel' ||
        name === 'data-repo-src' ||
        name === 'data-resolved-key' ||
        name === 'contenteditable'
      ) {
        continue;
      }
      if (name.startsWith('on') || name === 'srcdoc' || name === 'formaction') {
        continue;
      }
      if (SAFE_COMMON_ATTRS.has(name) || /^data-[a-z0-9-]+$/.test(name)) {
        attrs.push(
          attr.value === ''
            ? name
            : `${name}="${escapeHtml(attr.value)}"`
        );
      }
    }

    const attrStr = attrs.length > 0 ? ` ${attrs.join(' ')}` : '';
    if (VOID_HTML_TAGS.has(tag)) {
      return `<${tag}${attrStr} />`;
    }

    const inner = Array.from(el.childNodes)
      .map((c) => serializeNode(c, depth + 1))
      .join('');
    return `<${tag}${attrStr}>${inner}</${tag}>`;
  };

  return serializeNode(rootEl, 0);
}

const KIT_HOST_SUFFIXES = ['kit.com', 'convertkit.com', 'ck.page'] as const;
const KIT_ASSET_HOST_SUFFIXES = [
  'filekitcdn.com',
  'kit.com',
  'convertkit.com',
  'ck.page',
] as const;

function matchesAllowedHostSuffix(
  hostname: string,
  suffixes: readonly string[]
): boolean {
  const host = hostname.trim().toLowerCase();
  return suffixes.some(
    (suffix) => host === suffix || host.endsWith(`.${suffix}`)
  );
}

export function isAllowedKitScriptSrc(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed || /[\u0000-\u001F\u007F\s<>"'`]/.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return false;
    if (!matchesAllowedHostSuffix(parsed.hostname, KIT_HOST_SUFFIXES)) {
      return false;
    }
    return (
      /\.js$/i.test(parsed.pathname) ||
      parsed.pathname.toLowerCase().startsWith('/forms/')
    );
  } catch {
    return false;
  }
}

export function isAllowedKitFormAction(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed || /[\u0000-\u001F\u007F\s<>"'`]/.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return false;
    if (
      !matchesAllowedHostSuffix(parsed.hostname, ['kit.com', 'convertkit.com'])
    ) {
      return false;
    }
    return /^\/forms\/[a-zA-Z0-9_-]+(?:\/subscriptions)?\/?$/i.test(
      parsed.pathname
    );
  } catch {
    return false;
  }
}

function isAllowedKitAssetUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed || /[\u0000-\u001F\u007F]/.test(trimmed)) return false;
  if (/^data:image\/svg\+xml/i.test(trimmed)) {
    if (/[<>`"]/.test(trimmed)) return false;
    // Allow inline SVG badge icons as long as they contain no scripts or event handlers
    let decoded = trimmed;
    try {
      decoded = decodeURIComponent(trimmed);
    } catch {
      // Keep raw string if partially encoded
    }
    return (
      !/<(?:script|iframe|object|embed|foreignobject)\b/i.test(decoded) &&
      !/\son[a-z]+\s*=/i.test(decoded) &&
      !/javascript:|vbscript:/i.test(decoded)
    );
  }
  if (/[\s<>"'`]/.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    return (
      parsed.protocol === 'https:' &&
      matchesAllowedHostSuffix(parsed.hostname, KIT_ASSET_HOST_SUFFIXES)
    );
  } catch {
    return false;
  }
}

const SAFE_KIT_STYLE_PROPS = new Set([
  'align-items',
  'background',
  'background-color',
  'background-image',
  'background-position',
  'background-repeat',
  'background-size',
  'border',
  'border-bottom',
  'border-color',
  'border-left',
  'border-radius',
  'border-right',
  'border-top',
  'box-shadow',
  'color',
  'display',
  'flex',
  'font-family',
  'font-size',
  'font-style',
  'font-weight',
  'gap',
  'grid-template-columns',
  'height',
  'justify-content',
  'letter-spacing',
  'line-height',
  'margin',
  'margin-bottom',
  'margin-left',
  'margin-right',
  'margin-top',
  'max-height',
  'max-width',
  'min-height',
  'min-width',
  'opacity',
  'overflow',
  'padding',
  'padding-bottom',
  'padding-left',
  'padding-right',
  'padding-top',
  'position',
  'text-align',
  'text-decoration',
  'text-decoration-line',
  'width',
]);

function sanitizeKitElementStyle(rawStyle: string): string {
  if (!rawStyle) return '';
  const cleanedRaw = rawStyle.replace(/\/\*[\s\S]*?\*\//g, '').trim();
  if (!cleanedRaw) return '';
  if (
    /(?:expression\s*\(|javascript:|vbscript:|@import|behavior\s*:|-moz-binding)/i.test(
      cleanedRaw
    )
  ) {
    return '';
  }

  const out: string[] = [];
  for (const decl of cleanedRaw.split(';')) {
    const colonIdx = decl.indexOf(':');
    if (colonIdx === -1) continue;
    const prop = decl.slice(0, colonIdx).trim().toLowerCase();
    const val = decl.slice(colonIdx + 1).trim();
    if (!prop || !val || !SAFE_KIT_STYLE_PROPS.has(prop)) continue;
    if (/[<>]/.test(val)) continue;

    if (/url\s*\(/i.test(val)) {
      let urlSafe = true;
      const normalizedVal = val.replace(
        /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)/gi,
        (_m, q1, q2, q3) => {
          const candidate = (q1 ?? q2 ?? q3 ?? '').trim();
          if (!isAllowedKitAssetUrl(candidate)) {
            urlSafe = false;
            return 'none';
          }
          return `url("${candidate}")`;
        }
      );
      if (!urlSafe) continue;
      out.push(`${prop}: ${normalizedVal}`);
      continue;
    }

    out.push(`${prop}: ${val}`);
  }

  return out.join('; ');
}

function sanitizeKitStyleCss(rawCss: string): string {
  if (!rawCss) return '';
  if (rawCss.includes('<')) return '';
  if (
    /(?:expression\s*\(|javascript:|vbscript:|@import|behavior\s*:|-moz-binding)/i.test(
      rawCss
    )
  ) {
    return '';
  }

  let hasBlockedUrl = false;
  const cleaned = rawCss.replace(
    /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)/gi,
    (_m, q1, q2, q3) => {
      const candidate = (q1 ?? q2 ?? q3 ?? '').trim();
      if (!isAllowedKitAssetUrl(candidate)) {
        hasBlockedUrl = true;
        return 'none';
      }
      return `url("${candidate}")`;
    }
  );
  if (hasBlockedUrl) return '';
  return cleaned.trim();
}

const ALLOWED_KIT_TAGS = new Set([
  'form',
  'div',
  'span',
  'p',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'ul',
  'ol',
  'li',
  'blockquote',
  'hr',
  'a',
  'img',
  'input',
  'select',
  'option',
  'optgroup',
  'textarea',
  'button',
  'label',
  'fieldset',
  'legend',
  'small',
  'strong',
  'b',
  'em',
  'i',
  'u',
  'br',
  'style',
]);

const ALLOWED_KIT_ATTRS = new Set([
  'action',
  'alt',
  'aria-label',
  'aria-labelledby',
  'autocomplete',
  'checked',
  'class',
  'disabled',
  'for',
  'height',
  'id',
  'maxlength',
  'method',
  'min-width',
  'multiple',
  'name',
  'placeholder',
  'readonly',
  'rel',
  'required',
  'role',
  'rows',
  'selected',
  'tabindex',
  'target',
  'title',
  'type',
  'value',
  'width',
]);

export interface KitEmbedResult {
  kind: 'html' | 'js';
  uid?: string;
  title?: string;
  scriptSrc?: string;
  html: string;
}

function sanitizeKitScriptTagAttrs(attrs: Record<string, string>): string | null {
  const src = (attrs.src ?? '').trim();
  if (!isAllowedKitScriptSrc(src)) return null;

  const outAttrs: string[] = [];
  if ('async' in attrs) {
    outAttrs.push('async');
  }
  const uid = (attrs['data-uid'] ?? '').trim();
  if (uid && /^[a-zA-Z0-9_-]{3,64}$/.test(uid)) {
    outAttrs.push(`data-uid="${escapeHtml(uid)}"`);
  }
  outAttrs.push(`src="${escapeHtml(src)}"`);
  return `<script ${outAttrs.join(' ')}></script>`;
}

function extractAttrMapFromTagString(attrStr: string): Record<string, string> {
  const map: Record<string, string> = {};
  const attrRe =
    /([a-zA-Z_:][a-zA-Z0-9_.:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
  let m: RegExpExecArray | null;
  while ((m = attrRe.exec(attrStr)) !== null) {
    const name = m[1].toLowerCase();
    const val = unescapeHtmlEntities(m[2] ?? m[3] ?? m[4] ?? '');
    map[name] = val;
  }
  return map;
}

export function sanitizeKitEmbed(rawHtml: string): KitEmbedResult | null {
  const trimmed = rawHtml.trim();
  if (!trimmed) return null;

  // Browser DOMParser path (full element/attribute tree validation)
  if (typeof DOMParser !== 'undefined' && typeof document !== 'undefined') {
    const parser = new DOMParser();
    const parsed = parser.parseFromString(
      `<!doctype html><html><head></head><body>${trimmed}</body></html>`,
      'text/html'
    );
    const topNodes = [
      ...Array.from(parsed.head.childNodes),
      ...Array.from(parsed.body.childNodes),
    ];

    const scriptParts: string[] = [];
    const formParts: string[] = [];
    let uid: string | undefined;
    let title: string | undefined;
    let scriptSrc: string | undefined;

    for (const node of topNodes) {
      if (node.nodeType === Node.TEXT_NODE) {
        if ((node.textContent ?? '').trim() !== '') {
          return null;
        }
        continue;
      }
      if (node.nodeType === Node.COMMENT_NODE) {
        continue;
      }
      if (node.nodeType !== Node.ELEMENT_NODE) {
        return null;
      }

      const el = node as HTMLElement;
      const tag = el.tagName.toLowerCase();

      if (tag === 'script') {
        if ((el.textContent ?? '').trim() !== '') return null;
        const attrMap: Record<string, string> = {};
        for (const attr of Array.from(el.attributes)) {
          const name = attr.name.toLowerCase();
          if (name.startsWith('on')) return null;
          attrMap[name] = attr.value;
        }
        const cleanScript = sanitizeKitScriptTagAttrs(attrMap);
        if (!cleanScript) return null;
        scriptParts.push(cleanScript);
        scriptSrc = scriptSrc ?? attrMap.src?.trim();
        const attrUid = attrMap['data-uid']?.trim();
        if (attrUid && /^[a-zA-Z0-9_-]{3,64}$/.test(attrUid)) {
          uid = uid ?? attrUid;
        }
        continue;
      }

      if (tag === 'form') {
        const action = (el.getAttribute('action') ?? '').trim();
        if (!isAllowedKitFormAction(action)) return null;
        const formClass = el.getAttribute('class') ?? '';
        const hasKitSignature =
          /\b(?:formkit-form|seva-form)\b/i.test(formClass) ||
          el.hasAttribute('data-sv-form') ||
          el.hasAttribute('data-uid');
        if (!hasKitSignature) return null;

        const formUid = el.getAttribute('data-uid')?.trim();
        if (formUid && /^[a-zA-Z0-9_-]{3,64}$/.test(formUid)) {
          uid = uid ?? formUid;
        }

        const headerEl = el.querySelector('.formkit-header, h1, h2, h3');
        const headingText = headerEl?.textContent?.replace(/\s+/g, ' ').trim();
        if (headingText) {
          title = title ?? headingText;
        }

        const serializeKitNode = (n: Node, depth: number): string => {
          if (depth > MAX_SANITIZE_DEPTH) return '';
          if (n.nodeType === Node.TEXT_NODE) {
            return escapeHtml(n.textContent ?? '');
          }
          if (n.nodeType !== Node.ELEMENT_NODE) return '';

          const cur = n as HTMLElement;
          const curTag = cur.tagName.toLowerCase();
          if (!ALLOWED_KIT_TAGS.has(curTag)) return '';

          if (curTag === 'style') {
            const safeCss = sanitizeKitStyleCss(cur.textContent ?? '');
            return safeCss ? `<style>${safeCss}</style>` : '';
          }

          const attrs: string[] = [];
          for (const attr of Array.from(cur.attributes)) {
            const name = attr.name.toLowerCase();
            if (
              name.startsWith('on') ||
              name === 'srcdoc' ||
              name === 'formaction' ||
              name === 'contenteditable'
            ) {
              continue;
            }
            if (name === 'action') {
              if (curTag === 'form' && isAllowedKitFormAction(attr.value)) {
                attrs.push(`action="${escapeHtml(attr.value.trim())}"`);
              }
              continue;
            }
            if (name === 'method') {
              const m = attr.value.trim().toLowerCase();
              if (m === 'post' || m === 'get') {
                attrs.push(`method="${m}"`);
              }
              continue;
            }
            if (name === 'href') {
              const href = attr.value.trim();
              if (href && isSafeUrl(href)) {
                attrs.push(`href="${escapeHtml(href)}"`);
              }
              continue;
            }
            if (name === 'src') {
              const src = attr.value.trim();
              if (src && isSafeUrl(src)) {
                attrs.push(`src="${escapeHtml(src)}"`);
              }
              continue;
            }
            if (name === 'style') {
              const safeStyle = sanitizeKitElementStyle(attr.value);
              if (safeStyle) {
                attrs.push(`style="${escapeHtml(safeStyle)}"`);
              }
              continue;
            }
            if (name === 'data-options') {
              try {
                const parsedJson = JSON.parse(attr.value);
                if (parsedJson && typeof parsedJson === 'object') {
                  attrs.push(
                    `data-options="${escapeHtml(JSON.stringify(parsedJson))}"`
                  );
                }
              } catch {
                // Drop invalid JSON options
              }
              continue;
            }
            if (name === 'target') {
              if (
                (curTag === 'a' || curTag === 'form') &&
                attr.value.trim() === '_blank'
              ) {
                attrs.push('target="_blank"');
                if (curTag === 'a') {
                  attrs.push('rel="noopener noreferrer"');
                }
              }
              continue;
            }
            if (name === 'rel') {
              continue;
            }
            if (
              ALLOWED_KIT_ATTRS.has(name) ||
              /^data-[a-z0-9-]+$/.test(name)
            ) {
              attrs.push(
                attr.value === ''
                  ? name
                  : `${name}="${escapeHtml(attr.value)}"`
              );
            }
          }

          const attrStr = attrs.length > 0 ? ` ${attrs.join(' ')}` : '';
          if (VOID_HTML_TAGS.has(curTag)) {
            return `<${curTag}${attrStr}>`;
          }
          const inner = Array.from(cur.childNodes)
            .map((child) => serializeKitNode(child, depth + 1))
            .join('');
          return `<${curTag}${attrStr}>${inner}</${curTag}>`;
        };

        const cleanForm = serializeKitNode(el, 0);
        if (!cleanForm) return null;
        formParts.push(cleanForm);
        continue;
      }

      return null;
    }

    if (formParts.length > 0) {
      return {
        kind: 'html',
        ...(uid ? { uid } : {}),
        ...(title ? { title } : {}),
        ...(scriptSrc ? { scriptSrc } : {}),
        html: [...scriptParts, ...formParts].join('\n'),
      };
    }

    if (scriptParts.length > 0) {
      return {
        kind: 'js',
        ...(uid ? { uid } : {}),
        ...(scriptSrc ? { scriptSrc } : {}),
        html: scriptParts.join('\n'),
      };
    }

    return null;
  }

  // Fallback for non-DOM environments (Node unit tests)
  let rest = trimmed;
  const fallbackScripts: string[] = [];
  let uid: string | undefined;
  let scriptSrc: string | undefined;

  while (true) {
    const scriptMatch = /^<script\b([^>]*)>([\s\S]*?)<\/script>\s*/i.exec(rest);
    if (!scriptMatch) break;
    if (scriptMatch[2].trim() !== '') return null;
    const attrMap = extractAttrMapFromTagString(scriptMatch[1]);
    if (Object.keys(attrMap).some((k) => k.startsWith('on'))) return null;
    const cleanScript = sanitizeKitScriptTagAttrs(attrMap);
    if (!cleanScript) return null;
    fallbackScripts.push(cleanScript);
    scriptSrc = scriptSrc ?? attrMap.src?.trim();
    if (attrMap['data-uid'] && /^[a-zA-Z0-9_-]{3,64}$/.test(attrMap['data-uid'])) {
      uid = uid ?? attrMap['data-uid'];
    }
    rest = rest.slice(scriptMatch[0].length).trimStart();
  }

  if (!rest) {
    if (fallbackScripts.length === 0) return null;
    return {
      kind: 'js',
      ...(uid ? { uid } : {}),
      ...(scriptSrc ? { scriptSrc } : {}),
      html: fallbackScripts.join('\n'),
    };
  }

  const formMatch = /^<form\b([^>]*)>([\s\S]*)<\/form>$/i.exec(rest);
  if (!formMatch) return null;

  const formAttrs = extractAttrMapFromTagString(formMatch[1]);
  const action = formAttrs.action ?? '';
  if (!isAllowedKitFormAction(action)) return null;
  const hasKitSig =
    /\b(?:formkit-form|seva-form)\b/i.test(formAttrs.class ?? '') ||
    'data-sv-form' in formAttrs ||
    'data-uid' in formAttrs;
  if (!hasKitSig) return null;
  if (formAttrs['data-uid'] && /^[a-zA-Z0-9_-]{3,64}$/.test(formAttrs['data-uid'])) {
    uid = uid ?? formAttrs['data-uid'];
  }

  const formInner = formMatch[2];
  if (/<(?:script|iframe|object|embed|svg)\b/i.test(formInner)) return null;
  if (/\son[a-z]+\s*=/i.test(rest) || /\bformaction\s*=/i.test(rest)) {
    return null;
  }
  if (/(?:href|src)\s*=\s*["']\s*(?:javascript|vbscript):/i.test(rest)) {
    return null;
  }

  let safeStyles = true;
  const sanitizedRest = rest.replace(
    /<style\b[^>]*>([\s\S]*?)<\/style>/gi,
    (_m, cssText: string) => {
      const cleanedCss = sanitizeKitStyleCss(cssText);
      if (!cleanedCss) {
        safeStyles = false;
        return '';
      }
      return `<style>${cleanedCss}</style>`;
    }
  );
  if (!safeStyles) return null;

  const headingMatch = /<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/i.exec(formInner);
  const title = headingMatch
    ? headingMatch[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()
    : undefined;

  return {
    kind: 'html',
    ...(uid ? { uid } : {}),
    ...(title ? { title } : {}),
    ...(scriptSrc ? { scriptSrc } : {}),
    html: [...fallbackScripts, sanitizedRest].join('\n'),
  };
}

