/**
 * Default visible, interactive, accessible DOM views for:
 * - {@link PeekPanelDOMView} (inline peek definition / references panel)
 * - {@link ContextMenuDOMView} (editor context menu popup)
 * - {@link RenameInputDOMView} (inline F2 symbol rename box)
 * - {@link CodeActionMenuDOMView} (quick-fix / refactoring menu)
 *
 * Strictly uses `createElement` + `textContent` (zero `innerHTML`).
 */

import type { ModelRegistry } from "../model/model-registry.js";
import type { EditorDisposable } from "../model/uri-events.js";
import type {
  EditorDOMDocumentLike,
  EditorDOMElementLike,
} from "../view/dom-renderer.js";
import type { CodeActionWidgetState } from "./code-features-controllers.js";
import type { ContextMenuWidgetState } from "./context-menu.js";
import { clearElementChildren } from "./dom-markdown.js";
import type { PopupAnchorCoords } from "./dom-suggest-hover.js";
import type {
  PeekResultItem,
  PeekWidgetState,
  RenameWidgetState,
} from "./navigation-controllers.js";

interface DomKeyEventLike {
  readonly key?: string;
  readonly preventDefault?: () => void;
  readonly stopPropagation?: () => void;
}

/** Callback hooks wired from {@link PeekPanelDOMView} back to the editor. */
export interface PeekPanelDOMCallbacks {
  readonly onSelectIndex: (index: number) => void;
  readonly onPrev: () => void;
  readonly onNext: () => void;
  readonly onNavigate: (item: PeekResultItem) => void;
  readonly onClose: () => void;
}

/**
 * Visible, interactive inline Peek Definition / References panel DOM view.
 */
export class PeekPanelDOMView implements EditorDisposable {
  readonly #doc: EditorDOMDocumentLike;
  readonly #callbacks: PeekPanelDOMCallbacks;
  readonly #models: ModelRegistry;
  readonly #rootEl: EditorDOMElementLike;
  readonly #titleEl: EditorDOMElementLike;
  readonly #metaEl: EditorDOMElementLike;
  readonly #previewEl: EditorDOMElementLike;
  readonly #resultsEl: EditorDOMElementLike;
  readonly #unsubs: (() => void)[] = [];
  readonly #itemUnsubs: (() => void)[] = [];
  #currentSelected: PeekResultItem | null = null;
  #disposed = false;

