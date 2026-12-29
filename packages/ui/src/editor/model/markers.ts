/**
 * Diagnostic markers service (`MarkerService`), squiggle decoration projection,
 * and file-level diagnostic navigation (F8 / Shift+F8) for the `@fourjs/ui`
 * code editor subsystem.
 *
 * Original clean TypeScript implementation for fourJS. Public API shapes,
 * severity/tag semantics, squiggle decoration projection, and marker
 * navigation are designed to be compatible with the MIT-licensed Monaco Editor
 * / VS Code `IMarkerService` architecture.
 */

import type {
  IEditorDecorationsCollection,
  IModelDecorationOptions,
  IModelDeltaDecoration,
} from "./decorations.js";
import { Position, Range, type IPosition } from "./primitives.js";
import type { ITextModel } from "./text-model-types.js";
import {
  EventSignal,
  MarkerSeverity,
  MarkerTag,
  OverviewRulerLane,
  TrackedRangeStickiness,
  Uri,
  type EditorDisposable,
  type IEvent,
  type IMarkdownString,
} from "./uri-events.js";

/**
 * Related diagnostic location referenced by an {@link IMarkerData} entry.
 */
export interface IRelatedInformation {
  /** Canonical URI of the document containing the related location. */
  readonly resource: Uri;
  /** Human-readable explanation for the related location. */
  readonly message: string;
  /** 1-based starting line number of the related location. */
  readonly startLineNumber: number;
  /** 1-based starting column of the related location. */
  readonly startColumn: number;
  /** 1-based ending line number of the related location. */
  readonly endLineNumber: number;
  /** 1-based ending column of the related location. */
  readonly endColumn: number;
}

/**
 * Diagnostic code identifier, either a plain string or an object pairing a
 * code string with a documentation target {@link Uri}.
 */
export type IMarkerCode =
  | string
  | {
      /** Diagnostic code identifier (e.g. `"TS2322"`). */
      readonly value: string;
      /** Documentation {@link Uri} explaining this diagnostic code. */
      readonly target: Uri;
    };

/**
 * Input diagnostic descriptor accepted by {@link MarkerService.setModelMarkers}.
 */
export interface IMarkerData {
  /** Optional diagnostic code string or code-with-target object. */
  readonly code?: IMarkerCode;
  /** Diagnostic severity level. */
  readonly severity: MarkerSeverity;
  /** Human-readable diagnostic message. */
  readonly message: string;
  /** Optional diagnostic source label (e.g. `"ts"`, `"eslint"`). */
  readonly source?: string;
  /** 1-based starting line number. */
  readonly startLineNumber: number;
  /** 1-based starting column. */
  readonly startColumn: number;
  /** 1-based ending line number. */
  readonly endLineNumber: number;
  /** 1-based ending column. */
  readonly endColumn: number;
  /** Optional related diagnostic locations across one or more documents. */
  readonly relatedInformation?: readonly IRelatedInformation[];
  /** Optional supplemental diagnostic tags (unnecessary / deprecated). */
  readonly tags?: readonly MarkerTag[];
}

/**
 * Stored diagnostic marker bound to a specific owner and document {@link Uri}.
 */
export interface IMarker extends IMarkerData {
  /** Diagnostic owner identifier (e.g. `"typescript"`, `"eslint"`). */
  readonly owner: string;
  /** Canonical {@link Uri} of the model this marker belongs to. */
  readonly resource: Uri;
}

/**
 * Filter criteria accepted by {@link MarkerService.getModelMarkers}.
 */
export interface IMarkerFilter {
  /** Restrict results to markers belonging to this owner. */
  readonly owner?: string;
  /** Restrict results to markers on this document {@link Uri} or URI string. */
  readonly resource?: Uri | string;
  /** Maximum number of markers to return after canonical sorting. */
  readonly take?: number;
}

interface OwnerEntry {
  markers: readonly IMarker[];
  readonly collection: IEditorDecorationsCollection;
}

interface ResourceEntry {
  readonly uri: Uri;
  readonly model: ITextModel;
  readonly disposeSub: EditorDisposable;
  readonly owners: Map<string, OwnerEntry>;
}

