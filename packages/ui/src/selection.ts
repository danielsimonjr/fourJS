import type { Node } from "@fourjs/scene";
import { Button } from "./button.js";
import { Panel, type PanelOptions } from "./panel.js";
import { focusedWidget, type UIWidget } from "./widget.js";

/** A peer in an exclusive row. Selection belongs to the containing row. */
class Segment extends Button {
  #selected = false;

  override get checked(): boolean {
    return this.#selected;
  }

  /** Update the exposed state before the application receives activation. */
  mark(selected: boolean, reachable: boolean): void {
    this.accessibility = {
      ...this.accessibility,
      tabIndex: reachable ? 0 : -1,
    };
    this.captureState();
    this.#selected = selected;
    this.publishState();
  }
}

/** Construction options for a single-choice row or column. */
export interface OptionGroupOptions extends PanelOptions {
  /** Unique labels, in presentation order. */
  options: readonly string[];
  /** Optional initial choice. Omit for an unselected row. */
  selected?: string;
  /** Width of each control in logical pixels. */
  optionWidth?: number;
  /** Height of each control in logical pixels. */
  optionHeight?: number;
  /** Called once per selection change, including programmatic changes. */
  onChange?: (value: string) => void;
}

/** Single selection with roving focus, arrow keys and Home/End. */
export class OptionGroup extends Panel {
  readonly #names: readonly string[];
  readonly #items: Segment[];
  readonly #change?: (value: string) => void;
  #index: number;

  constructor(options: OptionGroupOptions) {
    const names = [...options.options];
    if (new Set(names).size !== names.length) {
      throw new RangeError("Option names must be unique.");
    }
    super({
      interactive: false,
      role: "radiogroup",
      layout: { type: "stack" },
      ...options,
    });
    this.#names = names;
    this.#change = options.onChange;
    this.#index = -1;
    if (options.selected !== undefined) {
      this.#index = this.#lookup(options.selected);
    }
    this.#items = names.map((name, i) => {
      const button = new Segment({
        label: name,
        role: this.role === "tablist" ? "tab" : "radio",
        width: options.optionWidth ?? 96,
        height: options.optionHeight ?? 32,
      });
      button.on("uiactivate", () => {
        if (!this.disabled && this.enabled) this.selected = name;
      });
      button.on("keydown", (event) => {
        if (
          event.target !== button ||
          this.disabled ||
          !this.enabled ||
          event.modifiers.alt ||
          event.modifiers.ctrl ||
          event.modifiers.meta
        ) {
          return;
        }
        if (this.#navigate(event.key, i)) event.preventDefault();
      });
      this.addSubscription(
        button.on("uistatechange", ({ current, previous }) => {
          if (current.disabled !== previous.disabled) this.#sync();
        }),
      );
      this.add(button);
      return button;
    });
    this.addSubscription(
      this.on("uistatechange", ({ current, previous }) => {
        if (current.disabled !== previous.disabled) this.#sync();
      }),
    );
    this.#sync();
  }

  /** Individual controls for skins, custom content and disabled options. */
  get buttons(): readonly Button[] {
    return this.#items;
  }

  /** Current name or null before the first selection. */
  get selected(): string | null {
    return this.#names[this.#index] ?? null;
  }

  set selected(name: string) {
    const index = this.#lookup(name);
    if (this.disposed || index === this.#index) return;
    this.#index = index;
    this.#sync();
    this.notifyContentChange();
    this.#change?.(name);
  }

  #lookup(name: string): number {
    const index = this.#names.indexOf(name);
    if (index < 0) throw new RangeError("Unknown option: " + name);
    return index;
  }

  #sync(): void {
    const available = (item: Button) =>
      !item.disabled && item.visible && item.enabled;
    const focus =
      this.#index >= 0 && available(this.#items[this.#index])
        ? this.#index
        : this.#items.findIndex(available);
    for (const [i, item] of this.#items.entries()) {
      item.mark(i === this.#index, !this.disabled && i === focus);
    }
  }

  #navigate(key: string, index: number): boolean {
    const n = this.#items.length;
    const reverse = key === "ArrowLeft" || key === "ArrowUp" || key === "End";
    if (key === "Home") index = -1;
    else if (key === "End") index = n;
    else if (!reverse && key !== "ArrowRight" && key !== "ArrowDown") {
      return false;
    }
    for (let i = 0; i < n; i++) {
      index = (index + (reverse ? -1 : 1) + n) % n;
      const item = this.#items[index];
      if (item.disabled || !item.enabled || !item.visible) continue;
      item.focus();
      this.selected = this.#names[index];
      break;
    }
    return true;
  }

  /** Release the buttons owned by this group. */
  override dispose(): void {
    for (const item of this.#items) item.dispose();
    super.dispose();
  }
}

/** Named panes and selection configuration for Tabs. */
export interface TabsOptions extends PanelOptions {
  /** Widgets stay mounted between selections and belong to the caller. */
  contents: Readonly<Record<string, UIWidget>>;
  /** Initial pane. Defaults to the first name. */
  activeTab?: string;
  /** Custom dimensions and layout for the tab strip. */
  strip?: Omit<OptionGroupOptions, "options" | "selected" | "onChange">;
  /** Called after visibility and focus have been updated. */
  onChange?: (name: string) => void;
}

/** Persistent panes with an exclusive, keyboard-navigable tab strip. */
export class Tabs extends Panel {
  /** Tab buttons in the order of the supplied pane names. */
  readonly strip: OptionGroup;
  readonly #panes = new Map<string, Panel>();

  constructor(options: TabsOptions) {
    const names = Object.keys(options.contents);
    if (!names.length) throw new RangeError("Tabs require a pane.");
    if (new Set(Object.values(options.contents)).size !== names.length) {
      throw new RangeError("Each pane needs a separate widget.");
    }
    const active = options.activeTab ?? names[0];
    super({
      interactive: false,
      layout: { type: "flex", direction: "column", align: "stretch" },
      ...options,
    });
    this.strip = new OptionGroup({
      ...options.strip,
      role: "tablist",
      options: names,
      selected: active,
      onChange: (name) => {
        this.#show(name);
        this.notifyContentChange();
        options.onChange?.(name);
      },
    });
    this.add(this.strip);
    for (const name of names) {
      const panel = new Panel({
        interactive: false,
        role: "tabpanel",
        label: name,
        grow: 1,
      });
      panel.add(options.contents[name]);
      this.#panes.set(name, panel);
      this.add(panel);
    }
    this.#show(active);
  }

  /** The selected key. Setting it keeps every other pane's state intact. */
  get activeTab(): string {
    return this.strip.selected!;
  }

  set activeTab(name: string) {
    this.strip.selected = name;
  }

  #show(name: string): void {
    let index = 0;
    let button = 0;
    const focused = focusedWidget(this);
    let transfer = focused?.parent === this.strip;
    for (const [key, panel] of this.#panes) {
      const active = name === key;
      if (active) button = index;
      else if (panel.enabled) {
        let node: Node | null = focused;
        while (node && node !== panel) node = node.parent;
        if (node === panel) transfer = true;
      }
      panel.enabled = panel.visible = active;
      index++;
    }
    if (transfer) this.strip.buttons[button].focus();
  }

  /** Release internal panels without disposing the supplied widgets. */
  override dispose(): void {
    this.strip.dispose();
    for (const panel of this.#panes.values()) {
      if (panel.children.length) panel.remove(...panel.children);
      panel.dispose();
    }
    super.dispose();
  }
}
