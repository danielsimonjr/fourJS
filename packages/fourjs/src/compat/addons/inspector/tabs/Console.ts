import { Tab } from "../ui/Tab.js";
import { createValueSpan, type InspectorElementLike } from "../ui/utils.js";

/** Single log entry stored inside the {@link Console} inspector tab. */
export interface ConsoleMessageEntry {
  readonly level: "info" | "warn" | "error";
  readonly message: string;
  count: number;
}

/** Searchable console inspector tab with level filtering, unread badges, and clipboard export. */
export class Console extends Tab {
  readonly messages: ConsoleMessageEntry[] = [];
  readonly enabledLevels = { info: true, warn: true, error: true };
  filterText = "";
  unreadWarnings = 0;
  unreadErrors = 0;
  readonly headerElement: InspectorElementLike;

  constructor() {
    super({ id: "console", name: "Console", isBuiltin: true });
    this.headerElement = createValueSpan("Console");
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
    } else {
      this.messages.push({ level, message, count: 1 });
      if (this.messages.length > 200) this.messages.shift();
    }
    if (!this.isActive()) {
      if (level === "warn") this.unreadWarnings += 1;
      if (level === "error") this.unreadErrors += 1;
    }
    this.updateBadges();
  }

  /** Returns messages matching the active severity toggles and substring filter. */
  applyFilters(): readonly ConsoleMessageEntry[] {
    const needle = this.filterText.toLowerCase();
    return this.messages.filter(
      (m) =>
        this.enabledLevels[m.level] && m.message.toLowerCase().includes(needle),
    );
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
    return this.applyFilters()
      .map((m) =>
        m.count > 1
          ? `[${m.level}] ${m.message} (x${m.count})`
          : `[${m.level}] ${m.message}`,
      )
      .join("\n");
  }

  /** Activates the console tab and clears unread counts when shown. */
  override setActive(active: boolean): void {
    super.setActive(active);
    if (active) this.clearUnread();
  }
}