/** Inline squiggle style classes indexed by {@link MarkerSeverity}. */
const SEVERITY_INLINE_CLASS: Readonly<Record<MarkerSeverity, string>> = {
  [MarkerSeverity.Error]: "four-editor-squiggle-error",
  [MarkerSeverity.Warning]: "four-editor-squiggle-warning",
  [MarkerSeverity.Info]: "four-editor-squiggle-info",
  [MarkerSeverity.Hint]: "four-editor-squiggle-hint",
};

/** Overview ruler and minimap hex colors indexed by {@link MarkerSeverity}. */
const SEVERITY_COLOR: Readonly<Record<MarkerSeverity, string>> = {
  [MarkerSeverity.Error]: "#e51400",
  [MarkerSeverity.Warning]: "#e9a700",
  [MarkerSeverity.Info]: "#3794ff",
  [MarkerSeverity.Hint]: "#75beff",
};

/** Lazy singleton backing module-level marker helpers. */
let defaultMarkerService: MarkerService | null = null;

function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function compareMarkers(a: IMarker, b: IMarker): number {
  const resCmp = compareStrings(a.resource.toString(), b.resource.toString());
  if (resCmp !== 0) return resCmp;
  if (a.startLineNumber !== b.startLineNumber) {
    return a.startLineNumber - b.startLineNumber;
  }
  if (a.startColumn !== b.startColumn) {
    return a.startColumn - b.startColumn;
  }
  if (a.severity !== b.severity) {
    return b.severity - a.severity;
  }
  if (a.endLineNumber !== b.endLineNumber) {
    return a.endLineNumber - b.endLineNumber;
  }
  if (a.endColumn !== b.endColumn) {
    return a.endColumn - b.endColumn;
  }
  const ownerCmp = compareStrings(a.owner, b.owner);
  if (ownerCmp !== 0) return ownerCmp;
  return compareStrings(a.message, b.message);
}

/**
 * Derives a deterministic positive 31-bit decoration owner ID from a string
 * owner key using FNV-1a hashing.
 */
function deriveOwnerId(owner: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < owner.length; i++) {
    hash ^= owner.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 1) | 1;
}

function buildInlineClassName(
  severity: MarkerSeverity,
  tags?: readonly MarkerTag[],
): string {
  const classes: string[] = [SEVERITY_INLINE_CLASS[severity]];
  if (tags && tags.length > 0) {
    if (tags.includes(MarkerTag.Unnecessary)) {
      classes.push("four-editor-tag-unnecessary");
    }
    if (tags.includes(MarkerTag.Deprecated)) {
      classes.push("four-editor-tag-deprecated");
    }
  }
  return classes.join(" ");
}

function formatMarkerHoverMessage(marker: IMarkerData): IMarkdownString {
  const parts: string[] = [];
  if (marker.source !== undefined && marker.source.length > 0) {
    parts.push(`[${marker.source}]`);
  }
  parts.push(marker.message);
  if (marker.code !== undefined) {
    if (typeof marker.code === "string") {
      if (marker.code.length > 0) {
        parts.push(`(${marker.code})`);
      }
    } else if (marker.code.value.length > 0) {
      const targetStr = marker.code.target.toString();
      const formatted =
        targetStr.length > 0
          ? `[${marker.code.value}](${targetStr})`
          : marker.code.value;
      parts.push(`(${formatted})`);
    }
  }
  return { value: parts.join(" ") };
}

function markerToDeltaDecoration(marker: IMarker): IModelDeltaDecoration {
  const color = SEVERITY_COLOR[marker.severity];
  const showInMinimap =
    marker.severity === MarkerSeverity.Error ||
    marker.severity === MarkerSeverity.Warning;
  const options: IModelDecorationOptions = {
    inlineClassName: buildInlineClassName(marker.severity, marker.tags),
    overviewRuler: {
      color,
      position: OverviewRulerLane.Right,
    },
    ...(showInMinimap
      ? {
          minimap: {
            color,
            position: 1,
          },
        }
      : {}),
    hoverMessage: formatMarkerHoverMessage(marker),
    stickiness: TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
    showIfCollapsed: true,
    zIndex: marker.severity,
    description: `marker:${marker.owner}`,
  };
  return {
    range: new Range(
      marker.startLineNumber,
      marker.startColumn,
      marker.endLineNumber,
      marker.endColumn,
    ),
    options,
  };
}