  constructor(
    doc: EditorDOMDocumentLike,
    parent: EditorDOMElementLike,
    models: ModelRegistry,
    callbacks: PeekPanelDOMCallbacks,
  ) {
    this.#doc = doc;
    this.#models = models;
    this.#callbacks = callbacks;

    const rootEl = doc.createElement("div");
    rootEl.setAttribute("data-four-editor-widget", "peek");
    rootEl.setAttribute("role", "region");
    rootEl.setAttribute("aria-label", "Peek view");
    rootEl.className = "four-editor-peek";
    rootEl.style.display = "none";

    const headerEl = doc.createElement("div");
    headerEl.className = "four-editor-peek-header";

    const titleEl = doc.createElement("span");
    titleEl.setAttribute("data-four-editor-peek", "title");

    const metaEl = doc.createElement("span");
    metaEl.setAttribute("data-four-editor-peek", "meta");
    metaEl.style.marginLeft = "auto";

    const prevBtn = doc.createElement("button");
    prevBtn.type = "button";
    prevBtn.className = "four-editor-widget-btn";
    prevBtn.setAttribute("aria-label", "Previous Result");
    prevBtn.setAttribute("data-four-editor-peek", "prev");
    prevBtn.textContent = "↑";

    const nextBtn = doc.createElement("button");
    nextBtn.type = "button";
    nextBtn.className = "four-editor-widget-btn";
    nextBtn.setAttribute("aria-label", "Next Result");
    nextBtn.setAttribute("data-four-editor-peek", "next");
    nextBtn.textContent = "↓";

    const openBtn = doc.createElement("button");
    openBtn.type = "button";
    openBtn.className = "four-editor-widget-btn";
    openBtn.setAttribute("aria-label", "Go to Result");
    openBtn.setAttribute("data-four-editor-peek", "open");
    openBtn.textContent = "Open";

    const closeBtn = doc.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "four-editor-widget-btn";
    closeBtn.setAttribute("aria-label", "Close Peek");
    closeBtn.setAttribute("data-four-editor-peek", "close");
    closeBtn.textContent = "×";

    headerEl.appendChild(titleEl);
    headerEl.appendChild(metaEl);
    headerEl.appendChild(prevBtn);
    headerEl.appendChild(nextBtn);
    headerEl.appendChild(openBtn);
    headerEl.appendChild(closeBtn);

    const bodyEl = doc.createElement("div");
    bodyEl.className = "four-editor-peek-body";

    const previewEl = doc.createElement("div");
    previewEl.className = "four-editor-peek-preview";
    previewEl.setAttribute("data-four-editor-peek", "preview");

    const resultsEl = doc.createElement("div");
    resultsEl.className = "four-editor-peek-results";
    resultsEl.setAttribute("role", "listbox");
    resultsEl.setAttribute("aria-label", "Peek results");
    resultsEl.setAttribute("data-four-editor-peek", "results");

    bodyEl.appendChild(previewEl);
    bodyEl.appendChild(resultsEl);
    rootEl.appendChild(headerEl);
    rootEl.appendChild(bodyEl);
    parent.appendChild(rootEl);

    const listen = (
      el: EditorDOMElementLike,
      type: string,
      fn: (ev: unknown) => void,
    ): void => {
      el.addEventListener?.(type, fn);
      this.#unsubs.push(() => el.removeEventListener?.(type, fn));
    };

    listen(prevBtn, "click", () => callbacks.onPrev());
    listen(nextBtn, "click", () => callbacks.onNext());
    listen(openBtn, "click", () => {
      if (this.#currentSelected !== null) {
        callbacks.onNavigate(this.#currentSelected);
      }
    });
    listen(closeBtn, "click", () => callbacks.onClose());

    this.#rootEl = rootEl;
    this.#titleEl = titleEl;
    this.#metaEl = metaEl;
    this.#previewEl = previewEl;
    this.#resultsEl = resultsEl;
  }

  /** Returns the peek panel root DOM element. */
  getElement(): EditorDOMElementLike {
    return this.#rootEl;
  }

  /** Reconciles the peek panel position, preview snippet, and result list. */
  render(state: PeekWidgetState, topPx: number, heightPx: number): void {
    if (this.#disposed) return;
    if (!state.visible || state.results.length === 0) {
      this.#currentSelected = null;
      this.#rootEl.style.display = "none";
      this.#clearItems();
      clearElementChildren(this.#previewEl);
      clearElementChildren(this.#resultsEl);
      return;
    }

    this.#rootEl.style.display = "flex";
    this.#rootEl.style.top = `${Math.max(0, topPx)}px`;
    this.#rootEl.style.height = `${Math.max(120, heightPx)}px`;

    const selected =
      state.selectedIndex >= 0 && state.selectedIndex < state.results.length
        ? state.results[state.selectedIndex]
        : state.results[0];
    this.#currentSelected = selected;

    this.#titleEl.textContent = `${state.title} (${state.results.length})`;
    this.#metaEl.textContent = `${selected.uri.toString()}:${selected.range.startLineNumber}`;

    this.#renderPreview(selected);
    this.#renderResults(state);
  }

  /** Detaches DOM elements and listeners. Idempotent. */
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#clearItems();
    for (let i = 0; i < this.#unsubs.length; i++) {
      this.#unsubs[i]();
    }
    this.#unsubs.length = 0;
    this.#rootEl.remove();
  }

  #renderPreview(item: PeekResultItem): void {
    clearElementChildren(this.#previewEl);
    const targetModel = this.#models.getModel(item.uri);
    const targetLine = item.range.startLineNumber;

    if (targetModel !== null && !targetModel.isDisposed()) {
      const startLine = Math.max(1, targetLine - 2);
      const endLine = Math.min(targetModel.getLineCount(), targetLine + 4);
      for (let ln = startLine; ln <= endLine; ln++) {
        const lineEl = this.#doc.createElement("div");
        lineEl.className = "four-editor-peek-preview-line";
        lineEl.setAttribute("data-line-number", String(ln));
        if (ln === targetLine) {
          lineEl.setAttribute("data-active", "true");
        }
        lineEl.textContent = `${String(ln).padStart(4, " ")}  ${targetModel.getLineContent(ln)}`;
        this.#previewEl.appendChild(lineEl);
      }
    } else if (item.previewLine !== undefined) {
      const lineEl = this.#doc.createElement("div");
      lineEl.className = "four-editor-peek-preview-line";
      lineEl.setAttribute("data-active", "true");
      lineEl.textContent = `${String(targetLine).padStart(4, " ")}  ${item.previewLine}`;
      this.#previewEl.appendChild(lineEl);
    }
  }

  #renderResults(state: PeekWidgetState): void {
    this.#clearItems();
    clearElementChildren(this.#resultsEl);

    for (let i = 0; i < state.results.length; i++) {
      const result = state.results[i];
      const isSelected = i === state.selectedIndex;
      const row = this.#doc.createElement("div");
      row.setAttribute("role", "option");
      row.setAttribute("aria-selected", isSelected ? "true" : "false");
      row.setAttribute("data-peek-index", String(i));
      row.className = "four-editor-peek-item";

      const shortPath =
        result.uri.path.split("/").filter(Boolean).pop() ??
        result.uri.toString();
      const preview = result.previewLine
        ? ` — ${result.previewLine.trim()}`
        : "";
      row.textContent = `${shortPath}:${result.range.startLineNumber}${preview}`;

      const idx = i;
      const onClick = (): void => {
        this.#callbacks.onSelectIndex(idx);
      };
      const onDblClick = (): void => {
        this.#callbacks.onNavigate(result);
      };
      row.addEventListener?.("click", onClick);
      row.addEventListener?.("dblclick", onDblClick);
      this.#itemUnsubs.push(
        () => row.removeEventListener?.("click", onClick),
        () => row.removeEventListener?.("dblclick", onDblClick),
      );
      this.#resultsEl.appendChild(row);
    }
  }

  #clearItems(): void {
    for (let i = 0; i < this.#itemUnsubs.length; i++) {
      this.#itemUnsubs[i]();
    }
    this.#itemUnsubs.length = 0;
  }
}

/** Callback hooks wired from {@link ContextMenuDOMView} back to the editor. */
export interface ContextMenuDOMCallbacks {
  readonly onSelectIndex: (index: number) => void;
  readonly onAcceptIndex: (index: number) => void;
  readonly onClose: () => void;
}

/**
 * Visible, interactive editor context menu popup DOM view.
 */
export class ContextMenuDOMView implements EditorDisposable {
  readonly #doc: EditorDOMDocumentLike;
  readonly #callbacks: ContextMenuDOMCallbacks;
  readonly #rootEl: EditorDOMElementLike;
  readonly #itemUnsubs: (() => void)[] = [];
  #disposed = false;

