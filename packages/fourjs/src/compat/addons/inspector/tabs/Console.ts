import { Tab } from "../ui/Tab.js";
import {
  createInspectorElement,
  createValueSpan,
  type InspectorElementLike,
} from "../ui/utils.js";

/** Single log entry stored inside the {@link Console} inspector tab. */
export interface ConsoleMessageEntry {
  readonly level: "info" | "warn" | "error";
  readonly message: string;
  count: number;
}

function formatEntry({ level, message, count }: ConsoleMessageEntry): string {
  const text = `[${level}] ${message}`;
  return count > 1 ? `${text} (x${count})` : text;
}

/** Searchable console inspector tab with level filtering, unread badges, and clipboard export. */
export class Console extends Tab {
  readonly messages: ConsoleMessageEntry[] = [];
  readonly enabledLevels = { info: true, warn: true, error: true };
  filterText = "";
  unreadWarnings = 0;
  unreadErrors = 0;
  readonly headerElement: InspectorElementLike;
  private readonly logElement = createInspectorElement("div", "inspector-log");
  private readonly rows = new Map<ConsoleMessageEntry, InspectorElementLike>();

  constructor() {
    super({ id: "console", name: "Console", isBuiltin: true });
    this.headerElement = createValueSpan("Console");
    this.domElement.textContent = "";
    this.domElement.appendChild(this.headerElement);
    this.domElement.appendChild(this.logElement);
  }

  /** Builds or refreshes the console filter header bar. */
  buildHeader(): InspectorElementLike {
    this.headerElement.textContent = `Console (${this.messages.length})`;
    return this.headerElement;
  }

  /** Appends a console entry, coalescing consecutive identical messages. */
  addMessage(level: "info" | "warn" | "error", message: string): void {
    const last = this.messages.at(-1);
    if (last && last.level === level && last.message === message) {
      last.count += 1;
      this.rows.get(last)!.textContent = formatEntry(last);
    } else {
      const entry: ConsoleMessageEntry = { level, message, count: 1 };
      this.messages.push(entry);
      const row = createInspectorElement("div", `inspector-log-${level}`);
      row.textContent = formatEntry(entry);
      row.hidden = !this.matches(entry);
      this.rows.set(entry, row);
      this.logElement.appendChild(row);
      if (this.messages.length > 200) {
        const oldest = this.messages.shift()!;
        this.logElement.removeChild(this.rows.get(oldest)!);
        this.rows.delete(oldest);
      }
    }
    if (!this.isActive()) {
      if (level === "warn") this.unreadWarnings += 1;
      if (level === "error") this.unreadErrors += 1;
    }
    this.updateBadges();
  }

  /** Returns messages matching the active severity toggles and substring filter. */
  applyFilters(): readonly ConsoleMessageEntry[] {
    return this.messages.filter((m) => {
      const shown = this.matches(m);
      const row = this.rows.get(m);
      if (row) row.hidden = !shown;
      return shown;
    });
  }

  /** Resets unread warning and error counters. */
  clearUnread(): void {
    this.unreadWarnings = 0;
    this.unreadErrors = 0;
    this.updateBadges();
  }

  /** Updates unread warning/error badge summary text. */
  updateBadges(): void {
    this.headerElement.textContent = `Console (W:${this.unreadWarnings} E:${this.unreadErrors})`;
  }

  /** Serializes all filtered console messages as newline-delimited text. */
  copyAll(): string {
    return this.applyFilters().map(formatEntry).join("\n");
  }

  /** Activates the console tab and clears unread counts when shown. */
  override setActive(active: boolean): void {
    super.setActive(active);
    if (active) this.clearUnread();
  }

  private matches(entry: ConsoleMessageEntry): boolean {
    return (
      this.enabledLevels[entry.level] &&
      entry.message.toLowerCase().includes(this.filterText.toLowerCase())
    );
  }
}
