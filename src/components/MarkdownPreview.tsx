import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import katex from 'katex';
import {
  AlertCircle,
  AlertTriangle,
  ImageOff,
  Info,
  Lightbulb,
  Mail,
  OctagonAlert,
} from 'lucide-react';
import { GitHubSettings } from '../types/blog';
import { resolveRepoImageUrl } from '../utils/github';
import { sanitizeAuthorHtml } from '../utils/html';
import {
  calculateReadingStats,
  extractPostHeadingsAndToc,
  InlineToken,
  isAllowedIframeSrc,
  isRepoAssetPath,
  isSafeUrl,
  MarkdownBlock,
  MarkdownListItem,
  parseMarkdownBlocks,
  TextAlign,
} from '../utils/markdown';
import { parseTagsInput, slugify } from '../utils/storage';

interface MarkdownPreviewProps {
  title: string;
  slug: string;
  date: string;
  publishedDate?: string | null;
  updatedDate?: string;
  categoryTags: string;
  summary: string;
  content: string;
  githubSettings?: GitHubSettings;
}

const alignClass = (align?: TextAlign): string => {
  if (align === 'center') return 'text-center';
  if (align === 'right') return 'text-right';
  if (align === 'left') return 'text-left';
  return '';
};

const PreviewImage: React.FC<{
  src: string;
  alt: string;
  align?: TextAlign;
  githubSettings?: GitHubSettings;
}> = ({ src, alt, align, githubSettings }) => {
  const isRepoPath = isRepoAssetPath(src);
  const [resolvedSrc, setResolvedSrc] = useState<string | null>(() =>
    isRepoPath ? null : src
  );
  const [resolving, setResolving] = useState<boolean>(isRepoPath);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
    if (!src || !isSafeUrl(src)) {
      setResolvedSrc(null);
      setResolving(false);
      return;
    }
    if (!isRepoAssetPath(src)) {
      setResolvedSrc(src);
      setResolving(false);
      return;
    }

    let cancelled = false;
    setResolving(true);
    setResolvedSrc(null);

    void resolveRepoImageUrl(src, githubSettings).then((nextUrl) => {
      if (cancelled) return;
      setResolvedSrc(nextUrl);
      setResolving(false);
    });

    return () => {
      cancelled = true;
    };
  }, [
    src,
    githubSettings?.owner,
    githubSettings?.repo,
    githubSettings?.branch,
    githubSettings?.token,
  ]);

  if (!src || !isSafeUrl(src) || failed || (!resolving && !resolvedSrc)) {
    const repoLabel = githubSettings?.repo?.trim() || 'Project_Fibre_Blog';
    return (
      <div className="my-5 flex flex-col items-center justify-center gap-1.5 rounded-lg border border-[#E4E4E7] bg-[#F4F4F5] px-4 py-6 text-center text-xs text-[#71717A]">
        <div className="flex items-center gap-2 font-medium text-[#52525B]">
          <ImageOff className="h-4 w-4 shrink-0" />
          <span>{alt && alt !== 'Image' ? alt : 'Image preview unavailable'}</span>
        </div>
        {isRepoPath && (
          <span className="font-mono text-[11px] text-[#71717A]">
            {src} (resolves from {repoLabel})
          </span>
        )}
      </div>
    );
  }

  if (resolving || !resolvedSrc) {
    return (
      <div className="my-5 flex items-center justify-center gap-2 rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] px-4 py-6 text-xs text-[#71717A]">
        <span className="font-mono text-[11px]">Loading {src}...</span>
      </div>
    );
  }

  const imgAlign =
    align === 'right' ? 'ml-auto' : align === 'left' ? 'mr-auto' : 'mx-auto';

  return (
    <figure className="my-5">
      <img
        src={resolvedSrc}
        alt={alt}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`${imgAlign} max-h-[420px] max-w-full rounded-lg border border-[#E4E4E7] object-contain`}
      />
      {alt && alt !== 'Image' && (
        <figcaption
          className={`mt-2 text-xs text-[#71717A] ${alignClass(align) || 'text-center'}`}
        >
          {alt}
        </figcaption>
      )}
    </figure>
  );
};