function cloneMarker(
  model: ITextModel,
  owner: string,
  data: IMarkerData,
): IMarker {
  const validRange = model.validateRange({
    startLineNumber: data.startLineNumber,
    startColumn: data.startColumn,
    endLineNumber: data.endLineNumber,
    endColumn: data.endColumn,
  });
  return {
    owner,
    resource: model.uri,
    severity: data.severity,
    message: data.message,
    startLineNumber: validRange.startLineNumber,
    startColumn: validRange.startColumn,
    endLineNumber: validRange.endLineNumber,
    endColumn: validRange.endColumn,
    ...(data.code !== undefined
      ? {
          code:
            typeof data.code === "string"
              ? data.code
              : { value: data.code.value, target: data.code.target },
        }
      : {}),
    ...(data.source !== undefined ? { source: data.source } : {}),
    ...(data.relatedInformation !== undefined
      ? {
          relatedInformation: data.relatedInformation.map((info) => ({
            resource: info.resource,
            message: info.message,
            startLineNumber: info.startLineNumber,
            startColumn: info.startColumn,
            endLineNumber: info.endLineNumber,
            endColumn: info.endColumn,
          })),
        }
      : {}),
    ...(data.tags !== undefined ? { tags: [...data.tags] } : {}),
  };
}

/**
 * Deterministic diagnostic marker store with squiggle decoration projection,
 * overview ruler / minimap indicators, automatic cleanup on model disposal,
 * and next/previous diagnostic navigation.
 */
export class MarkerService implements EditorDisposable {
  readonly #resources = new Map<string, ResourceEntry>();
  readonly #onDidChangeMarkers = new EventSignal<readonly Uri[]>();
  #disposed = false;

  /**
   * Event fired whenever markers are added, replaced, or removed for one or
   * more document URIs.
   */
  readonly onDidChangeMarkers: IEvent<readonly Uri[]> =
    this.#onDidChangeMarkers.event;

  /**
   * Replaces all diagnostic markers for `(model, owner)`, validates their
   * ranges against `model`, projects squiggle/overview/minimap decorations
   * onto `model`, and emits {@link onDidChangeMarkers}.
   */
  setModelMarkers(
    model: ITextModel,
    owner: string,
    markers: readonly IMarkerData[],
  ): void {
    if (this.#disposed || model.isDisposed()) {
      return;
    }

    const uriKey = model.uri.toString();
    let entry = this.#resources.get(uriKey);

    if (entry !== undefined && entry.model !== model) {
      this.#teardownResourceEntry(uriKey, entry);
      entry = undefined;
    }

    if (markers.length === 0) {
      if (entry === undefined) {
        return;
      }
      const ownerEntry = entry.owners.get(owner);
      if (ownerEntry === undefined) {
        return;
      }
      ownerEntry.collection.clear();
      entry.owners.delete(owner);
      if (entry.owners.size === 0) {
        entry.disposeSub.dispose();
        this.#resources.delete(uriKey);
      }
      this.#onDidChangeMarkers.fire([model.uri]);
      return;
    }

    if (entry === undefined) {
      const owners = new Map<string, OwnerEntry>();
      const disposeSub = model.onWillDispose(() => {
        this.#teardownResourceEntry(uriKey, created);
        this.#onDidChangeMarkers.fire([created.uri]);
      });
      const created: ResourceEntry = {
        uri: model.uri,
        model,
        disposeSub,
        owners,
      };
      entry = created;
      this.#resources.set(uriKey, entry);
    }

    const validatedMarkers: IMarker[] = new Array<IMarker>(markers.length);
    const deltaDecorations: IModelDeltaDecoration[] =
      new Array<IModelDeltaDecoration>(markers.length);

    for (let i = 0; i < markers.length; i++) {
      const marker = cloneMarker(model, owner, markers[i]);
      validatedMarkers[i] = marker;
      deltaDecorations[i] = markerToDeltaDecoration(marker);
    }

    let ownerEntry = entry.owners.get(owner);
    if (ownerEntry === undefined) {
      const collection = model.createDecorationsCollection(
        deltaDecorations,
        deriveOwnerId(owner),
      );
      ownerEntry = { markers: validatedMarkers, collection };
      entry.owners.set(owner, ownerEntry);
    } else {
      ownerEntry.markers = validatedMarkers;
      ownerEntry.collection.set(deltaDecorations);
    }

    this.#onDidChangeMarkers.fire([model.uri]);
  }

