/**
 * Structured diagnostic and interactive script console widget for `@fourjs/ui`.
 * Timestamps are caller-supplied simulation/render seconds (deterministic, §33).
 */

import type { SceneKeyEvent } from "@fourjs/input";
import type { Vector2 } from "@fourjs/math";

import { UIWidget, type UIWidgetOptions } from "./widget.js";

/** Severity level of a {@link LogEntry}. */
export type LogLevel = "trace" | "debug" | "info" | "warn" | "error";

/** Single log entry stored inside a {@link LogConsoleWidget}. */
export interface LogEntry {
  /** Monotonic entry identifier. */
  readonly id: number;
  /** Severity level. */
  readonly level: LogLevel;
  /** Primary human-readable message. */
  readonly message: string;
  /** Source subsystem or channel name (e.g. `"render"`, `"script"`, `"assets"`). */
  readonly channel: string;
  /** Timestamp in seconds (caller-supplied simulation/render time). */
  timestamp: number;
  /** Number of consecutive identical messages collapsed into this entry. */
  count: number;
  /** Optional expanded detail payload (e.g. stack trace or metadata). */
  readonly details?: string;
}

/** Input descriptor for {@link LogConsoleWidget.log}. */
export interface LogEntryInit {
  /** Severity level. */
  readonly level: LogLevel;
  /** Message text. */
  readonly message: string;
  /** Source channel name. Default `"general"`. */
  readonly channel?: string;
  /** Timestamp in seconds. Default `0`. */
  readonly timestamp?: number;
  /** Optional detail string. */
  readonly details?: string;
}

/** Filter configuration applied by {@link LogConsoleWidget.filteredEntries}. */
export interface LogFilter {
  /** Allowed severity levels (all levels shown when omitted or empty). */
  readonly levels?: readonly LogLevel[];
  /** Optional channel name to restrict output (`null` clears channel filter). */
  readonly channel?: string | null;
  /** Search substring or regular expression pattern. */
  readonly query?: string;
  /** Interpret `query` as a regular expression. Default `false`. */
  readonly useRegex?: boolean;
  /** Case-sensitive matching for `query`. Default `false`. */
  readonly caseSensitive?: boolean;
}

/** Event payload emitted when a {@link LogConsoleWidget} updates. */
export interface LogConsoleChangeEvent {
  /** Total entries currently buffered. */
  readonly totalCount: number;
  /** Entries matching the active filter. */
  readonly filteredCount: number;
  /** Entry count per severity level across the buffer. */
  readonly countsByLevel: Readonly<Record<LogLevel, number>>;
}

/** Configuration options for {@link LogConsoleWidget}. */
export interface LogConsoleWidgetOptions extends UIWidgetOptions {
  /** Positive safe integer capacity before evicting the oldest. Default `1000`. */
  readonly maxEntries?: number;
  /** Collapse consecutive identical messages into a single counted entry. Default `true`. */
  readonly collapseDuplicates?: boolean;
  /** Start pinned to the newest entry at the bottom. Default `true`. */
  readonly pinnedToBottom?: boolean;
  /** Optional command evaluator invoked by {@link LogConsoleWidget.submitCommand}. */
  readonly onCommand?: (command: string) => string | void;
  /** Optional callback invoked on log, filter, or selection changes. */
  readonly onChange?: (event: LogConsoleChangeEvent) => void;
}

const DEFAULT_WIDTH = 480;
const DEFAULT_HEIGHT = 200;

/**
 * Retained-mode studio diagnostic & interactive script console widget with
 * bounded ring-buffer storage, duplicate collapsing, level/channel/regex
 * filtering, keyboard entry navigation, command history, and text export.
 */
export class LogConsoleWidget extends UIWidget {
  readonly #entries: LogEntry[] = [];
  readonly #commandHistory: string[] = [];
  #historyCursor = 0;
  #filter: LogFilter = {};
  #pinnedToBottom: boolean;
  #selectedEntryId: number | null = null;
  #nextEntryId = 1;

  readonly #maxEntries: number;
  readonly #collapseDuplicates: boolean;
  readonly #onCommand?: (command: string) => string | void;
  readonly #onChange?: (event: LogConsoleChangeEvent) => void;