const PreviewHtmlBlock: React.FC<{
  html: string;
  githubSettings?: GitHubSettings;
}> = ({ html, githubSettings }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const safeHtml = useMemo(() => sanitizeAuthorHtml(html), [html]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let cancelled = false;

    const imgs = Array.from(container.querySelectorAll('img'));
    for (const img of imgs) {
      const rawSrc = (
        img.getAttribute('data-repo-src') ||
        img.getAttribute('src') ||
        ''
      ).trim();
      if (!rawSrc || !isSafeUrl(rawSrc) || !isRepoAssetPath(rawSrc)) {
        continue;
      }
      img.setAttribute('data-repo-src', rawSrc);
      void resolveRepoImageUrl(rawSrc, githubSettings).then((resolved) => {
        if (cancelled || !resolved || !img.isConnected) return;
        img.src = resolved;
      });
    }

    return () => {
      cancelled = true;
    };
  }, [
    safeHtml,
    githubSettings?.owner,
    githubSettings?.repo,
    githubSettings?.branch,
    githubSettings?.token,
  ]);

  if (!safeHtml.trim()) return null;

  return (
    <div
      ref={containerRef}
      className="html-preview-block my-5 text-[15.5px] leading-[1.75] text-[#27272A]"
      dangerouslySetInnerHTML={{ __html: safeHtml }}
    />
  );
};

