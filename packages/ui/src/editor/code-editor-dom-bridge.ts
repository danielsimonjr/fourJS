/**
 * Live browser DOM event bridge connecting {@link EditorDOMRenderer} elements
 * to a {@link CodeEditor} instance so `createEditor(container)` works out of
 * the box for keyboard input, IME composition, pointer selection/hover, wheel
 * scrolling, context menu, and native clipboard events.
 */

import type { CodeEditorModelSession } from "./code-editor-session.js";
import type { EditorMouseEventOptions } from "./code-editor-types.js";
import type {
  CommandPaletteModel,
  KeyEventLike,
} from "./interaction/keybindings.js";
import type { ComputedEditorOptions } from "./interaction/options-types.js";
import type { ClipboardController } from "./interaction/clipboard-ime.js";
import type { Position, Range } from "./model/primitives.js";
import type { ITextModel } from "./model/text-model-types.js";
import type { EditorDisposable } from "./model/uri-events.js";
import type {
  EditorDOMElementLike,
  EditorDOMRenderer,
} from "./view/dom-renderer.js";
import type { ContextMenuController } from "./widgets/context-menu.js";
import type { EditorWidgetsHostCallbacks } from "./widgets/editor-widgets-host.js";
import type {
  CommandPaletteController,
  PeekResultItem,
} from "./widgets/navigation-controllers.js";

interface DOMKeyboardEventLike {
  readonly key?: string;
  readonly code?: string;
  readonly ctrlKey?: boolean;
  readonly shiftKey?: boolean;
  readonly altKey?: boolean;
  readonly metaKey?: boolean;
  readonly repeat?: boolean;
  readonly isComposing?: boolean;
  readonly preventDefault?: () => void;
}

interface DOMMouseEventLike {
  readonly defaultPrevented?: boolean;
  readonly clientX?: number;
  readonly clientY?: number;
  readonly button?: number;
  readonly detail?: number;
  readonly altKey?: boolean;
  readonly ctrlKey?: boolean;
  readonly shiftKey?: boolean;
  readonly metaKey?: boolean;
  readonly target?: unknown;
  readonly preventDefault?: () => void;
}

interface DOMWheelEventLike {
  readonly deltaX?: number;
  readonly deltaY?: number;
  readonly target?: unknown;
  readonly preventDefault?: () => void;
}

interface DOMCompositionEventLike {
  readonly data?: string;
}

interface DOMClipboardEventLike {
  readonly clipboardData?: {
    readonly getData?: (format: string) => string;
    readonly setData?: (format: string, data: string) => void;
  } | null;
  readonly preventDefault?: () => void;
}

/** Host contract exposed by {@link CodeEditor} to {@link CodeEditorDOMBridge}. */
export interface CodeEditorDOMBridgeHost {
  isDisposed(): boolean;
  getOptions(): ComputedEditorOptions;
  getSession(): Pick<CodeEditorModelSession, "cursor" | "ime"> | null;
  isWidgetTarget(target: unknown): boolean;
  handleKeyDown(event: KeyEventLike): boolean;
  handleKeyUp(event: KeyEventLike): void;
  handleMouseDown(
    x: number,
    y: number,
    opts?: EditorMouseEventOptions,
  ): { readonly position: Position | null };
  handleMouseMove(
    x: number,
    y: number,
    opts?: EditorMouseEventOptions,
  ): { readonly position: Position | null };
  handleMouseUp(
    x: number,
    y: number,
    opts?: EditorMouseEventOptions,
  ): { readonly position: Position | null };
  handleWheel(deltaX: number, deltaY: number): void;
  handleContextMenu(x: number, y: number): void;
  handleHoverAtPosition(position: Position | null): void;
  handleDOMFocus(): void;
  handleDOMBlur(): void;
  handleDOMPaste(text: string): void;
  getSelectionTextForCopy(): string;
  handleDOMCut(write: (text: string) => void): void;
  type(text: string): void;
  closeContextMenu(): void;
  handleFoldGutterClick?(lineNumber: number): void;
  handleStickyLineClick?(lineNumber: number): void;
  handleMinimapScroll?(localY: number): void;
  handleVerticalScrollbarScroll?(ratio: number): void;
  handleHorizontalScrollbarScroll?(ratio: number): void;
  handleLightbulbClick?(): void;
}

