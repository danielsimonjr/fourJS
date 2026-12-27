import type { Camera, Scene, Viewport } from "@fourjs/scene";
import {
  CanvasViewWidget,
  type CanvasViewWidgetOptions,
} from "./canvas-view.js";
import { requireFinite, requireNonNegative } from "./numbers.js";
import { UIWidget, type UIWidgetOptions } from "./widget.js";

/** Single-line editor. Selection offsets are UTF-16 indices on grapheme boundaries. */
export class TextInput extends UIWidget {
  #text: string;
  #anchor: number;
  #caret: number;
  readonly #segmenter = new Intl.Segmenter(undefined, {
    granularity: "grapheme",
  });
  constructor(options: UIWidgetOptions & { text?: string } = {}) {
    super({ focusable: true, role: "textbox", ...options });
    this.#text = (options.text ?? "").replace(/[\r\n]/g, "");
    this.#anchor = this.#caret = this.#text.length;
    this.addSubscription(
      this.on("keydown", (event) => {
        if (event.target !== this || this.disabled || !this.enabled) return;
        const { key, modifiers } = event;
        if (modifiers.alt || modifiers.ctrl || modifiers.meta) return;
        const points = this.#points(),
          i = points.indexOf(this.#caret);
        const previous = points[Math.max(0, i - 1)],
          next = points[Math.min(points.length - 1, i + 1)];
        if (key === "Backspace" || key === "Delete") {
          if (this.#caret === this.#anchor)
            this.#anchor = key === "Delete" ? next : previous;
          this.insert("");
        } else if (["Home", "End", "ArrowLeft", "ArrowRight"].includes(key)) {
          const position =
            key === "Home"
              ? 0
              : key === "End"
                ? this.#text.length
                : key === "ArrowLeft"
                  ? previous
                  : next;
          this.select(modifiers.shift ? this.#anchor : position, position);
        } else if (
          key.length > 0 &&
          [...this.#segmenter.segment(key)].length === 1
        ) {
          this.insert(key);
        } else return;
        event.preventDefault();
      }),
    );
  }
  #points() {
    return [
      ...Array.from(
        this.#segmenter.segment(this.#text),
        (entry) => entry.index,
      ),
      this.#text.length,
    ];
  }
  /** Current contents, without line terminators. */
  get text() {
    return this.#text;
  }
  /** Fixed end of the current selection. */
  get anchorIndex() {
    return this.#anchor;
  }
  /** Active end of the current selection. */
  get caretIndex() {
    return this.#caret;
  }
  /** Select a range, or place a collapsed caret at one boundary. */
  select(anchor: number, caret = anchor): void {
    const points = this.#points();
    if (!points.includes(anchor) || !points.includes(caret))
      throw new RangeError("Expected grapheme boundaries.");
    this.#anchor = anchor;
    this.#caret = caret;
    this.notifyContentChange();
  }
  /** Replace the selection with keyboard text or committed host input. */
  insert(text: string): void {
    if (this.disabled || !this.enabled || this.disposed) return;
    const lo = Math.min(this.#anchor, this.#caret),
      hi = Math.max(this.#anchor, this.#caret);
    const prefix = this.#text.slice(0, lo) + text.replace(/[\r\n]/g, "");
    this.#text = prefix + this.#text.slice(hi);
    this.#anchor = this.#caret =
      this.#points().find((index) => index >= prefix.length) ??
      this.#text.length;
    this.notifyContentChange();
  }
}

/** Vertical scrolling in logical pixels. The skin clips at the measured box. */
export class ScrollView extends UIWidget {
  #top = 0;
  #extent = 0;
  /** Current vertical offset. */
  get scrollTop() {
    return this.#top;
  }
  /** Maximum offset after the last layout pass. */
  get scrollExtent() {
    return this.#extent;
  }
  /** Feed a wheel or drag delta from the input surface. Returns the distance consumed. */
  scrollBy(delta: number): number {
    requireFinite("ScrollView", "delta", delta);
    if (this.disabled || !this.enabled || this.disposed) return 0;
    const before = this.#top;
    this.#top = Math.max(0, Math.min(this.#extent, before + delta));
    if (this.#top !== before) {
      this.arrange();
      this.notifyContentChange();
    }
    return this.#top - before;
  }
  /** Resolve overflow against the content box. */
  protected setExtent(height: number): void {
    this.#extent = Math.max(0, height - this.contentHeight);
    this.#top = Math.min(this.#top, this.#extent);
  }
  /** Stack children vertically and apply the current scroll offset. */
  override arrange(): void {
    const children = this.children.filter(
      (child) => child instanceof UIWidget && child.enabled,
    ) as UIWidget[];
    this.setExtent(
      children.reduce(
        (sum, child) => sum + child.measuredHeight + child.margin.vertical,
        0,
      ),
    );
    let top = this.padding.top - this.#top;
    for (const child of children) {
      child.applyLayout(
        this.padding.left + child.margin.left,
        top + child.margin.top,
      );
      top += child.measuredHeight + child.margin.vertical;
    }
  }
}

/** Data and interaction callbacks for a fixed-height list. */
export interface VirtualListOptions<T> extends UIWidgetOptions {
  /** Number of entries in the backing store. */
  count: number;
  /** Height in logical pixels. */
  rowHeight: number;
  /** Fetch a visible row on demand. */
  itemAt: (index: number) => T;
  /** Called when a row is activated. */
  onChoose?: (item: T, index: number) => void;
}

/** Lazily exposes only the visible slice to a skin, including partial edge rows. */
export class VirtualList<T> extends ScrollView {
  readonly #source: (index: number) => T;
  readonly #choose: VirtualListOptions<T>["onChoose"];
  /** Total row count. */
  readonly count: number;
  /** Fixed height of each row. */
  readonly rowHeight: number;
  #selected = -1;
  constructor(options: VirtualListOptions<T>) {
    super({ focusable: true, role: "listbox", ...options });
    if (
      !Number.isSafeInteger(options.count) ||
      options.count < 0 ||
      options.rowHeight <= 0 ||
      !Number.isFinite(options.count * options.rowHeight)
    )
      throw new RangeError(
        "Expected a nonnegative count and positive finite row height.",
      );
    this.count = options.count;
    this.rowHeight = options.rowHeight;
    this.#source = options.itemAt;
    this.#choose = options.onChoose;
    this.addSubscription(
      this.on("keydown", (event) => {
        if (
          event.target !== this ||
          !this.enabled ||
          this.disabled ||
          this.count === 0
        )
          return;
        if (event.key === "ArrowDown")
          this.select(Math.min(this.count - 1, this.#selected + 1));
        else if (event.key === "ArrowUp")
          this.select(Math.max(0, this.#selected - 1));
        else if (event.key === "Home") this.select(0);
        else if (event.key === "End") this.select(this.count - 1);
        else if (event.key === "Enter" && this.#selected >= 0)
          this.choose(this.#selected);
        else return;
        event.preventDefault();
      }),
    );
  }
  /** Selected index, or -1 before selection. */
  get selectedIndex() {
    return this.#selected;
  }
  /** Refresh the scroll range without materialising the backing store. */
  override arrange(): void {
    this.setExtent(this.count * this.rowHeight);
  }
  /** Return visible rows and their top positions in widget-local logical pixels. */
  rows() {
    const start = Math.floor(this.scrollTop / this.rowHeight);
    const stop = Math.min(
      this.count,
      Math.ceil((this.scrollTop + this.contentHeight) / this.rowHeight),
    );
    const rows = [];
    if (this.contentHeight > 0)
      for (let i = start; i < stop; i++)
        rows.push({
          index: i,
          top: this.padding.top + i * this.rowHeight - this.scrollTop,
          item: this.#source(i),
        });
    return rows;
  }
  /** Select an entry and scroll it into view. */
  select(index: number): void {
    if (!Number.isInteger(index) || index < 0 || index >= this.count)
      throw new RangeError("Invalid row index.");
    this.#selected = index;
    const top = index * this.rowHeight - this.scrollTop;
    const delta =
      top < 0 ? top : Math.max(0, top + this.rowHeight - this.contentHeight);
    if (!this.scrollBy(delta)) this.notifyContentChange();
  }
  /** Activate a row from pointer or keyboard input. */
  choose(index: number): void {
    if (this.disabled || !this.enabled || this.disposed) return;
    this.select(index);
    this.#choose?.(this.#source(index), index);
  }
}

/** Array-backed list, taking a shallow snapshot of its items. */
export class List<T> extends VirtualList<T> {
  constructor(
    options: Omit<VirtualListOptions<T>, "itemAt" | "count"> & {
      items: readonly T[];
    },
  ) {
    const items = options.items.slice();
    super({ ...options, count: items.length, itemAt: (index) => items[index] });
  }
}

/** Popup list. Show with open(), dismiss with Escape or by choosing an item. */
export class Menu<T> extends List<T> {
  constructor(options: ConstructorParameters<typeof List<T>>[0]) {
    super({ visible: false, role: "menu", ...options });
    this.addSubscription(
      this.on("keydown", (event) => {
        if (event.target === this && event.key === "Escape") {
          this.close();
          event.preventDefault();
        }
      }),
    );
  }
  /** Display and focus the menu. */
  open(): void {
    if (!this.disabled && this.enabled && !this.disposed) {
      this.visible = true;
      this.focus();
    }
  }
  /** Hide and release focus. */
  close(): void {
    this.visible = false;
    this.blur();
  }
  /** Dismiss after activation. */
  override choose(index: number): void {
    if (this.visible) {
      super.choose(index);
      this.close();
    }
  }
}

/** Tooltip text, visibility source and host-clock animation options. */
export interface TooltipOptions extends UIWidgetOptions {
  /** Follow hover and focus unless show overrides the target. */
  target?: UIWidget;
  /** Seconds before a hovered target opens the tooltip. */
  delaySeconds?: number;
  /** Time to reach full opacity after opening. Defaults to zero. */
  fadeInSec?: number;
  /** Text to render and announce. */
  text?: string;
  /** Explicit visibility. Omit for automatic hover and focus. */
  show?: boolean;
}

/** Tooltip driven by the host clock. No timer or per-frame listener is installed. */
export class Tooltip extends UIWidget {
  #elapsed = 0;
  readonly #target?: UIWidget;
  readonly #delay: number;
  readonly #fade: number;
  #opacity = 0;
  #show?: boolean;

  constructor(options: TooltipOptions) {
    super({ ...options, role: "tooltip", visible: false, interactive: false });
    this.#target = options.target;
    this.#delay = requireNonNegative(
      "Tooltip",
      "delaySeconds",
      options.delaySeconds ?? 0.5,
    );
    this.#fade = requireNonNegative(
      "Tooltip",
      "fadeInSec",
      options.fadeInSec ?? 0,
    );
    if (options.text !== undefined) this.text = options.text;
    this.show = options.show;
  }

  /** Text exposed to the skin and accessibility mirror. */
  get text(): string {
    return this.label ?? "";
  }

  set text(value: string) {
    if (value === this.label) return;
    this.label = value;
    this.notifyContentChange();
  }

  /** Explicit visibility, or undefined to resume automatic behavior. */
  get show(): boolean | undefined {
    return this.#show;
  }

  set show(value: boolean | undefined) {
    if (this.#show === value) return;
    this.#show = value;
    this.#elapsed = 0;
    this.advance(0);
  }

  /** Opacity for a skin, from zero to one. */
  get opacity(): number {
    return this.#opacity;
  }

  /** Advance by elapsed seconds from the application's display clock. */
  advance(seconds: number): void {
    requireNonNegative("Tooltip", "seconds", seconds);
    const target = this.#target;
    const automatic =
      target &&
      !target.disposed &&
      target.enabled &&
      target.visible &&
      !target.disabled &&
      (target.hovered || target.focused);
    const active = !this.disposed && (this.#show ?? automatic ?? false);
    this.#elapsed = active ? this.#elapsed + seconds : 0;
    const delay = this.#show ? 0 : this.#delay;
    const visible = active && this.#elapsed >= delay;
    const progress = this.#fade ? (this.#elapsed - delay) / this.#fade : 1;
    const opacity = visible ? Math.min(1, progress) : 0;
    if (visible !== this.visible || opacity !== this.#opacity) {
      this.visible = visible;
      this.#opacity = opacity;
      this.notifyContentChange();
    }
  }
}

/** A skin renders the embedded scene into a target sized by the measured widget. */
export class EmbeddedViewport extends CanvasViewWidget {
  /** Scene to draw in the private surface. */
  readonly scene: Scene;
  /** View camera. */
  readonly camera: Camera;
  constructor(
    options: CanvasViewWidgetOptions & { scene: Scene; camera: Camera },
  ) {
    super(options);
    this.scene = options.scene;
    this.camera = options.camera;
  }
  /** Pixel viewport on the backing target, absent for an empty box. */
  viewport(): Viewport | undefined {
    const width = this.pixelWidth,
      height = this.pixelHeight;
    if (width === 0 || height === 0) return undefined;
    return { id: this.id, camera: this.camera, x: 0, y: 0, width, height };
  }
}