const PreviewKitEmbed: React.FC<{
  kind: 'html' | 'js';
  uid?: string;
  title?: string;
  scriptSrc?: string;
  html: string;
}> = ({ kind, uid, title, scriptSrc, html }) => {
  const htmlFormBody = useMemo(() => {
    if (kind !== 'html') return '';
    // Render the styled Kit <form> markup statically inside an isolated preview iframe
    return html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '').trim();
  }, [kind, html]);

  const htmlPreviewSrcDoc = useMemo(() => {
    if (!htmlFormBody) return '';
    return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body{margin:0;padding:12px;background:#ffffff;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;display:flex;justify-content:center;align-items:flex-start;}form{width:100%;}</style></head><body>${htmlFormBody}</body></html>`;
  }, [htmlFormBody]);

  const jsPreviewSrcDoc = useMemo(() => {
    if (kind !== 'js') return '';
    return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body{margin:0;padding:12px;background:#ffffff;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;}</style></head><body>${html}</body></html>`;
  }, [kind, html]);

  return (
    <div className="my-6 overflow-hidden rounded-xl border border-[#e8b4c8]/85 bg-[#fdf9fb]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e8b4c8]/50 px-4 py-2.5 text-xs">
        <div className="flex items-center gap-2 font-medium text-[#2d1f3d]">
          <Mail className="h-3.5 w-3.5 shrink-0 text-[#8b5e75]" />
          <span>{kind === 'html' ? 'Kit HTML Form Embed' : 'Kit JS Form Embed'}</span>
          {title && (
            <span className="truncate font-normal text-[#52525B]">· {title}</span>
          )}
        </div>
        {uid && (
          <span className="font-mono text-[11px] text-[#8b5e75]">
            UID: {uid}
          </span>
        )}
      </div>

      {kind === 'html' && htmlPreviewSrcDoc ? (
        <iframe
          title={title || 'Kit HTML Form Preview'}
          srcDoc={htmlPreviewSrcDoc}
          sandbox="allow-forms allow-popups allow-popups-to-escape-sandbox"
          className="h-[430px] w-full border-0 bg-white"
        />
      ) : (
        <div className="space-y-2 bg-white p-3">
          {scriptSrc && (
            <p className="truncate font-mono text-[11px] text-[#71717A]">
              Script: {scriptSrc}
            </p>
          )}
          {jsPreviewSrcDoc && (
            <iframe
              title={title || 'Kit JS Form Preview'}
              srcDoc={jsPreviewSrcDoc}
              sandbox="allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox"
              className="h-[320px] w-full rounded-lg border border-[#E4E4E7] bg-white"
            />
          )}
        </div>
      )}
    </div>
  );
};

function renderMathHtml(formula: string, displayMode: boolean): string {
  try {
    return katex.renderToString(formula, {
      displayMode,
      throwOnError: false,
      strict: false,
      trust: false,
    });
  } catch {
    return formula;
  }
}

function renderInlineTokens(
  tokens: InlineToken[],
  inheritColor = false,
  githubSettings?: GitHubSettings
): React.ReactNode {
  return tokens.map((token, idx) => {
    const childInheritColor = inheritColor || token.type === 'color';
    const inner = token.children
      ? renderInlineTokens(token.children, childInheritColor, githubSettings)
      : token.text;

    switch (token.type) {
      case 'bold':
        return (
          <strong
            key={idx}
            className={
              inheritColor ? 'font-semibold' : 'font-semibold text-[#18181B]'
            }
          >
            {inner}
          </strong>
        );
      case 'italic':
        return (
          <em
            key={idx}
            className={inheritColor ? 'italic' : 'italic text-[#27272A]'}
          >
            {inner}
          </em>
        );
      case 'underline':
        return (
          <span key={idx} className="underline underline-offset-4">
            {inner}
          </span>
        );
      case 'del':
        return (
          <del key={idx} className="text-[#71717A] line-through">
            {inner}
          </del>
        );
      case 'mark':
        return (
          <mark
            key={idx}
            className="rounded bg-[#FEF08A]/70 px-1 py-0.5 text-[#18181B]"
          >
            {inner}
          </mark>
        );
      case 'sup':
        return (
          <sup key={idx} className="text-[0.75em]">
            {inner}
          </sup>
        );
      case 'sub':
        return (
          <sub key={idx} className="text-[0.75em]">
            {inner}
          </sub>
        );
      case 'kbd':
        return (
          <kbd
            key={idx}
            className="rounded border border-[#D4D4D8] bg-[#F4F4F5] px-1.5 py-0.5 font-mono text-[0.82em] text-[#18181B] shadow-[0_1px_0_#D4D4D8]"
          >
            {token.text}
          </kbd>
        );
      case 'small':
        return (
          <small key={idx} className="text-[0.72em] leading-snug">
            {inner}
          </small>
        );
      case 'code':
        return (
          <code
            key={idx}
            className="rounded bg-[#F4F4F5] px-1.5 py-0.5 font-mono text-[0.85em] text-[#18181B]"
          >
            {token.text}
          </code>
        );
      case 'br':
        return <br key={idx} />;
      case 'color':
        return (
          <span key={idx} style={{ color: token.color || '#18181B' }}>
            {inner}
          </span>
        );
      case 'math_inline':
        return (
          <span
            key={idx}
            className="inline-block align-middle"
            dangerouslySetInnerHTML={{
              __html: renderMathHtml(token.text, false),
            }}
          />
        );
      case 'image':
        return (
          <PreviewImage
            key={idx}
            src={token.src || ''}
            alt={token.alt || ''}
            githubSettings={githubSettings}
          />
        );
      case 'link':
        return (
          <a
            key={idx}
            href={token.href || '#'}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[#2563EB] underline decoration-[#2563EB]/40 underline-offset-4 transition-colors hover:decoration-[#2563EB]"
          >
            {inner}
          </a>
        );
      default:
        return <React.Fragment key={idx}>{token.text}</React.Fragment>;
    }
  });
}

function renderListBlock(
  list: { type: 'ul' | 'ol'; items: MarkdownListItem[] },
  key: React.Key,
  depth = 0,
  effectiveAlign?: TextAlign,
  githubSettings?: GitHubSettings
): React.ReactNode {
  const alignmentCls = alignClass(effectiveAlign);
  const isCenteredOrRight = Boolean(effectiveAlign && effectiveAlign !== 'left');

  if (list.type === 'ul') {
    const markerCls =
      depth === 0
        ? 'list-disc'
        : depth === 1
          ? 'list-[circle]'
          : 'list-[square]';
    const spacingCls =
      depth === 0
        ? `mb-4 space-y-1.5 text-[15.5px] leading-[1.7] text-[#27272A] ${
            isCenteredOrRight ? `list-inside ${alignmentCls}` : 'pl-6'
          }`
        : `mt-1.5 space-y-1 ${isCenteredOrRight ? `list-inside ${alignmentCls}` : 'pl-6'}`;

    return (
      <ul key={key} className={`${markerCls} ${spacingCls}`}>
        {list.items.map((item, itemIdx) => (
          <li key={itemIdx}>
            {renderInlineTokens(item.tokens, false, githubSettings)}
            {item.children?.map((child, childIdx) =>
              renderListBlock(child, childIdx, depth + 1, effectiveAlign, githubSettings)
            )}
          </li>
        ))}
      </ul>
    );
  }

  const markerCls =
    depth === 0
      ? 'list-decimal'
      : depth === 1
        ? 'list-[lower-alpha]'
        : 'list-[lower-roman]';
  const spacingCls =
    depth === 0
      ? `mb-4 space-y-1.5 text-[15.5px] leading-[1.7] text-[#27272A] ${
          isCenteredOrRight ? `list-inside ${alignmentCls}` : 'pl-6'
        }`
      : `mt-1.5 space-y-1 ${isCenteredOrRight ? `list-inside ${alignmentCls}` : 'pl-6'}`;

  return (
    <ol key={key} className={`${markerCls} ${spacingCls}`}>
      {list.items.map((item, itemIdx) => (
        <li key={itemIdx}>
          {renderInlineTokens(item.tokens, false, githubSettings)}
          {item.children?.map((child, childIdx) =>
            renderListBlock(child, childIdx, depth + 1, effectiveAlign, githubSettings)
          )}
        </li>
      ))}
    </ol>
  );
}

function renderBlock(
  block: MarkdownBlock,
  index: number,
  headingIds: WeakMap<MarkdownBlock, string>,
  inheritedAlign?: TextAlign,
  githubSettings?: GitHubSettings,
  quoteContext?: { inheritColor?: boolean }
): React.ReactNode {
  const effectiveAlign =
    block.type === 'aligned' ? block.align : ('align' in block ? block.align : undefined) ?? inheritedAlign;
  const alignmentCls = alignClass(effectiveAlign);
  const inQuote = Boolean(quoteContext);
  const inheritColor = Boolean(quoteContext?.inheritColor);

  switch (block.type) {
    case 'aligned':
      return (
        <div
          key={index}
          className={alignClass(block.align)}
          style={{
            ...(block.align ? { textAlign: block.align } : {}),
            ...(block.paddingLeft ? { paddingLeft: block.paddingLeft } : {}),
            ...(block.textIndent ? { textIndent: block.textIndent } : {}),
          }}
        >
          {block.blocks.map((inner, innerIdx) =>
            renderBlock(
              inner,
              innerIdx,
              headingIds,
              block.align ?? inheritedAlign,
              githubSettings,
              quoteContext
            )
          )}
        </div>
      );
    case 'heading': {
      const headingStyle: React.CSSProperties | undefined =
        block.paddingLeft || block.textIndent
          ? {
              ...(block.paddingLeft ? { paddingLeft: block.paddingLeft } : {}),
              ...(block.textIndent ? { textIndent: block.textIndent } : {}),
            }
          : undefined;
      const headingId = headingIds.get(block);
      if (block.level === 1) {
        return (
          <h2
            key={index}
            style={headingStyle}
            className={`mt-8 mb-3 scroll-mt-24 font-serif text-2xl font-semibold tracking-tight text-[#18181B] ${alignmentCls}`}
          >
            {renderInlineTokens(block.tokens, false, githubSettings)}
          </h2>
        );
      }
      if (block.level === 2) {
        return (
          <h2
            key={index}
            id={headingId}
            style={headingStyle}
            className={`mt-7 mb-2.5 scroll-mt-24 font-serif text-xl font-semibold tracking-tight text-[#18181B] ${alignmentCls}`}
          >
            {renderInlineTokens(block.tokens, false, githubSettings)}
          </h2>
        );
      }
      return (
        <h3
          key={index}
          id={headingId}
          style={headingStyle}
          className={`mt-6 mb-2 scroll-mt-24 font-serif text-lg font-semibold text-[#18181B] ${alignmentCls}`}
        >
          {renderInlineTokens(block.tokens, false, githubSettings)}
        </h3>
      );
    }
    case 'paragraph': {
      const paraStyle: React.CSSProperties | undefined =
        block.paddingLeft || block.textIndent
          ? {
              ...(block.paddingLeft ? { paddingLeft: block.paddingLeft } : {}),
              ...(block.textIndent ? { textIndent: block.textIndent } : {}),
            }
          : undefined;
      if (inQuote) {
        return (
          <p
            key={index}
            style={paraStyle}
            className={`${index > 0 ? 'mt-2 ' : ''}${alignmentCls}`}
          >
            {renderInlineTokens(block.tokens, inheritColor, githubSettings)}
          </p>
        );
      }
      return (
        <p
          key={index}
          style={paraStyle}
          className={`mb-4 text-[15.5px] leading-[1.75] text-[#27272A] ${alignmentCls}`}
        >
          {renderInlineTokens(block.tokens, false, githubSettings)}
        </p>
      );
    }
    case 'blockquote':
      return (
        <blockquote
          key={index}
          className={`my-5 rounded-lg border border-[#E4E4E7] bg-[#F4F4F5]/70 px-5 py-4 font-serif text-[16px] italic leading-[1.65] text-[#3F3F46] ${alignmentCls}`}
        >
          {block.blocks.map((inner, innerIdx) =>
            renderBlock(inner, innerIdx, headingIds, effectiveAlign, githubSettings, {
              inheritColor: false,
            })
          )}
        </blockquote>
      );
    case 'callout': {
      const config =
        block.kind === 'note'
          ? {
              label: 'Note',
              wrapper: 'border-[#BFDBFE] bg-[#EFF6FF] text-[#1E3A8A]',
              heading: 'text-[#1D4ED8]',
              icon: <Info className="h-4 w-4 shrink-0 text-[#2563EB]" />,
            }
          : block.kind === 'tip'
            ? {
                label: 'Tip',
                wrapper: 'border-[#A7F3D0] bg-[#ECFDF5] text-[#064E3B]',
                heading: 'text-[#047857]',
                icon: <Lightbulb className="h-4 w-4 shrink-0 text-[#059669]" />,
              }
            : block.kind === 'important'
              ? {
                  label: 'Important',
                  wrapper: 'border-[#DDD6FE] bg-[#F5F3FF] text-[#3B0764]',
                  heading: 'text-[#6D28D9]',
                  icon: <AlertCircle className="h-4 w-4 shrink-0 text-[#7C3AED]" />,
                }
              : block.kind === 'warning'
                ? {
                    label: 'Warning',
                    wrapper: 'border-[#FDE68A] bg-[#FFFBEB] text-[#78350F]',
                    heading: 'text-[#B45309]',
                    icon: <AlertTriangle className="h-4 w-4 shrink-0 text-[#D97706]" />,
                  }
                : {
                    label: 'Caution',
                    wrapper: 'border-[#FECACA] bg-[#FEF2F2] text-[#7F1D1D]',
                    heading: 'text-[#B91C1C]',
                    icon: <OctagonAlert className="h-4 w-4 shrink-0 text-[#DC2626]" />,
                  };
      return (
        <aside
          key={index}
          aria-label={config.label}
          className={`my-5 rounded-xl border px-5 py-4 text-[15px] leading-[1.7] ${config.wrapper} ${alignmentCls}`}
        >
          <div className={`mb-1.5 flex items-center gap-2 text-xs font-semibold ${config.heading}`}>
            {config.icon}
            <span>{config.label}</span>
          </div>
          {block.blocks.map((inner, innerIdx) =>
            renderBlock(inner, innerIdx, headingIds, effectiveAlign, githubSettings, {
              inheritColor: true,
            })
          )}
        </aside>
      );
    }
    case 'ul':
    case 'ol':
      return renderListBlock(block, index, 0, effectiveAlign, githubSettings);
    case 'codeblock':
      return (
        <pre
          key={index}
          className="my-5 overflow-x-auto rounded-lg border border-[#E4E4E7] bg-[#18181B] p-4 text-left font-mono text-[13px] leading-relaxed text-[#F4F4F5]"
        >
          <code>{block.code}</code>
        </pre>
      );
    case 'math_block':
      return (
        <div
          key={index}
          className="my-5 overflow-x-auto rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] px-4 py-3 text-center text-[#18181B]"
          dangerouslySetInnerHTML={{
            __html: renderMathHtml(block.formula, true),
          }}
        />
      );
    case 'image':
      return (
        <PreviewImage
          key={index}
          src={block.src}
          alt={block.alt}
          align={effectiveAlign}
          githubSettings={githubSettings}
        />
      );
    case 'video':
      if (block.kind === 'iframe' && isAllowedIframeSrc(block.src)) {
        return (
          <div key={index} className="my-5">
            <div className="aspect-video w-full overflow-hidden rounded-lg border border-[#E4E4E7] bg-black">
              <iframe
                src={block.src}
                title={block.title || 'Embedded video'}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
                className="h-full w-full border-0"
              />
            </div>
            {block.title && block.title !== 'Embedded video' && (
              <p className="mt-2 text-center text-xs text-[#71717A]">
                {block.title}
              </p>
            )}
          </div>
        );
      }
      return (
        <div key={index} className="my-5">
          <video
            controls
            src={isSafeUrl(block.src) ? block.src : ''}
            className="w-full rounded-lg border border-[#E4E4E7] bg-black"
          />
          {block.title && block.title !== 'Embedded video' && (
            <p className="mt-2 text-center text-xs text-[#71717A]">
              {block.title}
            </p>
          )}
        </div>
      );
    case 'html_block':
      return (
        <PreviewHtmlBlock
          key={index}
          html={block.html}
          githubSettings={githubSettings}
        />
      );
    case 'kit_embed':
      return (
        <PreviewKitEmbed
          key={index}
          kind={block.kind}
          uid={block.uid}
          title={block.title}
          scriptSrc={block.scriptSrc}
          html={block.html}
        />
      );
    case 'hr':
      return <hr key={index} className="my-7 border-t border-[#E4E4E7]" />;
    case 'toc':
      return null;
  }
}

export const MarkdownPreview: React.FC<MarkdownPreviewProps> = ({
  title,
  slug,
  date,
  publishedDate,
  updatedDate,
  categoryTags,
  summary,
  content,
  githubSettings,
}) => {
  const deferredContent = useDeferredValue(content);
  const blocks = useMemo(() => parseMarkdownBlocks(deferredContent), [deferredContent]);
  const { headingIds, h2Items, hasTocMarker } = useMemo(
    () => extractPostHeadingsAndToc(blocks),
    [blocks]
  );
  const showToc = (h2Items.length >= 3 || hasTocMarker) && h2Items.length > 0;
  const { tags } = parseTagsInput(categoryTags);
  const { words, minutes } = useMemo(
    () => calculateReadingStats(deferredContent),
    [deferredContent]
  );
  const resolvedSlug = slugify(slug.trim() || title.trim());
  const displayPublishedDate = publishedDate || date || 'Undated';

  const handleTocLinkClick = (
    e: React.MouseEvent<HTMLAnchorElement>,
    targetId: string
  ) => {
    const targetEl = document.getElementById(targetId);
    if (!targetEl) return;
    e.preventDefault();
    targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
    if (window.history && typeof window.history.replaceState === 'function') {
      window.history.replaceState(null, '', `#${targetId}`);
    }
  };

  return (
    <article className="mx-auto max-w-[68ch] px-1 py-2">
      <header className="border-b border-[#E4E4E7] pb-6">
        <div className="mb-3 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[13px] text-[#71717A] tabular-nums">
          <span>{displayPublishedDate}</span>
          {updatedDate && (
            <>
              <span aria-hidden="true">·</span>
              <span>Updated {updatedDate}</span>
            </>
          )}
          {tags.length > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span>{tags.join(' / ')}</span>
            </>
          )}
          <span aria-hidden="true">·</span>
          <span>{words} words</span>
          {minutes > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span>{minutes} min read</span>
            </>
          )}
        </div>

        <h1 className="font-serif text-3xl font-semibold tracking-tight text-[#18181B] [text-wrap:balance] sm:text-[2.125rem] sm:leading-[1.18]">
          {title.trim() || 'Untitled Draft'}
        </h1>

        {summary.trim() && (
          <p className="mt-3 text-[16px] leading-relaxed text-[#52525B]">
            {summary.trim()}
          </p>
        )}

        {resolvedSlug && (
          <p className="mt-3 font-mono text-[12px] text-[#A1A1AA]">
            /posts/{resolvedSlug}
          </p>
        )}
      </header>

      <div className="pt-6">
        {showToc && (
          <nav
            aria-label="In This Guide"
            className="mb-7 rounded-xl border border-[#e8b4c8]/75 bg-[#fdf9fb] px-5 py-4"
          >
            <div className="mb-3 flex items-center gap-2 border-b border-[#e8b4c8]/45 pb-2.5">
              <span
                aria-hidden="true"
                className="h-2 w-2 shrink-0 rounded-full bg-[#e8b4c8] ring-2 ring-[#2d1f3d]/15"
              />
              <span className="font-serif text-[15px] font-semibold tracking-tight text-[#2d1f3d]">
                In This Guide
              </span>
            </div>
            <ol className="space-y-1.5 text-[14.5px] leading-snug">
              {h2Items.map((item, idx) => (
                <li key={item.id} className="flex items-baseline gap-2.5">
                  <span className="font-mono text-[11px] font-medium text-[#8b5e75] tabular-nums">
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                  <a
                    href={`#${item.id}`}
                    onClick={(e) => handleTocLinkClick(e, item.id)}
                    className="text-[#2d1f3d]/90 underline decoration-[#e8b4c8] decoration-1 underline-offset-4 transition-colors hover:text-[#2d1f3d] hover:decoration-[#2d1f3d]"
                  >
                    {item.text}
                  </a>
                </li>
              ))}
            </ol>
          </nav>
        )}

        {blocks.length > 0 ? (
          blocks.map((block, idx) =>
            renderBlock(block, idx, headingIds, undefined, githubSettings)
          )
        ) : (
          <p className="text-[15px] italic text-[#A1A1AA]">
            Start writing in the editor to see your formatted Project Fibre article preview here.
          </p>
        )}
      </div>
    </article>
  );
};
