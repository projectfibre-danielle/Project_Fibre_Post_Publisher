import React, { useEffect, useMemo, useRef, useState } from 'react';
import katex from 'katex';
import {
  AlertCircle,
  AlertTriangle,
  AlignCenter,
  AlignLeft,
  AlignRight,
  ALargeSmall,
  Bold,
  Code2,
  Eraser,
  FileCode2,
  FileText,
  FolderOpen,
  Heading1,
  Heading2,
  Heading3,
  Image as ImageIcon,
  Info,
  Italic,
  Lightbulb,
  Link2,
  List,
  ListOrdered,
  MailPlus,
  Minus,
  OctagonAlert,
  Palette,
  Quote,
  RefreshCw,
  Sigma,
  SquareFunction,
  Underline,
  Video,
} from 'lucide-react';
import { GitHubSettings } from '../types/blog';
import {
  fetchRepoImageList,
  RepoImageAsset,
  resolveRepoImageUrl,
} from '../utils/github';
import { sanitizeAuthorHtml, sanitizeHtmlToFragment } from '../utils/html';
import {
  applyRawEnterReset,
  applyRawMarkdownFormat,
  applyRawTabIndent,
  calculateReadingStats,
  domToMarkdown,
  FormatAction,
  isRepoAssetPath,
  isSafeHexColor,
  isSafeUrl,
  KitEmbedResult,
  markdownToSafeHtml,
  normalizeImageInput,
  PRESET_TEXT_COLORS,
  resolveVideoEmbed,
  sanitizeKitEmbed,
} from '../utils/markdown';

export type EditorMode = 'rich' | 'raw';

type ActivePopover = 'none' | 'link' | 'color' | 'image' | 'video' | 'math' | 'html' | 'kitEmbed';

interface RichTextEditorProps {
  value: string;
  onChange: (nextMarkdown: string) => void;
  editorMode: EditorMode;
  onEditorModeChange: (mode: EditorMode) => void;
  syncVersion: number;
  githubSettings?: GitHubSettings;
}

function plainTextToFragment(plain: string): DocumentFragment {
  const fragment = document.createDocumentFragment();
  if (!plain) return fragment;
  const lines = plain.replace(/\r\n/g, '\n').split('\n');
  for (const line of lines) {
    const p = document.createElement('p');
    if (line.length > 0) {
      p.textContent = line;
    } else {
      p.appendChild(document.createElement('br'));
    }
    fragment.appendChild(p);
  }
  return fragment;
}

function insertFragmentAtRichSelection(
  root: HTMLElement,
  fragment: DocumentFragment
): void {
  const lastInserted = fragment.lastChild;
  if (!lastInserted) return;

  const sel = window.getSelection();
  if (sel && sel.rangeCount > 0 && root.contains(sel.anchorNode)) {
    const range = sel.getRangeAt(0);
    range.deleteContents();
    range.insertNode(fragment);

    if (lastInserted.isConnected) {
      const after = document.createRange();
      if (lastInserted.nodeType === Node.TEXT_NODE) {
        after.setStart(lastInserted, (lastInserted.textContent ?? '').length);
      } else {
        after.setStartAfter(lastInserted);
      }
      after.collapse(true);
      sel.removeAllRanges();
      sel.addRange(after);
    }
    return;
  }

  root.appendChild(fragment);
}

function createRichKitEmbedNode(kit: KitEmbedResult): HTMLElement {
  const figure = document.createElement('figure');
  figure.setAttribute('data-kit-embed', 'true');
  figure.setAttribute('data-kit-kind', kit.kind);
  figure.setAttribute('data-kit-uid', kit.uid ?? '');
  figure.setAttribute('data-kit-title', kit.title ?? '');
  figure.setAttribute('data-kit-src', kit.scriptSrc ?? '');
  figure.setAttribute('data-kit-raw', kit.html);
  figure.setAttribute('contenteditable', 'false');

  const badge = document.createElement('span');
  badge.setAttribute('data-kit-badge', 'true');
  badge.textContent = kit.kind === 'html' ? 'Kit HTML Form' : 'Kit JS Embed';

  const subtitle = document.createElement('span');
  subtitle.textContent =
    kit.title ||
    (kit.uid ? `Form UID: ${kit.uid}` : kit.scriptSrc || 'Kit Signup Form');

  figure.appendChild(badge);
  figure.appendChild(subtitle);
  return figure;
}

function clearColorFromRichSelection(root: HTMLElement): void {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return;

  const range = sel.getRangeAt(0);
  const candidates = Array.from(
    root.querySelectorAll(
      'span[style], font, strong[style], b[style], em[style], i[style], u[style], p[style], h1[style], h2[style], h3[style], li[style]'
    )
  );
  let changed = false;

  for (const el of candidates) {
    if (range.intersectsNode(el)) {
      const tag = el.tagName.toLowerCase();
      if (tag === 'font') {
        const parent = el.parentNode;
        if (parent) {
          while (el.firstChild) {
            parent.insertBefore(el.firstChild, el);
          }
          parent.removeChild(el);
          changed = true;
        }
      } else if (el instanceof HTMLElement && el.style.color) {
        el.style.removeProperty('color');
        const remainingStyle = el.getAttribute('style')?.trim();
        if (!remainingStyle) {
          el.removeAttribute('style');
          if (tag === 'span') {
            const parent = el.parentNode;
            if (parent) {
              while (el.firstChild) {
                parent.insertBefore(el.firstChild, el);
              }
              parent.removeChild(el);
            }
          }
        }
        changed = true;
      }
    }
  }

  if (!changed) {
    document.execCommand('foreColor', false, '#18181B');
  }
}

function unwrapSmallElement(smallEl: HTMLElement): void {
  const parent = smallEl.parentNode;
  if (!parent) return;
  while (smallEl.firstChild) {
    parent.insertBefore(smallEl.firstChild, smallEl);
  }
  parent.removeChild(smallEl);
}

function unwrapAllSmallInside(container: ParentNode): void {
  const nestedSmalls = Array.from(container.querySelectorAll('small'));
  for (const el of nestedSmalls) {
    unwrapSmallElement(el as HTMLElement);
  }
}

function hasTextOutsideSmall(node: Node, insideSmall = false): boolean {
  if (node.nodeType === Node.TEXT_NODE) {
    if (insideSmall) return false;
    return (node.textContent ?? '').replace(/\u200B/g, '').trim().length > 0;
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return false;
  const el = node as Element;
  const nowSmall = insideSmall || el.tagName.toLowerCase() === 'small';
  for (const child of Array.from(el.childNodes)) {
    if (hasTextOutsideSmall(child, nowSmall)) return true;
  }
  return false;
}

function toggleSmallInRichSelection(root: HTMLElement): void {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return;

  const range = sel.getRangeAt(0);
  if (!root.contains(range.commonAncestorContainer)) return;

  const startEl =
    range.startContainer instanceof Element
      ? range.startContainer
      : range.startContainer.parentElement;
  const endEl =
    range.endContainer instanceof Element
      ? range.endContainer
      : range.endContainer.parentElement;
  const startSmall = startEl?.closest('small');
  const endSmall = endEl?.closest('small');
  const enclosingSmall =
    startSmall &&
    endSmall &&
    startSmall === endSmall &&
    root.contains(startSmall)
      ? (startSmall as HTMLElement)
      : null;

  if (range.collapsed) {
    if (enclosingSmall) {
      const parent = enclosingSmall.parentNode;
      if (!parent) return;

      const meaningfulText = (enclosingSmall.textContent ?? '').replace(
        /\u200B/g,
        ''
      );
      if (
        meaningfulText.length === 0 &&
        !enclosingSmall.querySelector('img, br')
      ) {
        const idx = Array.from(parent.childNodes).indexOf(enclosingSmall);
        parent.removeChild(enclosingSmall);
        const r = document.createRange();
        r.setStart(parent, Math.max(0, idx));
        r.collapse(true);
        sel.removeAllRanges();
        sel.addRange(r);
        return;
      }

      const afterRange = document.createRange();
      afterRange.setStart(range.endContainer, range.endOffset);
      afterRange.setEnd(enclosingSmall, enclosingSmall.childNodes.length);
      const afterFrag = afterRange.extractContents();

      const zwsp = document.createTextNode('\u200B');
      const ref = enclosingSmall.nextSibling;
      parent.insertBefore(zwsp, ref);

      const hasAfterContent =
        (afterFrag.textContent ?? '').replace(/\u200B/g, '').length > 0 ||
        Boolean(afterFrag.querySelector('img, br'));
      if (hasAfterContent) {
        const afterSmall = document.createElement('small');
        afterSmall.appendChild(afterFrag);
        parent.insertBefore(afterSmall, zwsp.nextSibling);
      }

      const remainingText = (enclosingSmall.textContent ?? '').replace(
        /\u200B/g,
        ''
      );
      if (
        remainingText.length === 0 &&
        !enclosingSmall.querySelector('img, br')
      ) {
        parent.removeChild(enclosingSmall);
      }

      const r = document.createRange();
      r.setStart(zwsp, 1);
      r.collapse(true);
      sel.removeAllRanges();
      sel.addRange(r);
      return;
    }

    const smallEl = document.createElement('small');
    const zwsp = document.createTextNode('\u200B');
    smallEl.appendChild(zwsp);
    range.insertNode(smallEl);
    const r = document.createRange();
    r.setStart(zwsp, 1);
    r.collapse(true);
    sel.removeAllRanges();
    sel.addRange(r);
    return;
  }

  // Non-collapsed selection completely within a single <small> element:
  // unwrap only the selected slice while preserving <small> before/after.
  if (enclosingSmall) {
    const parent = enclosingSmall.parentNode;
    if (!parent) return;

    const afterRange = document.createRange();
    afterRange.setStart(range.endContainer, range.endOffset);
    afterRange.setEnd(enclosingSmall, enclosingSmall.childNodes.length);
    const afterFrag = afterRange.extractContents();

    const midRange = document.createRange();
    midRange.setStart(range.startContainer, range.startOffset);
    midRange.setEnd(enclosingSmall, enclosingSmall.childNodes.length);
    const midFrag = midRange.extractContents();
    unwrapAllSmallInside(midFrag);

    const midNodes = Array.from(midFrag.childNodes);
    const ref = enclosingSmall.nextSibling;
    for (const node of midNodes) {
      parent.insertBefore(node, ref);
    }

    const hasAfterContent =
      (afterFrag.textContent ?? '').replace(/\u200B/g, '').length > 0 ||
      Boolean(afterFrag.querySelector('img, br'));
    if (hasAfterContent) {
      const afterSmall = document.createElement('small');
      afterSmall.appendChild(afterFrag);
      parent.insertBefore(afterSmall, ref);
    }

    const remainingText = (enclosingSmall.textContent ?? '').replace(
      /\u200B/g,
      ''
    );
    if (
      remainingText.length === 0 &&
      !enclosingSmall.querySelector('img, br')
    ) {
      parent.removeChild(enclosingSmall);
    }

    if (midNodes.length > 0) {
      const r = document.createRange();
      r.setStartBefore(midNodes[0]);
      r.setEndAfter(midNodes[midNodes.length - 1]);
      sel.removeAllRanges();
      sel.addRange(r);
    }
    return;
  }

  const previewFrag = range.cloneContents();
  const hasBlockBoundary = Boolean(
    previewFrag.querySelector('p, div, h1, h2, h3, li, blockquote, ul, ol, hr')
  );

  // Multi-block selection: apply <small> per text node so <small> never wraps blocks.
  if (hasBlockBoundary) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const textNodes: Text[] = [];
    let current = walker.nextNode();
    while (current) {
      const t = current as Text;
      if (
        range.intersectsNode(t) &&
        (t.nodeValue ?? '').replace(/\u200B/g, '').trim().length > 0
      ) {
        textNodes.push(t);
      }
      current = walker.nextNode();
    }

    if (textNodes.length === 0) return;

    const allAlreadySmall = textNodes.every((t) => {
      const s = t.parentElement?.closest('small');
      return Boolean(s && root.contains(s));
    });

    if (allAlreadySmall) {
      const seenSmalls = new Set<HTMLElement>();
      for (const t of textNodes) {
        const s = t.parentElement?.closest('small');
        if (s && root.contains(s)) {
          seenSmalls.add(s as HTMLElement);
        }
      }
      for (const s of seenSmalls) {
        unwrapSmallElement(s);
      }
      return;
    }

    for (const t of textNodes) {
      const existingSmall = t.parentElement?.closest('small');
      if (existingSmall && root.contains(existingSmall)) continue;

      const startOffset = t === range.startContainer ? range.startOffset : 0;
      const endOffset =
        t === range.endContainer ? range.endOffset : (t.nodeValue?.length ?? 0);
      if (endOffset <= startOffset) continue;

      const subRange = document.createRange();
      subRange.setStart(t, startOffset);
      subRange.setEnd(t, endOffset);
      const frag = subRange.extractContents();
      const smallEl = document.createElement('small');
      smallEl.appendChild(frag);
      subRange.insertNode(smallEl);
    }
    return;
  }

  const allSelectedAlreadySmall =
    Boolean(previewFrag.querySelector('small')) &&
    !hasTextOutsideSmall(previewFrag, false);

  if (allSelectedAlreadySmall) {
    const frag = range.extractContents();
    unwrapAllSmallInside(frag);
    const insertedNodes = Array.from(frag.childNodes);
    range.insertNode(frag);
    if (insertedNodes.length > 0) {
      const r = document.createRange();
      r.setStartBefore(insertedNodes[0]);
      r.setEndAfter(insertedNodes[insertedNodes.length - 1]);
      sel.removeAllRanges();
      sel.addRange(r);
    }
    return;
  }

  const frag = range.extractContents();
  unwrapAllSmallInside(frag);
  const smallEl = document.createElement('small');
  smallEl.appendChild(frag);
  range.insertNode(smallEl);

  const r = document.createRange();
  r.selectNodeContents(smallEl);
  sel.removeAllRanges();
  sel.addRange(r);
}

