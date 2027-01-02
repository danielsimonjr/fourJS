/**
 * Cross-file line bookmark manager for `@fourjs/ui/editor` with wrap-around
 * next/previous navigation, line-edit offset tracking, and validated JSON
 * persistence.
 */

import type { EditorDisposable } from "../model/uri-events.js";

/** Single immutable bookmark record managed by {@link EditorBookmarkManager}. */
export interface EditorBookmark {
  readonly uri: string;
  readonly lineNumber: number;
  readonly label?: string;
}

/** Manages labeled line bookmarks across editor documents. */
export class EditorBookmarkManager {
  readonly #byUri = new Map<string, Map<number, EditorBookmark>>();
  readonly #listeners = new Set<
    (bookmarks: readonly EditorBookmark[]) => void
  >();

  /** Subscribes to bookmark additions, removals, shifts, and clears. */
  onDidChange(
    listener: (bookmarks: readonly EditorBookmark[]) => void,
  ): EditorDisposable {
    this.#listeners.add(listener);
    return {
      dispose: () => {
        this.#listeners.delete(listener);
      },
    };
  }

  /** Adds or updates a bookmark at `(uri, lineNumber)`. */
  add(uri: string, lineNumber: number, label?: string): EditorBookmark {
    const record = this.#put(uri, lineNumber, label);
    this.#emit();
    return record;
  }

