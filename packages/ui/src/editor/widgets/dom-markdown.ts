/**
 * Safe, zero-`innerHTML` Markdown-to-DOM renderer for editor hover cards,
 * suggest documentation panes, and signature help descriptions.
 *
 * Every text node is inserted strictly via `textContent`. Untrusted HTML tags
 * remain literal escaped text, and link URLs are restricted to `http:`,
 * `https:`, and `mailto:` schemes.
 */

import type { IMarkdownString } from "../model/uri-events.js";
import type {
  EditorDOMDocumentLike,
  EditorDOMElementLike,
} from "../view/dom-renderer.js";

const SAFE_LINK_SCHEME = /^(?:https?:|mailto:)/i;

/** Removes all direct children of `parent` safely without touching `innerHTML`. */
export function clearElementChildren(parent: EditorDOMElementLike): void {
  while (parent.children.length > 0) {
    const last = parent.children[parent.children.length - 1];
    last.remove();
  }
  parent.textContent = null;
}

/** Appends inline formatted Markdown spans (`code`, **bold**, [label](url)) safely. */
function appendInlineMarkdown(
  doc: EditorDOMDocumentLike,
  parent: EditorDOMElementLike,
  text: string,
): void {
  const tokenPattern = /`([^`]+)`|\*\*([^*]+)\*\*|\[([^\]]+)\]\(([^)\s]+)\)/g;
  let lastIndex = 0;

  for (const match of text.matchAll(tokenPattern)) {
    const idx = match.index ?? 0;
    if (idx > lastIndex) {
      const plain = doc.createElement("span");
      plain.textContent = text.slice(lastIndex, idx);
      parent.appendChild(plain);
    }

    if (match[1] !== undefined) {
      const codeEl = doc.createElement("code");
      codeEl.className = "four-editor-md-code";
      codeEl.textContent = match[1];
      parent.appendChild(codeEl);
    } else if (match[2] !== undefined) {
      const strongEl = doc.createElement("strong");
      strongEl.textContent = match[2];
      parent.appendChild(strongEl);
    } else if (match[3] !== undefined && match[4] !== undefined) {
      const label = match[3];
      const href = match[4];
      if (SAFE_LINK_SCHEME.test(href)) {
        const linkEl = doc.createElement("a");
        linkEl.className = "four-editor-md-link";
        linkEl.setAttribute("href", href);
        linkEl.setAttribute("target", "_blank");
        linkEl.setAttribute("rel", "noopener noreferrer");
        linkEl.textContent = label;
        parent.appendChild(linkEl);
      } else {
        const span = doc.createElement("span");
        span.textContent = label;
        parent.appendChild(span);
      }
    }

    lastIndex = idx + match[0].length;
  }

  if (lastIndex < text.length) {
    const tail = doc.createElement("span");
    tail.textContent = text.slice(lastIndex);
    parent.appendChild(tail);
  }
}

function renderSingleMarkdownBlock(
  doc: EditorDOMDocumentLike,
  container: EditorDOMElementLike,
  raw: string,
): void {
  const lines = raw.replace(/\r\n/g, "\n").split("\n");
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (trimmed.length === 0) {
      i++;
      continue;
    }

    if (trimmed.startsWith("```")) {
      const lang = trimmed.slice(3).trim();
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      const pre = doc.createElement("pre");
      pre.className = "four-editor-md-pre";
      if (lang.length > 0) {
        pre.setAttribute("data-lang", lang);
      }
      const code = doc.createElement("code");
      code.textContent = codeLines.join("\n");
      pre.appendChild(code);
      container.appendChild(pre);
      continue;
    }

    if (/^-{3,}$/.test(trimmed) || /^\*{3,}$/.test(trimmed)) {
      const hr = doc.createElement("div");
      hr.className = "four-editor-md-hr";
      hr.setAttribute("role", "separator");
      container.appendChild(hr);
      i++;
      continue;
    }

    const headingMatch = /^(#{1,3})\s+(.*)$/.exec(trimmed);
    if (headingMatch) {
      const heading = doc.createElement("div");
      heading.className = `four-editor-md-h${headingMatch[1].length}`;
      appendInlineMarkdown(doc, heading, headingMatch[2]);
      container.appendChild(heading);
      i++;
      continue;
    }

    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim().length > 0 &&
      !lines[i].trim().startsWith("```") &&
      !/^#{1,3}\s+/.test(lines[i].trim()) &&
      !/^-{3,}$/.test(lines[i].trim())
    ) {
      paraLines.push(lines[i]);
      i++;
    }
    const p = doc.createElement("p");
    p.className = "four-editor-md-p";
    appendInlineMarkdown(doc, p, paraLines.join("\n"));
    container.appendChild(p);
  }
}

/**
 * Safely renders one or more {@link IMarkdownString} or plain text blocks into
 * `container` using `createElement` and `textContent` only (never `innerHTML`).
 */
export function renderMarkdownToElement(
  doc: EditorDOMDocumentLike,
  container: EditorDOMElementLike,
  blocks: readonly (IMarkdownString | string)[],
): void {
  clearElementChildren(container);
  for (let i = 0; i < blocks.length; i++) {
    const entry = blocks[i];
    const value = typeof entry === "string" ? entry : entry.value;
    if (value.trim().length === 0) continue;
    const section = doc.createElement("div");
    section.className = "four-editor-md-block";
    renderSingleMarkdownBlock(doc, section, value);
    container.appendChild(section);
  }
}
