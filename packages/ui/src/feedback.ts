/** Retained content for headers, notifications and asynchronous results. */
import { Button } from "./button.js";
import { ScrollView } from "./controls.js";
import { Label } from "./label.js";
import { requireNonNegative } from "./numbers.js";
import { Panel, type PanelOptions } from "./panel.js";
import type { UIWidget } from "./widget.js";

/** Text becomes a Label. Supplied widgets remain owned by the caller. */
export type FeedbackContent = string | UIWidget;

function widgetFor(content: FeedbackContent): UIWidget {
  return typeof content === "string"
    ? new Label({ text: content, label: content })
    : content;
}

/** Options for a header that can pin to the top of its scroll viewport. */
export interface BannerOptions extends PanelOptions {
  /** Initial child. Add more children with the usual Panel API. */
  content?: FeedbackContent;
  /** Pin when scrolling past the header. Defaults to false. */
  sticky?: boolean;
}

/** A header panel that keeps its space in a ScrollView even when pinned. */
export class Banner extends Panel {
  #sticky: boolean;

  /** Applies to a direct ScrollView child on the next arrangement. */
  get sticky(): boolean {
    return this.#sticky;
  }

  set sticky(value: boolean) {
    if (value === this.#sticky) return;
    this.#sticky = value;
    this.markUiDirty(true);
  }

  constructor(options: BannerOptions = {}) {
    super({ interactive: false, role: "banner", ...options });
    this.#sticky = options.sticky ?? false;
    const { content } = options;
    if (content !== undefined) {
      const child = widgetFor(content);
      this.add(child);
      if (typeof content === "string") {
        this.addSubscription(() => child.dispose());
      }
    }
  }

  /** Clamp only the vertical origin, preserving the parent's inset. */
  override applyLayout(left: number, top: number): void {
    if (this.sticky && this.parent instanceof ScrollView) {
      top = Math.max(top, this.parent.padding.top + this.margin.top);
    }
    super.applyLayout(left, top);
  }
}

/** A notification's contents, dismissal policy and layout. */
export interface MessageOptions extends PanelOptions {
  /** Text or a widget subtree, such as a label and an undo action. */
  message: FeedbackContent;
  /** Dismiss button content. Defaults to ×. Pass null to omit the button. */
  closer?: FeedbackContent | null;
  /** Seconds before the fade starts. Zero or omitted keeps the row open. */
  durationSec?: number;
  /** Runs once after dismissal, when the row has left its board. */
  onClose?: () => void;
}

/** One independent notification. A skin can read opacity during the fade. */
export class BoardMessage extends Panel {
  /** The message body. */
  readonly content: UIWidget;
  /** Keyboard and pointer dismissal target, if enabled. */
  readonly closerButton: Button | null;
  readonly #onClose: MessageOptions["onClose"];
  readonly #fadeOutSec: number;
  #remaining: number;
  #fadeRemaining: number;

  constructor(options: MessageOptions, fadeOutSec = 0.3) {
    super({
      interactive: false,
      role: "status",
      ...options,
      layout: { type: "stack", align: "center", gap: 8, ...options.layout },
    });
    const { message, closer = "×", durationSec = 0, onClose } = options;
    requireNonNegative("BoardMessage", "durationSec", durationSec);
    requireNonNegative("BoardMessage", "fadeOutSec", fadeOutSec);
    this.#remaining = durationSec || Infinity;
    this.#fadeRemaining = fadeOutSec;
    this.#fadeOutSec = fadeOutSec;
    this.#onClose = onClose;
    this.content = widgetFor(message);
    this.add(this.content);
    if (typeof message === "string") {
      this.addSubscription(() => this.content.dispose());
    }
    if (closer === null) {
      this.closerButton = null;
      return;
    }
    const button = new Button({
      role: "button",
      label: "Dismiss",
      minWidth: 24,
      minHeight: 24,
    });
    const icon = widgetFor(closer);
    button.add(icon);
    this.closerButton = button;
    this.add(button);
    this.addSubscription(button.on("uiactivate", () => this.dismiss()));
    this.addSubscription(() => button.dispose());
    if (typeof closer === "string") this.addSubscription(() => icon.dispose());
  }

  /** True when the row has finished fading or has been disposed. */
  get closed(): boolean {
    return this.disposed;
  }

  /** Begin fading now. Repeated calls never restart the timer. */
  dismiss(): void {
    if (this.closed || this.#remaining === 0) return;
    this.#remaining = 0;
    if (this.closerButton) this.closerButton.disabled = true;
    if (this.#fadeOutSec === 0) this.#finish();
  }

  /** Consume elapsed time, including the part past the expiry boundary. */
  advance(seconds: number): void {
    requireNonNegative("BoardMessage", "seconds", seconds);
    if (this.closed || seconds === 0) return;
    if (seconds < this.#remaining) {
      this.#remaining -= seconds;
      return;
    }
    const elapsed = seconds - this.#remaining;
    this.dismiss();
    if (this.closed || elapsed === 0) return;
    this.#fadeRemaining -= elapsed;
    if (this.#fadeRemaining <= 0) {
      this.#finish();
      return;
    }
    this.opacity = this.#fadeRemaining / this.#fadeOutSec;
    this.notifyContentChange();
  }

  #finish(): void {
    this.opacity = 0;
    this.dispose();
    this.#onClose?.();
  }

  /** Remove the row immediately without firing the dismissal callback. */
  override dispose(): void {
    super.dispose();
    this.parent?.remove(this);
  }
}

/** Placement and transition defaults for a stack of notifications. */
export interface MessageBoardOptions extends PanelOptions {
  /** Anchors to the top or bottom center of an absolute parent. */
  placement?: "top" | "bottom";
  /** Fade length in seconds, default 0.3. Use zero for reduced motion. */
  fadeOutSec?: number;
}

/** A stack advanced explicitly by the application's clock. */
export class MessageBoard extends Panel {
  readonly #fadeOutSec: number;