  /**
   * Returns diagnostic markers matching `filter`, sorted deterministically by
   * resource URI, start position ascending, and severity descending, honoring
   * `filter.take` if specified.
   */
  getModelMarkers(filter?: IMarkerFilter): IMarker[] {
    if (filter?.take !== undefined && filter.take <= 0) {
      return [];
    }

    const result: IMarker[] = [];

    if (filter?.resource !== undefined) {
      const entry = this.#resolveResourceEntry(filter.resource);
      if (entry !== undefined) {
        this.#collectOwnerMarkers(entry, filter.owner, result);
      }
    } else {
      for (const entry of this.#resources.values()) {
        this.#collectOwnerMarkers(entry, filter?.owner, result);
      }
    }

    result.sort(compareMarkers);

    if (filter?.take !== undefined && result.length > filter.take) {
      return result.slice(0, filter.take);
    }
    return result;
  }

  /**
   * Returns all markers on `model` whose range contains `position`, sorted
   * deterministically by position and descending severity.
   */
  getMarkersAtPosition(model: ITextModel, position: IPosition): IMarker[] {
    const entry = this.#resources.get(model.uri.toString());
    if (entry === undefined) {
      return [];
    }
    const result: IMarker[] = [];
    for (const ownerEntry of entry.owners.values()) {
      for (const marker of ownerEntry.markers) {
        if (Range.containsPosition(marker, position)) {
          result.push(marker);
        }
      }
    }
    result.sort(compareMarkers);
    return result;
  }

  /**
   * Returns the next diagnostic marker on `model` starting strictly after
   * `position` (wrapping around to the first marker in the document), or
   * `null` if no marker meets `minSeverity`.
   */
  getNextMarker(
    model: ITextModel,
    position: IPosition,
    minSeverity?: MarkerSeverity,
  ): IMarker | null {
    const sorted = this.#getSortedModelMarkers(model, minSeverity);
    if (sorted.length === 0) {
      return null;
    }
    for (const marker of sorted) {
      if (
        Position.isBefore(position, {
          lineNumber: marker.startLineNumber,
          column: marker.startColumn,
        })
      ) {
        return marker;
      }
    }
    return sorted[0];
  }

  /**
   * Returns the previous diagnostic marker on `model` starting strictly before
   * `position` (wrapping around to the last marker in the document), or `null`
   * if no marker meets `minSeverity`.
   */
  getPreviousMarker(
    model: ITextModel,
    position: IPosition,
    minSeverity?: MarkerSeverity,
  ): IMarker | null {
    const sorted = this.#getSortedModelMarkers(model, minSeverity);
    if (sorted.length === 0) {
      return null;
    }

    let candidateIndex = -1;
    for (let i = sorted.length - 1; i >= 0; i--) {
      const marker = sorted[i];
      if (
        Position.isBefore(
          {
            lineNumber: marker.startLineNumber,
            column: marker.startColumn,
          },
          position,
        )
      ) {
        candidateIndex = i;
        break;
      }
    }

    if (candidateIndex === -1) {
      candidateIndex = sorted.length - 1;
    }

    const target = sorted[candidateIndex];
    while (
      candidateIndex > 0 &&
      sorted[candidateIndex - 1].startLineNumber === target.startLineNumber &&
      sorted[candidateIndex - 1].startColumn === target.startColumn
    ) {
      candidateIndex--;
    }
    return sorted[candidateIndex];
  }

  /**
   * Removes all diagnostic markers and squiggle decorations belonging to
   * `owner` across every tracked model and emits {@link onDidChangeMarkers}
   * for all affected URIs.
   */
  removeAllMarkers(owner: string): void {
    const affectedUris: Uri[] = [];
    const emptyKeys: string[] = [];

    for (const [uriKey, entry] of this.#resources) {
      const ownerEntry = entry.owners.get(owner);
      if (ownerEntry === undefined) {
        continue;
      }
      if (!entry.model.isDisposed()) {
        ownerEntry.collection.clear();
      }
      entry.owners.delete(owner);
      affectedUris.push(entry.uri);
      if (entry.owners.size === 0) {
        entry.disposeSub.dispose();
        emptyKeys.push(uriKey);
      }
    }

    for (const key of emptyKeys) {
      this.#resources.delete(key);
    }

    if (affectedUris.length > 0) {
      affectedUris.sort((a, b) => compareStrings(a.toString(), b.toString()));
      this.#onDidChangeMarkers.fire(affectedUris);
    }
  }

