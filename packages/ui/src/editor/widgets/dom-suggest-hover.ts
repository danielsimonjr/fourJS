/**
 * Default visible, interactive, accessible DOM views for IntelliSense popups:
 * - {@link SuggestDOMView} (autocomplete listbox + documentation pane)
 * - {@link HoverDOMView} (hover card with safe Markdown & marker diagnostics)
 * - {@link SignatureHelpDOMView} (parameter hints with active param highlight
 *   and overload switcher)
 *
 * Strictly uses `createElement` + `textContent` (zero `innerHTML`).
 */

import { CompletionItemKind } from "../language/provider-types.js";
import type { EditorDisposable } from "../model/uri-events.js";
import type {
  EditorDOMDocumentLike,
  EditorDOMElementLike,
} from "../view/dom-renderer.js";
import {
  clearElementChildren,
  renderMarkdownToElement,
} from "./dom-markdown.js";
import type {
  HoverWidgetState,
  SignatureHelpWidgetState,
  SuggestWidgetState,
} from "./intellisense-controllers.js";

/** Anchor pixel position and container bounds for clamping floating popups. */
export interface PopupAnchorCoords {
  readonly left: number;
  readonly top: number;
  readonly lineHeight: number;
  readonly viewportWidth: number;
  readonly viewportHeight: number;
}

const KIND_ABBREV: Readonly<Record<number, string>> = {
  [CompletionItemKind.Method]: "mth",
  [CompletionItemKind.Function]: "fn",
  [CompletionItemKind.Constructor]: "new",
  [CompletionItemKind.Field]: "fld",
  [CompletionItemKind.Variable]: "var",
  [CompletionItemKind.Class]: "cls",
  [CompletionItemKind.Struct]: "str",
  [CompletionItemKind.Interface]: "ifc",
  [CompletionItemKind.Module]: "mod",
  [CompletionItemKind.Property]: "prp",
  [CompletionItemKind.Event]: "evt",
  [CompletionItemKind.Operator]: "op",
  [CompletionItemKind.Unit]: "unt",
  [CompletionItemKind.Value]: "val",
  [CompletionItemKind.Constant]: "cst",
  [CompletionItemKind.Enum]: "enm",
  [CompletionItemKind.EnumMember]: "mbr",
  [CompletionItemKind.Keyword]: "kw",
  [CompletionItemKind.Text]: "txt",
  [CompletionItemKind.Color]: "clr",
  [CompletionItemKind.File]: "fil",
  [CompletionItemKind.Reference]: "ref",
  [CompletionItemKind.Customcolor]: "clr",
  [CompletionItemKind.Folder]: "dir",
  [CompletionItemKind.TypeParameter]: "typ",
  [CompletionItemKind.User]: "usr",
  [CompletionItemKind.Issue]: "iss",
  [CompletionItemKind.Snippet]: "snp",
};

function clampPopupPosition(
  anchor: PopupAnchorCoords,
  estWidth: number,
  estHeight: number,
  preferAbove: boolean,
): { readonly left: number; readonly top: number } {
  const maxLeft = Math.max(0, anchor.viewportWidth - estWidth - 8);
  const left = Math.max(4, Math.min(maxLeft, anchor.left));
  const belowTop = anchor.top + anchor.lineHeight + 2;
  const aboveTop = Math.max(4, anchor.top - estHeight - 2);

  let top: number;
  if (preferAbove) {
    top = anchor.top >= estHeight + 6 ? aboveTop : belowTop;
  } else {
    top =
      belowTop + estHeight <= anchor.viewportHeight - 4 ? belowTop : aboveTop;
  }
  return { left, top: Math.max(4, top) };
}

function appendHighlightedLabel(
  doc: EditorDOMDocumentLike,
  parent: EditorDOMElementLike,
  label: string,
  matchIndices: readonly number[],
): void {
  if (matchIndices.length === 0) {
    const span = doc.createElement("span");
    span.className = "four-editor-suggest-label";
    span.textContent = label;
    parent.appendChild(span);
    return;
  }
  const container = doc.createElement("span");
  container.className = "four-editor-suggest-label";
  const matched = new Set<number>(matchIndices);
  let i = 0;
  while (i < label.length) {
    const isHit = matched.has(i);
    let j = i + 1;
    while (j < label.length && matched.has(j) === isHit) j++;
    const seg = doc.createElement("span");
    if (isHit) {
      seg.className = "four-editor-suggest-match";
    }
    seg.textContent = label.slice(i, j);
    container.appendChild(seg);
    i = j;
  }
  parent.appendChild(container);
}

/** Callback hooks wired from {@link SuggestDOMView} back to the editor. */
export interface SuggestDOMCallbacks {
  readonly onSelectIndex: (index: number) => void;
  readonly onAcceptIndex: (index: number) => void;
}