  constructor(options: LogConsoleWidgetOptions = {}) {
    super({
      ...options,
      focusable: options.focusable ?? true,
      accessibility: {
        role: "log",
        label: "Console log",
        ...options.accessibility,
      },
    });
    const maxEntries = options.maxEntries ?? 1000;
    if (!Number.isSafeInteger(maxEntries) || maxEntries <= 0) {
      throw new RangeError("maxEntries must be a positive safe integer");
    }
    this.#maxEntries = maxEntries;
    this.#collapseDuplicates = options.collapseDuplicates ?? true;
    this.#pinnedToBottom = options.pinnedToBottom ?? true;
    this.#onCommand = options.onCommand;
    this.#onChange = options.onChange;

    this.addSubscription(
      this.on("keydown", (event) => {
        this.#handleKeyDown(event);
      }),
    );
  }

  /** All buffered log entries in chronological order. */
  get entries(): readonly LogEntry[] {
    return this.#entries;
  }

  /** Current filter settings. */
  get filter(): LogFilter {
    return { ...this.#filter };
  }

  /** Whether auto-scroll stays pinned to the bottom entry. */
  get pinnedToBottom(): boolean {
    return this.#pinnedToBottom;
  }

  /** Identifier of the currently selected log entry, or `null`. */
  get selectedEntryId(): number | null {
    return this.#selectedEntryId;
  }

  /** Submitted command history in chronological order. */
  get commandHistory(): readonly string[] {
    return this.#commandHistory;
  }

  /** Appends a log entry (collapsing consecutive duplicates when enabled). */
  log(init: LogEntryInit): LogEntry {
    const channel = init.channel ?? "general";
    const timestamp = init.timestamp ?? 0;
    const last = this.#entries.at(-1);
    if (
      this.#collapseDuplicates &&
      last &&
      last.level === init.level &&
      last.channel === channel &&
      last.message === init.message &&
      last.details === init.details
    ) {
      last.count++;
      last.timestamp = timestamp;
      this.#emitChange();
      return last;
    }

    const entry: LogEntry = {
      id: this.#nextEntryId++,
      level: init.level,
      message: init.message,
      channel,
      timestamp,
      count: 1,
      details: init.details,
    };
    this.#entries.push(entry);
    if (this.#entries.length > this.#maxEntries) {
      const evicted = this.#entries.shift();
      if (evicted && this.#selectedEntryId === evicted.id) {
        this.#selectedEntryId = null;
      }
    }
    this.#emitChange();
    return entry;
  }

  /** Appends a `"trace"` log entry. */
  trace(
    message: string,
    channel?: string,
    timestamp?: number,
    details?: string,
  ): LogEntry {
    return this.log({ level: "trace", message, channel, timestamp, details });
  }

  /** Appends a `"debug"` log entry. */
  debug(
    message: string,
    channel?: string,
    timestamp?: number,
    details?: string,
  ): LogEntry {
    return this.log({ level: "debug", message, channel, timestamp, details });
  }

  /** Appends an `"info"` log entry. */
  info(
    message: string,
    channel?: string,
    timestamp?: number,
    details?: string,
  ): LogEntry {
    return this.log({ level: "info", message, channel, timestamp, details });
  }

  /** Appends a `"warn"` log entry. */
  warn(
    message: string,
    channel?: string,
    timestamp?: number,
    details?: string,
  ): LogEntry {
    return this.log({ level: "warn", message, channel, timestamp, details });
  }

  /** Appends an `"error"` log entry. */
  error(
    message: string,
    channel?: string,
    timestamp?: number,
    details?: string,
  ): LogEntry {
    return this.log({ level: "error", message, channel, timestamp, details });
  }

  /** Replaces the active log filter. */
  setFilter(filter: LogFilter): void {
    this.#filter = { ...filter };
    this.#emitChange();
  }

  /** Sets whether the viewport follows newly appended entries. */
  setPinnedToBottom(pinned: boolean): void {
    this.#pinnedToBottom = pinned;
    this.#emitChange();
  }

  /** Selects an entry by identifier, or clears selection when passed `null`. */
  selectEntry(id: number | null): void {
    this.#selectedEntryId = id;
    this.#emitChange();
  }

  /** Returns entries matching the active {@link LogFilter}. */
  filteredEntries(): readonly LogEntry[] {
    const levelSet =
      this.#filter.levels && this.#filter.levels.length > 0
        ? new Set<LogLevel>(this.#filter.levels)
        : null;
    const channel = this.#filter.channel ?? null;
    const query = this.#filter.query ?? "";
    let regex: RegExp | null = null;
    if (query.length > 0 && this.#filter.useRegex) {
      try {
        regex = new RegExp(query, this.#filter.caseSensitive ? "" : "i");
      } catch {
        return [];
      }
    }
    const needle = this.#filter.caseSensitive ? query : query.toLowerCase();

    return this.#entries.filter((entry) => {
      if (levelSet && !levelSet.has(entry.level)) return false;
      if (channel !== null && entry.channel !== channel) return false;
      if (query.length === 0) return true;
      const haystack = entry.details
        ? `${entry.message}\n${entry.details}`
        : entry.message;
      if (regex) return regex.test(haystack);
      const folded = this.#filter.caseSensitive
        ? haystack
        : haystack.toLowerCase();
      return folded.includes(needle);
    });
  }

  /** Counts buffered entries by severity level. */
  countsByLevel(): Record<LogLevel, number> {
    const counts: Record<LogLevel, number> = {
      trace: 0,
      debug: 0,
      info: 0,
      warn: 0,
      error: 0,
    };
    for (const entry of this.#entries) {
      counts[entry.level]++;
    }
    return counts;
  }

  /** Removes all buffered entries and resets selection. */
  clear(): void {
    this.#entries.length = 0;
    this.#selectedEntryId = null;
    this.#emitChange();
  }

  /**
   * Submits an interactive console command, appends it to history, logs the
   * input, and evaluates `onCommand` if configured (logging any return string
   * or thrown error).
   */
  submitCommand(command: string, timestamp = 0): boolean {
    const trimmed = command.trim();
    if (trimmed.length === 0) return false;
    this.#commandHistory.push(trimmed);
    this.#historyCursor = this.#commandHistory.length;
    this.info(`> ${trimmed}`, "console", timestamp);
    if (this.#onCommand) {
      try {
        const result = this.#onCommand(trimmed);
        if (typeof result === "string" && result.length > 0) {
          this.info(result, "console", timestamp);
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        this.error(message, "console", timestamp);
      }
    }
    return true;
  }

  /** Steps backward through submitted command history. */
  previousCommand(): string {
    if (this.#commandHistory.length === 0) return "";
    if (this.#historyCursor > 0) this.#historyCursor--;
    return this.#commandHistory[this.#historyCursor] ?? "";
  }

  /** Steps forward through submitted command history (returning `""` past the end). */
  nextCommand(): string {
    if (this.#historyCursor < this.#commandHistory.length) {
      this.#historyCursor++;
    }
    return this.#commandHistory[this.#historyCursor] ?? "";
  }

  /** Formats buffered or filtered entries as plain text for copy/export. */
  formatText(onlyFiltered = false): string {
    const list = onlyFiltered ? this.filteredEntries() : this.#entries;
    return list
      .map((entry) => {
        const repeat = entry.count > 1 ? ` (x${entry.count})` : "";
        const detail = entry.details ? ` | ${entry.details}` : "";
        return `[${entry.timestamp.toFixed(3)}s] [${entry.level.toUpperCase()}] [${entry.channel}] ${entry.message}${repeat}${detail}`;
      })
      .join("\n");
  }

  override measureIntrinsic(out: Vector2): void {
    out.set(this.width ?? DEFAULT_WIDTH, this.height ?? DEFAULT_HEIGHT);
  }

  #handleKeyDown(event: SceneKeyEvent): void {
    const visible = this.filteredEntries();
    if (event.key === "Escape") {
      this.selectEntry(null);
      return;
    }
    if (visible.length === 0) return;
    const currentIndex = visible.findIndex(
      (e) => e.id === this.#selectedEntryId,
    );
    const first = visible[0];
    const last = visible.at(-1);
    switch (event.key) {
      case "Home":
        if (first) this.selectEntry(first.id);
        break;
      case "End":
        if (last) this.selectEntry(last.id);
        break;
      case "ArrowDown": {
        const nextIndex =
          currentIndex === -1
            ? 0
            : Math.min(visible.length - 1, currentIndex + 1);
        const next = visible[nextIndex];
        if (next) this.selectEntry(next.id);
        break;
      }
      case "ArrowUp": {
        const prevIndex =
          currentIndex === -1
            ? visible.length - 1
            : Math.max(0, currentIndex - 1);
        const prev = visible[prevIndex];
        if (prev) this.selectEntry(prev.id);
        break;
      }
    }
  }

  #emitChange(): void {
    this.notifyContentChange();
    this.#onChange?.({
      totalCount: this.#entries.length,
      filteredCount: this.filteredEntries().length,
      countsByLevel: this.countsByLevel(),
    });
  }
}
