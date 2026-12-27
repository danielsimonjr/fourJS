import type { Unsubscribe } from "@fourjs/core";
import { buildPropagationPath, type SceneKeyEvent } from "@fourjs/input";
import {
  beginOwnedTransformWrite,
  endOwnedTransformWrite,
  type Node,
} from "@fourjs/scene";

import { Button } from "./button.js";
import { TextInput } from "./controls.js";
import { topMostZIndex } from "./floating-window.js";
import { collectFocusOrder } from "./keyboard.js";
import { Label } from "./label.js";
import { Panel, type PanelOptions } from "./panel.js";
import { focusedWidget, UIWidget } from "./widget.js";

/** Backdrop geometry, centered content and dismissal policy for a modal. */
export interface ModalOptions extends PanelOptions {
  /** Options for the centered panel inside the backdrop. */
  content?: PanelOptions;
  /** Color hint for the backdrop skin. Defaults to half-transparent black. */
  backgroundColor?: string;
  /** Ask the backdrop skin to blur the underlying scene. */
  blurBackground?: boolean;
  /** Dismiss on a press outside the content panel. Default false. */
  clickBackgroundToClose?: boolean;
  /** Dismiss on Escape. Default true. */
  closeOnEscape?: boolean;
  /** Called once on each transition from open to closed. */
  onClose?: () => void;
}

// Each input root has an independent stack. Only its top dialog traps input.
const stacks = new WeakMap<Node, Modal[]>();

function inside(parent: Node, node: Node | null): boolean {
  for (let current = node; current; current = current.parent) {
    if (current === parent) return true;
  }
  return false;
}

function plainKey(event: SceneKeyEvent): boolean {
  const { alt, ctrl, meta } = event.modifiers;
  return !alt && !ctrl && !meta;
}

/**
 * A retained overlay. Add it to an absolute panel, give the backdrop a size,
 * add widgets to content and call open(). Tab wraps within the content.
 * Attach separate skins to the overlay and content to draw the two layers.
 * The application owns any children it adds.
 */
export class Modal extends Panel {
  /** Centered surface for the dialog's controls. */
  readonly content: Panel;
  readonly #surface = new Panel();
  /** Tint exposed to the backdrop skin. */
  readonly backgroundColor: string;
  /** Whether the skin should blur behind the overlay. */
  readonly blurBackground: boolean;
  /** Whether a direct backdrop press dismisses the modal. */
  clickBackgroundToClose: boolean;
  /** Whether Escape dismisses the modal. */
  closeOnEscape: boolean;
  readonly #onClose?: () => void;
  readonly #guards: Unsubscribe[] = [];
  #root: Node | null = null;
  #previous: UIWidget | null = null;