function toKeyEventLike(ev: DOMKeyboardEventLike): KeyEventLike {
  return {
    key: ev.key ?? "",
    code: ev.code ?? "",
    modifiers: {
      ctrl: Boolean(ev.ctrlKey),
      shift: Boolean(ev.shiftKey),
      alt: Boolean(ev.altKey),
      meta: Boolean(ev.metaKey),
    },
  };
}

type PointerDragMode =
  "none" | "selection" | "minimap" | "v-scrollbar" | "h-scrollbar";

function readStylePx(
  el: EditorDOMElementLike,
  prop: "top" | "left" | "width" | "height",
): number {
  const raw = el.style[prop];
  if (typeof raw !== "string") return 0;
  const parsed = Number.parseFloat(raw);
  return Number.isFinite(parsed) ? parsed : 0;
}

function findChromeTarget(
  target: unknown,
  rootEl: EditorDOMElementLike,
): { readonly role: string; readonly element: EditorDOMElementLike } | null {
  let node = target as EditorDOMElementLike | null | undefined;
  while (
    node &&
    typeof node === "object" &&
    typeof node.getAttribute === "function"
  ) {
    const role = node.getAttribute("data-four-editor");
    if (
      role === "fold" ||
      role === "sticky-line" ||
      role === "lightbulb" ||
      role === "minimap-slider" ||
      role === "minimap" ||
      role === "v-scrollbar-thumb" ||
      role === "v-scrollbar" ||
      role === "h-scrollbar-thumb" ||
      role === "h-scrollbar"
    ) {
      return { role, element: node };
    }
    if (node === rootEl) return null;
    node = node.parentElement ?? null;
  }
  return null;
}

/**
 * Attaches live DOM event listeners to an {@link EditorDOMRenderer} and tears
 * every listener down cleanly on {@link dispose}.
 */
export class CodeEditorDOMBridge implements EditorDisposable {
  readonly #host: CodeEditorDOMBridgeHost;
  readonly #unsubs: (() => void)[] = [];
  #composing = false;
  #dragMode: PointerDragMode = "none";
  #dragGrabOffset = 0;
  #lastHoverLine = -1;
  #lastHoverCol = -1;
  #disposed = false;