/**
 * Visible, interactive DOM view for {@link SuggestController}.
 */
export class SuggestDOMView implements EditorDisposable {
  readonly #doc: EditorDOMDocumentLike;
  readonly #callbacks: SuggestDOMCallbacks;
  readonly #rootEl: EditorDOMElementLike;
  readonly #listEl: EditorDOMElementLike;
  readonly #docsEl: EditorDOMElementLike;
  readonly #unsubs: (() => void)[] = [];
  #disposed = false;

  constructor(
    doc: EditorDOMDocumentLike,
    parent: EditorDOMElementLike,
    callbacks: SuggestDOMCallbacks,
  ) {
    this.#doc = doc;
    this.#callbacks = callbacks;

    const rootEl = doc.createElement("div");
    rootEl.setAttribute("data-four-editor-widget", "suggest");
    rootEl.className = "four-editor-suggest";
    rootEl.style.display = "none";

    const listEl = doc.createElement("div");
    listEl.setAttribute("role", "listbox");
    listEl.setAttribute("aria-label", "Suggestions");
    listEl.setAttribute("data-four-editor-suggest", "list");
    listEl.className = "four-editor-suggest-list";

    const docsEl = doc.createElement("div");
    docsEl.setAttribute("role", "region");
    docsEl.setAttribute("aria-label", "Suggestion details");
    docsEl.setAttribute("data-four-editor-suggest", "docs");
    docsEl.className = "four-editor-suggest-docs";
    docsEl.style.display = "none";

    rootEl.appendChild(listEl);
    rootEl.appendChild(docsEl);
    parent.appendChild(rootEl);

    this.#rootEl = rootEl;
    this.#listEl = listEl;
    this.#docsEl = docsEl;
  }

  /** Returns the widget root DOM element. */
  getElement(): EditorDOMElementLike {
    return this.#rootEl;
  }