function applyAlignmentInRichEditor(
  root: HTMLElement,
  targetAlign: 'left' | 'center' | 'right'
): void {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return;
  const range = sel.getRangeAt(0);
  if (!root.contains(range.startContainer)) return;

  const isLeafAlignBlock = (el: HTMLElement): boolean => {
    if (el === root || !root.contains(el)) return false;
    const tag = el.tagName.toLowerCase();
    if (tag === 'h1' || tag === 'h2' || tag === 'h3' || tag === 'li') {
      return true;
    }
    if (tag === 'p' || tag === 'div') {
      return !el.querySelector(
        'p, div, h1, h2, h3, ul, ol, blockquote, pre, hr, figure'
      );
    }
    return false;
  };

  const findLeafBlock = (node: Node | null): HTMLElement | null => {
    let cur: Node | null = node;
    while (cur && cur !== root) {
      if (cur instanceof HTMLElement && isLeafAlignBlock(cur)) {
        return cur;
      }
      cur = cur.parentNode;
    }
    return null;
  };

  const collectTargetBlocks = (): HTMLElement[] => {
    // Handle direct element selection on <img> inside a blockquote or root
    if (
      !range.collapsed &&
      range.startContainer === range.endContainer &&
      range.endOffset - range.startOffset === 1
    ) {
      const selectedNode = range.startContainer.childNodes[range.startOffset];
      if (
        selectedNode instanceof HTMLElement &&
        selectedNode.tagName.toLowerCase() === 'img'
      ) {
        const leaf = findLeafBlock(selectedNode);
        if (leaf) return [leaf];
        const parent = selectedNode.parentElement;
        if (
          parent &&
          (parent === root || parent.tagName.toLowerCase() === 'blockquote')
        ) {
          const wrapperP = document.createElement('p');
          parent.insertBefore(wrapperP, selectedNode);
          wrapperP.appendChild(selectedNode);
          const nextRange = document.createRange();
          nextRange.selectNode(selectedNode);
          sel.removeAllRanges();
          sel.addRange(nextRange);
          return [wrapperP];
        }
      }
    }

    const found: HTMLElement[] = [];
    const seen = new Set<HTMLElement>();
    const addBlock = (el: HTMLElement | null) => {
      if (el && !seen.has(el)) {
        seen.add(el);
        found.push(el);
      }
    };

    if (range.collapsed) {
      const directLeaf = findLeafBlock(range.startContainer);
      if (directLeaf) {
        addBlock(directLeaf);
        return found;
      }
    }

    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT);
    let current = walker.nextNode();
    while (current) {
      const el = current as HTMLElement;
      if (isLeafAlignBlock(el) && range.intersectsNode(el)) {
        addBlock(el);
      }
      current = walker.nextNode();
    }

    if (found.length === 0) {
      const anchorLeaf = findLeafBlock(range.startContainer);
      addBlock(anchorLeaf);
    }

    // If caret is directly on an inline node/img inside root or blockquote without a <p>, wrap it
    if (found.length === 0) {
      const anchorNode = range.startContainer;
      const anchorEl =
        anchorNode instanceof Element ? anchorNode : anchorNode.parentElement;
      const container =
        anchorEl?.closest('blockquote') ||
        (anchorNode === root || anchorEl === root ? root : null);
      if (container) {
        let topInline: Node | null = anchorNode;
        while (topInline && topInline.parentNode !== container) {
          topInline = topInline.parentNode;
        }
        if (
          topInline &&
          (topInline.nodeType === Node.TEXT_NODE ||
            (topInline.nodeType === Node.ELEMENT_NODE &&
              !['p', 'div', 'h1', 'h2', 'h3', 'ul', 'ol', 'blockquote', 'pre', 'hr', 'figure'].includes(
                (topInline as HTMLElement).tagName.toLowerCase()
              )))
        ) {
          const p = document.createElement('p');
          container.insertBefore(p, topInline);
          p.appendChild(topInline);
          addBlock(p);
        }
      }
    }

    return found;
  };

  const targetBlocks = collectTargetBlocks();
  if (targetBlocks.length === 0) return;

  const allAlreadyTarget =
    targetAlign !== 'left' &&
    targetBlocks.every(
      (block) =>
        (block.style.textAlign || block.getAttribute('align') || '').toLowerCase() ===
        targetAlign
    );

  for (const block of targetBlocks) {
    block.removeAttribute('align');
    if (targetAlign === 'left' || allAlreadyTarget) {
      block.style.removeProperty('text-align');
      if (!block.getAttribute('style')?.trim()) {
        block.removeAttribute('style');
      }
    } else {
      block.style.textAlign = targetAlign;
    }
  }
}

function hydrateRepoImagesInRichEditor(
  root: HTMLElement | null,
  settings?: GitHubSettings
): void {
  if (!root) return;
  const imgs = Array.from(root.querySelectorAll('img'));
  for (const img of imgs) {
    const repoPath = (
      img.getAttribute('data-repo-src') ||
      img.getAttribute('src') ||
      ''
    ).trim();
    if (!repoPath || !isRepoAssetPath(repoPath)) continue;

    img.setAttribute('data-repo-src', repoPath);
    if (!img.getAttribute('title')) {
      img.setAttribute('title', `Blog repo image path: ${repoPath}`);
    }

    const requestKey = `${settings?.owner ?? ''}/${settings?.repo ?? ''}@${settings?.branch ?? ''}::${repoPath}`;
    if (img.getAttribute('data-resolved-key') === requestKey) continue;
    img.setAttribute('data-resolved-key', requestKey);

    void resolveRepoImageUrl(repoPath, settings).then((resolved) => {
      if (resolved && img.isConnected) {
        img.src = resolved;
      }
    });
  }
}