  constructor(
    doc: EditorDOMDocumentLike,
    parent: EditorDOMElementLike,
    callbacks: ContextMenuDOMCallbacks,
  ) {
    this.#doc = doc;
    this.#callbacks = callbacks;

    const rootEl = doc.createElement("div");
    rootEl.setAttribute("data-four-editor-widget", "context-menu");
    rootEl.setAttribute("role", "menu");
    rootEl.setAttribute("aria-label", "Editor context menu");
    rootEl.className = "four-editor-context-menu";
    rootEl.style.display = "none";
    parent.appendChild(rootEl);
    this.#rootEl = rootEl;
  }

  /** Returns the context menu root DOM element. */
  getElement(): EditorDOMElementLike {
    return this.#rootEl;
  }

  /** Reconciles context menu items and clamps position inside viewport. */
  render(
    state: ContextMenuWidgetState,
    viewportWidth: number,
    viewportHeight: number,
  ): void {
    if (this.#disposed) return;
    if (!state.visible || state.items.length === 0) {
      this.#rootEl.style.display = "none";
      this.#clearItems();
      clearElementChildren(this.#rootEl);
      return;
    }

    this.#clearItems();
    clearElementChildren(this.#rootEl);

    const estHeight = Math.min(300, state.items.length * 26 + 12);
    const left = Math.max(
      4,
      Math.min(Math.max(4, viewportWidth - 210), state.x),
    );
    const top = Math.max(
      4,
      Math.min(Math.max(4, viewportHeight - estHeight), state.y),
    );
    this.#rootEl.style.display = "block";
    this.#rootEl.style.left = `${left}px`;
    this.#rootEl.style.top = `${top}px`;

    for (let i = 0; i < state.items.length; i++) {
      const item = state.items[i];
      if (item.separatorBefore) {
        const sep = this.#doc.createElement("div");
        sep.setAttribute("role", "separator");
        sep.className = "four-editor-menu-sep";
        this.#rootEl.appendChild(sep);
      }

      const btn = this.#doc.createElement("button");
      btn.type = "button";
      btn.setAttribute("role", "menuitem");
      btn.setAttribute("data-menu-index", String(i));
      btn.setAttribute("data-action-id", item.id);
      if (i === state.selectedIndex) {
        btn.setAttribute("data-active", "true");
      }
      btn.className = "four-editor-menu-item";

      const labelSpan = this.#doc.createElement("span");
      labelSpan.textContent = item.label;
      btn.appendChild(labelSpan);

      if (item.keybindingLabel.length > 0) {
        const kbd = this.#doc.createElement("kbd");
        kbd.className = "four-editor-kbd";
        kbd.textContent = item.keybindingLabel;
        btn.appendChild(kbd);
      }

      const idx = i;
      const onMouseEnter = (): void => {
        this.#callbacks.onSelectIndex(idx);
      };
      const onMouseDown = (ev: unknown): void => {
        (ev as { preventDefault?: () => void }).preventDefault?.();
        this.#callbacks.onAcceptIndex(idx);
      };
      btn.addEventListener?.("mouseenter", onMouseEnter);
      btn.addEventListener?.("mousedown", onMouseDown);
      this.#itemUnsubs.push(
        () => btn.removeEventListener?.("mouseenter", onMouseEnter),
        () => btn.removeEventListener?.("mousedown", onMouseDown),
      );
      this.#rootEl.appendChild(btn);
    }
  }

  /** Detaches DOM elements and listeners. Idempotent. */
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#clearItems();
    this.#rootEl.remove();
  }

  #clearItems(): void {
    for (let i = 0; i < this.#itemUnsubs.length; i++) {
      this.#itemUnsubs[i]();
    }
    this.#itemUnsubs.length = 0;
  }
}

/** Callback hooks wired from {@link RenameInputDOMView} back to the editor. */
export interface RenameInputDOMCallbacks {
  readonly onInputChange: (value: string) => void;
  readonly onCommit: () => void;
  readonly onCancel: () => void;
}

/**
 * Visible, interactive inline symbol rename input box (`F2`).
 */
export class RenameInputDOMView implements EditorDisposable {
  readonly #rootEl: EditorDOMElementLike;
  readonly #inputEl: EditorDOMElementLike;
  readonly #errorEl: EditorDOMElementLike;
  readonly #unsubs: (() => void)[] = [];
  #wasVisible = false;
  #disposed = false;