  constructor(options: ModalOptions = {}) {
    super({ role: "dialog", ...options, visible: false, focusable: true });
    this.backgroundColor = options.backgroundColor ?? "rgba(0,0,0,.5)";
    this.blurBackground = options.blurBackground ?? false;
    this.clickBackgroundToClose = options.clickBackgroundToClose ?? false;
    this.closeOnEscape = options.closeOnEscape ?? true;
    this.#onClose = options.onClose;
    this.content = new Panel({
      interactive: false,
      anchor: [0.5, 0.5],
      pivot: [0.5, 0.5],
      ...options.content,
    });
    // A blank patch of the panel still blocks the backdrop. The picker's
    // stable tie break favors controls before this coplanar surface.
    this.add(this.content, this.#surface);
    beginOwnedTransformWrite();
    try {
      this.content.position.z = 0.001;
      this.#surface.position.z = 0.001;
    } finally {
      endOwnedTransformWrite();
    }
    this.addSubscription(this.on("removed", () => this.close()));
    this.addSubscription(
      this.on("added", () => {
        if (!this.closed) this.close();
      }),
    );
  }

  /** Keep the inner surface aligned with the content's measured box. */
  override arrange(): void {
    super.arrange();
    const c = this.content;
    this.#surface.setMeasuredSize(c.measuredWidth, c.measuredHeight);
    this.#surface.applyLayout(c.layoutLeft, c.layoutTop);
  }

  /** True until opened and after dismissal. */
  get closed(): boolean {
    return this.#root === null;
  }

  /** Capture input for this root and enter the first available control. */
  open(): void {
    if (this.disposed || this.disabled || !this.enabled || !this.closed) {
      return;
    }
    const path = buildPropagationPath(this);
    const root = path[0];
    for (const ancestor of path.slice(0, -1)) {
      this.#guards.push(ancestor.on("removed", () => this.close()));
    }
    const stack = stacks.get(root) ?? [];
    stacks.set(root, stack);
    stack.push(this);
    this.#root = root;
    this.#previous = focusedWidget(this);
    beginOwnedTransformWrite();
    try {
      this.position.z = topMostZIndex() * 0.01;
    } finally {
      endOwnedTransformWrite();
    }
    this.visible = true;
    this.#guards.push(
      root.on("capture:keydown", (e) => {
        if (stack.at(-1) !== this) return;
        if (plainKey(e) && e.key === "Tab") {
          this.#tab(e.modifiers.shift);
        } else if (plainKey(e) && e.key === "Escape" && this.closeOnEscape) {
          this.close();
        } else if (inside(this, e.target)) {
          return;
        }
        e.preventDefault();
        e.stopPropagation();
      }),
      root.on("capture:pointerdown", (e) => {
        if (stack.at(-1) !== this || inside(this.content, e.target)) return;
        e.stopPropagation();
        if (this.clickBackgroundToClose && e.target === this) this.close();
      }),
      root.on("capture:click", (e) => {
        if (stack.at(-1) === this && !inside(this.content, e.target))
          e.stopPropagation();
      }),
    );
    this.#tab(false);
  }

  #tab(backwards: boolean): void {
    const order = collectFocusOrder(this.content);
    const current = focusedWidget(this);
    const from = current ? order.indexOf(current) : -1;
    const next = from + (backwards ? -1 : 1);
    if (!order.length) this.focus();
    else if (next < 0) order[order.length - 1].focus();
    else order[next % order.length].focus();
  }

  /** Hide the overlay, release root listeners and restore the prior focus. */
  close(): void {
    const root = this.#root;
    if (!root) return;
    const stack = stacks.get(root)!;
    const index = stack.indexOf(this);
    const above = stack[index + 1];
    const previous = this.#previous;
    if (above) above.#previous = previous;
    stack.splice(index, 1);
    if (!stack.length) stacks.delete(root);
    this.#previous = null;
    this.#root = null;
    this.visible = false;
    for (const off of this.#guards) off();
    this.#guards.length = 0;
    const current = focusedWidget(root);
    if (current && inside(this, current)) current.blur();
    if (!above && previous && inside(root, previous)) previous.focus();
    this.#onClose?.();
  }

  /** Release the backdrop and its panel, leaving user controls intact. */
  override dispose(): void {
    super.dispose();
    this.content.dispose();
    this.#surface.dispose();
    this.close();
  }
}

/** Prompt, candidates and interaction options for a one-shot selection. */
export interface ChoiceDialogOptions extends ModalOptions {
  /** Accessible name and visible prompt. */
  label: string;
  /** Choices in display order. Duplicate strings retain separate rows. */
  options: readonly string[];
  /** Include a focused, single-line substring filter. */
  showTextFilter?: boolean;
  /** Wrap arrow navigation at either end. Default false. */
  cyclicalNav?: boolean;
  /** Number of rows visible at once. Default eight. */
  visibleRows?: number;
  /** Color hint for the selected row's skin. */
  selectedColor?: string;
  /** Called on confirmation with the value and original array index. */
  onChoose?: (value: string, index: number) => void;
}

// TextInput has no change event. Watch committed edits without claiming its
// skin slot, so host input and keyboard editing share the same filter path.
class ChoiceFilter extends TextInput {
  readonly #changed: (query: string) => void;

  constructor(changed: (query: string) => void) {
    super({ height: 32, label: "Filter options" });
    this.#changed = changed;
  }

  override insert(text: string): void {
    const before = this.text;
    super.insert(text);
    if (this.text !== before) this.#changed(this.text);
  }
}

class ChoiceRow extends Button {
  #selected = false;

  override get checked(): boolean {
    return this.#selected;
  }

