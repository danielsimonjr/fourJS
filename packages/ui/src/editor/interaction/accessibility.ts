/**
 * Editor accessibility controller (`EditorAccessibilityController`) providing
 * WAI-ARIA attribute projection, screen-reader mode resolution, bounded paged
 * textarea windowing for 100k+ line documents, deterministic live-region
 * announcements, high-contrast theme synchronization, reduced-motion queries,
 * and native `@fourjs/ui` {@link WidgetAccessibility} integration.
 *
 * Original native TypeScript implementation for fourJS. Paged screen-reader
 * textarea windowing, ARIA attribute semantics, and live-region announcement
 * patterns are inspired by the MIT-licensed Monaco Editor / VS Code editor
 * accessibility architecture.
 */

import { prefersReducedMotion } from "../../accessibility.js";
import type { WidgetAccessibility } from "../../widget.js";

import type { ThemeService } from "../language/themes.js";
import type { IMarker } from "../model/markers.js";
import type { IPosition, Selection } from "../model/primitives.js";
import type { ITextModel } from "../model/text-model-types.js";
import {
  EventSignal,
  MarkerSeverity,
  type EditorDisposable,
  type IEvent,
} from "../model/uri-events.js";

import type { AccessibilitySupportMode } from "./options-types.js";

/**
 * Default number of document lines included in a single screen-reader page
 * window computed by {@link EditorAccessibilityController.computeScreenReaderPage}.
 */
export const DEFAULT_SCREEN_READER_PAGE_SIZE = 500;

/**
 * Maximum number of recent announcements retained in the bounded live-region
 * history of {@link EditorAccessibilityController}.
 */
export const MAX_ANNOUNCEMENT_HISTORY = 50;

/**
 * Default `aria-label` applied when no custom label is configured.
 */
export const DEFAULT_EDITOR_ARIA_LABEL = "Editor content";

/**
 * ARIA live region politeness level controlling how urgently a screen reader
 * interrupts ongoing speech to announce an update.
 */
export type AriaLivePoliteness = "polite" | "assertive";

/**
 * Single deterministic live-region announcement recorded by
 * {@link EditorAccessibilityController}.
 */
export interface AccessibilityAnnouncement {
  /** Monotonic deterministic sequence identifier starting at `1`. */
  readonly id: number;
  /** Spoken message text intended for an ARIA live region. */
  readonly message: string;
  /** ARIA live region politeness level (`"polite"` or `"assertive"`). */
  readonly politeness: AriaLivePoliteness;
}

/**
 * Dynamic popup and focus context accepted by
 * {@link EditorAccessibilityController.getAriaAttributes}.
 */
export interface EditorAriaContext {
  /** Whether the IntelliSense suggest list popup is currently visible. */
  readonly suggestVisible?: boolean;
  /** DOM identifier of the active descendant inside an open popup, or `null`. */
  readonly activeDescendantId?: string | null;
}

/**
 * Snapshot of WAI-ARIA attributes projected onto the editor input surface.
 */
export interface EditorAriaAttributes {
  /** Semantic ARIA role (`"textbox"` in screen-reader mode, `"code"` otherwise). */
  readonly role: "textbox" | "code";
  /** Multi-line indicator (always `"true"` for the code editor). */
  readonly ariaMultiline: "true";
  /** Read-only indicator (`"true"` when read-only, `"false"` when editable). */
  readonly ariaReadonly: "true" | "false";
  /** Accessible editor label (`aria-label`). */
  readonly ariaLabel: string;
  /** Autocomplete mode (`"both"` when suggestions are open, `"list"` when editable, `"none"` when read-only). */
  readonly ariaAutocomplete: "both" | "list" | "none";
  /** Active descendant element ID when a popup item is focused, or `null`. */
  readonly ariaActiveDescendant: string | null;
  /** Supplemental human-readable ARIA description. */
  readonly ariaDescription: string;
  /** Popup indicator (`"listbox"` when suggest popup is visible, `"false"` otherwise). */
  readonly ariaHasPopup: "listbox" | "false";
}

/**
 * Bounded screen-reader textarea page window around the active cursor with
 * exact UTF-16 selection offsets into {@link value}.
 */