  /** Reconciles the suggest listbox and docs pane against `state`. */
  render(state: SuggestWidgetState, anchor: PopupAnchorCoords): void {
    if (this.#disposed) return;
    if (!state.visible || state.items.length === 0) {
      this.#rootEl.style.display = "none";
      clearElementChildren(this.#listEl);
      clearElementChildren(this.#docsEl);
      this.#clearItemListeners();
      return;
    }

    this.#clearItemListeners();
    clearElementChildren(this.#listEl);

    const pos = clampPopupPosition(anchor, 280, 220, false);
    this.#rootEl.style.display = "flex";
    this.#rootEl.style.left = `${pos.left}px`;
    this.#rootEl.style.top = `${pos.top}px`;

    for (let i = 0; i < state.items.length; i++) {
      const entry = state.items[i];
      const isSelected = i === state.selectedIndex;
      const row = this.#doc.createElement("div");
      row.setAttribute("role", "option");
      row.setAttribute("aria-selected", isSelected ? "true" : "false");
      row.setAttribute("data-suggest-index", String(i));
      row.className = "four-editor-suggest-item";

      const kindEl = this.#doc.createElement("span");
      kindEl.className = "four-editor-suggest-kind";
      kindEl.textContent = KIND_ABBREV[entry.item.kind] ?? "txt";
      row.appendChild(kindEl);

      appendHighlightedLabel(this.#doc, row, entry.label, entry.matchIndices);

      if (entry.item.detail) {
        const detailEl = this.#doc.createElement("span");
        detailEl.className = "four-editor-suggest-detail";
        detailEl.textContent = entry.item.detail;
        row.appendChild(detailEl);
      }

      const idx = i;
      const onMouseDown = (ev: unknown): void => {
        const e = ev as { preventDefault?: () => void };
        e.preventDefault?.();
        this.#callbacks.onSelectIndex(idx);
        this.#callbacks.onAcceptIndex(idx);
      };
      row.addEventListener?.("mousedown", onMouseDown);
      this.#unsubs.push(() =>
        row.removeEventListener?.("mousedown", onMouseDown),
      );

      this.#listEl.appendChild(row);
      if (isSelected) {
        row.scrollIntoView?.({ block: "nearest" });
      }
    }

    const active =
      state.selectedIndex >= 0 && state.selectedIndex < state.items.length
        ? state.items[state.selectedIndex]
        : null;
    const docs = active?.item.documentation;
    if (docs) {
      this.#docsEl.style.display = "";
      renderMarkdownToElement(this.#doc, this.#docsEl, [docs]);
    } else {
      this.#docsEl.style.display = "none";
      clearElementChildren(this.#docsEl);
    }
  }

  /** Detaches DOM elements and listeners. Idempotent. */
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#clearItemListeners();
    this.#rootEl.remove();
  }

  #clearItemListeners(): void {
    for (let i = 0; i < this.#unsubs.length; i++) {
      this.#unsubs[i]();
    }
    this.#unsubs.length = 0;
  }
}

/**
 * Visible, accessible DOM hover card for {@link HoverController}.
 */
export class HoverDOMView implements EditorDisposable {
  readonly #doc: EditorDOMDocumentLike;
  readonly #rootEl: EditorDOMElementLike;
  #disposed = false;

  constructor(doc: EditorDOMDocumentLike, parent: EditorDOMElementLike) {
    this.#doc = doc;
    const rootEl = doc.createElement("div");
    rootEl.setAttribute("data-four-editor-widget", "hover");
    rootEl.setAttribute("role", "tooltip");
    rootEl.setAttribute("aria-label", "Hover information");
    rootEl.className = "four-editor-hover";
    rootEl.style.display = "none";
    parent.appendChild(rootEl);
    this.#rootEl = rootEl;
  }

  /** Returns the hover card root DOM element. */
  getElement(): EditorDOMElementLike {
    return this.#rootEl;
  }

  /** Reconciles the hover card contents and position against `state`. */
  render(state: HoverWidgetState, anchor: PopupAnchorCoords): void {
    if (this.#disposed) return;
    if (!state.visible || state.contents.length === 0) {
      this.#rootEl.style.display = "none";
      clearElementChildren(this.#rootEl);
      return;
    }

    const pos = clampPopupPosition(anchor, 320, 120, true);
    this.#rootEl.style.display = "block";
    this.#rootEl.style.left = `${pos.left}px`;
    this.#rootEl.style.top = `${pos.top}px`;
    renderMarkdownToElement(this.#doc, this.#rootEl, state.contents);
  }

  /** Detaches DOM elements. Idempotent. */
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#rootEl.remove();
  }
}

/** Callback hooks wired from {@link SignatureHelpDOMView} back to the editor. */
export interface SignatureHelpDOMCallbacks {
  readonly onPrevOverload: () => void;
  readonly onNextOverload: () => void;
}

/**
 * Visible, interactive DOM parameter-hints popup for
 * {@link SignatureHelpController}.
 */
export class SignatureHelpDOMView implements EditorDisposable {
  readonly #doc: EditorDOMDocumentLike;
  readonly #rootEl: EditorDOMElementLike;
  readonly #overloadEl: EditorDOMElementLike;
  readonly #prevBtn: EditorDOMElementLike;
  readonly #nextBtn: EditorDOMElementLike;
  readonly #labelEl: EditorDOMElementLike;
  readonly #docsEl: EditorDOMElementLike;
  readonly #unsubs: (() => void)[] = [];
  #disposed = false;

  constructor(
    doc: EditorDOMDocumentLike,
    parent: EditorDOMElementLike,
    callbacks: SignatureHelpDOMCallbacks,
  ) {
    this.#doc = doc;

    const rootEl = doc.createElement("div");
    rootEl.setAttribute("data-four-editor-widget", "signature-help");
    rootEl.setAttribute("role", "region");
    rootEl.setAttribute("aria-label", "Parameter hints");
    rootEl.className = "four-editor-signature-help";
    rootEl.style.display = "none";

    const headerEl = doc.createElement("div");
    headerEl.className = "four-editor-sig-header";

    const prevBtn = doc.createElement("button");
    prevBtn.type = "button";
    prevBtn.className = "four-editor-widget-btn";
    prevBtn.setAttribute("data-sig-action", "prev");
    prevBtn.setAttribute("aria-label", "Previous signature");
    prevBtn.textContent = "▲";

    const overloadEl = doc.createElement("span");
    overloadEl.setAttribute("data-sig-role", "counter");
    overloadEl.className = "four-editor-sig-counter";

    const nextBtn = doc.createElement("button");
    nextBtn.type = "button";
    nextBtn.className = "four-editor-widget-btn";
    nextBtn.setAttribute("data-sig-action", "next");
    nextBtn.setAttribute("aria-label", "Next signature");
    nextBtn.textContent = "▼";

    const labelEl = doc.createElement("span");
    labelEl.setAttribute("data-sig-role", "label");
    labelEl.className = "four-editor-sig-label";

    headerEl.appendChild(prevBtn);
    headerEl.appendChild(overloadEl);
    headerEl.appendChild(nextBtn);
    headerEl.appendChild(labelEl);

    const docsEl = doc.createElement("div");
    docsEl.setAttribute("data-sig-role", "docs");
    docsEl.className = "four-editor-sig-docs";

    rootEl.appendChild(headerEl);
    rootEl.appendChild(docsEl);
    parent.appendChild(rootEl);

    const preventFocusSteal = (ev: unknown): void => {
      (ev as { preventDefault?: () => void }).preventDefault?.();
    };
    const onPrev = (ev: unknown): void => {
      (ev as { preventDefault?: () => void }).preventDefault?.();
      callbacks.onPrevOverload();
    };
    const onNext = (ev: unknown): void => {
      (ev as { preventDefault?: () => void }).preventDefault?.();
      callbacks.onNextOverload();
    };
    prevBtn.addEventListener?.("mousedown", preventFocusSteal);
    nextBtn.addEventListener?.("mousedown", preventFocusSteal);
    prevBtn.addEventListener?.("click", onPrev);
    nextBtn.addEventListener?.("click", onNext);
    this.#unsubs.push(
      () => prevBtn.removeEventListener?.("mousedown", preventFocusSteal),
      () => nextBtn.removeEventListener?.("mousedown", preventFocusSteal),
      () => prevBtn.removeEventListener?.("click", onPrev),
      () => nextBtn.removeEventListener?.("click", onNext),
    );

    this.#rootEl = rootEl;
    this.#overloadEl = overloadEl;
    this.#prevBtn = prevBtn;
    this.#nextBtn = nextBtn;
    this.#labelEl = labelEl;
    this.#docsEl = docsEl;
  }

  /** Returns the signature help root DOM element. */
  getElement(): EditorDOMElementLike {
    return this.#rootEl;
  }

  /** Reconciles signature overload, active parameter highlight, and docs. */
  render(state: SignatureHelpWidgetState, anchor: PopupAnchorCoords): void {
    if (this.#disposed) return;
    if (
      !state.visible ||
      state.help === null ||
      state.help.signatures.length === 0
    ) {
      this.#rootEl.style.display = "none";
      clearElementChildren(this.#labelEl);
      clearElementChildren(this.#docsEl);
      return;
    }

    const signatures = state.help.signatures;
    const sigIdx = Math.max(
      0,
      Math.min(signatures.length - 1, state.activeSignature),
    );
    const sig = signatures[sigIdx];
    const hasMultiple = signatures.length > 1;

    this.#prevBtn.style.display = hasMultiple ? "" : "none";
    this.#nextBtn.style.display = hasMultiple ? "" : "none";
    this.#overloadEl.style.display = hasMultiple ? "" : "none";
    this.#overloadEl.textContent = hasMultiple
      ? `${sigIdx + 1}/${signatures.length}`
      : "";

    clearElementChildren(this.#labelEl);
    const activeParam =
      state.activeParameter >= 0 &&
      state.activeParameter < sig.parameters.length
        ? sig.parameters[state.activeParameter]
        : null;

    if (activeParam) {
      let start = -1;
      let end = -1;
      if (Array.isArray(activeParam.label)) {
        const tuple = activeParam.label as readonly [number, number];
        start = Math.max(0, tuple[0]);
        end = Math.min(sig.label.length, tuple[1]);
      } else if (typeof activeParam.label === "string") {
        start = sig.label.indexOf(activeParam.label);
        if (start >= 0) end = start + activeParam.label.length;
      }

      if (start >= 0 && end > start) {
        if (start > 0) {
          const pre = this.#doc.createElement("span");
          pre.textContent = sig.label.slice(0, start);
          this.#labelEl.appendChild(pre);
        }
        const hi = this.#doc.createElement("span");
        hi.className = "four-editor-sig-param-active";
        hi.setAttribute("data-active-param", "true");
        hi.textContent = sig.label.slice(start, end);
        this.#labelEl.appendChild(hi);
        if (end < sig.label.length) {
          const post = this.#doc.createElement("span");
          post.textContent = sig.label.slice(end);
          this.#labelEl.appendChild(post);
        }
      } else {
        this.#labelEl.textContent = sig.label;
      }
    } else {
      this.#labelEl.textContent = sig.label;
    }

    const docBlocks = [];
    if (activeParam?.documentation) {
      docBlocks.push(activeParam.documentation);
    }
    if (sig.documentation) {
      docBlocks.push(sig.documentation);
    }
    if (docBlocks.length > 0) {
      this.#docsEl.style.display = "";
      renderMarkdownToElement(this.#doc, this.#docsEl, docBlocks);
    } else {
      this.#docsEl.style.display = "none";
      clearElementChildren(this.#docsEl);
    }

    const pos = clampPopupPosition(anchor, 340, 96, true);
    this.#rootEl.style.display = "block";
    this.#rootEl.style.left = `${pos.left}px`;
    this.#rootEl.style.top = `${pos.top}px`;
  }

  /** Detaches DOM elements and listeners. Idempotent. */
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    for (let i = 0; i < this.#unsubs.length; i++) {
      this.#unsubs[i]();
    }
    this.#unsubs.length = 0;
    this.#rootEl.remove();
  }
}