  constructor(renderer: EditorDOMRenderer, host: CodeEditorDOMBridgeHost) {
    this.#host = host;

    const rootEl = renderer.getRootElement();
    const inputEl = renderer.getInputElement();
    const contentEl = renderer.getContentLayer();
    const minimapEl = renderer.getMinimapLayer();
    const minimapSliderEl = renderer.getMinimapSliderElement();
    const vBarEl = renderer.getVerticalScrollbarLayer();
    const vThumbEl = renderer.getVerticalScrollbarThumbElement();
    const hBarEl = renderer.getHorizontalScrollbarLayer();
    const hThumbEl = renderer.getHorizontalScrollbarThumbElement();

    const listen = (
      target: {
        readonly addEventListener?: (
          type: string,
          fn: (ev: unknown) => void,
        ) => void;
        readonly removeEventListener?: (
          type: string,
          fn: (ev: unknown) => void,
        ) => void;
      },
      type: string,
      fn: (ev: unknown) => void,
    ): void => {
      target.addEventListener?.(type, fn);
      this.#unsubs.push(() => target.removeEventListener?.(type, fn));
    };

    const relativeCoords = (
      ev: DOMMouseEventLike,
    ): { readonly x: number; readonly y: number } => {
      const rect = rootEl.getBoundingClientRect?.();
      const left = rect ? rect.left : 0;
      const top = rect ? rect.top : 0;
      return {
        x: (ev.clientX ?? 0) - left,
        y: (ev.clientY ?? 0) - top,
      };
    };

    // Keyboard & input events on the hidden textarea
    listen(inputEl, "keydown", (raw) => {
      if (this.#disposed || this.#host.isDisposed()) return;
      const ev = raw as DOMKeyboardEventLike;
      if (this.#composing || ev.isComposing) return;
      const keyEv = toKeyEventLike(ev);
      const handled = this.#host.handleKeyDown(keyEv);
      if (handled) {
        ev.preventDefault?.();
        inputEl.value = "";
      }
    });

    listen(inputEl, "keyup", (raw) => {
      if (this.#disposed || this.#host.isDisposed()) return;
      const ev = raw as DOMKeyboardEventLike;
      this.#host.handleKeyUp(toKeyEventLike(ev));
    });

    listen(inputEl, "input", () => {
      if (this.#disposed || this.#host.isDisposed() || this.#composing) return;
      const val = inputEl.value ?? "";
      if (val.length > 0) {
        inputEl.value = "";
        this.#host.type(val);
      }
    });

    // IME composition
    listen(inputEl, "compositionstart", () => {
      if (this.#disposed || this.#host.isDisposed()) return;
      this.#composing = true;
      const session = this.#host.getSession();
      if (session) session.ime.startComposition(session.cursor.getSelection());
    });

    listen(inputEl, "compositionupdate", (raw) => {
      if (this.#disposed || this.#host.isDisposed()) return;
      const ev = raw as DOMCompositionEventLike;
      this.#host.getSession()?.ime.updateComposition(ev.data ?? "");
    });

    listen(inputEl, "compositionend", (raw) => {
      if (this.#disposed || this.#host.isDisposed()) return;
      this.#composing = false;
      const ev = raw as DOMCompositionEventLike;
      const session = this.#host.getSession();
      const text = ev.data ?? inputEl.value ?? "";
      inputEl.value = "";
      // Switching models or entering read-only mode cancels the preview.
      // A late compositionend must never type into a different model.
      if (!session?.ime.isComposing()) return;
      const selection =
        text.length > 0
          ? session.ime.endComposition(text).selection
          : session.ime.cancelComposition();
      session.cursor.setSelection(selection, "ime");
    });

    // Focus / Blur
    listen(inputEl, "focus", () => {
      if (this.#disposed || this.#host.isDisposed()) return;
      this.#host.handleDOMFocus();
    });

    listen(inputEl, "blur", () => {
      if (this.#disposed || this.#host.isDisposed()) return;
      this.#host.handleDOMBlur();
    });

    // Native clipboard events
    listen(inputEl, "copy", (raw) => {
      if (this.#disposed || this.#host.isDisposed()) return;
      const ev = raw as DOMClipboardEventLike;
      const text = this.#host.getSelectionTextForCopy();
      if (ev.clipboardData?.setData) {
        ev.clipboardData.setData("text/plain", text);
        ev.preventDefault?.();
      }
    });

    listen(inputEl, "cut", (raw) => {
      if (this.#disposed || this.#host.isDisposed()) return;
      const ev = raw as DOMClipboardEventLike;
      const data = ev.clipboardData;
      if (data?.setData) {
        this.#host.handleDOMCut((text) => data.setData!("text/plain", text));
        ev.preventDefault?.();
      }
    });

    listen(inputEl, "paste", (raw) => {
      if (this.#disposed || this.#host.isDisposed()) return;
      const ev = raw as DOMClipboardEventLike;
      const text = ev.clipboardData?.getData?.("text/plain");
      if (typeof text === "string" && text.length > 0) {
        ev.preventDefault?.();
        this.#host.handleDOMPaste(text);
      }
    });

    // Fallback Escape / navigation handler when a widget button inside rootEl holds focus
    listen(rootEl, "keydown", (raw) => {
      if (this.#disposed || this.#host.isDisposed()) return;
      const ev = raw as DOMKeyboardEventLike & { readonly target?: unknown };
      if (ev.target === inputEl) return;
      if (ev.key === "Escape") {
        const handled = this.#host.handleKeyDown(toKeyEventLike(ev));
        if (handled) {
          ev.preventDefault?.();
          inputEl.focus?.();
        }
      }
    });

    const applyVerticalScroll = (clientY: number): void => {
      const rect = vBarEl.getBoundingClientRect?.();
      const trackTop = rect ? rect.top : 0;
      const trackHeight =
        rect && rect.height > 0 ? rect.height : readStylePx(vBarEl, "height");
      const thumbHeight = readStylePx(vThumbEl, "height");
      const maxTravel = Math.max(0, trackHeight - thumbHeight);
      if (maxTravel <= 0) return;
      const desiredTop = clientY - trackTop - this.#dragGrabOffset;
      const ratio = Math.max(0, Math.min(1, desiredTop / maxTravel));
      this.#host.handleVerticalScrollbarScroll?.(ratio);
    };

    const applyHorizontalScroll = (clientX: number): void => {
      const rect = hBarEl.getBoundingClientRect?.();
      const trackLeft = rect ? rect.left : readStylePx(hBarEl, "left");
      const trackWidth =
        rect && rect.width > 0 ? rect.width : readStylePx(hBarEl, "width");
      const thumbWidth = readStylePx(hThumbEl, "width");
      const maxTravel = Math.max(0, trackWidth - thumbWidth);
      if (maxTravel <= 0) return;
      const desiredLeft = clientX - trackLeft - this.#dragGrabOffset;
      const ratio = Math.max(0, Math.min(1, desiredLeft / maxTravel));
      this.#host.handleHorizontalScrollbarScroll?.(ratio);
    };

    const applyMinimapScroll = (clientY: number): void => {
      const rect = minimapEl.getBoundingClientRect?.();
      const top = rect ? rect.top : 0;
      this.#host.handleMinimapScroll?.(clientY - top - this.#dragGrabOffset);
    };

    // Pointer / selection / hover / wheel / context menu on root
    listen(rootEl, "mousedown", (raw) => {
      if (this.#disposed || this.#host.isDisposed()) return;
      const ev = raw as DOMMouseEventLike;
      // Menu actions may detach their button before this event bubbles.
      // Respect the consumed event even when its target left the widget layer.
      if (ev.defaultPrevented || this.#host.isWidgetTarget(ev.target)) {
        return;
      }
      this.#host.closeContextMenu();
      const button = ev.button ?? 0;
      if (button === 0) {
        const chrome = findChromeTarget(ev.target, rootEl);
        if (chrome !== null) {
          if (chrome.role === "lightbulb") {
            ev.preventDefault?.();
            this.#host.handleLightbulbClick?.();
            return;
          }
          if (chrome.role === "fold") {
            const state = chrome.element.getAttribute("data-fold-state");
            const line = Number.parseInt(
              chrome.element.getAttribute("data-model-line") ?? "",
              10,
            );
            if (
              (state === "collapsed" || state === "expanded") &&
              Number.isInteger(line) &&
              line >= 1
            ) {
              ev.preventDefault?.();
              this.#host.handleFoldGutterClick?.(line);
              return;
            }
          }
          if (chrome.role === "sticky-line") {
            const line = Number.parseInt(
              chrome.element.getAttribute("data-model-line") ?? "",
              10,
            );
            if (Number.isInteger(line) && line >= 1) {
              ev.preventDefault?.();
              this.#host.handleStickyLineClick?.(line);
              return;
            }
          }
          if (chrome.role === "minimap" || chrome.role === "minimap-slider") {
            ev.preventDefault?.();
            const rect = minimapEl.getBoundingClientRect?.();
            const localY = (ev.clientY ?? 0) - (rect ? rect.top : 0);
            const sliderTop = readStylePx(minimapSliderEl, "top");
            const sliderHeight = readStylePx(minimapSliderEl, "height");
            this.#dragMode = "minimap";
            if (chrome.role === "minimap-slider" && sliderHeight > 0) {
              this.#dragGrabOffset = localY - (sliderTop + sliderHeight / 2);
            } else {
              this.#dragGrabOffset = 0;
              applyMinimapScroll(ev.clientY ?? 0);
            }
            return;
          }
          if (
            chrome.role === "v-scrollbar" ||
            chrome.role === "v-scrollbar-thumb"
          ) {
            ev.preventDefault?.();
            const rect = vBarEl.getBoundingClientRect?.();
            const localY = (ev.clientY ?? 0) - (rect ? rect.top : 0);
            const thumbTop = readStylePx(vThumbEl, "top");
            const thumbHeight = readStylePx(vThumbEl, "height");
            this.#dragMode = "v-scrollbar";
            if (chrome.role === "v-scrollbar-thumb" && thumbHeight > 0) {
              this.#dragGrabOffset = localY - thumbTop;
            } else {
              this.#dragGrabOffset = thumbHeight / 2;
              applyVerticalScroll(ev.clientY ?? 0);
            }
            return;
          }
          if (
            chrome.role === "h-scrollbar" ||
            chrome.role === "h-scrollbar-thumb"
          ) {
            ev.preventDefault?.();
            const rect = hBarEl.getBoundingClientRect?.();
            const trackLeft = rect ? rect.left : readStylePx(hBarEl, "left");
            const localX = (ev.clientX ?? 0) - trackLeft;
            const thumbLeft = readStylePx(hThumbEl, "left");
            const thumbWidth = readStylePx(hThumbEl, "width");
            this.#dragMode = "h-scrollbar";
            if (chrome.role === "h-scrollbar-thumb" && thumbWidth > 0) {
              this.#dragGrabOffset = localX - thumbLeft;
            } else {
              this.#dragGrabOffset = thumbWidth / 2;
              applyHorizontalScroll(ev.clientX ?? 0);
            }
            return;
          }
        }
        // Keep focus on the hidden textarea when the content itself is hit.
        ev.preventDefault?.();
        this.#dragMode = "selection";
      }
      const { x, y } = relativeCoords(ev);
      this.#host.handleMouseDown(x, y, {
        button,
        detail: ev.detail ?? 1,
        altKey: Boolean(ev.altKey),
        ctrlKey: Boolean(ev.ctrlKey),
        shiftKey: Boolean(ev.shiftKey),
        metaKey: Boolean(ev.metaKey),
      });
    });

    const handleChromeMove = (ev: DOMMouseEventLike): boolean => {
      if (this.#dragMode === "minimap") {
        applyMinimapScroll(ev.clientY ?? 0);
        return true;
      }
      if (this.#dragMode === "v-scrollbar") {
        applyVerticalScroll(ev.clientY ?? 0);
        return true;
      }
      if (this.#dragMode === "h-scrollbar") {
        applyHorizontalScroll(ev.clientX ?? 0);
        return true;
      }
      return false;
    };

    listen(rootEl, "mousemove", (raw) => {
      if (this.#disposed || this.#host.isDisposed()) return;
      const ev = raw as DOMMouseEventLike;
      if (handleChromeMove(ev)) return;
      const dragging = this.#dragMode === "selection";
      if (!dragging && this.#host.isWidgetTarget(ev.target)) {
        return;
      }
      const { x, y } = relativeCoords(ev);
      const res = this.#host.handleMouseMove(x, y, {
        button: ev.button ?? 0,
        altKey: Boolean(ev.altKey),
        ctrlKey: Boolean(ev.ctrlKey),
        shiftKey: Boolean(ev.shiftKey),
        metaKey: Boolean(ev.metaKey),
      });
      if (
        !dragging &&
        this.#host.getOptions().hover.enabled &&
        res.position !== null
      ) {
        if (
          res.position.lineNumber !== this.#lastHoverLine ||
          res.position.column !== this.#lastHoverCol
        ) {
          this.#lastHoverLine = res.position.lineNumber;
          this.#lastHoverCol = res.position.column;
          this.#host.handleHoverAtPosition(res.position);
        }
      }
    });

    listen(
      renderer.getDocument() as Parameters<typeof listen>[0],
      "mousemove",
      (raw) => {
        if (this.#disposed || this.#host.isDisposed()) return;
        if (
          this.#dragMode === "minimap" ||
          this.#dragMode === "v-scrollbar" ||
          this.#dragMode === "h-scrollbar"
        ) {
          handleChromeMove(raw as DOMMouseEventLike);
        }
      },
    );

    const releaseMouse = (raw: unknown): void => {
      if (this.#disposed || this.#host.isDisposed()) return;
      const ev = raw as DOMMouseEventLike;
      if (
        this.#dragMode === "minimap" ||
        this.#dragMode === "v-scrollbar" ||
        this.#dragMode === "h-scrollbar"
      ) {
        this.#dragMode = "none";
        this.#dragGrabOffset = 0;
        return;
      }
      const dragging = this.#dragMode === "selection";
      if (!dragging && this.#host.isWidgetTarget(ev.target)) return;
      this.#dragMode = "none";
      const { x, y } = relativeCoords(ev);
      this.#host.handleMouseUp(x, y, {
        button: ev.button ?? 0,
        altKey: Boolean(ev.altKey),
        ctrlKey: Boolean(ev.ctrlKey),
        shiftKey: Boolean(ev.shiftKey),
        metaKey: Boolean(ev.metaKey),
      });
    };
    listen(rootEl, "mouseup", releaseMouse);
    // A selection or scrollbar drag can end outside the editor. Ignore events
    // already handled by the root before they bubbled up to its owning document.
    listen(
      renderer.getDocument() as Parameters<typeof listen>[0],
      "mouseup",
      (raw) => {
        if (this.#dragMode !== "none") releaseMouse(raw);
      },
    );

    listen(contentEl, "mouseleave", () => {
      if (this.#disposed || this.#host.isDisposed()) return;
      this.#lastHoverLine = -1;
      this.#lastHoverCol = -1;
    });

    listen(rootEl, "wheel", (raw) => {
      if (this.#disposed || this.#host.isDisposed()) return;
      const ev = raw as DOMWheelEventLike;
      if (this.#host.isWidgetTarget(ev.target)) {
        return;
      }
      ev.preventDefault?.();
      this.#host.handleWheel(ev.deltaX ?? 0, ev.deltaY ?? 0);
    });

    listen(rootEl, "contextmenu", (raw) => {
      if (this.#disposed || this.#host.isDisposed()) return;
      const ev = raw as DOMMouseEventLike;
      if (this.#host.isWidgetTarget(ev.target)) {
        return;
      }
      ev.preventDefault?.();
      const { x, y } = relativeCoords(ev);
      this.#host.handleContextMenu(x, y);
    });
  }

  /** Removes all DOM event listeners. Idempotent. */
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    for (let i = 0; i < this.#unsubs.length; i++) {
      this.#unsubs[i]();
    }
    this.#unsubs.length = 0;
  }
}

/** Narrow host interface used to build interactive widget DOM callbacks. */
export interface CodeEditorWidgetWiringHost {
  readonly commandPalette: CommandPaletteController;
  readonly paletteModel: CommandPaletteModel;
  readonly contextMenu: ContextMenuController;
  readonly clipboard: ClipboardController;
  isDisposed(): boolean;
  getModel(): ITextModel | null;
  getSession(): CodeEditorModelSession | null;
  getOptions(): ComputedEditorOptions;
  focus(): void;
  revealRangeInCenter(range: Range): void;
  acceptSelectedSuggestion(): Promise<void>;
  navigateToPeekItem(item: PeekResultItem): void;
  syncInteractiveDOM(): void;
}

/** Builds the {@link EditorWidgetsHostCallbacks} table for a {@link CodeEditor}. */
export function createEditorWidgetsCallbacks(
  host: CodeEditorWidgetWiringHost,
): EditorWidgetsHostCallbacks {
  return {
    suggest: {
      onSelectIndex: (index) => {
        host.getSession()?.suggest.selectIndex(index);
      },
      onAcceptIndex: (index) => {
        host.getSession()?.suggest.selectIndex(index);
        void host.acceptSelectedSuggestion().then(() => {
          host.focus();
          host.syncInteractiveDOM();
        });
      },
    },
    signatureHelp: {
      onPrevOverload: () => {
        host.getSession()?.signatureHelp.prevSignature();
      },
      onNextOverload: () => {
        host.getSession()?.signatureHelp.nextSignature();
      },
    },
    find: {
      onSearchChange: (value) => {
        host.getSession()?.find.updateState({ searchString: value });
      },
      onReplaceChange: (value) => {
        host.getSession()?.find.updateState({ replaceString: value });
      },
      onToggleReplace: () => {
        const find = host.getSession()?.find;
        if (!find) return;
        find.updateState({
          isReplaceRevealed: !find.getState().isReplaceRevealed,
        });
      },
      onToggleMatchCase: () => {
        const find = host.getSession()?.find;
        if (!find) return;
        find.updateState({ matchCase: !find.getState().matchCase });
      },
      onToggleWholeWord: () => {
        const find = host.getSession()?.find;
        if (!find) return;
        find.updateState({ wholeWord: !find.getState().wholeWord });
      },
      onToggleRegex: () => {
        const find = host.getSession()?.find;
        if (!find) return;
        find.updateState({ isRegex: !find.getState().isRegex });
      },
      onTogglePreserveCase: () => {
        const find = host.getSession()?.find;
        if (!find) return;
        find.updateState({ preserveCase: !find.getState().preserveCase });
      },
      onToggleInSelection: () => {
        const find = host.getSession()?.find;
        if (!find) return;
        if (find.getState().searchScope !== null) {
          find.updateState({ searchScope: null });
        } else {
          const sel = host.getSession()?.cursor.getSelection();
          if (sel && !sel.isEmpty()) {
            find.updateState({ searchScope: [sel] });
          }
        }
      },
      onFindNext: () => {
        const session = host.getSession();
        if (!session) return;
        const match = session.find.findNext();
        if (match) {
          session.cursor.setSelection(match.range, "find");
          host.revealRangeInCenter(match.range);
        }
      },
      onFindPrevious: () => {
        const session = host.getSession();
        if (!session) return;
        const match = session.find.findPrevious();
        if (match) {
          session.cursor.setSelection(match.range, "find");
          host.revealRangeInCenter(match.range);
        }
      },
      onReplaceOne: () => {
        const session = host.getSession();
        if (!session) return;
        const next = session.find.replace();
        if (next) {
          session.cursor.setSelection(next.range, "find");
          host.revealRangeInCenter(next.range);
        }
      },
      onReplaceAll: () => {
        host.getSession()?.find.replaceAll();
      },
      onClose: () => {
        host.getSession()?.find.close();
        host.focus();
      },
    },
    commandPalette: {
      onQueryChange: (query) => {
        host.commandPalette.setQuery(query);
      },
      onSelectNext: () => {
        host.commandPalette.selectNext();
      },
      onSelectPrev: () => {
        host.commandPalette.selectPrev();
      },
      onAcceptSelected: () => {
        if (host.commandPalette.getState().selectedIndex < 0) return;
        // Restore focus before dispatch so actions opening Find, Rename or
        // another input keep their own focus when the action settles.
        host.focus();
        void host.commandPalette.acceptSelected().then(() => {
          host.syncInteractiveDOM();
        });
      },
      onAcceptIndex: (index) => {
        const st = host.commandPalette.getState();
        if (index >= 0 && index < st.items.length) {
          const id = st.items[index].id;
          host.commandPalette.close();
          host.focus();
          void Promise.resolve(host.paletteModel.execute(id)).then(() => {
            host.syncInteractiveDOM();
          });
        }
      },
      onClose: () => {
        host.commandPalette.close();
        host.focus();
      },
    },
    peek: {
      onSelectIndex: (index) => {
        host.getSession()?.peek.selectIndex(index);
      },
      onPrev: () => {
        host.getSession()?.peek.selectPrev();
      },
      onNext: () => {
        host.getSession()?.peek.selectNext();
      },
      onNavigate: (item) => {
        host.navigateToPeekItem(item);
      },
      onClose: () => {
        host.getSession()?.peek.close();
        host.focus();
      },
    },
    contextMenu: {
      onSelectIndex: (index) => {
        host.contextMenu.selectIndex(index);
      },
      onAcceptIndex: (index) => {
        host.focus();
        void host.contextMenu.acceptIndex(index).then(() => {
          host.syncInteractiveDOM();
        });
      },
      onClose: () => {
        host.contextMenu.close();
        host.focus();
      },
    },
    rename: {
      onInputChange: (value) => {
        host.getSession()?.rename.setInputValue(value);
      },
      onCommit: () => {
        void host
          .getSession()
          ?.rename.commit()
          .then(() => {
            host.focus();
            host.syncInteractiveDOM();
          });
      },
      onCancel: () => {
        host.getSession()?.rename.cancel();
        host.focus();
      },
    },
    codeActions: {
      onApplyIndex: (index) => {
        const actions = host.getSession()?.codeActions;
        if (!actions) return;
        void actions.applyAction(index).then(() => {
          host.focus();
          host.syncInteractiveDOM();
        });
      },
    },
  };
}