  constructor(
    doc: EditorDOMDocumentLike,
    parent: EditorDOMElementLike,
    callbacks: RenameInputDOMCallbacks,
  ) {
    const rootEl = doc.createElement("div");
    rootEl.setAttribute("data-four-editor-widget", "rename");
    rootEl.setAttribute("role", "dialog");
    rootEl.setAttribute("aria-label", "Rename symbol");
    rootEl.className = "four-editor-rename";
    rootEl.style.display = "none";

    const inputEl = doc.createElement("input");
    inputEl.type = "text";
    inputEl.className = "four-editor-widget-input";
    inputEl.setAttribute("aria-label", "Rename symbol");
    inputEl.setAttribute("data-four-editor-rename", "input");

    const errorEl = doc.createElement("div");
    errorEl.className = "four-editor-widget-error";
    errorEl.setAttribute("role", "alert");
    errorEl.style.display = "none";

    rootEl.appendChild(inputEl);
    rootEl.appendChild(errorEl);
    parent.appendChild(rootEl);

    const onInput = (): void => {
      callbacks.onInputChange(inputEl.value ?? "");
    };
    const onKeyDown = (ev: unknown): void => {
      const keyEv = ev as DomKeyEventLike;
      keyEv.stopPropagation?.();
      if (keyEv.key === "Escape") {
        keyEv.preventDefault?.();
        callbacks.onCancel();
      } else if (keyEv.key === "Enter") {
        keyEv.preventDefault?.();
        callbacks.onCommit();
      }
    };
    inputEl.addEventListener?.("input", onInput);
    inputEl.addEventListener?.("keydown", onKeyDown);
    this.#unsubs.push(
      () => inputEl.removeEventListener?.("input", onInput),
      () => inputEl.removeEventListener?.("keydown", onKeyDown),
    );

    this.#rootEl = rootEl;
    this.#inputEl = inputEl;
    this.#errorEl = errorEl;
  }

  /** Returns the rename widget root DOM element. */
  getElement(): EditorDOMElementLike {
    return this.#rootEl;
  }