export interface ScreenReaderPage {
  /** 1-based first line number included in this page. */
  readonly startLineNumber: number;
  /** 1-based inclusive last line number included in this page. */
  readonly endLineNumber: number;
  /** Joined line contents for `[startLineNumber, endLineNumber]` separated by `"\n"`. */
  readonly value: string;
  /** 0-based UTF-16 selection start offset within {@link value} (`<= selectionEnd`). */
  readonly selectionStart: number;
  /** 0-based UTF-16 selection end offset within {@link value} (`>= selectionStart`). */
  readonly selectionEnd: number;
  /** 0-based page index containing the active cursor (`Math.floor((cursorLine - 1) / pageSize)`). */
  readonly pageIndex: number;
  /** Total number of pages spanning the document (`Math.max(1, Math.ceil(lineCount / pageSize))`). */
  readonly totalPages: number;
}

/**
 * Configuration options accepted by {@link EditorAccessibilityController}.
 */
export interface EditorAccessibilityOptions {
  /** Accessibility support mode (`"auto"`, `"off"`, or `"on"`). Defaults to `"auto"`. */
  readonly accessibilitySupport?: AccessibilitySupportMode;
  /** Accessible label (`aria-label`) for the editor surface. Defaults to `"Editor content"`. */
  readonly ariaLabel?: string;
  /** Whether the editor is currently read-only. Defaults to `false`. */
  readonly readOnly?: boolean;
  /** Number of lines per screen-reader page window. Defaults to `500`. */
  readonly pageSize?: number;
  /** Initial external screen-reader detection state (used when `accessibilitySupport` is `"auto"`). Defaults to `false`. */
  readonly screenReaderDetected?: boolean;
  /** Whether high-contrast theme synchronization is initially enabled. Defaults to `false`. */
  readonly highContrast?: boolean;
  /** Whether high-contrast mode selects `"hc-black"` (`true`) over `"hc-light"` (`false`). Defaults to `true`. */
  readonly preferDarkHighContrast?: boolean;
}

function normalizePageSize(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) {
    return DEFAULT_SCREEN_READER_PAGE_SIZE;
  }
  const floored = Math.floor(value);
  return floored >= 1 ? floored : 1;
}

function formatSeverityCount(
  count: number,
  singular: string,
  plural: string,
): string {
  return `${String(count)} ${count === 1 ? singular : plural}`;
}

function summarizeLineMarkers(
  markers: readonly IMarker[],
  lineNumber: number,
): string | null {
  const lineMarkers: IMarker[] = [];
  for (let i = 0; i < markers.length; i++) {
    const marker = markers[i];
    if (
      marker.startLineNumber <= lineNumber &&
      marker.endLineNumber >= lineNumber
    ) {
      lineMarkers.push(marker);
    }
  }
  if (lineMarkers.length === 0) {
    return null;
  }

  lineMarkers.sort((a, b) => b.severity - a.severity);

  let errorCount = 0;
  let warningCount = 0;
  let infoCount = 0;
  let hintCount = 0;
  for (let i = 0; i < lineMarkers.length; i++) {
    switch (lineMarkers[i].severity) {
      case MarkerSeverity.Error:
        errorCount += 1;
        break;
      case MarkerSeverity.Warning:
        warningCount += 1;
        break;
      case MarkerSeverity.Info:
        infoCount += 1;
        break;
      case MarkerSeverity.Hint:
        hintCount += 1;
        break;
    }
  }

  const countParts: string[] = [];
  if (errorCount > 0) {
    countParts.push(formatSeverityCount(errorCount, "error", "errors"));
  }
  if (warningCount > 0) {
    countParts.push(formatSeverityCount(warningCount, "warning", "warnings"));
  }
  if (infoCount > 0) {
    countParts.push(formatSeverityCount(infoCount, "info", "infos"));
  }
  if (hintCount > 0) {
    countParts.push(formatSeverityCount(hintCount, "hint", "hints"));
  }

  return `${countParts.join(", ")}: ${lineMarkers[0].message}`;
}

