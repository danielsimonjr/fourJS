/**
 * Core event, cancellation, URI, edit, and diagnostic primitives for the
 * `@fourjs/ui` code editor subsystem.
 *
 * Integrates natively with `@fourjs/core` events and disposables while
 * matching the Monaco Editor public API.
 */

import { EventEmitter, type Disposable } from "@fourjs/core";

import type { IRange, Range, Selection } from "./primitives.js";

/**
 * A disposable handle compatible with both `@fourjs/core`'s {@link Disposable}
 * and Monaco's `IDisposable`.
 */
export type EditorDisposable = Disposable;

/** Shared handle for subscriptions that register no listener. */
export const NOOP_DISPOSABLE: EditorDisposable = {
  /** No listener needs to be released. */
  dispose(): void {},
};

/**
 * A Monaco-style typed event subscription function returning a
 * {@link Disposable}.
 */
export type IEvent<T> = (listener: (event: T) => void) => EditorDisposable;

/**
 * Typed event emitter exposing a Monaco-style {@link IEvent} subscription
 * function backed by `@fourjs/core`'s `EventEmitter`.
 */
export class EventSignal<T> implements EditorDisposable {
  readonly #emitter = new EventEmitter<{ fire: T }>();
  #disposed = false;

  /**
   * Subscribes a listener to this signal and returns a {@link Disposable}.
   */
  readonly event: IEvent<T> = (
    listener: (event: T) => void,
  ): EditorDisposable => {
    if (this.#disposed) {
      return { dispose(): void {} };
    }
    const unsub = this.#emitter.on("fire", listener);
    let active = true;
    return {
      dispose(): void {
        if (!active) return;
        active = false;
        unsub();
      },
    };
  };

  /**
   * Number of active listeners registered on this signal.
   */
  get listenerCount(): number {
    return this.#emitter.listenerCount("fire");
  }

  /**
   * Emits a payload to all active listeners. No-op after {@link dispose}.
   */
  fire(payload: T): void {
    if (this.#disposed) return;
    this.#emitter.emit("fire", payload);
  }

  /**
   * Removes all listeners and prevents further emissions.
   */
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#emitter.removeAllListeners();
  }
}

/**
 * Cooperative cancellation token passed to asynchronous language providers.
 */
export interface CancellationToken {
  /** Whether cancellation has been requested. */
  readonly isCancellationRequested: boolean;
  /** Event fired once when cancellation is requested. */
  readonly onCancellationRequested: IEvent<void>;
}

/**
 * Controls a {@link CancellationToken} and notifies subscribers on cancel.
 */
export class CancellationTokenSource implements EditorDisposable {
  #cancelled = false;
  readonly #signal = new EventSignal<void>();
  readonly #token: CancellationToken;

  /**
   * Creates a new non-cancelled token source.
   */
  constructor() {
    const isCancelled = (): boolean => this.#cancelled;
    const subscribe = (listener: () => void): EditorDisposable => {
      if (this.#cancelled) {
        listener();
        return { dispose(): void {} };
      }
      return this.#signal.event(listener);
    };
    this.#token = {
      get isCancellationRequested(): boolean {
        return isCancelled();
      },
      onCancellationRequested: subscribe,
    };
  }

  /**
   * The read-only token controlled by this source.
   */
  get token(): CancellationToken {
    return this.#token;
  }

  /**
   * Marks the token as cancelled and fires {@link CancellationToken.onCancellationRequested}.
   */
  cancel(): void {
    if (this.#cancelled) return;
    this.#cancelled = true;
    this.#signal.fire();
  }

  /**
   * Disposes internal listeners. Optionally cancels before disposing.
   */
  dispose(cancel = false): void {
    if (cancel) {
      this.cancel();
    }
    this.#signal.dispose();
  }
}

/**
 * Components accepted by {@link Uri.from} and {@link Uri.with}.
 */
export interface UriComponents {
  /** URI scheme, e.g. `"inmemory"` or `"file"`. */
  readonly scheme: string;
  /** Optional authority component. */
  readonly authority?: string;
  /** Path component. */
  readonly path?: string;
  /** Optional query string without leading `?`. */
  readonly query?: string;
  /** Optional fragment without leading `#`. */
  readonly fragment?: string;
}

/**
 * Lightweight RFC 3986 uniform resource identifier used to key text models,
 * markers, and cross-file navigation targets.
 */
export class Uri {
  /** URI scheme (e.g. `"inmemory"`, `"file"`, `"untitled"`). */
  readonly scheme: string;
  /** Authority segment (empty string when absent). */
  readonly authority: string;
  /** Path segment. */
  readonly path: string;
  /** Query string without `?` (empty string when absent). */
  readonly query: string;
  /** Fragment without `#` (empty string when absent). */
  readonly fragment: string;

