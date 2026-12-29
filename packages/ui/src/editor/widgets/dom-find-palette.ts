/**
 * Default visible, interactive, accessible DOM views for:
 * - {@link FindReplaceDOMView} (top-right find & replace bar)
 * - {@link CommandPaletteDOMView} (top-center quick-command combobox/listbox)
 *
 * Strictly uses `createElement` + `textContent` (zero `innerHTML`).
 */

import type { FindStateSnapshot } from "../interaction/find-helpers.js";
import type { EditorDisposable } from "../model/uri-events.js";
import type {
  EditorDOMDocumentLike,
  EditorDOMElementLike,
} from "../view/dom-renderer.js";
import { clearElementChildren } from "./dom-markdown.js";
import type { CommandPaletteWidgetState } from "./navigation-controllers.js";

/** Callback hooks wired from {@link FindReplaceDOMView} to {@link FindController}. */
export interface FindReplaceDOMCallbacks {
  readonly onSearchChange: (value: string) => void;
  readonly onReplaceChange: (value: string) => void;
  readonly onToggleReplace: () => void;
  readonly onToggleMatchCase: () => void;
  readonly onToggleWholeWord: () => void;
  readonly onToggleRegex: () => void;
  readonly onTogglePreserveCase: () => void;
  readonly onToggleInSelection: () => void;
  readonly onFindNext: () => void;
  readonly onFindPrevious: () => void;
  readonly onReplaceOne: () => void;
  readonly onReplaceAll: () => void;
  readonly onClose: () => void;
}

interface DomKeyEventLike {
  readonly key?: string;
  readonly shiftKey?: boolean;
  readonly ctrlKey?: boolean;
  readonly altKey?: boolean;
  readonly metaKey?: boolean;
  readonly preventDefault?: () => void;
  readonly stopPropagation?: () => void;
}

/**
 * Visible, interactive Find & Replace bar DOM widget.
 */
export class FindReplaceDOMView implements EditorDisposable {
  readonly #rootEl: EditorDOMElementLike;
  readonly #toggleReplaceBtn: EditorDOMElementLike;
  readonly #findInput: EditorDOMElementLike;
  readonly #caseBtn: EditorDOMElementLike;
  readonly #wordBtn: EditorDOMElementLike;
  readonly #regexBtn: EditorDOMElementLike;
  readonly #inSelectionBtn: EditorDOMElementLike;
  readonly #countEl: EditorDOMElementLike;
  readonly #replaceRow: EditorDOMElementLike;
  readonly #replaceInput: EditorDOMElementLike;
  readonly #preserveCaseBtn: EditorDOMElementLike;
  readonly #errorEl: EditorDOMElementLike;
  readonly #unsubs: (() => void)[] = [];
  #wasVisible = false;
  #disposed = false;

  constructor(
    doc: EditorDOMDocumentLike,
    parent: EditorDOMElementLike,
    callbacks: FindReplaceDOMCallbacks,
  ) {
    const rootEl = doc.createElement("div");
    rootEl.setAttribute("data-four-editor-widget", "find");
    rootEl.setAttribute("role", "dialog");
    rootEl.setAttribute("aria-label", "Find and Replace");
    rootEl.className = "four-editor-find";
    rootEl.style.display = "none";

    const findRow = doc.createElement("div");
    findRow.className = "four-editor-find-row";

    const toggleReplaceBtn = this.#makeBtn(
      doc,
      "▸",
      "Toggle Replace",
      "toggle-replace",
    );
    toggleReplaceBtn.setAttribute("aria-expanded", "false");

    const findInput = doc.createElement("input");
    findInput.type = "text";
    findInput.placeholder = "Find";
    findInput.className = "four-editor-widget-input";
    findInput.setAttribute("aria-label", "Find");
    findInput.setAttribute("data-four-editor-find", "input");

    const caseBtn = this.#makeBtn(doc, "Aa", "Match Case", "match-case");
    caseBtn.setAttribute("aria-pressed", "false");

    const wordBtn = this.#makeBtn(doc, "ab", "Match Whole Word", "whole-word");
    wordBtn.setAttribute("aria-pressed", "false");