  constructor(options: MessageBoardOptions = {}) {
    const edge = options.placement === "bottom" ? 1 : 0;
    super({
      interactive: false,
      role: "log",
      anchor: [0.5, edge],
      pivot: [0.5, edge],
      ...options,
      layout: { type: "stack", direction: "column", gap: 4, ...options.layout },
    });
    this.#fadeOutSec = requireNonNegative(
      "MessageBoard",
      "fadeOutSec",
      options.fadeOutSec ?? 0.3,
    );
    this.addSubscription(
      this.on("childremoved", ({ node }) => {
        if (node instanceof BoardMessage) this.notifyContentChange();
      }),
    );
  }

  /** Attach a new notification and return its individual dismissal handle. */
  show(options: MessageOptions): BoardMessage {
    if (this.disposed) throw new Error("MessageBoard is disposed");
    const row = new BoardMessage(options, this.#fadeOutSec);
    this.add(row);
    this.notifyContentChange();
    return row;
  }

  /** Advance only rows present at tick start, even if callbacks add more. */
  advance(seconds: number): void {
    requireNonNegative("MessageBoard", "seconds", seconds);
    for (const child of [...this.children]) {
      if (child instanceof BoardMessage && child.parent === this) {
        child.advance(seconds);
      }
    }
  }

  /** Release all remaining notifications without invoking onClose. */
  override dispose(): void {
    super.dispose();
    for (const child of [...this.children]) {
      if (child instanceof BoardMessage) child.dispose();
    }
  }
}

/** Outcome of the latest request, separate from the widget's input state. */
export type AwaitState<T> =
  | { readonly status: "pending" }
  | { readonly status: "fulfilled"; readonly value: T }
  | { readonly status: "rejected"; readonly reason: unknown };

/** Content shown while a promise is pending and when it settles. */
export interface AwaitOptions<T> extends PanelOptions {
  /** Initial request. */
  value: PromiseLike<T>;
  /** Placeholder, omitted for an empty panel while pending. */
  loading?: FeedbackContent;
  /** Build the body for a successful result. */
  render: (value: T) => FeedbackContent;
  /** Optional fallback for a rejection or renderer failure. */
  onError?: (reason: unknown) => FeedbackContent;
}

/** Display the most recent request only, even when responses race. */
export class Await<T> extends Panel {
  readonly #render: AwaitOptions<T>["render"];
  readonly #onError: AwaitOptions<T>["onError"];
  readonly #loading: AwaitOptions<T>["loading"];
  #result: AwaitState<T> = { status: "pending" };
  #content: UIWidget | null = null;
  #ownsContent = false;
  #generation = 0;
  #settled: Promise<void>;

  constructor(options: AwaitOptions<T>) {
    super({ interactive: false, role: "status", ...options });
    this.#render = options.render;
    this.#onError = options.onError;
    this.#loading = options.loading;
    this.#settled = this.#load(options.value, this.#generation);
    this.#replace(this.#loading);
  }

  /** The latest request's state, including the original value or reason. */
  get result(): AwaitState<T> {
    return this.#result;
  }

  /** Current display phase. */
  get status(): AwaitState<T>["status"] {
    return this.#result.status;
  }

  /** Current child, or null when this phase has no content. */
  get content(): UIWidget | null {
    return this.#content;
  }

  /** Resolves after the current request has been handled. */
  get settled(): Promise<void> {
    return this.#settled;
  }

  /** Restart with fresh input. Any earlier request can no longer update UI. */
  setValue(value: PromiseLike<T>): Promise<void> {
    if (this.disposed) throw new Error("Await is disposed");
    const settled = this.#load(value, ++this.#generation);
    this.#settled = settled;
    this.#result = { status: "pending" };
    this.#replace(this.#loading);
    return settled;
  }

  async #load(value: PromiseLike<T>, generation: number): Promise<void> {
    let result: AwaitState<T>;
    let content: FeedbackContent | undefined;
    try {
      const data = await value;
      if (generation !== this.#generation) return;
      result = { status: "fulfilled", value: data };
      content = this.#render(data);
    } catch (reason) {
      if (generation !== this.#generation) return;
      result = { status: "rejected", reason };
      content = this.#onError?.(reason);
    }
    // A renderer can itself call setValue or dispose.
    if (generation !== this.#generation) return;
    this.#result = result;
    this.#replace(content);
  }

  #replace(content: FeedbackContent | undefined): void {
    const child = content === undefined ? null : widgetFor(content);
    if (child !== this.#content) {
      if (this.#content) {
        if (this.#ownsContent) this.#content.dispose();
        this.remove(this.#content);
      }
      this.#content = child;
      this.#ownsContent = typeof content === "string";
      if (child) this.add(child);
    }
    this.notifyContentChange();
  }

  /** Ignore outstanding requests and release any internally created label. */
  override dispose(): void {
    if (this.disposed) return;
    this.#generation++;
    super.dispose();
    this.#replace(undefined);
  }
}