  highlight(selected: boolean): void {
    if (selected === this.#selected) return;
    this.captureState();
    this.#selected = selected;
    this.publishState();
  }
}

/**
 * Select one string, or cancel. Arrow keys move the highlight without
 * taking focus away from the filter. A skin can read each button's checked
 * state to paint the highlight. Only the current page participates in
 * layout, picking and focus traversal.
 */
export class ChoiceDialog extends Modal {
  /** Text above the filter and options. */
  readonly prompt: Label;
  /** Optional editor. Use insert() to commit text from a host surface. */
  readonly filter: TextInput | null;
  /** Container for the option buttons. */
  readonly optionsContainer = new Panel({
    role: "listbox",
    interactive: false,
    layout: { type: "stack", direction: "column", align: "stretch" },
  });
  /** Visible only when choices extend past the current page. */
  readonly previousPage = new Button({ label: "Previous page", height: 28 });
  readonly nextPage = new Button({ label: "Next page", height: 28 });
  /** Selection color exposed to the skin. */
  readonly selectedColor: string;
  /** Settles once with the chosen string, or null on every dismissal path. */
  readonly result: Promise<string | null>;
  readonly #options: readonly string[];
  readonly #rows: ChoiceRow[];
  readonly #labels: Label[] = [];
  readonly #visibleRows: number;
  readonly #cyclical: boolean;
  readonly #onChoose?: (value: string, index: number) => void;
  #resolve!: (value: string | null) => void;
  #done = false;
  #matches: number[] = [];
  #selected = -1;
  #first = 0;