  /**
   * Creates an immutable {@link Uri}.
   */
  constructor(
    scheme: string,
    authority = "",
    path = "",
    query = "",
    fragment = "",
  ) {
    this.scheme = scheme;
    this.authority = authority;
    this.path = path;
    this.query = query;
    this.fragment = fragment;
  }

  /**
   * Returns a new {@link Uri} with selected components overridden.
   */
  with(change: Partial<UriComponents>): Uri {
    return new Uri(
      change.scheme ?? this.scheme,
      change.authority ?? this.authority,
      change.path ?? this.path,
      change.query ?? this.query,
      change.fragment ?? this.fragment,
    );
  }

  /**
   * Serializes this URI to its canonical string form.
   */
  toString(): string {
    let result = "";
    if (this.scheme) {
      result += `${this.scheme}:`;
    }
    if (
      this.authority ||
      this.scheme === "file" ||
      this.scheme === "inmemory"
    ) {
      result += `//${this.authority}`;
    }
    if (this.path) {
      if (
        (this.authority ||
          this.scheme === "file" ||
          this.scheme === "inmemory") &&
        !this.path.startsWith("/")
      ) {
        result += `/${this.path}`;
      } else {
        result += this.path;
      }
    }
    if (this.query) {
      result += `?${this.query}`;
    }
    if (this.fragment) {
      result += `#${this.fragment}`;
    }
    return result;
  }

  /**
   * Tests whether this URI equals `other`.
   */
  equals(other: Uri | null | undefined): boolean {
    if (!other) return false;
    return this.toString() === other.toString();
  }