export const RichTextEditor: React.FC<RichTextEditorProps> = ({
  value,
  onChange,
  editorMode,
  onEditorModeChange,
  syncVersion,
  githubSettings,
}) => {
  const richRef = useRef<HTMLDivElement>(null);
  const rawRef = useRef<HTMLTextAreaElement>(null);
  const savedRangeRef = useRef<Range | null>(null);
  const savedRawSelectionRef = useRef<{ start: number; end: number } | null>(null);
  const lastEmittedRef = useRef<string>(value);
  const lastSyncVersionRef = useRef<number>(syncVersion);

  const [activePopover, setActivePopover] = useState<ActivePopover>('none');

  // Color selector state (with Project Fibre brand swatches #2d1f3d & #e8b4c8)
  const [customColor, setCustomColor] = useState('#2d1f3d');
  const [hexInput, setHexInput] = useState('#2d1f3d');

  // Link popover state
  const [linkUrl, setLinkUrl] = useState('https://');
  const [linkLabel, setLinkLabel] = useState('');

  // Image/GIF popover state
  const [imageUrl, setImageUrl] = useState('');
  const [imageAlt, setImageAlt] = useState('');
  const [imageError, setImageError] = useState<string | null>(null);
  const [showRepoImages, setShowRepoImages] = useState(false);
  const [repoImages, setRepoImages] = useState<RepoImageAsset[]>([]);
  const [loadingRepoImages, setLoadingRepoImages] = useState(false);
  const [repoImagesError, setRepoImagesError] = useState<string | null>(null);
  const [repoImageFilter, setRepoImageFilter] = useState('');

  // Video popover state
  const [videoUrl, setVideoUrl] = useState('');
  const [videoTitle, setVideoTitle] = useState('');

  // Math popover state
  const [mathMode, setMathMode] = useState<'inline' | 'block'>('inline');
  const [mathFormula, setMathFormula] = useState('');

  // HTML insert popover state
  const [htmlInput, setHtmlInput] = useState('');
  const [htmlError, setHtmlError] = useState<string | null>(null);

  // Kit (ConvertKit) JS / HTML form popover state
  const [kitInput, setKitInput] = useState('');
  const [kitError, setKitError] = useState<string | null>(null);

  // Hydrate rich text surface when switching into rich mode or loading a new draft/post
  useEffect(() => {
    const syncChanged = syncVersion !== lastSyncVersionRef.current;
    lastSyncVersionRef.current = syncVersion;
    if (editorMode === 'rich' && richRef.current) {
      if (
        syncChanged ||
        value !== lastEmittedRef.current ||
        richRef.current.innerHTML === ''
      ) {
        richRef.current.innerHTML = markdownToSafeHtml(value);
        lastEmittedRef.current = value;
      }
      hydrateRepoImagesInRichEditor(richRef.current, githubSettings);
    }
  }, [
    editorMode,
    syncVersion,
    value,
    githubSettings?.owner,
    githubSettings?.repo,
    githubSettings?.branch,
    githubSettings?.token,
  ]);

  const handleModeSwitch = (nextMode: EditorMode) => {
    if (nextMode === editorMode) return;
    setActivePopover('none');
    if (editorMode === 'rich' && richRef.current) {
      const latest = domToMarkdown(richRef.current);
      lastEmittedRef.current = latest;
      onChange(latest);
    }
    onEditorModeChange(nextMode);
  };

  const syncRichToMarkdown = () => {
    if (!richRef.current) return;
    const md = domToMarkdown(richRef.current);
    lastEmittedRef.current = md;
    onChange(md);
  };

  const saveCurrentSelection = () => {
    if (editorMode === 'rich') {
      const sel = window.getSelection();
      if (sel && sel.rangeCount > 0 && richRef.current?.contains(sel.anchorNode)) {
        savedRangeRef.current = sel.getRangeAt(0).cloneRange();
      }
    } else if (rawRef.current) {
      savedRawSelectionRef.current = {
        start: rawRef.current.selectionStart,
        end: rawRef.current.selectionEnd,
      };
    }
  };

  const restoreRichSelection = () => {
    if (!richRef.current) return;
    richRef.current.focus();
    const sel = window.getSelection();
    if (sel && savedRangeRef.current) {
      sel.removeAllRanges();
      sel.addRange(savedRangeRef.current);
    }
  };

  const insertHtmlAtRichCaret = (node: Node) => {
    restoreRichSelection();
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0 && richRef.current?.contains(sel.anchorNode)) {
      const range = sel.getRangeAt(0);
      range.deleteContents();
      range.insertNode(node);

      const after = document.createRange();
      after.setStartAfter(node);
      after.collapse(true);
      sel.removeAllRanges();
      sel.addRange(after);
    } else if (richRef.current) {
      richRef.current.appendChild(node);
    }
    syncRichToMarkdown();
  };

  const getCurrentSelectedText = (): string => {
    if (editorMode === 'rich') {
      return window.getSelection()?.toString() ?? '';
    }
    if (rawRef.current) {
      return value.slice(rawRef.current.selectionStart, rawRef.current.selectionEnd);
    }
    return '';
  };

  const openPopover = (popover: ActivePopover) => {
    saveCurrentSelection();
    setActivePopover((prev) => (prev === popover ? 'none' : popover));
  };

  const applyRawAction = (
    action: FormatAction,
    options?: {
      url?: string;
      label?: string;
      color?: string;
      formula?: string;
      html?: string;
    }
  ) => {
    const textarea = rawRef.current;
    const saved = savedRawSelectionRef.current;
    const start = textarea ? textarea.selectionStart : (saved?.start ?? value.length);
    const end = textarea ? textarea.selectionEnd : (saved?.end ?? value.length);
    const { nextValue, nextStart, nextEnd } = applyRawMarkdownFormat(
      value,
      start,
      end,
      action,
      options
    );
    lastEmittedRef.current = nextValue;
    onChange(nextValue);
    requestAnimationFrame(() => {
      if (rawRef.current) {
        rawRef.current.focus();
        rawRef.current.setSelectionRange(nextStart, nextEnd);
      }
    });
  };

  const applyFormat = (action: FormatAction) => {
    if (action === 'link') {
      setLinkLabel(getCurrentSelectedText());
      setLinkUrl('https://');
      openPopover('link');
      return;
    }

    if (action === 'image') {
      setImageAlt(getCurrentSelectedText());
      setImageUrl('');
      setImageError(null);
      setRepoImagesError(null);
      openPopover('image');
      return;
    }

    if (action === 'video') {
      setVideoTitle(getCurrentSelectedText());
      setVideoUrl('');
      openPopover('video');
      return;
    }

    if (action === 'mathInline' || action === 'mathBlock') {
      const selected = getCurrentSelectedText().trim();
      const targetMode = action === 'mathBlock' ? 'block' : 'inline';
      if (selected) {
        if (editorMode === 'raw') {
          applyRawAction(action, { formula: selected });
        } else {
          const textNode = document.createTextNode(
            targetMode === 'block' ? `$$\n${selected}\n$$` : `$${selected}$`
          );
          insertHtmlAtRichCaret(textNode);
        }
        return;
      }
      setMathMode(targetMode);
      setMathFormula(
        targetMode === 'inline'
          ? 'E = mc^2'
          : '\\int_0^\\infty e^{-x^2}\\,dx = \\frac{\\sqrt{\\pi}}{2}'
      );
      openPopover('math');
      return;
    }

    if (action === 'html') {
      const selected = getCurrentSelectedText().trim();
      setHtmlInput(selected);
      setHtmlError(null);
      openPopover('html');
      return;
    }

    if (action === 'kitEmbed') {
      const selected = getCurrentSelectedText().trim();
      setKitInput(selected);
      setKitError(null);
      openPopover('kitEmbed');
      return;
    }

    setActivePopover('none');

    if (editorMode === 'raw') {
      applyRawAction(action);
      return;
    }

    if (!richRef.current) return;
    richRef.current.focus();

    switch (action) {
      case 'bold':
        document.execCommand('bold', false);
        break;
      case 'italic':
        document.execCommand('italic', false);
        break;
      case 'underline':
        document.execCommand('underline', false);
        break;
      case 'small':
        toggleSmallInRichSelection(richRef.current);
        break;
      case 'h1':
        document.execCommand('formatBlock', false, 'h1');
        break;
      case 'h2':
        document.execCommand('formatBlock', false, 'h2');
        break;
      case 'h3':
        document.execCommand('formatBlock', false, 'h3');
        break;
      case 'ul':
        document.execCommand('insertUnorderedList', false);
        break;
      case 'ol':
        document.execCommand('insertOrderedList', false);
        break;
      case 'blockquote': {
        const sel = window.getSelection();
        const anchorNode = sel?.anchorNode;
        const existingQuote =
          anchorNode instanceof Element
            ? anchorNode.closest('blockquote')
            : anchorNode?.parentElement?.closest('blockquote');
        document.execCommand(
          'formatBlock',
          false,
          existingQuote ? 'p' : 'blockquote'
        );
        break;
      }
      case 'alignLeft':
        applyAlignmentInRichEditor(richRef.current, 'left');
        break;
      case 'alignCenter':
        applyAlignmentInRichEditor(richRef.current, 'center');
        break;
      case 'alignRight':
        applyAlignmentInRichEditor(richRef.current, 'right');
        break;
      case 'hr': {
        const frag = document.createDocumentFragment();
        const hr = document.createElement('hr');
        const p = document.createElement('p');
        p.appendChild(document.createElement('br'));
        frag.appendChild(hr);
        frag.appendChild(p);
        insertHtmlAtRichCaret(frag);
        return;
      }
      case 'clearColor':
        clearColorFromRichSelection(richRef.current);
        break;
      case 'calloutNote':
      case 'calloutTip':
      case 'calloutImportant':
      case 'calloutWarning':
      case 'calloutCaution': {
        const kind =
          action === 'calloutNote'
            ? 'note'
            : action === 'calloutTip'
              ? 'tip'
              : action === 'calloutImportant'
                ? 'important'
                : action === 'calloutWarning'
                  ? 'warning'
                  : 'caution';
        const placeholder =
          kind === 'note'
            ? 'Useful information readers should know.'
            : kind === 'tip'
              ? 'Helpful advice for doing things better or more easily.'
              : kind === 'important'
                ? 'Key information readers need to know.'
                : kind === 'warning'
                  ? 'Urgent info that needs immediate attention to avoid problems.'
                  : 'Advises about risks or negative outcomes of certain actions.';

        const sel = window.getSelection();
        const anchorNode = sel?.anchorNode ?? null;
        const anchorEl =
          anchorNode instanceof Element ? anchorNode : anchorNode?.parentElement;
        const existingQuote = anchorEl?.closest('blockquote');

        if (existingQuote && richRef.current.contains(existingQuote)) {
          if (existingQuote.getAttribute('data-callout') === kind) {
            const parent = existingQuote.parentNode;
            if (parent) {
              const firstInserted = existingQuote.firstChild;
              while (existingQuote.firstChild) {
                const child = existingQuote.firstChild;
                if (child.nodeType === Node.TEXT_NODE) {
                  const p = document.createElement('p');
                  p.textContent = child.textContent;
                  parent.insertBefore(p, existingQuote);
                  existingQuote.removeChild(child);
                } else {
                  parent.insertBefore(child, existingQuote);
                }
              }
              parent.removeChild(existingQuote);
              if (firstInserted && sel) {
                const r = document.createRange();
                r.selectNodeContents(firstInserted);
                r.collapse(false);
                sel.removeAllRanges();
                sel.addRange(r);
              }
            }
          } else {
            existingQuote.setAttribute('data-callout', kind);
          }
          break;
        }

        const bq = document.createElement('blockquote');
        bq.setAttribute('data-callout', kind);
        const p = document.createElement('p');

        const selectedText = sel?.toString().trim() ?? '';
        const currentBlock = anchorEl?.closest('p, div, h1, h2, h3');
        const isDirectEditableBlock =
          currentBlock &&
          currentBlock !== richRef.current &&
          richRef.current.contains(currentBlock);

        if (selectedText) {
          p.textContent = selectedText;
          bq.appendChild(p);
          if (sel && sel.rangeCount > 0) {
            const range = sel.getRangeAt(0);
            range.deleteContents();
            range.insertNode(bq);
          } else {
            richRef.current.appendChild(bq);
          }
          if (sel) {
            const r = document.createRange();
            r.selectNodeContents(p);
            r.collapse(false);
            sel.removeAllRanges();
            sel.addRange(r);
          }
        } else if (isDirectEditableBlock) {
          const existingText = currentBlock.textContent?.trim() ?? '';
          if (existingText) {
            while (currentBlock.firstChild) {
              p.appendChild(currentBlock.firstChild);
            }
          } else {
            p.textContent = placeholder;
          }
          bq.appendChild(p);
          currentBlock.parentNode?.replaceChild(bq, currentBlock);

          if (!bq.nextElementSibling) {
            const trailing = document.createElement('p');
            trailing.appendChild(document.createElement('br'));
            bq.parentNode?.appendChild(trailing);
          }

          if (sel) {
            const r = document.createRange();
            r.selectNodeContents(p);
            if (existingText) r.collapse(false);
            sel.removeAllRanges();
            sel.addRange(r);
          }
        } else {
          p.textContent = placeholder;
          bq.appendChild(p);
          richRef.current.appendChild(bq);
          if (!bq.nextElementSibling) {
            const trailing = document.createElement('p');
            trailing.appendChild(document.createElement('br'));
            richRef.current.appendChild(trailing);
          }
          if (sel) {
            const r = document.createRange();
            r.selectNodeContents(p);
            sel.removeAllRanges();
            sel.addRange(r);
          }
        }
        break;
      }
    }

    syncRichToMarkdown();
  };

  const handleApplyColor = (rawHex: string) => {
    const trimmed = rawHex.trim();
    const withHash = trimmed.startsWith('#') ? trimmed : `#${trimmed}`;
    if (!isSafeHexColor(withHash)) return;
    const hex = withHash.toLowerCase();

    setCustomColor(hex);
    setHexInput(hex);

    if (editorMode === 'raw') {
      const sel = savedRawSelectionRef.current ?? {
        start: value.length,
        end: value.length,
      };
      const { nextValue, nextStart, nextEnd } = applyRawMarkdownFormat(
        value,
        sel.start,
        sel.end,
        'color',
        { color: hex }
      );
      lastEmittedRef.current = nextValue;
      onChange(nextValue);
      setActivePopover('none');
      requestAnimationFrame(() => {
        if (rawRef.current) {
          rawRef.current.focus();
          rawRef.current.setSelectionRange(nextStart, nextEnd);
        }
      });
      return;
    }

    restoreRichSelection();
    try {
      document.execCommand('styleWithCSS', false, 'true');
    } catch {
      // Fallback handled by serializeInlineNode for <font> tags
    }
    document.execCommand('foreColor', false, hex);
    setActivePopover('none');
    syncRichToMarkdown();
  };

  const handleClearColor = () => {
    if (editorMode === 'raw') {
      const sel = savedRawSelectionRef.current ?? {
        start: value.length,
        end: value.length,
      };
      const { nextValue, nextStart, nextEnd } = applyRawMarkdownFormat(
        value,
        sel.start,
        sel.end,
        'clearColor'
      );
      lastEmittedRef.current = nextValue;
      onChange(nextValue);
      setActivePopover('none');
      requestAnimationFrame(() => {
        if (rawRef.current) {
          rawRef.current.focus();
          rawRef.current.setSelectionRange(nextStart, nextEnd);
        }
      });
      return;
    }

    restoreRichSelection();
    if (richRef.current) {
      clearColorFromRichSelection(richRef.current);
      syncRichToMarkdown();
    }
    setActivePopover('none');
  };

  const handleInsertLink = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUrl = linkUrl.trim();
    if (!cleanUrl || !isSafeUrl(cleanUrl)) return;

    if (editorMode === 'raw') {
      const sel = savedRawSelectionRef.current ?? {
        start: value.length,
        end: value.length,
      };
      const { nextValue, nextStart, nextEnd } = applyRawMarkdownFormat(
        value,
        sel.start,
        sel.end,
        'link',
        { url: cleanUrl, label: linkLabel }
      );
      lastEmittedRef.current = nextValue;
      onChange(nextValue);
      setActivePopover('none');
      requestAnimationFrame(() => {
        if (rawRef.current) {
          rawRef.current.focus();
          rawRef.current.setSelectionRange(nextStart, nextEnd);
        }
      });
      return;
    }

    restoreRichSelection();
    const sel = window.getSelection();
    const selectedText = sel?.toString().trim() ?? '';
    const displayLabel = linkLabel.trim() || selectedText || cleanUrl;

    const anchor = document.createElement('a');
    anchor.href = cleanUrl;
    anchor.textContent = displayLabel;
    insertHtmlAtRichCaret(anchor);
    setActivePopover('none');
  };

  const handleBrowseRepoImages = async (forceRefresh = false) => {
    if (!forceRefresh && showRepoImages) {
      setShowRepoImages(false);
      return;
    }
    setShowRepoImages(true);
    if (!forceRefresh && repoImages.length > 0) return;

    if (!githubSettings) {
      setRepoImagesError('Configure GitHub Settings to browse repository images.');
      return;
    }

    setLoadingRepoImages(true);
    setRepoImagesError(null);
    try {
      const files = await fetchRepoImageList(githubSettings);
      setRepoImages(files);
    } catch (err) {
      setRepoImagesError(
        err instanceof Error
          ? err.message
          : 'Failed to load images from the blog repository.'
      );
    } finally {
      setLoadingRepoImages(false);
    }
  };

  const handleInsertImage = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUrl = normalizeImageInput(imageUrl);
    if (!cleanUrl || !isSafeUrl(cleanUrl)) {
      setImageError(
        'Enter a valid blog repository path (e.g. /images/weave.jpg or images/weave.jpg) or an https:// URL.'
      );
      return;
    }
    setImageError(null);
    const alt = imageAlt.trim() || 'Image';

    if (editorMode === 'raw') {
      const sel = savedRawSelectionRef.current ?? {
        start: value.length,
        end: value.length,
      };
      const { nextValue, nextStart, nextEnd } = applyRawMarkdownFormat(
        value,
        sel.start,
        sel.end,
        'image',
        { url: cleanUrl, label: alt }
      );
      lastEmittedRef.current = nextValue;
      onChange(nextValue);
      setActivePopover('none');
      requestAnimationFrame(() => {
        if (rawRef.current) {
          rawRef.current.focus();
          rawRef.current.setSelectionRange(nextStart, nextEnd);
        }
      });
      return;
    }

    const p = document.createElement('p');
    const img = document.createElement('img');
    if (isRepoAssetPath(cleanUrl)) {
      img.setAttribute('data-repo-src', cleanUrl);
    }
    img.src = cleanUrl;
    img.alt = alt;
    p.appendChild(img);
    insertHtmlAtRichCaret(p);
    hydrateRepoImagesInRichEditor(richRef.current, githubSettings);
    setActivePopover('none');
  };

  const handleInsertVideo = (e: React.FormEvent) => {
    e.preventDefault();
    const resolved = resolveVideoEmbed(videoUrl);
    if (!resolved) return;
    const title = videoTitle.trim() || 'Embedded video';

    if (editorMode === 'raw') {
      const sel = savedRawSelectionRef.current ?? {
        start: value.length,
        end: value.length,
      };
      const { nextValue, nextStart, nextEnd } = applyRawMarkdownFormat(
        value,
        sel.start,
        sel.end,
        'video',
        { url: videoUrl.trim(), label: title }
      );
      lastEmittedRef.current = nextValue;
      onChange(nextValue);
      setActivePopover('none');
      requestAnimationFrame(() => {
        if (rawRef.current) {
          rawRef.current.focus();
          rawRef.current.setSelectionRange(nextStart, nextEnd);
        }
      });
      return;
    }

    const figure = document.createElement('figure');
    figure.setAttribute('data-video-embed', 'true');
    figure.setAttribute('data-video-kind', resolved.kind);
    figure.setAttribute('data-video-src', resolved.embedSrc);
    figure.setAttribute('data-video-title', title);
    figure.setAttribute('contenteditable', 'false');

    const labelSpan = document.createElement('span');
    labelSpan.textContent = `Video: ${title}`;
    const urlSpan = document.createElement('span');
    urlSpan.style.color = '#71717A';
    urlSpan.style.fontFamily = 'monospace';
    urlSpan.style.fontSize = '11px';
    urlSpan.textContent = resolved.embedSrc;

    figure.appendChild(labelSpan);
    figure.appendChild(urlSpan);
    insertHtmlAtRichCaret(figure);
    setActivePopover('none');
  };

  const handleInsertMath = (e: React.FormEvent) => {
    e.preventDefault();
    const formula = mathFormula.trim();
    if (!formula) return;

    const action = mathMode === 'block' ? 'mathBlock' : 'mathInline';

    if (editorMode === 'raw') {
      const sel = savedRawSelectionRef.current ?? {
        start: value.length,
        end: value.length,
      };
      const { nextValue, nextStart, nextEnd } = applyRawMarkdownFormat(
        value,
        sel.start,
        sel.end,
        action,
        { formula }
      );
      lastEmittedRef.current = nextValue;
      onChange(nextValue);
      setActivePopover('none');
      requestAnimationFrame(() => {
        if (rawRef.current) {
          rawRef.current.focus();
          rawRef.current.setSelectionRange(nextStart, nextEnd);
        }
      });
      return;
    }

    if (mathMode === 'block') {
      const p = document.createElement('p');
      p.textContent = `$$${formula}$$`;
      insertHtmlAtRichCaret(p);
    } else {
      const span = document.createTextNode(`$${formula}$`);
      insertHtmlAtRichCaret(span);
    }
    setActivePopover('none');
  };

  const mathPreviewHtml = useMemo(() => {
    if (activePopover !== 'math' || !mathFormula.trim()) return '';
    try {
      return katex.renderToString(mathFormula.trim(), {
        displayMode: mathMode === 'block',
        throwOnError: false,
        strict: false,
        trust: false,
      });
    } catch {
      return '';
    }
  }, [activePopover, mathFormula, mathMode]);

  const resolvedVideoPreview = useMemo(() => {
    if (!videoUrl.trim()) return null;
    return resolveVideoEmbed(videoUrl);
  }, [videoUrl]);

  const detectedKitPreview = useMemo(() => {
    if (activePopover !== 'kitEmbed' || !kitInput.trim()) return null;
    return sanitizeKitEmbed(kitInput);
  }, [activePopover, kitInput]);

  const insertValidatedKitEmbed = (kit: KitEmbedResult) => {
    if (editorMode === 'raw') {
      applyRawAction('kitEmbed', { html: kit.html });
      setActivePopover('none');
      return;
    }

    if (richRef.current) {
      const figure = createRichKitEmbedNode(kit);
      insertHtmlAtRichCaret(figure);
    }
    setActivePopover('none');
  };

  const handleInsertKitEmbed = (e: React.FormEvent) => {
    e.preventDefault();
    const verified = sanitizeKitEmbed(kitInput);
    if (!verified) {
      setKitError(
        'Paste a valid Kit JS <script> snippet (from *.kit.com, *.convertkit.com, or *.ck.page) or Kit HTML <form> embed.'
      );
      return;
    }
    setKitError(null);
    insertValidatedKitEmbed(verified);
  };

  const handleInsertHtml = (e: React.FormEvent) => {
    e.preventDefault();
    const kitMatch = sanitizeKitEmbed(htmlInput);
    if (kitMatch) {
      setHtmlError(null);
      insertValidatedKitEmbed(kitMatch);
      return;
    }

    const sanitized = sanitizeAuthorHtml(htmlInput);
    if (!sanitized.trim()) {
      setHtmlError(
        'Enter valid HTML markup or a Kit JS / HTML form embed.'
      );
      return;
    }
    setHtmlError(null);

    if (editorMode === 'raw') {
      applyRawAction('html', { html: sanitized });
      setActivePopover('none');
      return;
    }

    if (richRef.current) {
      restoreRichSelection();
      const frag = sanitizeHtmlToFragment(sanitized, 'author');
      if (frag.childNodes.length > 0) {
        insertFragmentAtRichSelection(richRef.current, frag);
        syncRichToMarkdown();
        hydrateRepoImagesInRichEditor(richRef.current, githubSettings);
      }
    }
    setActivePopover('none');
  };

  const handleRichPaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    const root = richRef.current;
    if (!root) return;

    const html = e.clipboardData.getData('text/html');
    const plain = e.clipboardData.getData('text/plain');

    const plainTrim = plain.trim();
    if (plainTrim && /^<(?:script|form)\b/i.test(plainTrim)) {
      const kitFromPlain = sanitizeKitEmbed(plainTrim);
      if (kitFromPlain) {
        e.preventDefault();
        const frag = document.createDocumentFragment();
        frag.appendChild(createRichKitEmbedNode(kitFromPlain));
        insertFragmentAtRichSelection(root, frag);
        syncRichToMarkdown();
        return;
      }
    }

    if (html) {
      const kitFromHtml = sanitizeKitEmbed(html);
      if (kitFromHtml) {
        e.preventDefault();
        const frag = document.createDocumentFragment();
        frag.appendChild(createRichKitEmbedNode(kitFromHtml));
        insertFragmentAtRichSelection(root, frag);
        syncRichToMarkdown();
        return;
      }

      e.preventDefault();
      let fragment = sanitizeHtmlToFragment(html, 'paste');
      if (fragment.childNodes.length === 0 && plain) {
        fragment = plainTextToFragment(plain);
      }
      if (fragment.childNodes.length > 0) {
        insertFragmentAtRichSelection(root, fragment);
        syncRichToMarkdown();
        hydrateRepoImagesInRichEditor(root, githubSettings);
      }
      return;
    }

    if (plain && (plain.length > 500 || plain.includes('\n'))) {
      e.preventDefault();
      const fragment = plainTextToFragment(plain);
      if (fragment.childNodes.length > 0) {
        insertFragmentAtRichSelection(root, fragment);
        syncRichToMarkdown();
      }
    }
  };

  const handleRichKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const root = richRef.current;
    if (!root) return;

    const isLeafParagraphBlock = (el: HTMLElement): boolean => {
      if (el === root || !root.contains(el)) return false;
      if (el.closest('blockquote, ul, ol, pre')) return false;
      const tag = el.tagName.toLowerCase();
      if (tag === 'p' || tag === 'h1' || tag === 'h2' || tag === 'h3') {
        return true;
      }
      if (tag === 'div') {
        return !el.querySelector(
          'p, div, h1, h2, h3, ul, ol, blockquote, pre, hr, figure'
        );
      }
      return false;
    };

    const findActiveLeafBlock = (node: Node | null): HTMLElement | null => {
      let cur: Node | null = node;
      while (cur && cur !== root) {
        if (cur instanceof HTMLElement && isLeafParagraphBlock(cur)) {
          return cur;
        }
        cur = cur.parentNode;
      }
      return null;
    };

    // Reset paragraph first-line indent on Enter so next paragraph starts flush left
    if (
      e.key === 'Enter' &&
      !e.shiftKey &&
      !e.metaKey &&
      !e.ctrlKey &&
      !e.altKey
    ) {
      const sel = window.getSelection();
      if (!sel || sel.rangeCount === 0) return;
      const range = sel.getRangeAt(0);
      const anchorNode = range.startContainer;
      const anchorEl =
        anchorNode instanceof Element ? anchorNode : anchorNode.parentElement;

      if (anchorEl?.closest('li, blockquote, pre')) return;

      const currentBlock = findActiveLeafBlock(anchorNode);
      if (
        !currentBlock ||
        (!currentBlock.style.textIndent && !currentBlock.style.paddingLeft)
      ) {
        return;
      }

      e.preventDefault();
      if (!range.collapsed) {
        range.deleteContents();
      }

      const afterRange = document.createRange();
      afterRange.setStart(range.startContainer, range.startOffset);
      afterRange.setEnd(currentBlock, currentBlock.childNodes.length);
      const trailing = afterRange.extractContents();

      if (
        !currentBlock.textContent?.trim() &&
        !currentBlock.querySelector('img, br')
      ) {
        currentBlock.appendChild(document.createElement('br'));
      }

      const nextP = document.createElement('p');
      if (
        currentBlock.style.textAlign === 'center' ||
        currentBlock.style.textAlign === 'right'
      ) {
        nextP.style.textAlign = currentBlock.style.textAlign;
      }

      const hasMeaningfulTrailing =
        Boolean(trailing.textContent?.trim()) ||
        Boolean(trailing.querySelector('img'));
      if (hasMeaningfulTrailing) {
        nextP.appendChild(trailing);
      } else {
        nextP.appendChild(document.createElement('br'));
      }

      currentBlock.parentNode?.insertBefore(nextP, currentBlock.nextSibling);

      const nextRange = document.createRange();
      nextRange.setStart(nextP, 0);
      nextRange.collapse(true);
      sel.removeAllRanges();
      sel.addRange(nextRange);
      syncRichToMarkdown();
      return;
    }

    if (e.key !== 'Tab') return;
    e.preventDefault();

    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;

    const range = sel.getRangeAt(0);
    const savedStartContainer = range.startContainer;
    const savedStartOffset = range.startOffset;
    const savedEndContainer = range.endContainer;
    const savedEndOffset = range.endOffset;

    const restoreCaret = () => {
      try {
        const nextRange = document.createRange();
        nextRange.setStart(savedStartContainer, savedStartOffset);
        nextRange.setEnd(savedEndContainer, savedEndOffset);
        sel.removeAllRanges();
        sel.addRange(nextRange);
      } catch {
        // Fallback if node references shifted
      }
    };

    const anchorNode = range.startContainer;
    const anchorEl =
      anchorNode instanceof Element ? anchorNode : anchorNode.parentElement;
    const li = anchorEl?.closest('li');

    // 1. Inside a list item: nest / outdent <li>
    if (li && root.contains(li)) {
      const list = li.parentElement;
      if (!list) return;
      const listTag = list.tagName.toLowerCase();
      if (listTag !== 'ul' && listTag !== 'ol') return;

      if (!e.shiftKey) {
        const prevLi = li.previousElementSibling;
        if (!prevLi || prevLi.tagName.toLowerCase() !== 'li') {
          return;
        }
        const lastChild = prevLi.lastElementChild;
        let subList: Element;
        if (
          lastChild &&
          (lastChild.tagName.toLowerCase() === 'ul' ||
            lastChild.tagName.toLowerCase() === 'ol')
        ) {
          subList = lastChild;
        } else {
          subList = document.createElement(listTag);
          prevLi.appendChild(subList);
        }
        subList.appendChild(li);
        restoreCaret();
        syncRichToMarkdown();
        return;
      }

      // Shift+Tab inside <li>: outdent up one list level if nested
      const parentLi = list.parentElement?.closest('li');
      if (!parentLi || !root.contains(parentLi)) {
        return;
      }
      const grandList = parentLi.parentElement;
      if (!grandList) return;

      const followingSiblings: Element[] = [];
      let nextEl = li.nextElementSibling;
      while (nextEl) {
        followingSiblings.push(nextEl);
        nextEl = nextEl.nextElementSibling;
      }

      grandList.insertBefore(li, parentLi.nextSibling);

      if (followingSiblings.length > 0) {
        const existingChildList = Array.from(li.children).find(
          (c) =>
            c.tagName.toLowerCase() === 'ul' || c.tagName.toLowerCase() === 'ol'
        );
        const childSubList =
          existingChildList ?? document.createElement(listTag);
        for (const sib of followingSiblings) {
          childSubList.appendChild(sib);
        }
        if (!existingChildList) {
          li.appendChild(childSubList);
        }
      }

      if (list.children.length === 0) {
        list.remove();
      }
      restoreCaret();
      syncRichToMarkdown();
      return;
    }

    // 2. Normal paragraph / heading block(s): resolve active leaf block(s) dynamically
    let targetBlocks: HTMLElement[] = [];
    let resolvedRootChild: Node | null = null;

    if (range.collapsed) {
      let active: HTMLElement | null = findActiveLeafBlock(anchorNode);
      if (!active && anchorNode === root && root.childNodes.length > 0) {
        const idx = Math.min(range.startOffset, root.childNodes.length - 1);
        const child = root.childNodes[idx] ?? root.childNodes[idx - 1] ?? null;
        resolvedRootChild = child;
        if (child instanceof HTMLElement && isLeafParagraphBlock(child)) {
          active = child;
        }
      }
      if (active) {
        targetBlocks = [active];
      }
    } else {
      const allLeafBlocks = Array.from(
        root.querySelectorAll<HTMLElement>('p, div, h1, h2, h3')
      ).filter(isLeafParagraphBlock);
      targetBlocks = allLeafBlocks.filter((block) => range.intersectsNode(block));
      if (targetBlocks.length === 0) {
        const active = findActiveLeafBlock(anchorNode);
        if (active) targetBlocks = [active];
      }
    }

    // Handle empty editor or unwrapped inline text nodes directly under root
    if (targetBlocks.length === 0) {
      if (e.shiftKey) return;
      if (root.innerHTML.trim() === '' || root.innerHTML === '<br>') {
        const p = document.createElement('p');
        p.style.textIndent = '2em';
        p.appendChild(document.createElement('br'));
        root.innerHTML = '';
        root.appendChild(p);
        const r = document.createRange();
        r.setStart(p, 0);
        r.collapse(true);
        sel.removeAllRanges();
        sel.addRange(r);
        syncRichToMarkdown();
        return;
      }

      // Find top-level inline node directly under root and wrap its contiguous inline run in <p>
      let topInline: Node | null =
        anchorNode === root ? resolvedRootChild : anchorNode;
      while (topInline && topInline !== root && topInline.parentNode !== root) {
        topInline = topInline.parentNode;
      }
      if (topInline && topInline.parentNode === root) {
        const blockTags = new Set([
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
          'br',
        ]);
        const isInlineRunNode = (n: Node) =>
          n.nodeType === Node.TEXT_NODE ||
          (n instanceof HTMLElement && !blockTags.has(n.tagName.toLowerCase()));

        if (isInlineRunNode(topInline)) {
          const runNodes: Node[] = [topInline];
          let prev = topInline.previousSibling;
          while (prev && isInlineRunNode(prev)) {
            runNodes.unshift(prev);
            prev = prev.previousSibling;
          }
          let next = topInline.nextSibling;
          while (next && isInlineRunNode(next)) {
            runNodes.push(next);
            next = next.nextSibling;
          }

          const p = document.createElement('p');
          p.style.textIndent = '2em';
          root.insertBefore(p, runNodes[0]);
          for (const n of runNodes) {
            p.appendChild(n);
          }
          restoreCaret();
          syncRichToMarkdown();
          return;
        }
      }
      return;
    }

    for (const block of targetBlocks) {
      if (!e.shiftKey) {
        block.style.textIndent = '2em';
      } else {
        block.style.removeProperty('text-indent');
        block.style.removeProperty('padding-left');
        block.style.removeProperty('margin-left');
        if (!block.getAttribute('style')?.trim()) {
          block.removeAttribute('style');
        }
      }
    }

    restoreCaret();
    syncRichToMarkdown();
  };

  const handleRawKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const textarea = rawRef.current;
    const start = textarea ? textarea.selectionStart : value.length;
    const end = textarea ? textarea.selectionEnd : value.length;

    if (
      e.key === 'Enter' &&
      !e.shiftKey &&
      !e.metaKey &&
      !e.ctrlKey &&
      !e.altKey
    ) {
      const res = applyRawEnterReset(value, start, end);
      if (!res.handled) return;
      e.preventDefault();
      if (res.nextValue !== value) {
        lastEmittedRef.current = res.nextValue;
        onChange(res.nextValue);
      }
      requestAnimationFrame(() => {
        if (rawRef.current) {
          rawRef.current.focus();
          rawRef.current.setSelectionRange(res.nextStart, res.nextEnd);
        }
      });
      return;
    }

    if (e.key !== 'Tab') return;
    e.preventDefault();

    const res = applyRawTabIndent(value, start, end, e.shiftKey);
    if (!res.handled) return;

    if (res.nextValue !== value) {
      lastEmittedRef.current = res.nextValue;
      onChange(res.nextValue);
    }

    requestAnimationFrame(() => {
      if (rawRef.current) {
        rawRef.current.focus();
        rawRef.current.setSelectionRange(res.nextStart, res.nextEnd);
      }
    });
  };

  const stats = useMemo(() => calculateReadingStats(value), [value]);
  const isHexValid = isSafeHexColor(
    hexInput.trim().startsWith('#') ? hexInput.trim() : `#${hexInput.trim()}`
  );

  const toolbarGroups: Array<
    Array<{
      action: FormatAction;
      label: string;
      shortLabel?: string;
      icon: React.ReactNode;
      popover?: ActivePopover;
    }>
  > = [
    [
      { action: 'bold', label: 'Bold (**text**)', icon: <Bold className="h-4 w-4" /> },
      { action: 'italic', label: 'Italic (_text_)', icon: <Italic className="h-4 w-4" /> },
      { action: 'underline', label: 'Underline', icon: <Underline className="h-4 w-4" /> },
      { action: 'small', label: 'Very Small Text (<small>)', icon: <ALargeSmall className="h-4 w-4" /> },
      { action: 'h1', label: 'Heading 1', icon: <Heading1 className="h-4 w-4" /> },
      { action: 'h2', label: 'Heading 2', icon: <Heading2 className="h-4 w-4" /> },
      { action: 'h3', label: 'Heading 3', icon: <Heading3 className="h-4 w-4" /> },
      { action: 'ul', label: 'Bullet List', icon: <List className="h-4 w-4" /> },
      { action: 'ol', label: 'Numbered List', icon: <ListOrdered className="h-4 w-4" /> },
      { action: 'blockquote', label: 'Blockquote', icon: <Quote className="h-4 w-4" /> },
    ],
    [
      {
        action: 'calloutNote',
        label: 'Insert Note Callout (> [!NOTE])',
        shortLabel: 'Note',
        icon: <Info className="h-3.5 w-3.5 text-[#2563EB]" />,
      },
      {
        action: 'calloutTip',
        label: 'Insert Tip Callout (> [!TIP])',
        shortLabel: 'Tip',
        icon: <Lightbulb className="h-3.5 w-3.5 text-[#059669]" />,
      },
      {
        action: 'calloutImportant',
        label: 'Insert Important Callout (> [!IMPORTANT])',
        shortLabel: 'Important',
        icon: <AlertCircle className="h-3.5 w-3.5 text-[#7C3AED]" />,
      },
      {
        action: 'calloutWarning',
        label: 'Insert Warning Callout (> [!WARNING])',
        shortLabel: 'Warning',
        icon: <AlertTriangle className="h-3.5 w-3.5 text-[#D97706]" />,
      },
      {
        action: 'calloutCaution',
        label: 'Insert Caution Callout (> [!CAUTION])',
        shortLabel: 'Caution',
        icon: <OctagonAlert className="h-3.5 w-3.5 text-[#DC2626]" />,
      },
    ],
    [
      { action: 'alignLeft', label: 'Align Left', icon: <AlignLeft className="h-4 w-4" /> },
      { action: 'alignCenter', label: 'Align Center', icon: <AlignCenter className="h-4 w-4" /> },
      { action: 'alignRight', label: 'Align Right', icon: <AlignRight className="h-4 w-4" /> },
    ],
    [
      {
        action: 'color',
        label: 'Text Color',
        icon: (
          <span className="flex flex-col items-center">
            <Palette className="h-3.5 w-3.5" />
            <span
              className="mt-0.5 h-0.5 w-3.5 rounded-full"
              style={{ backgroundColor: customColor }}
            />
          </span>
        ),
        popover: 'color',
      },
    ],
    [
      { action: 'hr', label: 'Insert Horizontal Line (---)', icon: <Minus className="h-4 w-4" /> },
    ],
    [
      { action: 'link', label: 'Insert Link', icon: <Link2 className="h-4 w-4" />, popover: 'link' },
      { action: 'image', label: 'Insert Image / GIF', icon: <ImageIcon className="h-4 w-4" />, popover: 'image' },
      { action: 'video', label: 'Insert Video (YouTube / MP4)', icon: <Video className="h-4 w-4" />, popover: 'video' },
      { action: 'mathInline', label: 'Insert Inline Math ($...$)', icon: <Sigma className="h-4 w-4" />, popover: 'math' },
      { action: 'mathBlock', label: 'Insert Block Equation ($$...$$)', icon: <SquareFunction className="h-4 w-4" />, popover: 'math' },
      { action: 'html', label: 'Insert HTML Markup', shortLabel: 'HTML', icon: <FileCode2 className="h-3.5 w-3.5" />, popover: 'html' },
      { action: 'kitEmbed', label: 'Insert Kit Form (JS or HTML)', shortLabel: 'Kit Form', icon: <MailPlus className="h-3.5 w-3.5" />, popover: 'kitEmbed' },
    ],
  ];

  return (
    <div className="flex flex-col rounded-xl border border-[#E4E4E7] bg-white">
      {/* Sticky Formatting Toolbar */}
      <div className="sticky top-[57px] z-20 flex flex-wrap items-center justify-between gap-2 rounded-t-xl border-b border-[#E4E4E7] bg-[#FAFAFA]/95 px-3 py-2 backdrop-blur-xs">
        <div
          className="flex flex-wrap items-center gap-1"
          role="toolbar"
          aria-label="Formatting tools"
        >
          {toolbarGroups.map((group, groupIdx) => (
            <React.Fragment key={groupIdx}>
              {groupIdx > 0 && (
                <span
                  aria-hidden="true"
                  className="mx-1 h-5 w-px bg-[#E4E4E7]"
                />
              )}
              <div className="flex items-center gap-0.5">
                {group.map((btn) => {
                  const isActive =
                    btn.popover !== undefined &&
                    activePopover === btn.popover &&
                    (btn.popover !== 'math' ||
                      (btn.action === 'mathInline' && mathMode === 'inline') ||
                      (btn.action === 'mathBlock' && mathMode === 'block'));
                  return (
                    <button
                      key={btn.action}
                      type="button"
                      title={btn.label}
                      aria-label={btn.label}
                      onMouseDown={(e) => {
                        e.preventDefault();
                      }}
                      onClick={() => {
                        if (btn.action === 'color') {
                          openPopover('color');
                        } else {
                          applyFormat(btn.action);
                        }
                      }}
                      className={`flex h-8 items-center justify-center rounded-lg whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#2563EB] ${
                        btn.shortLabel ? 'gap-1 px-2 text-xs font-medium' : 'w-8'
                      } ${
                        isActive
                          ? 'bg-[#2563EB]/10 text-[#2563EB]'
                          : 'text-[#52525B] hover:bg-[#E4E4E7]/70 hover:text-[#18181B]'
                      }`}
                    >
                      {btn.icon}
                      {btn.shortLabel && <span>{btn.shortLabel}</span>}
                    </button>
                  );
                })}
              </div>
            </React.Fragment>
          ))}
        </div>

        {/* Rich Text vs Raw Markdown toggle */}
        <div className="flex items-center gap-1 rounded-lg bg-[#F4F4F5] p-1">
          <button
            type="button"
            onClick={() => handleModeSwitch('rich')}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
              editorMode === 'rich'
                ? 'bg-white text-[#18181B] shadow-xs'
                : 'text-[#71717A] hover:text-[#18181B]'
            }`}
          >
            <FileText className="h-3.5 w-3.5" />
            Rich Text
          </button>
          <button
            type="button"
            onClick={() => handleModeSwitch('raw')}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
              editorMode === 'raw'
                ? 'bg-white text-[#18181B] shadow-xs'
                : 'text-[#71717A] hover:text-[#18181B]'
            }`}
          >
            <Code2 className="h-3.5 w-3.5" />
            Raw Markdown
          </button>
        </div>

        {/* Customizable Text Color Popover */}
        {activePopover === 'color' && (
          <div className="absolute top-full left-3 z-30 mt-2 w-[min(320px,calc(100vw-2rem))] rounded-xl border border-[#E4E4E7] bg-white p-3.5 shadow-lg">
            <div className="mb-2.5 flex items-center justify-between">
              <span className="text-xs font-semibold text-[#18181B]">
                Text Color
              </span>
              <button
                type="button"
                onClick={handleClearColor}
                className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-[#52525B] hover:bg-[#F4F4F5] hover:text-[#18181B]"
              >
                <Eraser className="h-3 w-3" />
                Clear Color
              </button>
            </div>

            {/* Brand & Editorial Swatches */}
            <div className="grid grid-cols-8 gap-1.5">
              {PRESET_TEXT_COLORS.map((swatch) => (
                <button
                  key={swatch.hex}
                  type="button"
                  title={`${swatch.name} (${swatch.hex})`}
                  aria-label={`Apply ${swatch.name}`}
                  onClick={() => handleApplyColor(swatch.hex)}
                  className="h-7 w-7 rounded-lg border border-black/15 transition-transform hover:scale-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB]"
                  style={{ backgroundColor: swatch.hex }}
                />
              ))}
            </div>

            {/* Custom Color Input & Picker */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleApplyColor(hexInput);
              }}
              className="mt-3 flex items-center gap-2 border-t border-[#E4E4E7] pt-3"
            >
              <label
                htmlFor="custom-color-picker"
                className="sr-only"
              >
                Pick custom color
              </label>
              <input
                id="custom-color-picker"
                type="color"
                value={isSafeHexColor(customColor) ? customColor : '#2d1f3d'}
                onChange={(e) => {
                  setCustomColor(e.target.value);
                  setHexInput(e.target.value);
                }}
                className="h-8 w-9 cursor-pointer rounded-md border border-[#E4E4E7] bg-white p-0.5"
              />
              <input
                type="text"
                value={hexInput}
                onChange={(e) => {
                  const val = e.target.value;
                  setHexInput(val);
                  const normalized = val.trim().startsWith('#')
                    ? val.trim()
                    : `#${val.trim()}`;
                  if (isSafeHexColor(normalized)) {
                    setCustomColor(normalized.toLowerCase());
                  }
                }}
                placeholder="#2d1f3d"
                aria-label="Custom hex color"
                className="min-w-0 flex-1 rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] px-2.5 py-1.5 font-mono text-xs text-[#18181B] focus:border-[#2563EB] focus:bg-white focus:outline-none"
              />
              <button
                type="submit"
                disabled={!isHexValid}
                className="rounded-lg bg-[#18181B] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#27272A] disabled:opacity-40 whitespace-nowrap shrink-0"
              >
                Apply
              </button>
            </form>
          </div>
        )}

        {/* Inline Link Popover */}
        {activePopover === 'link' && (
          <form
            onSubmit={handleInsertLink}
            className="absolute top-full left-3 z-30 mt-2 flex w-[min(360px,calc(100vw-2rem))] flex-col gap-2.5 rounded-xl border border-[#E4E4E7] bg-white p-3.5 shadow-lg"
          >
            <div className="text-xs font-semibold text-[#18181B]">Insert Link</div>
            <input
              type="text"
              value={linkLabel}
              onChange={(e) => setLinkLabel(e.target.value)}
              placeholder="Link text (optional)"
              className="rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] px-3 py-1.5 text-sm text-[#18181B] focus:border-[#2563EB] focus:bg-white focus:outline-none"
            />
            <input
              type="url"
              required
              autoFocus
              value={linkUrl}
              onChange={(e) => setLinkUrl(e.target.value)}
              placeholder="https://example.com"
              className="rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] px-3 py-1.5 font-mono text-xs text-[#18181B] focus:border-[#2563EB] focus:bg-white focus:outline-none"
            />
            <div className="flex items-center justify-end gap-2 pt-0.5">
              <button
                type="button"
                onClick={() => setActivePopover('none')}
                className="rounded-lg px-3 py-1.5 text-xs font-medium text-[#52525B] hover:bg-[#F4F4F5]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-[#2563EB] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#1D4ED8]"
              >
                Apply Link
              </button>
            </div>
          </form>
        )}

        {/* Image / GIF Popover */}
        {activePopover === 'image' && (
          <form
            onSubmit={handleInsertImage}
            className="absolute top-full left-3 z-30 mt-2 flex w-[min(420px,calc(100vw-2rem))] flex-col gap-2.5 rounded-xl border border-[#E4E4E7] bg-white p-3.5 shadow-lg"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#18181B]">
                Insert Image or GIF
              </span>
              <button
                type="button"
                onClick={() => void handleBrowseRepoImages(false)}
                className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[#E4E4E7] bg-[#FAFAFA] px-2 py-1 text-[11px] font-medium whitespace-nowrap text-[#3F3F46] hover:bg-[#F4F4F5]"
              >
                <FolderOpen className="h-3.5 w-3.5" />
                {showRepoImages
                  ? 'Hide repo images'
                  : `Browse ${githubSettings?.repo || 'blog repo'}`}
              </button>
            </div>
            <input
              type="text"
              required
              autoFocus
              value={imageUrl}
              onChange={(e) => {
                setImageUrl(e.target.value);
                if (imageError) setImageError(null);
              }}
              placeholder="/images/weave.jpg, public/images/weave.jpg, or https://..."
              className="rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] px-3 py-1.5 font-mono text-xs text-[#18181B] focus:border-[#2563EB] focus:bg-white focus:outline-none"
            />
            <p className="text-[11px] leading-snug text-[#71717A]">
              Accepts relative paths from{' '}
              <span className="font-mono font-medium text-[#3F3F46]">
                {githubSettings?.repo || 'Project_Fibre_Blog'}
              </span>{' '}
              (e.g. <span className="font-mono">/images/hero.jpg</span> or{' '}
              <span className="font-mono">images/hero.jpg</span>) as well as{' '}
              <span className="font-mono">https://</span> URLs.
            </p>
            {imageError && (
              <p className="rounded-md border border-red-200 bg-red-50 px-2.5 py-1.5 text-[11px] text-red-700">
                {imageError}
              </p>
            )}
            <input
              type="text"
              value={imageAlt}
              onChange={(e) => setImageAlt(e.target.value)}
              placeholder="Alt text description (for accessibility)"
              className="rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] px-3 py-1.5 text-sm text-[#18181B] focus:border-[#2563EB] focus:bg-white focus:outline-none"
            />

            {showRepoImages && (
              <div className="flex flex-col gap-1.5 rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] p-2">
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={repoImageFilter}
                    onChange={(e) => setRepoImageFilter(e.target.value)}
                    placeholder="Filter images in blog repo..."
                    className="min-w-0 flex-1 rounded-md border border-[#E4E4E7] bg-white px-2 py-1 text-xs text-[#18181B] focus:border-[#2563EB] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => void handleBrowseRepoImages(true)}
                    disabled={loadingRepoImages}
                    title="Refresh repository image list"
                    className="inline-flex shrink-0 items-center justify-center rounded-md border border-[#E4E4E7] bg-white p-1.5 text-[#52525B] hover:bg-[#F4F4F5] disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${loadingRepoImages ? 'animate-spin' : ''}`}
                    />
                  </button>
                </div>

                {loadingRepoImages ? (
                  <p className="py-2 text-center text-[11px] text-[#71717A]">
                    Loading images from {githubSettings?.owner}/{githubSettings?.repo}...
                  </p>
                ) : repoImagesError ? (
                  <p className="py-1 text-[11px] text-red-600">{repoImagesError}</p>
                ) : (
                  <div className="max-h-36 overflow-y-auto divide-y divide-[#E4E4E7] rounded-md border border-[#E4E4E7] bg-white">
                    {repoImages
                      .filter((item) => {
                        const q = repoImageFilter.trim().toLowerCase();
                        if (!q) return true;
                        return (
                          item.embedPath.toLowerCase().includes(q) ||
                          item.repoPath.toLowerCase().includes(q)
                        );
                      })
                      .map((item) => (
                        <button
                          key={item.repoPath}
                          type="button"
                          onClick={() => {
                            setImageUrl(item.embedPath);
                            setImageError(null);
                            if (!imageAlt.trim()) {
                              const fileBase =
                                item.repoPath
                                  .split('/')
                                  .pop()
                                  ?.replace(/\.[^.]+$/, '')
                                  .replace(/[-_]+/g, ' ') ?? '';
                              if (fileBase) setImageAlt(fileBase);
                            }
                          }}
                          className="flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left hover:bg-[#F4F4F5]"
                        >
                          <span className="truncate font-mono text-[11px] text-[#18181B]">
                            {item.embedPath}
                          </span>
                          {item.repoPath !== item.embedPath.replace(/^\//, '') && (
                            <span className="shrink-0 font-mono text-[10px] text-[#71717A]">
                              {item.repoPath}
                            </span>
                          )}
                        </button>
                      ))}
                    {repoImages.filter((item) => {
                      const q = repoImageFilter.trim().toLowerCase();
                      if (!q) return true;
                      return (
                        item.embedPath.toLowerCase().includes(q) ||
                        item.repoPath.toLowerCase().includes(q)
                      );
                    }).length === 0 && (
                      <p className="px-2.5 py-2 text-center text-[11px] text-[#71717A]">
                        No matching image files found in repository.
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-0.5">
              <button
                type="button"
                onClick={() => setActivePopover('none')}
                className="rounded-lg px-3 py-1.5 text-xs font-medium text-[#52525B] hover:bg-[#F4F4F5]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-[#2563EB] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#1D4ED8]"
              >
                Insert Image
              </button>
            </div>
          </form>
        )}

        {/* Video Embed Popover */}
        {activePopover === 'video' && (
          <form
            onSubmit={handleInsertVideo}
            className="absolute top-full left-3 z-30 mt-2 flex w-[min(400px,calc(100vw-2rem))] flex-col gap-2.5 rounded-xl border border-[#E4E4E7] bg-white p-3.5 shadow-lg"
          >
            <div className="text-xs font-semibold text-[#18181B]">
              Insert Video (YouTube, Vimeo, or MP4)
            </div>
            <input
              type="text"
              required
              autoFocus
              value={videoUrl}
              onChange={(e) => setVideoUrl(e.target.value)}
              placeholder="https://www.youtube.com/watch?v=... or .../video.mp4"
              className="rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] px-3 py-1.5 font-mono text-xs text-[#18181B] focus:border-[#2563EB] focus:bg-white focus:outline-none"
            />
            <input
              type="text"
              value={videoTitle}
              onChange={(e) => setVideoTitle(e.target.value)}
              placeholder="Video title / caption (optional)"
              className="rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] px-3 py-1.5 text-sm text-[#18181B] focus:border-[#2563EB] focus:bg-white focus:outline-none"
            />
            {resolvedVideoPreview && (
              <p className="truncate font-mono text-[11px] text-[#71717A]">
                {resolvedVideoPreview.kind === 'iframe'
                  ? `Embed URL: ${resolvedVideoPreview.embedSrc}`
                  : `Direct video: ${resolvedVideoPreview.embedSrc}`}
              </p>
            )}
            <div className="flex items-center justify-end gap-2 pt-0.5">
              <button
                type="button"
                onClick={() => setActivePopover('none')}
                className="rounded-lg px-3 py-1.5 text-xs font-medium text-[#52525B] hover:bg-[#F4F4F5]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!resolvedVideoPreview}
                className="rounded-lg bg-[#2563EB] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#1D4ED8] disabled:opacity-50"
              >
                Insert Video
              </button>
            </div>
          </form>
        )}

        {/* Math Equation Popover */}
        {activePopover === 'math' && (
          <form
            onSubmit={handleInsertMath}
            className="absolute top-full left-3 z-30 mt-2 flex w-[min(420px,calc(100vw-2rem))] flex-col gap-2.5 rounded-xl border border-[#E4E4E7] bg-white p-3.5 shadow-lg"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#18181B]">
                Insert LaTeX Math Equation
              </span>
              <div className="flex items-center gap-1 rounded-lg bg-[#F4F4F5] p-0.5">
                <button
                  type="button"
                  onClick={() => setMathMode('inline')}
                  className={`rounded-md px-2 py-1 text-[11px] font-medium ${
                    mathMode === 'inline'
                      ? 'bg-white text-[#18181B] shadow-xs'
                      : 'text-[#71717A]'
                  }`}
                >
                  Inline ($...$)
                </button>
                <button
                  type="button"
                  onClick={() => setMathMode('block')}
                  className={`rounded-md px-2 py-1 text-[11px] font-medium ${
                    mathMode === 'block'
                      ? 'bg-white text-[#18181B] shadow-xs'
                      : 'text-[#71717A]'
                  }`}
                >
                  Block ($$...$$)
                </button>
              </div>
            </div>

            <textarea
              rows={mathMode === 'block' ? 3 : 2}
              required
              autoFocus
              value={mathFormula}
              onChange={(e) => setMathFormula(e.target.value)}
              placeholder="e.g. \frac{-b \pm \sqrt{b^2 - 4ac}}{2a}"
              className="w-full resize-none rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] px-3 py-2 font-mono text-xs text-[#18181B] focus:border-[#2563EB] focus:bg-white focus:outline-none"
            />

            {mathPreviewHtml && (
              <div className="overflow-x-auto rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] px-3 py-2 text-center text-sm text-[#18181B]">
                <span dangerouslySetInnerHTML={{ __html: mathPreviewHtml }} />
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-0.5">
              <button
                type="button"
                onClick={() => setActivePopover('none')}
                className="rounded-lg px-3 py-1.5 text-xs font-medium text-[#52525B] hover:bg-[#F4F4F5]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-[#2563EB] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#1D4ED8]"
              >
                Insert Equation
              </button>
            </div>
          </form>
        )}

        {/* Insert HTML Markup Popover */}
        {activePopover === 'html' && (
          <form
            onSubmit={handleInsertHtml}
            className="absolute top-full left-3 z-30 mt-2 flex w-[min(480px,calc(100vw-2rem))] flex-col gap-2.5 rounded-xl border border-[#E4E4E7] bg-white p-3.5 shadow-lg"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#18181B]">
                Insert HTML Markup
              </span>
              <span className="text-[11px] text-[#71717A]">
                Tables, details, figures, styled boxes
              </span>
            </div>

            <textarea
              rows={6}
              required
              autoFocus
              value={htmlInput}
              onChange={(e) => {
                setHtmlInput(e.target.value);
                if (htmlError) setHtmlError(null);
              }}
              placeholder={'<table>\n  <thead><tr><th>Column</th><th>Value</th></tr></thead>\n  <tbody><tr><td>Warp</td><td>8/2 Cotton</td></tr></tbody>\n</table>'}
              className="w-full resize-y rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] px-3 py-2 font-mono text-xs leading-relaxed text-[#18181B] focus:border-[#2563EB] focus:bg-white focus:outline-none"
            />

            {htmlError && (
              <p className="rounded-md border border-red-200 bg-red-50 px-2.5 py-1.5 text-[11px] text-red-700">
                {htmlError}
              </p>
            )}

            <p className="text-[11px] leading-snug text-[#71717A]">
              Supports standard HTML blocks as well as Kit JS and HTML form embeds. You can also write or edit HTML directly in Raw Markdown mode.
            </p>

            <div className="flex items-center justify-end gap-2 pt-0.5">
              <button
                type="button"
                onClick={() => setActivePopover('none')}
                className="rounded-lg px-3 py-1.5 text-xs font-medium text-[#52525B] hover:bg-[#F4F4F5]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-[#2563EB] px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 text-white hover:bg-[#1D4ED8]"
              >
                Insert HTML
              </button>
            </div>
          </form>
        )}

        {/* Insert Kit (ConvertKit) JS or HTML Form Embed Popover */}
        {activePopover === 'kitEmbed' && (
          <form
            onSubmit={handleInsertKitEmbed}
            className="absolute top-full left-3 z-30 mt-2 flex w-[min(500px,calc(100vw-2rem))] flex-col gap-2.5 rounded-xl border border-[#e8b4c8] bg-white p-3.5 shadow-lg"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#2d1f3d]">
                Insert Kit Signup Form (JS or HTML)
              </span>
              <span className="text-[11px] text-[#71717A]">
                Accepts Kit JS script or full HTML form
              </span>
            </div>

            <textarea
              rows={6}
              required
              autoFocus
              value={kitInput}
              onChange={(e) => {
                setKitInput(e.target.value);
                if (kitError) setKitError(null);
              }}
              placeholder={
                '<script async data-uid="5a0832afbf" src="https://...kit.com/.../index.js"></script>\n\nor full Kit HTML <script> + <form> embed'
              }
              className="w-full resize-y rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] px-3 py-2 font-mono text-xs leading-relaxed text-[#18181B] focus:border-[#2563EB] focus:bg-white focus:outline-none"
            />

            {detectedKitPreview && (
              <div className="rounded-lg border border-[#e8b4c8]/75 bg-[#fdf9fb] px-3 py-2 text-[11px] text-[#2d1f3d]">
                <span className="font-semibold">
                  {detectedKitPreview.kind === 'html'
                    ? 'Kit HTML Form ready'
                    : 'Kit JS Embed ready'}
                </span>
                {detectedKitPreview.uid && (
                  <span className="ml-2 font-mono text-[#71717A]">
                    UID: {detectedKitPreview.uid}
                  </span>
                )}
                {detectedKitPreview.title && (
                  <p className="mt-0.5 truncate text-[#52525B]">
                    {detectedKitPreview.title}
                  </p>
                )}
              </div>
            )}

            {kitError && (
              <p className="rounded-md border border-red-200 bg-red-50 px-2.5 py-1.5 text-[11px] text-red-700">
                {kitError}
              </p>
            )}

            <p className="text-[11px] leading-snug text-[#71717A]">
              Paste either your Kit JavaScript embed tag or Kit HTML form code (including its styling). You can also paste Kit embeds directly into Rich Text or Raw Markdown.
            </p>

            <div className="flex items-center justify-end gap-2 pt-0.5">
              <button
                type="button"
                onClick={() => setActivePopover('none')}
                className="rounded-lg px-3 py-1.5 text-xs font-medium text-[#52525B] hover:bg-[#F4F4F5]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-[#2d1f3d] px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 text-white hover:bg-[#3f2c54]"
              >
                Insert Kit Form
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Scrollable Editor Surface */}
      <div className="h-[clamp(400px,58vh,680px)] overflow-y-auto scroll-smooth p-5 sm:p-6">
        {editorMode === 'rich' ? (
          <div
            ref={richRef}
            contentEditable
            suppressContentEditableWarning
            onFocus={() => {
              try {
                document.execCommand('defaultParagraphSeparator', false, 'p');
              } catch {
                // Ignore if unsupported by browser
              }
            }}
            onInput={syncRichToMarkdown}
            onBlur={syncRichToMarkdown}
            onKeyDown={handleRichKeyDown}
            onPaste={handleRichPaste}
            data-placeholder="Write your Project Fibre story here. Use the sticky toolbar above for headings, underline, alignment, colors, media, and math — everything converts cleanly to Markdown..."
            className="rich-editor-surface min-h-full text-[15.5px] leading-[1.75] text-[#18181B] focus:outline-none"
          />
        ) : (
          <textarea
            ref={rawRef}
            value={value}
            onKeyDown={handleRawKeyDown}
            onChange={(e) => {
              lastEmittedRef.current = e.target.value;
              onChange(e.target.value);
            }}
            placeholder="# Heading&#10;&#10;Write or inspect clean Markdown directly..."
            spellCheck
            className="h-full min-h-full w-full resize-none bg-transparent font-mono text-[13.5px] leading-[1.75] text-[#18181B] placeholder:text-[#A1A1AA] focus:outline-none"
          />
        )}
      </div>

      {/* Subtle Bottom Editor Footer */}
      <div className="flex items-center justify-between rounded-b-xl border-t border-[#E4E4E7] bg-[#FAFAFA] px-4 py-2 text-[12px] text-[#71717A] tabular-nums">
        <span>
          {editorMode === 'rich'
            ? 'Rich Text mode (auto-syncing to Markdown)'
            : 'Raw Markdown mode'}
        </span>
        <span>
          {stats.words} words ·{' '}
          {stats.minutes > 0 ? `${stats.minutes} min read` : '0 min read'}
        </span>
      </div>
    </div>
  );
};