  /**
   * Removes all diagnostic markers and projected decorations across all models
   * and owners, emitting {@link onDidChangeMarkers} for affected URIs.
   */
  clear(): void {
    if (this.#resources.size === 0) {
      return;
    }
    const affectedUris: Uri[] = [];
    const entries = Array.from(this.#resources.entries());
    for (const [uriKey, entry] of entries) {
      affectedUris.push(entry.uri);
      this.#teardownResourceEntry(uriKey, entry);
    }
    affectedUris.sort((a, b) => compareStrings(a.toString(), b.toString()));
    this.#onDidChangeMarkers.fire(affectedUris);
  }

  /**
   * Clears all markers and projected decorations, unsubscribes from model
   * disposal hooks, and disposes internal event listeners.
   */
  dispose(): void {
    if (this.#disposed) {
      return;
    }
    this.#disposed = true;
    const entries = Array.from(this.#resources.entries());
    for (const [uriKey, entry] of entries) {
      this.#teardownResourceEntry(uriKey, entry);
    }
    this.#onDidChangeMarkers.dispose();
  }

  #resolveResourceEntry(resource: Uri | string): ResourceEntry | undefined {
    if (typeof resource === "string") {
      return (
        this.#resources.get(resource) ??
        this.#resources.get(Uri.parse(resource).toString())
      );
    }
    return this.#resources.get(resource.toString());
  }

  #collectOwnerMarkers(
    entry: ResourceEntry,
    owner: string | undefined,
    out: IMarker[],
  ): void {
    if (owner !== undefined) {
      const ownerEntry = entry.owners.get(owner);
      if (ownerEntry !== undefined) {
        for (const marker of ownerEntry.markers) {
          out.push(marker);
        }
      }
      return;
    }
    for (const ownerEntry of entry.owners.values()) {
      for (const marker of ownerEntry.markers) {
        out.push(marker);
      }
    }
  }

  #getSortedModelMarkers(
    model: ITextModel,
    minSeverity?: MarkerSeverity,
  ): IMarker[] {
    const entry = this.#resources.get(model.uri.toString());
    if (entry === undefined) {
      return [];
    }
    const result: IMarker[] = [];
    for (const ownerEntry of entry.owners.values()) {
      for (const marker of ownerEntry.markers) {
        if (minSeverity === undefined || marker.severity >= minSeverity) {
          result.push(marker);
        }
      }
    }
    result.sort(compareMarkers);
    return result;
  }

  #teardownResourceEntry(uriKey: string, entry: ResourceEntry): void {
    this.#resources.delete(uriKey);
    entry.disposeSub.dispose();
    if (!entry.model.isDisposed()) {
      for (const ownerEntry of entry.owners.values()) {
        ownerEntry.collection.clear();
      }
    }
    entry.owners.clear();
  }
}

/**
 * Returns the lazily created default {@link MarkerService} singleton.
 */
export function getDefaultMarkerService(): MarkerService {
  if (defaultMarkerService === null) {
    defaultMarkerService = new MarkerService();
  }
  return defaultMarkerService;
}

/**
 * Sets diagnostic markers for `(model, owner)` on the default
 * {@link MarkerService}.
 */
export function setModelMarkers(
  model: ITextModel,
  owner: string,
  markers: readonly IMarkerData[],
): void {
  getDefaultMarkerService().setModelMarkers(model, owner, markers);
}

/**
 * Queries diagnostic markers from the default {@link MarkerService}.
 */
export function getModelMarkers(filter?: IMarkerFilter): IMarker[] {
  return getDefaultMarkerService().getModelMarkers(filter);
}

/**
 * Removes all diagnostic markers belonging to `owner` across all models in the
 * default {@link MarkerService}.
 */
export function removeAllMarkers(owner: string): void {
  getDefaultMarkerService().removeAllMarkers(owner);
}

/**
 * Subscribes to marker change notifications on the default
 * {@link MarkerService}.
 */
export const onDidChangeMarkers: IEvent<readonly Uri[]> = (listener) =>
  getDefaultMarkerService().onDidChangeMarkers(listener);