    const regexBtn = this.#makeBtn(
      doc,
      ".*",
      "Use Regular Expression",
      "regex",
    );
    regexBtn.setAttribute("aria-pressed", "false");

    const inSelectionBtn = this.#makeBtn(
      doc,
      "≡",
      "Find in Selection",
      "in-selection",
    );
    inSelectionBtn.setAttribute("aria-pressed", "false");

    const countEl = doc.createElement("span");
    countEl.className = "four-editor-find-count";
    countEl.setAttribute("data-four-editor-find", "count");
    countEl.setAttribute("aria-live", "polite");
    countEl.textContent = "No results";

    const prevBtn = this.#makeBtn(doc, "↑", "Previous Match", "prev");
    const nextBtn = this.#makeBtn(doc, "↓", "Next Match", "next");
    const closeBtn = this.#makeBtn(doc, "×", "Close Find", "close");

    findRow.appendChild(toggleReplaceBtn);
    findRow.appendChild(findInput);
    findRow.appendChild(caseBtn);
    findRow.appendChild(wordBtn);
    findRow.appendChild(regexBtn);
    findRow.appendChild(inSelectionBtn);
    findRow.appendChild(countEl);
    findRow.appendChild(prevBtn);
    findRow.appendChild(nextBtn);
    findRow.appendChild(closeBtn);

    const replaceRow = doc.createElement("div");
    replaceRow.className = "four-editor-find-row";
    replaceRow.setAttribute("data-four-editor-find", "replace-row");
    replaceRow.style.display = "none";

    const replaceInput = doc.createElement("input");
    replaceInput.type = "text";
    replaceInput.placeholder = "Replace";
    replaceInput.className = "four-editor-widget-input";
    replaceInput.setAttribute("aria-label", "Replace");
    replaceInput.setAttribute("data-four-editor-find", "replace-input");

    const preserveCaseBtn = this.#makeBtn(
      doc,
      "AB",
      "Preserve Case",
      "preserve-case",
    );
    preserveCaseBtn.setAttribute("aria-pressed", "false");

    const replaceBtn = this.#makeBtn(doc, "Replace", "Replace", "replace");
    const replaceAllBtn = this.#makeBtn(
      doc,
      "All",
      "Replace All",
      "replace-all",
    );

    replaceRow.appendChild(replaceInput);
    replaceRow.appendChild(preserveCaseBtn);
    replaceRow.appendChild(replaceBtn);
    replaceRow.appendChild(replaceAllBtn);

    const errorEl = doc.createElement("div");
    errorEl.className = "four-editor-widget-error";
    errorEl.setAttribute("role", "alert");
    errorEl.setAttribute("data-four-editor-find", "error");
    errorEl.style.display = "none";

    rootEl.appendChild(findRow);
    rootEl.appendChild(replaceRow);
    rootEl.appendChild(errorEl);
    parent.appendChild(rootEl);

    this.#listen(toggleReplaceBtn, "click", () => callbacks.onToggleReplace());
    this.#listen(caseBtn, "click", () => callbacks.onToggleMatchCase());
    this.#listen(wordBtn, "click", () => callbacks.onToggleWholeWord());
    this.#listen(regexBtn, "click", () => callbacks.onToggleRegex());
    this.#listen(inSelectionBtn, "click", () =>
      callbacks.onToggleInSelection(),
    );
    this.#listen(prevBtn, "click", () => callbacks.onFindPrevious());
    this.#listen(nextBtn, "click", () => callbacks.onFindNext());
    this.#listen(closeBtn, "click", () => callbacks.onClose());
    this.#listen(preserveCaseBtn, "click", () =>
      callbacks.onTogglePreserveCase(),
    );
    this.#listen(replaceBtn, "click", () => callbacks.onReplaceOne());
    this.#listen(replaceAllBtn, "click", () => callbacks.onReplaceAll());

    this.#listen(findInput, "input", () => {
      callbacks.onSearchChange(findInput.value ?? "");
    });
    this.#listen(findInput, "keydown", (ev) => {
      const keyEv = ev as DomKeyEventLike;
      keyEv.stopPropagation?.();
      if (keyEv.key === "Escape") {
        keyEv.preventDefault?.();
        callbacks.onClose();
      } else if (keyEv.key === "Enter") {
        keyEv.preventDefault?.();
        if (keyEv.shiftKey) {
          callbacks.onFindPrevious();
        } else {
          callbacks.onFindNext();
        }
      }
    });

    this.#listen(replaceInput, "input", () => {
      callbacks.onReplaceChange(replaceInput.value ?? "");
    });
    this.#listen(replaceInput, "keydown", (ev) => {
      const keyEv = ev as DomKeyEventLike;
      keyEv.stopPropagation?.();
      if (keyEv.key === "Escape") {
        keyEv.preventDefault?.();
        callbacks.onClose();
      } else if (keyEv.key === "Enter") {
        keyEv.preventDefault?.();
        if ((keyEv.ctrlKey || keyEv.metaKey) && keyEv.altKey) {
          callbacks.onReplaceAll();
        } else {
          callbacks.onReplaceOne();
        }
      }
    });

    this.#rootEl = rootEl;
    this.#toggleReplaceBtn = toggleReplaceBtn;
    this.#findInput = findInput;
    this.#caseBtn = caseBtn;
    this.#wordBtn = wordBtn;
    this.#regexBtn = regexBtn;
    this.#inSelectionBtn = inSelectionBtn;
    this.#countEl = countEl;
    this.#replaceRow = replaceRow;
    this.#replaceInput = replaceInput;
    this.#preserveCaseBtn = preserveCaseBtn;
    this.#errorEl = errorEl;
  }

  /** Returns the find bar root DOM element. */
  getElement(): EditorDOMElementLike {
    return this.#rootEl;
  }

  /** Returns the find `<input>` element. */
  getFindInputElement(): EditorDOMElementLike {
    return this.#findInput;
  }

  /** Reconciles the find/replace bar controls against `state`. */
  render(state: FindStateSnapshot): void {
    if (this.#disposed) return;
    if (!state.isRevealed) {
      this.#wasVisible = false;
      this.#rootEl.style.display = "none";
      return;
    }

    const justOpened = !this.#wasVisible;
    this.#wasVisible = true;
    this.#rootEl.style.display = "flex";

    if (this.#findInput.value !== state.searchString) {
      this.#findInput.value = state.searchString;
    }
    if (this.#replaceInput.value !== state.replaceString) {
      this.#replaceInput.value = state.replaceString;
    }

    this.#toggleReplaceBtn.textContent = state.isReplaceRevealed ? "▾" : "▸";
    this.#toggleReplaceBtn.setAttribute(
      "aria-expanded",
      state.isReplaceRevealed ? "true" : "false",
    );
    this.#replaceRow.style.display = state.isReplaceRevealed ? "flex" : "none";

    this.#caseBtn.setAttribute(
      "aria-pressed",
      state.matchCase ? "true" : "false",
    );
    this.#wordBtn.setAttribute(
      "aria-pressed",
      state.wholeWord ? "true" : "false",
    );
    this.#regexBtn.setAttribute(
      "aria-pressed",
      state.isRegex ? "true" : "false",
    );
    this.#inSelectionBtn.setAttribute(
      "aria-pressed",
      state.searchScope !== null ? "true" : "false",
    );
    this.#preserveCaseBtn.setAttribute(
      "aria-pressed",
      state.preserveCase ? "true" : "false",
    );

    if (state.totalMatches > 0) {
      const idx =
        state.currentMatchIndex >= 0 ? state.currentMatchIndex + 1 : 1;
      this.#countEl.textContent = `${idx} of ${state.totalMatches}`;
    } else if (state.searchString.length > 0) {
      this.#countEl.textContent = "No results";
    } else {
      this.#countEl.textContent = "";
    }

    if (state.regexError !== null) {
      this.#errorEl.style.display = "block";
      this.#errorEl.textContent = state.regexError;
    } else {
      this.#errorEl.style.display = "none";
      this.#errorEl.textContent = "";
    }

    if (justOpened) {
      this.#findInput.focus?.();
      this.#findInput.select?.();
    }
  }

  /** Detaches DOM elements and removes listeners. Idempotent. */
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    for (let i = 0; i < this.#unsubs.length; i++) {
      this.#unsubs[i]();
    }
    this.#unsubs.length = 0;
    this.#rootEl.remove();
  }

  #makeBtn(
    doc: EditorDOMDocumentLike,
    label: string,
    ariaLabel: string,
    action: string,
  ): EditorDOMElementLike {
    const btn = doc.createElement("button");
    btn.type = "button";
    btn.className = "four-editor-widget-btn";
    btn.setAttribute("aria-label", ariaLabel);
    btn.setAttribute("data-four-editor-find", action);
    btn.textContent = label;
    return btn;
  }

  #listen(
    el: EditorDOMElementLike,
    type: string,
    fn: (event: unknown) => void,
  ): void {
    el.addEventListener?.(type, fn);
    this.#unsubs.push(() => el.removeEventListener?.(type, fn));
  }
}