  constructor(options: ChoiceDialogOptions) {
    super({
      ...options,
      content: {
        width: 280,
        padding: 12,
        layout: { type: "stack", direction: "column", align: "stretch" },
        ...options.content,
      },
    });
    this.#visibleRows = options.visibleRows ?? 8;
    if (!Number.isSafeInteger(this.#visibleRows) || this.#visibleRows < 1)
      throw new RangeError("visibleRows must be a positive integer.");
    this.#cyclical = options.cyclicalNav ?? false;
    this.selectedColor = options.selectedColor ?? "#f5f5f5";
    this.#onChoose = options.onChoose;
    this.#options = options.options.slice();
    this.result = new Promise<string | null>((resolve) => {
      this.#resolve = resolve;
    });
    this.prompt = new Label({ text: options.label, height: 32 });
    this.content.add(this.prompt);
    this.filter = options.showTextFilter
      ? new ChoiceFilter((query) => this.#filter(query))
      : null;
    if (this.filter) this.content.add(this.filter);
    this.content.add(this.optionsContainer, this.previousPage, this.nextPage);
    this.addSubscription(
      this.previousPage.on("uiactivate", () => {
        this.select(Math.max(0, this.#first - this.#visibleRows));
      }),
    );
    this.addSubscription(
      this.nextPage.on("uiactivate", () => {
        const end = this.#first + this.#visibleRows * 2 - 1;
        this.select(Math.min(end, this.#matches.length - 1));
      }),
    );
    this.#rows = this.#options.map((value, index) => {
      const row = new ChoiceRow({ label: value, role: "option", height: 28 });
      const label = new Label({ text: value, interactive: false });
      this.#labels.push(label);
      row.add(label);
      this.optionsContainer.add(row);
      const highlight = () => this.select(this.#matches.indexOf(index));
      this.addSubscription(row.on("pointerenter", highlight));
      this.addSubscription(row.on("focus", highlight));
      this.addSubscription(
        row.on("uiactivate", () => {
          if (highlight()) this.confirm();
        }),
      );
      return row;
    });
    this.#filter("");
    this.addSubscription(this.on("keydown", (e) => this.#key(e)));
  }

  /** Buttons in original order, including rows hidden by the filter. */
  get buttons(): readonly Button[] {
    return this.#rows;
  }

  /** Labels in original order for assigning text atlases and skins. */
  get optionLabels(): readonly Label[] {
    return this.#labels;
  }

  /** Index in the original options array, or -1 when nothing matches. */
  get selectedIndex(): number {
    return this.#matches[this.#selected] ?? -1;
  }

  /** Values in filter order, including matches outside the visible rows. */
  get matches(): readonly string[] {
    return this.#matches.map((index) => this.#options[index]);
  }

  #filter(query: string): void {
    const term = query.toLocaleLowerCase();
    this.#matches = [];
    this.#options.forEach((value, i) => {
      if (value.toLocaleLowerCase().includes(term)) this.#matches.push(i);
      else {
        const row = this.#rows[i];
        row.enabled = false;
        row.visible = false;
        row.highlight(false);
      }
    });
    this.#first = 0;
    this.#selected = this.#matches.length ? 0 : -1;
    this.#refresh();
    if (!this.closed) this.filter?.focus();
  }

  #refresh(): void {
    const end = this.#first + this.#visibleRows;
    this.#matches.forEach((index, i) => {
      const button = this.#rows[index];
      button.enabled = i >= this.#first && i < end;
      button.visible = button.enabled;
      button.highlight(i === this.#selected);
    });
    this.previousPage.enabled = this.previousPage.visible = this.#first > 0;
    this.nextPage.enabled = this.nextPage.visible = end < this.#matches.length;
    this.layout();
    this.notifyContentChange();
  }

  /** Highlight a filtered index and reveal it. Return false for no match. */
  select(index: number): boolean {
    if (this.closed || this.disabled || !this.enabled) return false;
    const count = this.#matches.length;
    if (!Number.isInteger(index) || index < 0 || index >= count) return false;
    if (this.#selected !== index) {
      this.#selected = index;
      this.#first = Math.min(this.#first, index);
      this.#first = Math.max(this.#first, index + 1 - this.#visibleRows);
      this.#refresh();
      if (!this.filter?.focused) this.#rows[this.selectedIndex].focus();
    }
    return true;
  }

  #key(event: SceneKeyEvent): void {
    if (this.closed || !plainKey(event) || event.defaultPrevented) return;
    const { key } = event;
    if (key === "Enter" && !event.repeat) {
      if (!this.confirm()) return;
    } else if (key === "ArrowUp" || key === "ArrowDown") {
      const count = this.#matches.length;
      const next = this.#selected + (key === "ArrowUp" ? -1 : 1);
      if (!count) return;
      const index = this.#cyclical ? (next + count) % count : next;
      if (!this.select(index)) return;
    } else return;
    event.stopPropagation();
    event.preventDefault();
  }

  /** Open once. A settled dialog cannot be reopened. */
  override open(): void {
    if (!this.#done) super.open();
  }

  /** Accept the highlight. An empty result set leaves the dialog open. */
  confirm(): boolean {
    const index = this.selectedIndex;
    if (this.closed || this.disabled || !this.enabled || index < 0) {
      return false;
    }
    const value = this.#options[index];
    this.#done = true;
    this.#resolve(value);
    super.close();
    this.#onChoose?.(value, index);
    return true;
  }

  /** Cancel without choosing a value, including before the first open. */
  override close(): void {
    if (this.#done) return;
    this.#done = true;
    this.#resolve(null);
    super.close();
  }

  /** Cancel and release all controls created by the dialog. */
  override dispose(): void {
    super.dispose();
    this.prompt.dispose();
    this.filter?.dispose();
    this.optionsContainer.dispose();
    this.previousPage.dispose();
    this.nextPage.dispose();
    for (const row of this.#rows) row.dispose();
    for (const label of this.#labels) label.dispose();
  }
}

/** A choice result with synchronous access to the mounted dialog. */
export interface ChoicePromise extends Promise<string | null> {
  /** The mounted controls, available for skinning and host input. */
  readonly dialog: ChoiceDialog;
  /** Dismiss and resolve with null. Safe after completion. */
  cancel(): void;
}

/**
 * Mount a one-shot dialog, defaulting to the overlay's requested dimensions.
 * The promise settles after disposal and removal. Use cancel() on shutdown.
 */
export function choose(
  parent: Node,
  options: ChoiceDialogOptions,
): ChoicePromise {
  const layer = parent instanceof UIWidget ? parent : null;
  const dialog = new ChoiceDialog({
    width: layer?.width,
    height: layer?.height,
    ...options,
  });
  parent.add(dialog);
  dialog.open();
  if (dialog.closed) dialog.close();
  const result = dialog.result.then((value) => {
    dialog.dispose();
    dialog.parent?.remove(dialog);
    return value;
  });
  return Object.assign(result, { dialog, cancel: () => dialog.close() });
}