  /**
   * Parses a URI string into a {@link Uri} instance.
   */
  static parse(value: string): Uri {
    const match =
      /^(([^:/?#]+?):)?(\/\/([^/?#]*))?([^?#]*)(\?([^#]*))?(#(.*))?$/.exec(
        value,
      );
    if (!match) {
      return new Uri("", "", value, "", "");
    }
    return new Uri(
      match[2] ?? "",
      match[4] ?? "",
      match[5] ?? "",
      match[7] ?? "",
      match[9] ?? "",
    );
  }

  /**
   * Creates a `file://` {@link Uri} from a filesystem path.
   */
  static file(path: string): Uri {
    const normalized = path.replace(/\\/g, "/");
    const prefixed = normalized.startsWith("/") ? normalized : `/${normalized}`;
    return new Uri("file", "", prefixed, "", "");
  }

  /**
   * Constructs a {@link Uri} from component fields.
   */
  static from(components: UriComponents): Uri {
    return new Uri(
      components.scheme,
      components.authority ?? "",
      components.path ?? "",
      components.query ?? "",
      components.fragment ?? "",
    );
  }
}

/**
 * End-of-line character sequence used by a text model.
 */
export enum EndOfLineSequence {
  /** Line feed (`\n`). */
  LF = 0,
  /** Carriage return followed by line feed (`\r\n`). */
  CRLF = 1,
}

/**
 * Preference controlling which EOL sequence is emitted when reading text.
 */
export enum EndOfLinePreference {
  /** Use the model's current EOL sequence. */
  TextDefined = 0,
  /** Emit `\n`. */
  LF = 1,
  /** Emit `\r\n`. */
  CRLF = 2,
}

/**
 * Single atomic text edit operation targeting a 1-based range.
 */
export interface IIdentifiedSingleEditOperation {
  /** Range to replace. */
  readonly range: IRange;
  /** Replacement text (`null` deletes the range). */
  readonly text: string | null;
  /** When `true`, markers at the start of the range are pushed forward. */
  readonly forceMoveMarkers?: boolean;
}

/**
 * Validated edit operation produced by the model (used for inverse edits).
 */
export interface IValidEditOperation {
  /** Validated range in the document. */
  readonly range: Range;
  /** Replacement text. */
  readonly text: string;
  /** Move tracked markers to the end of the replacement regardless of stickiness. */
  readonly forceMoveMarkers?: boolean;
}

/**
 * Callback computing post-edit cursor selections from the inverse edits.
 */
export type CursorStateComputer = (
  inverseEditOperations: readonly IValidEditOperation[],
) => readonly Selection[] | null;

/**
 * Single content delta included in {@link IModelContentChangedEvent}.
 */
export interface IModelContentChange {
  /** Range in the document before the edit was applied. */
  readonly range: Range;
  /** Zero-based UTF-16 offset of the replaced range before the edit. */
  readonly rangeOffset: number;
  /** UTF-16 length of the replaced text before the edit. */
  readonly rangeLength: number;
  /** Inserted replacement text. */
  readonly text: string;
  /** Move tracked markers to the end of the replacement regardless of stickiness. */
  readonly forceMoveMarkers?: boolean;
}

/**
 * Event emitted whenever a text model's content changes.
 */
export interface IModelContentChangedEvent {
  /** Ordered list of content deltas applied in this change. */
  readonly changes: readonly IModelContentChange[];
  /** Active EOL sequence string (`"\n"` or `"\r\n"`). */
  readonly eol: string;
  /** Monotonically increasing version identifier. */
  readonly versionId: number;
  /** `true` if this change originated from an undo operation. */
  readonly isUndoing: boolean;
  /** `true` if this change originated from a redo operation. */
  readonly isRedoing: boolean;
  /** `true` if the entire document value was replaced (`setValue`). */
  readonly isFlush: boolean;
  /** `true` if this change was caused by {@link EndOfLineSequence} conversion. */
  readonly isEolChange: boolean;
}

/**
 * Editable options on a text model.
 */
export interface ITextModelUpdateOptions {
  /** Number of columns per tab character. */
  readonly tabSize?: number;
  /** Number of spaces per indentation level, or `"tabSize"` to mirror `tabSize`. */
  readonly indentSize?: number | "tabSize";
  /** Whether pressing Tab inserts spaces instead of a tab character. */
  readonly insertSpaces?: boolean;
  /** Whether trailing auto-inserted whitespace is trimmed on blank lines. */
  readonly trimAutoWhitespace?: boolean;
}

/**
 * Resolved model-level formatting and indentation options.
 */
export interface TextModelResolvedOptions {
  /** Number of columns per tab character. */
  readonly tabSize: number;
  /** Number of spaces per indentation level. */
  readonly indentSize: number;
  /** Whether indentation uses spaces. */
  readonly insertSpaces: boolean;
  /** Whether auto-inserted trailing whitespace is trimmed. */
  readonly trimAutoWhitespace: boolean;
  /** Default EOL sequence for newly constructed content. */
  readonly defaultEOL: EndOfLineSequence;
}

/**
 * Word boundaries at a cursor position on a single line.
 */
export interface WordAtPosition {
  /** Matched word substring. */
  readonly word: string;
  /** 1-based inclusive start column. */
  readonly startColumn: number;
  /** 1-based exclusive end column. */
  readonly endColumn: number;
}

/**
 * Match result returned by text model search methods.
 */
export interface FindMatch {
  /** 1-based range of the match. */
  readonly range: Range;
  /** Match and capture groups when `captureMatches` is enabled, or `null`. */
  readonly matches: readonly string[] | null;
}

/**
 * Incremental chunk reader over a point-in-time text snapshot.
 */
export interface ITextSnapshot {
  /** Returns the next chunk of text, or `null` when exhausted. */
  read(): string | null;
}

/**
 * Controls how tracked decoration ranges expand or contract when text is typed
 * directly at their edges.
 */
export enum TrackedRangeStickiness {
  /** Typing at either edge expands the decoration range. */
  AlwaysGrowsWhenTypingAtEdges = 0,
  /** Typing at either edge never expands the decoration range. */
  NeverGrowsWhenTypingAtEdges = 1,
  /** Typing at the start edge expands the range; typing at the end does not. */
  GrowsOnlyWhenTypingBefore = 2,
  /** Typing at the end edge expands the range; typing at the start does not. */
  GrowsOnlyWhenTypingAfter = 3,
}

/**
 * Lane placement inside the vertical overview ruler.
 */
export enum OverviewRulerLane {
  /** Left lane. */
  Left = 1,
  /** Center lane. */
  Center = 2,
  /** Right lane. */
  Right = 4,
  /** Spans all lanes. */
  Full = 7,
}

/**
 * Lane placement inside the glyph margin.
 */
export enum GlyphMarginLane {
  /** Left glyph lane. */
  Left = 1,
  /** Center glyph lane. */
  Center = 2,
  /** Right glyph lane. */
  Right = 3,
}

/**
 * Diagnostic severity levels matching Monaco's `MarkerSeverity`.
 */
export enum MarkerSeverity {
  /** Subtle hint. */
  Hint = 1,
  /** Informational diagnostic. */
  Info = 2,
  /** Warning diagnostic. */
  Warning = 4,
  /** Error diagnostic. */
  Error = 8,
}

/**
 * Supplemental diagnostic tags matching Monaco's `MarkerTag`.
 */
export enum MarkerTag {
  /** Unused or faded code. */
  Unnecessary = 1,
  /** Deprecated symbol rendered with strikethrough. */
  Deprecated = 2,
}

/**
 * Markdown-formatted string used by hovers, completion docs, and diagnostics.
 */
export interface IMarkdownString {
  /** Markdown source text. */
  readonly value: string;
  /** Whether command links inside the markdown are trusted. */
  readonly isTrusted?: boolean;
  /** Whether theme icon syntax is supported. */
  readonly supportThemeIcons?: boolean;
  /** Whether inline HTML is permitted. */
  readonly supportHtml?: boolean;
}