/**
 * Coordinates ARIA attributes, screen-reader mode resolution, paged textarea
 * windowing, live-region announcements, high-contrast theme synchronization,
 * reduced-motion queries, and `@fourjs/ui` {@link WidgetAccessibility} export
 * for the code editor subsystem.
 */
export class EditorAccessibilityController implements EditorDisposable {
  #accessibilitySupport: AccessibilitySupportMode;
  #ariaLabel: string;
  #readOnly: boolean;
  #pageSize: number;
  #screenReaderDetected: boolean;
  #highContrast = false;
  #preferDarkHighContrast: boolean;
  #previousThemeName: string | null = null;
  #nextAnnouncementId = 1;
  #disposed = false;
  readonly #themeService: ThemeService | null;
  readonly #announcements: AccessibilityAnnouncement[] = [];
  readonly #onDidAnnounce = new EventSignal<AccessibilityAnnouncement>();
  readonly #onDidChangeAccessibilitySupport = new EventSignal<boolean>();

  /**
   * Event fired whenever {@link announce} or any convenience announcer records
   * a new live-region announcement.
   */
  readonly onDidAnnounce: IEvent<AccessibilityAnnouncement> =
    this.#onDidAnnounce.event;

  /**
   * Event fired whenever the resolved {@link isScreenReaderOptimized} state
   * transitions between `true` and `false`.
   */
  readonly onDidChangeAccessibilitySupport: IEvent<boolean> =
    this.#onDidChangeAccessibilitySupport.event;