  #put(uri: string, lineNumber: number, label?: string): EditorBookmark {
    const cleanUri = uri.trim();
    if (cleanUri.length === 0) {
      throw new Error("Bookmark URI must be non-empty.");
    }
    if (!Number.isSafeInteger(lineNumber) || lineNumber < 1) {
      throw new RangeError(
        "Bookmark lineNumber must be a positive safe integer.",
      );
    }
    let map = this.#byUri.get(cleanUri);
    if (!map) {
      map = new Map();
      this.#byUri.set(cleanUri, map);
    }
    const trimmedLabel = label?.trim();
    const record: EditorBookmark = Object.freeze({
      uri: cleanUri,
      lineNumber,
      ...(trimmedLabel ? { label: trimmedLabel } : {}),
    });
    map.set(lineNumber, record);
    return record;
  }

  /** Removes a bookmark at `(uri, lineNumber)`; returns `true` when deleted. */
  remove(uri: string, lineNumber: number): boolean {
    uri = uri.trim();
    const map = this.#byUri.get(uri);
    if (!map || !map.delete(lineNumber)) return false;
    if (map.size === 0) this.#byUri.delete(uri);
    this.#emit();
    return true;
  }

  /** Toggles a bookmark at `(uri, lineNumber)`. Returns `true` if now present. */
  toggle(uri: string, lineNumber: number, label?: string): boolean {
    if (this.remove(uri, lineNumber)) {
      return false;
    }
    this.add(uri, lineNumber, label);
    return true;
  }

  /** Clears bookmarks for `uri`, or all bookmarks when `uri` is omitted. */
  clear(uri?: string): void {
    if (uri !== undefined) {
      if (this.#byUri.delete(uri.trim())) this.#emit();
      return;
    }
    if (this.#byUri.size === 0) return;
    this.#byUri.clear();
    this.#emit();
  }

  /** Returns bookmarks sorted by URI and ascending line number. */
  list(uri?: string): readonly EditorBookmark[] {
    if (uri !== undefined) {
      const map = this.#byUri.get(uri.trim());
      if (!map) return [];
      return Array.from(map.values()).sort(
        (a, b) => a.lineNumber - b.lineNumber,
      );
    }
    const all: EditorBookmark[] = [];
    for (const key of Array.from(this.#byUri.keys()).sort()) {
      const map = this.#byUri.get(key)!;
      const sorted = Array.from(map.values()).sort(
        (a, b) => a.lineNumber - b.lineNumber,
      );
      all.push(...sorted);
    }
    return all;
  }

  /** Returns the next bookmark after `currentLine` in `uri`, wrapping around. */
  nextBookmark(uri: string, currentLine: number): EditorBookmark | null {
    const items = this.list(uri);
    if (items.length === 0) return null;
    const after = items.find((b) => b.lineNumber > currentLine);
    return after ?? items[0];
  }

  /** Returns the previous bookmark before `currentLine` in `uri`, wrapping around. */
  prevBookmark(uri: string, currentLine: number): EditorBookmark | null {
    const items = this.list(uri);
    if (items.length === 0) return null;
    for (let i = items.length - 1; i >= 0; i--) {
      if (items[i].lineNumber < currentLine) return items[i];
    }
    return items[items.length - 1];
  }

  /**
   * Adjusts bookmark line numbers in `uri` after `lineDelta` lines are inserted
   * (`> 0`) or deleted (`< 0`) starting at `startLine`.
   */
  adjustForLineEdit(uri: string, startLine: number, lineDelta: number): void {
    if (
      !Number.isSafeInteger(startLine) ||
      startLine < 1 ||
      !Number.isSafeInteger(lineDelta)
    ) {
      throw new RangeError(
        "Bookmark edits require a positive safe start line and a safe integer delta.",
      );
    }
    if (lineDelta === 0) return;
    uri = uri.trim();
    const map = this.#byUri.get(uri);
    if (!map || map.size === 0) return;
    const next = new Map<number, EditorBookmark>();
    for (const bm of map.values()) {
      if (bm.lineNumber < startLine) {
        next.set(bm.lineNumber, bm);
      } else if (lineDelta < 0 && bm.lineNumber - startLine < -lineDelta) {
        // Deleted line: drop bookmark.
      } else {
        const shifted = bm.lineNumber + lineDelta;
        if (!Number.isSafeInteger(shifted)) {
          throw new RangeError(
            "Shifted bookmark line is outside the safe integer range.",
          );
        }
        next.set(shifted, Object.freeze({ ...bm, lineNumber: shifted }));
      }
    }
    if (next.size === 0) {
      this.#byUri.delete(uri);
    } else {
      this.#byUri.set(uri, next);
    }
    this.#emit();
  }

  /** Serializes all bookmarks to formatted JSON. */
  toJson(): string {
    return JSON.stringify(this.list(), null, 2);
  }

  /**
   * Validates and adds bookmarks from untrusted JSON produced by {@link toJson}.
   * Listeners run once, after the last bookmark.
   */
  fromJson(json: string): number {
    let parsed: unknown;
    try {
      parsed = JSON.parse(json);
    } catch (err) {
      throw new Error("Invalid bookmark JSON payload.", { cause: err });
    }
    if (!Array.isArray(parsed)) {
      throw new Error("Expected a JSON array of bookmark entries.");
    }
    const validated: EditorBookmark[] = [];
    for (const item of parsed) {
      if (typeof item !== "object" || item === null) {
        throw new Error("Invalid bookmark entry in JSON payload.");
      }
      const r = item as Record<string, unknown>;
      if (
        typeof r.uri !== "string" ||
        r.uri.trim().length === 0 ||
        typeof r.lineNumber !== "number" ||
        !Number.isSafeInteger(r.lineNumber) ||
        r.lineNumber < 1
      ) {
        throw new Error("Malformed bookmark entry in JSON payload.");
      }
      validated.push({
        uri: r.uri.trim(),
        lineNumber: r.lineNumber,
        ...(typeof r.label === "string" && r.label.trim().length > 0
          ? { label: r.label.trim() }
          : {}),
      });
    }
    for (const bm of validated) {
      this.#put(bm.uri, bm.lineNumber, bm.label);
    }
    if (validated.length > 0) this.#emit();
    return validated.length;
  }

  #emit(): void {
    if (this.#listeners.size === 0) return;
    const snapshot = this.list();
    for (const listener of this.#listeners) {
      listener(snapshot);
    }
  }
}