/** Callback hooks wired from {@link CommandPaletteDOMView} back to the editor. */
export interface CommandPaletteDOMCallbacks {
  readonly onQueryChange: (query: string) => void;
  readonly onSelectNext: () => void;
  readonly onSelectPrev: () => void;
  readonly onAcceptSelected: () => void;
  readonly onAcceptIndex: (index: number) => void;
  readonly onClose: () => void;
}

/**
 * Visible, interactive Command Palette overlay DOM widget.
 */
export class CommandPaletteDOMView implements EditorDisposable {
  readonly #doc: EditorDOMDocumentLike;
  readonly #callbacks: CommandPaletteDOMCallbacks;
  readonly #rootEl: EditorDOMElementLike;
  readonly #inputEl: EditorDOMElementLike;
  readonly #listEl: EditorDOMElementLike;
  readonly #unsubs: (() => void)[] = [];
  readonly #itemUnsubs: (() => void)[] = [];
  #wasVisible = false;
  #disposed = false;

  constructor(
    doc: EditorDOMDocumentLike,
    parent: EditorDOMElementLike,
    callbacks: CommandPaletteDOMCallbacks,
    idPrefix: string,
  ) {
    this.#doc = doc;
    this.#callbacks = callbacks;

    const listId = `${idPrefix}-palette-list`;

    const rootEl = doc.createElement("div");
    rootEl.setAttribute("data-four-editor-widget", "command-palette");
    rootEl.setAttribute("role", "dialog");
    rootEl.setAttribute("aria-label", "Command Palette");
    rootEl.className = "four-editor-command-palette";
    rootEl.style.display = "none";

    const inputEl = doc.createElement("input");
    inputEl.type = "text";
    inputEl.placeholder = "Type a command...";
    inputEl.className = "four-editor-widget-input";
    inputEl.setAttribute("role", "combobox");
    inputEl.setAttribute("aria-autocomplete", "list");
    inputEl.setAttribute("aria-expanded", "true");
    inputEl.setAttribute("aria-controls", listId);
    inputEl.setAttribute("aria-label", "Type a command");
    inputEl.setAttribute("data-four-editor-palette", "input");

    const listEl = doc.createElement("div");
    listEl.setAttribute("id", listId);
    listEl.setAttribute("role", "listbox");
    listEl.setAttribute("aria-label", "Commands");
    listEl.setAttribute("data-four-editor-palette", "list");
    listEl.className = "four-editor-palette-list";

    rootEl.appendChild(inputEl);
    rootEl.appendChild(listEl);
    parent.appendChild(rootEl);

    const onInput = (): void => {
      callbacks.onQueryChange(inputEl.value ?? "");
    };
    const onKeyDown = (ev: unknown): void => {
      const keyEv = ev as DomKeyEventLike;
      keyEv.stopPropagation?.();
      if (keyEv.key === "Escape") {
        keyEv.preventDefault?.();
        callbacks.onClose();
      } else if (keyEv.key === "ArrowDown") {
        keyEv.preventDefault?.();
        callbacks.onSelectNext();
      } else if (keyEv.key === "ArrowUp") {
        keyEv.preventDefault?.();
        callbacks.onSelectPrev();
      } else if (keyEv.key === "Enter") {
        keyEv.preventDefault?.();
        callbacks.onAcceptSelected();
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
    this.#listEl = listEl;
  }

  /** Returns the command palette root DOM element. */
  getElement(): EditorDOMElementLike {
    return this.#rootEl;
  }

  /** Returns the command palette filter `<input>` element. */
  getInputElement(): EditorDOMElementLike {
    return this.#inputEl;
  }

  /** Reconciles the command palette input and filtered command listbox. */
  render(state: CommandPaletteWidgetState): void {
    if (this.#disposed) return;
    if (!state.visible) {
      this.#wasVisible = false;
      this.#rootEl.style.display = "none";
      this.#clearItems();
      clearElementChildren(this.#listEl);
      return;
    }

    const justOpened = !this.#wasVisible;
    this.#wasVisible = true;
    this.#rootEl.style.display = "flex";
    if (this.#inputEl.value !== state.query) {
      this.#inputEl.value = state.query;
    }

    this.#clearItems();
    clearElementChildren(this.#listEl);

    for (let i = 0; i < state.items.length; i++) {
      const item = state.items[i];
      const isSelected = i === state.selectedIndex;
      const row = this.#doc.createElement("div");
      row.setAttribute("role", "option");
      row.setAttribute("aria-selected", isSelected ? "true" : "false");
      row.setAttribute("data-palette-index", String(i));
      row.setAttribute("data-command-id", item.id);
      row.className = "four-editor-palette-item";

      const labelSpan = this.#doc.createElement("span");
      labelSpan.textContent = item.label;
      row.appendChild(labelSpan);

      if (item.keybindingLabel.length > 0) {
        const kbd = this.#doc.createElement("kbd");
        kbd.className = "four-editor-kbd";
        kbd.textContent = item.keybindingLabel;
        row.appendChild(kbd);
      }

      const idx = i;
      const onMouseDown = (ev: unknown): void => {
        (ev as { preventDefault?: () => void }).preventDefault?.();
        this.#callbacks.onAcceptIndex(idx);
      };
      row.addEventListener?.("mousedown", onMouseDown);
      this.#itemUnsubs.push(() =>
        row.removeEventListener?.("mousedown", onMouseDown),
      );

      this.#listEl.appendChild(row);
      if (isSelected) {
        row.scrollIntoView?.({ block: "nearest" });
      }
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
    this.#clearItems();
    for (let i = 0; i < this.#unsubs.length; i++) {
      this.#unsubs[i]();
    }
    this.#unsubs.length = 0;
    this.#rootEl.remove();
  }

  #clearItems(): void {
    for (let i = 0; i < this.#itemUnsubs.length; i++) {
      this.#itemUnsubs[i]();
    }
    this.#itemUnsubs.length = 0;
  }
}