  /**
   * Creates a new {@link EditorAccessibilityController} with optional initial
   * configuration and an optional {@link ThemeService} for high-contrast theme
   * synchronization.
   */
  constructor(
    options: EditorAccessibilityOptions = {},
    themeService?: ThemeService,
  ) {
    this.#accessibilitySupport = options.accessibilitySupport ?? "auto";
    this.#ariaLabel = options.ariaLabel ?? DEFAULT_EDITOR_ARIA_LABEL;
    this.#readOnly = options.readOnly ?? false;
    this.#pageSize = normalizePageSize(options.pageSize);
    this.#screenReaderDetected = options.screenReaderDetected ?? false;
    this.#preferDarkHighContrast = options.preferDarkHighContrast ?? true;
    this.#themeService = themeService ?? null;

    if (options.highContrast === true) {
      this.syncHighContrast(true, this.#preferDarkHighContrast);
    }
  }

  /**
   * Returns `true` when screen-reader optimizations are active:
   * - `true` when `accessibilitySupport === "on"`,
   * - `false` when `accessibilitySupport === "off"`,
   * - the detected screen-reader state when `accessibilitySupport === "auto"`.
   */
  isScreenReaderOptimized(): boolean {
    if (this.#accessibilitySupport === "on") {
      return true;
    }
    if (this.#accessibilitySupport === "off") {
      return false;
    }
    return this.#screenReaderDetected;
  }

  /**
   * Updates the externally detected screen-reader flag and emits
   * {@link onDidChangeAccessibilitySupport} if the effective
   * {@link isScreenReaderOptimized} state changed.
   */
  setScreenReaderDetected(detected: boolean): void {
    const prevOptimized = this.isScreenReaderOptimized();
    this.#screenReaderDetected = detected;
    const nextOptimized = this.isScreenReaderOptimized();
    if (prevOptimized !== nextOptimized && !this.#disposed) {
      this.#onDidChangeAccessibilitySupport.fire(nextOptimized);
    }
  }

  /**
   * Applies partial accessibility option updates, synchronizing high-contrast
   * theme state and emitting {@link onDidChangeAccessibilitySupport} if the
   * effective screen-reader optimization mode changed.
   */
  updateOptions(options: Partial<EditorAccessibilityOptions>): void {
    const prevOptimized = this.isScreenReaderOptimized();

    if (options.accessibilitySupport !== undefined) {
      this.#accessibilitySupport = options.accessibilitySupport;
    }
    if (options.ariaLabel !== undefined) {
      this.#ariaLabel = options.ariaLabel;
    }
    if (options.readOnly !== undefined) {
      this.#readOnly = options.readOnly;
    }
    if (options.pageSize !== undefined) {
      this.#pageSize = normalizePageSize(options.pageSize);
    }
    if (options.screenReaderDetected !== undefined) {
      this.#screenReaderDetected = options.screenReaderDetected;
    }
    if (options.preferDarkHighContrast !== undefined) {
      this.#preferDarkHighContrast = options.preferDarkHighContrast;
    }
    if (options.highContrast !== undefined) {
      this.syncHighContrast(options.highContrast, this.#preferDarkHighContrast);
    } else if (
      options.preferDarkHighContrast !== undefined &&
      this.#highContrast
    ) {
      this.syncHighContrast(true, this.#preferDarkHighContrast);
    }

    const nextOptimized = this.isScreenReaderOptimized();
    if (prevOptimized !== nextOptimized && !this.#disposed) {
      this.#onDidChangeAccessibilitySupport.fire(nextOptimized);
    }
  }

  /**
   * Computes the current WAI-ARIA attribute snapshot for the editor surface,
   * incorporating read-only state, screen-reader role selection, and optional
   * suggest-popup context.
   */
  getAriaAttributes(context?: EditorAriaContext): EditorAriaAttributes {
    const suggestVisible = context?.suggestVisible === true;
    const rawDescendant = context?.activeDescendantId ?? null;
    const ariaActiveDescendant =
      context?.suggestVisible === false
        ? null
        : rawDescendant !== null && rawDescendant.length > 0
          ? rawDescendant
          : null;

    let ariaAutocomplete: "both" | "list" | "none";
    if (this.#readOnly) {
      ariaAutocomplete = "none";
    } else if (suggestVisible) {
      ariaAutocomplete = "both";
    } else {
      ariaAutocomplete = "list";
    }

    return {
      role: this.isScreenReaderOptimized() ? "textbox" : "code",
      ariaMultiline: "true",
      ariaReadonly: this.#readOnly ? "true" : "false",
      ariaLabel: this.#ariaLabel,
      ariaAutocomplete,
      ariaActiveDescendant,
      ariaDescription: this.#buildAriaDescription(),
      ariaHasPopup: suggestVisible ? "listbox" : "false",
    };
  }

  /**
   * Builds a {@link WidgetAccessibility} record ready to assign onto a
   * `@fourjs/ui` `UIWidget` so `installAccessibilityMirror` projects the editor
   * natively into the hidden accessibility DOM tree.
   */
  toWidgetAccessibility(): WidgetAccessibility {
    return {
      role: "textbox",
      label: this.#ariaLabel,
      description: this.#buildAriaDescription(),
      tabIndex: 0,
    };
  }

  /**
   * Computes a bounded screen-reader page window around the active cursor of
   * `selection` so assistive technologies never receive a 100k+ line textarea.
   *
   * Page index is determined from the active cursor line via
   * `Math.floor((cursorLine - 1) / pageSize)`. Both LTR and RTL selections
   * produce ordered UTF-16 `[selectionStart, selectionEnd]` offsets clamped to
   * the page boundaries.
   */
  computeScreenReaderPage(
    model: ITextModel,
    selection: Selection,
  ): ScreenReaderPage {
    const lineCount = Math.max(1, model.getLineCount());
    const cursorPos = model.validatePosition({
      lineNumber: selection.positionLineNumber,
      column: selection.positionColumn,
    });
    const validatedRange = model.validateRange(selection);

    const pageSize = this.#pageSize;
    const totalPages = Math.max(1, Math.ceil(lineCount / pageSize));
    const pageIndex = Math.floor((cursorPos.lineNumber - 1) / pageSize);
    const startLineNumber = pageIndex * pageSize + 1;
    const endLineNumber = Math.min(lineCount, startLineNumber + pageSize - 1);

    const pageLineCount = endLineNumber - startLineNumber + 1;
    const lines = new Array<string>(pageLineCount);
    const lineStartOffsets = new Array<number>(pageLineCount);
    let runningOffset = 0;

    for (let i = 0; i < pageLineCount; i++) {
      const content = model.getLineContent(startLineNumber + i);
      lines[i] = content;
      lineStartOffsets[i] = runningOffset;
      runningOffset += content.length + 1;
    }

    const value = lines.join("\n");

    const positionToPageOffset = (
      lineNumber: number,
      column: number,
    ): number => {
      if (lineNumber < startLineNumber) {
        return 0;
      }
      if (lineNumber > endLineNumber) {
        return value.length;
      }
      const lineIdx = lineNumber - startLineNumber;
      const lineLen = lines[lineIdx].length;
      const colOffset = Math.min(Math.max(0, column - 1), lineLen);
      return lineStartOffsets[lineIdx] + colOffset;
    };

    const selectionStart = positionToPageOffset(
      validatedRange.startLineNumber,
      validatedRange.startColumn,
    );
    const selectionEnd = positionToPageOffset(
      validatedRange.endLineNumber,
      validatedRange.endColumn,
    );

    return {
      startLineNumber,
      endLineNumber,
      value,
      selectionStart,
      selectionEnd,
      pageIndex,
      totalPages,
    };
  }

  /**
   * Records a deterministic live-region announcement with a monotonic ID,
   * appends it to the bounded history (retaining at most
   * {@link MAX_ANNOUNCEMENT_HISTORY} entries), and emits
   * {@link onDidAnnounce}.
   */
  announce(
    message: string,
    politeness: AriaLivePoliteness = "polite",
  ): AccessibilityAnnouncement {
    const announcement: AccessibilityAnnouncement = {
      id: this.#nextAnnouncementId++,
      message,
      politeness,
    };
    if (!this.#disposed) {
      this.#announcements.push(announcement);
      if (this.#announcements.length > MAX_ANNOUNCEMENT_HISTORY) {
        this.#announcements.shift();
      }
      this.#onDidAnnounce.fire(announcement);
    }
    return announcement;
  }

  /**
   * Announces the validated cursor line, column, line contents (or `"blank"`),
   * and any diagnostic markers intersecting the cursor's line.
   */
  announceCursorPosition(
    model: ITextModel,
    position: IPosition,
    markers?: readonly IMarker[],
  ): AccessibilityAnnouncement {
    const pos = model.validatePosition(position);
    const lineContent = model.getLineContent(pos.lineNumber);
    const contentLabel = lineContent.length > 0 ? lineContent : "blank";
    const baseMessage = `Line ${String(pos.lineNumber)}, Column ${String(pos.column)}: ${contentLabel}`;

    const markerSummary =
      markers !== undefined && markers.length > 0
        ? summarizeLineMarkers(markers, pos.lineNumber)
        : null;

    if (markerSummary === null) {
      return this.announce(baseMessage, "polite");
    }
    const separator = /[.;:!?]$/.test(baseMessage) ? " " : "; ";
    return this.announce(
      `${baseMessage}${separator}${markerSummary}`,
      "polite",
    );
  }

  /**
   * Announces that the folding region starting at `lineNumber` was collapsed
   * or expanded.
   */
  announceFoldState(
    lineNumber: number,
    collapsed: boolean,
  ): AccessibilityAnnouncement {
    const state = collapsed ? "collapsed" : "expanded";
    return this.announce(`Line ${String(lineNumber)} ${state}`, "polite");
  }

  /**
   * Announces the current search match status for `query`.
   *
   * `currentIndex` is zero-based (`-1` when no match is active).
   */
  announceFindResult(
    currentIndex: number,
    totalMatches: number,
    query: string,
  ): AccessibilityAnnouncement {
    const hasQuery = query.length > 0;
    const querySuffix = hasQuery ? ` for "${query}"` : "";

    if (totalMatches <= 0) {
      return this.announce(`No results${querySuffix}`, "polite");
    }
    if (currentIndex < 0) {
      const noun = totalMatches === 1 ? "result" : "results";
      return this.announce(
        `${String(totalMatches)} ${noun}${querySuffix}`,
        "polite",
      );
    }

    const displayIndex = Math.max(
      1,
      Math.min(Math.floor(currentIndex) + 1, totalMatches),
    );
    return this.announce(
      `Result ${String(displayIndex)} of ${String(totalMatches)}${querySuffix}`,
      "polite",
    );
  }

  /**
   * Announces the currently focused IntelliSense suggestion item.
   *
   * `index` is zero-based within the `total` suggestions list.
   */
  announceSuggestion(
    label: string,
    index: number,
    total: number,
    kindLabel?: string,
  ): AccessibilityAnnouncement {
    const parts: string[] = [label];
    if (kindLabel !== undefined && kindLabel.trim().length > 0) {
      parts.push(kindLabel.trim());
    }
    if (total > 0) {
      const displayIndex = Math.max(1, Math.min(Math.floor(index) + 1, total));
      parts.push(`${String(displayIndex)} of ${String(total)}`);
    }
    return this.announce(parts.join(", "), "polite");
  }

  /**
   * Returns a snapshot of the bounded announcement history in chronological
   * order.
   */
  getAnnouncements(): readonly AccessibilityAnnouncement[] {
    return this.#announcements.slice();
  }

  /**
   * Clears all recorded announcements from history without resetting the
   * monotonic announcement ID sequence.
   */
  clearAnnouncements(): void {
    this.#announcements.length = 0;
  }

  /**
   * Synchronizes high-contrast mode with the bound {@link ThemeService}.
   *
   * When `enabled` is `true`, switches to `"hc-black"` (dark) or `"hc-light"`
   * (light) while remembering the prior non-high-contrast theme. When `enabled`
   * becomes `false`, restores the remembered theme (or falls back to `"vs-dark"`
   * / `"vs"` if the service started in a high-contrast theme). Returns the
   * resulting active theme name, or `null` when no {@link ThemeService} was
   * supplied.
   */
  syncHighContrast(enabled: boolean, preferDark?: boolean): string | null {
    this.#highContrast = enabled;
    if (this.#themeService === null) {
      return null;
    }

    if (enabled) {
      const currentTheme = this.#themeService.getTheme();
      if (!currentTheme.isHighContrast) {
        this.#previousThemeName = currentTheme.name;
      }
      const useDark = preferDark ?? this.#preferDarkHighContrast;
      const targetTheme = useDark ? "hc-black" : "hc-light";
      this.#themeService.setTheme(targetTheme);
      return this.#themeService.getThemeName();
    }

    const restoreTarget = this.#previousThemeName;
    this.#previousThemeName = null;
    if (restoreTarget !== null && this.#themeService.hasTheme(restoreTarget)) {
      this.#themeService.setTheme(restoreTarget);
      return this.#themeService.getThemeName();
    }

    const currentTheme = this.#themeService.getTheme();
    if (currentTheme.isHighContrast) {
      const fallbackTheme = currentTheme.isDark ? "vs-dark" : "vs";
      this.#themeService.setTheme(fallbackTheme);
    }
    return this.#themeService.getThemeName();
  }

  /**
   * Returns `true` when high-contrast mode is enabled on this controller or
   * the bound {@link ThemeService} currently uses a high-contrast theme.
   */
  isHighContrast(): boolean {
    if (this.#highContrast) {
      return true;
    }
    return (
      this.#themeService !== null &&
      this.#themeService.getTheme().isHighContrast
    );
  }

  /**
   * Returns `true` when reduced motion is active according to `@fourjs/ui`'s
   * {@link prefersReducedMotion}.
   */
  isReducedMotion(): boolean {
    return prefersReducedMotion();
  }

  /**
   * Releases event listeners and clears announcement history. Idempotent.
   */
  dispose(): void {
    if (this.#disposed) {
      return;
    }
    this.#disposed = true;
    this.#announcements.length = 0;
    this.#onDidAnnounce.dispose();
    this.#onDidChangeAccessibilitySupport.dispose();
  }

  #buildAriaDescription(): string {
    const srOptimized = this.isScreenReaderOptimized();
    if (this.#readOnly) {
      return srOptimized
        ? "Read-only code editor (screen reader optimized)."
        : "Read-only code editor.";
    }
    return srOptimized
      ? "Code editor (screen reader optimized). Press Alt+F1 for Accessibility Options."
      : "Code editor. Press Alt+F1 for Accessibility Options.";
  }
}
