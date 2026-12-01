import {
  ParameterInspector,
  type ParameterElement,
} from "./inspector-parameters.js";

/** Severity of an application or renderer diagnostic. */
export type InspectorLogLevel = "info" | "warn" | "error";

interface LogRow {
  level: InspectorLogLevel;
  message: string;
  element: ParameterElement;
  badge: ParameterElement;
  repeats: number;
}

/** A searchable console for application and renderer messages. Consecutive repeats share one row. */
export class ConsoleInspector {
  readonly #panel: ParameterElement;
  readonly #log: ParameterElement;
  readonly #controls: ParameterInspector;
  readonly #status: ParameterElement;
  readonly #rows: LogRow[] = [];
  readonly #enabled = { info: true, warn: true, error: true };
  #filter = "";
  #active = true;
  #disposed = false;
  #warnings = 0;
  #errors = 0;

  constructor(
    host: ParameterElement,
    private readonly writeText?: (text: string) => void | Promise<void>,
  ) {
    const doc = host.ownerDocument;
    this.#panel = doc.createElement("section");
    this.#controls = new ParameterInspector(this.#panel, "Console");
    this.#controls.addText(
      "Filter",
      () => this.#filter,
      (v) => this.setFilter(v),
    );
    for (const level of ["info", "warn", "error"] as const)
      this.#controls.addBoolean(
        level,
        () => this.#enabled[level],
        (v) => this.setLevelEnabled(level, v),
      );
    this.#controls.addAction("Copy", () => {
      void this.copy().catch(() => {
        this.#status.textContent = "Clipboard unavailable";
      });
    });
    this.#log = doc.createElement("div");
    this.#log.setAttribute("role", "log");
    this.#status = doc.createElement("span");
    this.#status.setAttribute("role", "status");
    this.#panel.append(this.#log, this.#status);
    host.append(this.#panel);
  }

  /** Number of warnings received since the console was last made active. */
  get unreadWarnings(): number {
    return this.#warnings;
  }
  /** Number of errors received since the console was last made active. */
  get unreadErrors(): number {
    return this.#errors;
  }

  /** Shows or hides the panel. Returning to it acknowledges all unread messages. */
  setActive(active: boolean): void {
    this.#active = active;
    this.#panel.hidden = !active;
    if (active) {
      this.#errors = 0;
      this.#warnings = 0;
    }
  }

  #apply(row: LogRow) {
    row.element.hidden =
      !this.#enabled[row.level] ||
      !row.message.toLowerCase().includes(this.#filter.toLowerCase());
  }
  #refresh() {
    for (const row of this.#rows) this.#apply(row);
    this.#controls.refresh();
  }
  /** Filters messages by a case-insensitive substring of the original message. */
  setFilter(text: string): void {
    this.#filter = text;
    this.#refresh();
  }
  /** Includes or excludes a message level without discarding its history. */
  setLevelEnabled(level: InspectorLogLevel, enabled: boolean): void {
    this.#enabled[level] = enabled;
    this.#refresh();
  }

  /** Adds one message and keeps the most recent 200 distinct consecutive rows. */
  addMessage(level: InspectorLogLevel, message: string): void {
    if (this.#disposed) throw new Error("Console inspector is disposed.");
    const last = this.#rows.at(-1);
    if (last?.level === level && last.message === message) {
      last.repeats++;
      last.badge.textContent = String(last.repeats);
      last.badge.hidden = false;
    } else {
      const doc = this.#log.ownerDocument,
        element = doc.createElement("div"),
        badge = doc.createElement("span");
      element.setAttribute("data-level", level);
      element.textContent = message;
      badge.hidden = true;
      element.append(badge);
      const row = { level, message, element, badge, repeats: 1 };
      this.#rows.push(row);
      this.#apply(row);
      this.#log.append(element);
      if (this.#rows.length > 200) this.#rows.shift()!.element.remove();
    }
    if (!this.#active && level === "warn") this.#warnings++;
    if (!this.#active && level === "error") this.#errors++;
  }
  /** Current visible messages in display order, suitable for a plain-text log. */
  get visibleText(): string {
    return this.#rows
      .filter((r) => !r.element.hidden)
      .map((r) => r.message)
      .join("\n");
  }

  /** Copies the user's in-console selection, or every visible raw message when there is no such selection. */
  async copy(): Promise<void> {
    type Selection = { anchorNode: unknown; toString(): string };
    const log = this.#log as ParameterElement & {
      contains?(node: unknown): boolean;
      ownerDocument: { defaultView?: { getSelection(): Selection | null } };
    };
    const selection = log.ownerDocument.defaultView?.getSelection();
    const text =
      (selection &&
        log.contains?.(selection.anchorNode) &&
        selection.toString()) ||
      this.visibleText;
    if (this.writeText) await this.writeText(text);
    else {
      const clipboard = (
        globalThis as {
          navigator?: {
            clipboard?: { writeText(text: string): Promise<void> };
          };
        }
      ).navigator?.clipboard;
      if (!clipboard) throw new Error("Clipboard unavailable.");
      await clipboard.writeText(text);
    }
    this.#status.textContent = "";
  }
  /** Disconnects controls and removes all retained log rows. */
  dispose(): void {
    this.#disposed = true;
    this.#controls.dispose();
    this.#rows.length = 0;
    this.#log.textContent = "";
    this.#panel.remove();
  }
}