  /** Reconciles inline rename input position, value, and error state. */
  render(state: RenameWidgetState, anchor: PopupAnchorCoords): void {
    if (this.#disposed) return;
    if (!state.visible) {
      this.#wasVisible = false;
      this.#rootEl.style.display = "none";
      return;
    }
    const justOpened = !this.#wasVisible;
    this.#wasVisible = true;
    this.#rootEl.style.display = "flex";
    this.#rootEl.style.left = `${Math.max(4, Math.min(Math.max(4, anchor.viewportWidth - 200), anchor.left))}px`;
    this.#rootEl.style.top = `${Math.max(4, anchor.top + anchor.lineHeight + 2)}px`;
    if (this.#inputEl.value !== state.currentName) {
      this.#inputEl.value = state.currentName;
    }
    if (state.errorMessage) {
      this.#errorEl.style.display = "block";
      this.#errorEl.textContent = state.errorMessage;
    } else {
      this.#errorEl.style.display = "none";
      this.#errorEl.textContent = "";
    }
    if (justOpened) {
      this.#inputEl.focus?.();
      this.#inputEl.select?.();
    }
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

/** Callback hooks wired from {@link CodeActionMenuDOMView} back to the editor. */
export interface CodeActionMenuDOMCallbacks {
  readonly onApplyIndex: (index: number) => void;
}

/**
 * Visible, interactive quick-fix / code-action picker menu DOM view.
 */
export class CodeActionMenuDOMView implements EditorDisposable {
  readonly #doc: EditorDOMDocumentLike;
  readonly #callbacks: CodeActionMenuDOMCallbacks;
  readonly #rootEl: EditorDOMElementLike;
  readonly #itemUnsubs: (() => void)[] = [];
  #disposed = false;

  constructor(
    doc: EditorDOMDocumentLike,
    parent: EditorDOMElementLike,
    callbacks: CodeActionMenuDOMCallbacks,
  ) {
    this.#doc = doc;
    this.#callbacks = callbacks;

    const rootEl = doc.createElement("div");
    rootEl.setAttribute("data-four-editor-widget", "code-actions");
    rootEl.setAttribute("role", "menu");
    rootEl.setAttribute("aria-label", "Code actions");
    rootEl.className = "four-editor-code-actions";
    rootEl.style.display = "none";
    parent.appendChild(rootEl);
    this.#rootEl = rootEl;
  }

  /** Returns the code actions menu root DOM element. */
  getElement(): EditorDOMElementLike {
    return this.#rootEl;
  }

  /** Reconciles the code actions menu items and position. */
  render(state: CodeActionWidgetState, anchor: PopupAnchorCoords): void {
    if (this.#disposed) return;
    if (!state.visible || state.actions.length === 0) {
      this.#rootEl.style.display = "none";
      this.#clearItems();
      clearElementChildren(this.#rootEl);
      return;
    }

    this.#clearItems();
    clearElementChildren(this.#rootEl);

    this.#rootEl.style.display = "block";
    this.#rootEl.style.left = `${Math.max(4, Math.min(Math.max(4, anchor.viewportWidth - 220), anchor.left))}px`;
    this.#rootEl.style.top = `${Math.max(4, anchor.top + anchor.lineHeight + 2)}px`;

    for (let i = 0; i < state.actions.length; i++) {
      const action = state.actions[i];
      const btn = this.#doc.createElement("button");
      btn.type = "button";
      btn.setAttribute("role", "menuitem");
      btn.setAttribute("data-code-action-index", String(i));
      if (i === state.selectedIndex) {
        btn.setAttribute("data-active", "true");
      }
      if (action.disabled) {
        btn.disabled = true;
        btn.setAttribute("aria-disabled", "true");
      }
      btn.className = "four-editor-menu-item";
      btn.textContent = action.title;

      const idx = i;
      const onMouseDown = (ev: unknown): void => {
        (ev as { preventDefault?: () => void }).preventDefault?.();
        if (!action.disabled) {
          this.#callbacks.onApplyIndex(idx);
        }
      };
      btn.addEventListener?.("mousedown", onMouseDown);
      this.#itemUnsubs.push(() =>
        btn.removeEventListener?.("mousedown", onMouseDown),
      );
      this.#rootEl.appendChild(btn);
    }
  }

  /** Detaches DOM elements and listeners. Idempotent. */
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#clearItems();
    this.#rootEl.remove();
  }

  #clearItems(): void {
    for (let i = 0; i < this.#itemUnsubs.length; i++) {
      this.#itemUnsubs[i]();
    }
    this.#itemUnsubs.length = 0;
  }
}
