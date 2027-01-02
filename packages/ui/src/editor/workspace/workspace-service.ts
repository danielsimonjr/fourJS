/**
 * Multi-model workspace services for `@fourjs/ui/editor`: deterministic glob
 * matching, workspace-wide text/regex search and undoable bulk replace across
 * registered models, fuzzy-ranked workspace symbol queries across language
 * providers, and cross-file diagnostic problem aggregation.
 */

import { DEFAULT_WORD_SEPARATORS } from "../interaction/cursor-helpers.js";
import {
  expandRegexReplacement,
  preserveCaseReplace,
} from "../interaction/find-helpers.js";
import type { LanguageRegistry } from "../language/language-registry.js";
import { getDefaultLanguageRegistry } from "../language/languages-facade.js";
import type { DocumentSymbol, SymbolKind } from "../language/provider-types.js";
import {
  getDefaultMarkerService,
  type IMarker,
  type MarkerService,
} from "../model/markers.js";
import {
  getDefaultModelRegistry,
  type ModelRegistry,
} from "../model/model-registry.js";
import type { IRange, Range } from "../model/primitives.js";
import type { ITextModel } from "../model/text-model-types.js";
import {
  MarkerSeverity,
  Uri,
  type IIdentifiedSingleEditOperation,
} from "../model/uri-events.js";

/** Default maximum number of matches returned by {@link searchWorkspace}. */
export const DEFAULT_WORKSPACE_SEARCH_LIMIT = 1000;

/** Default maximum number of symbols returned by {@link queryWorkspaceSymbols}. */
export const DEFAULT_WORKSPACE_SYMBOL_LIMIT = 200;

/** Shared model include/exclude glob filter options. */
export interface WorkspaceFilterOptions {
  /** Optional include globs; when non-empty, only matching URIs are visited. */
  readonly include?: readonly string[];
  /** Optional exclude globs; matching URIs are skipped. */
  readonly exclude?: readonly string[];
}

/** Options accepted by {@link searchWorkspace}. */
export interface WorkspaceSearchOptions extends WorkspaceFilterOptions {
  /** Model registry to search; defaults to the global model registry. */
  readonly modelRegistry?: ModelRegistry;
  /** Treat `query` as a regular expression. Defaults to `false`. */
  readonly isRegex?: boolean;
  /** Enable case-sensitive matching. Defaults to `false`. */
  readonly matchCase?: boolean;
  /** Restrict matches to whole-word boundaries. Defaults to `false`. */
  readonly matchWholeWord?: boolean;
  /** Custom word separator characters when `matchWholeWord` is `true`. */
  readonly wordSeparators?: string;
  /** Maximum total matches returned across all files. Defaults to `1000`. */
  readonly maxResults?: number;
}

/** Single text match discovered inside a workspace model. */
export interface WorkspaceMatch {
  readonly range: Range;
  readonly lineNumber: number;
  readonly column: number;
  readonly matchText: string;
  readonly preview: string;
}

/** Grouped search matches belonging to a single workspace model. */
export interface WorkspaceFileMatches {
  readonly uri: Uri;
  readonly matches: readonly WorkspaceMatch[];
}

/** Aggregated result returned by {@link searchWorkspace}. */
export interface WorkspaceSearchResult {
  readonly query: string;
  readonly files: readonly WorkspaceFileMatches[];
  readonly totalMatches: number;
  readonly truncated: boolean;
}

/** Options accepted by {@link replaceInWorkspace}. */
export interface WorkspaceReplaceOptions extends WorkspaceFilterOptions {
  /** Model registry to modify; defaults to the global model registry. */
  readonly modelRegistry?: ModelRegistry;
  /** Treat `query` as a regular expression with `$1`/`$&` expansion. */
  readonly isRegex?: boolean;
  /** Enable case-sensitive matching. Defaults to `false`. */
  readonly matchCase?: boolean;
  /** Restrict replacements to whole-word boundaries. Defaults to `false`. */
  readonly matchWholeWord?: boolean;
  /** Custom word separator characters when `matchWholeWord` is `true`. */
  readonly wordSeparators?: string;
  /** Preserve matched casing on literal replacements. Defaults to `false`. */
  readonly preserveCase?: boolean;
}

/** Per-file summary emitted by {@link replaceInWorkspace}. */
export interface WorkspaceFileReplacement {
  readonly uri: Uri;
  readonly replacedCount: number;
}

/** Summary returned by {@link replaceInWorkspace}. */
export interface WorkspaceReplaceResult {
  readonly replacedCount: number;
  readonly filesModified: number;
  readonly files: readonly WorkspaceFileReplacement[];
}

/** Options accepted by {@link queryWorkspaceSymbols}. */
export interface WorkspaceSymbolQueryOptions extends WorkspaceFilterOptions {
  /** Model registry to query; defaults to the global model registry. */
  readonly modelRegistry?: ModelRegistry;
  /** Language registry supplying document symbol providers. */
  readonly languageRegistry?: LanguageRegistry;
  /** Maximum number of ranked symbols returned. Defaults to `200`. */
  readonly maxResults?: number;
}

/** Ranked workspace symbol entry returned by {@link queryWorkspaceSymbols}. */
export interface WorkspaceSymbolMatch {
  readonly name: string;
  readonly detail: string;
  readonly kind: SymbolKind;
  readonly containerName?: string;
  readonly uri: Uri;
  readonly range: IRange;
  readonly selectionRange: IRange;
  readonly score: number;
}

/** Options accepted by {@link collectWorkspaceProblems}. */
export interface WorkspaceProblemsOptions extends WorkspaceFilterOptions {
  /** Marker service to read; defaults to the global marker service. */
  readonly markerService?: MarkerService;
  /** Optional marker owner filter (e.g. `"yaml-service"`). */
  readonly owner?: string;
  /** Optional minimum severity threshold (inclusive). */
  readonly minSeverity?: MarkerSeverity;
}

/** Per-file diagnostic summary returned inside {@link WorkspaceProblemsResult}. */
export interface WorkspaceFileProblems {
  readonly uri: Uri;
  readonly markers: readonly IMarker[];
  readonly errors: number;
  readonly warnings: number;
  readonly infos: number;
  readonly hints: number;
}

/** Aggregated diagnostic counts and per-file groups across the workspace. */
export interface WorkspaceProblemsResult {
  readonly total: number;
  readonly errors: number;
  readonly warnings: number;
  readonly infos: number;
  readonly hints: number;
  readonly files: readonly WorkspaceFileProblems[];
}

function normalizePathForGlob(uriOrPath: Uri | string): string {
  const raw =
    typeof uriOrPath === "string"
      ? uriOrPath.includes("://")
        ? Uri.parse(uriOrPath).path
        : uriOrPath
      : uriOrPath.path;
  return raw.replace(/\\/g, "/");
}

function escapeRegExpChar(ch: string): string {
  return /[.+^${}()|[\]\\]/.test(ch) ? `\\${ch}` : ch;
}

function compileGlobPattern(pattern: string): RegExp {
  const normalized = pattern.replace(/\\/g, "/");
  let source = "^";
  let i = 0;
  while (i < normalized.length) {
    if (normalized[i] === "*" && normalized[i + 1] === "*") {
      if (normalized[i + 2] === "/") {
        source += "(?:.*/)?";
        i += 3;
      } else {
        source += ".*";
        i += 2;
      }
      continue;
    }
    if (normalized[i] === "*") {
      source += "[^/]*";
      i += 1;
      continue;
    }
    if (normalized[i] === "?") {
      source += "[^/]";
      i += 1;
      continue;
    }
    source += escapeRegExpChar(normalized[i]);
    i += 1;
  }
  source += "$";
  return new RegExp(source);
}

/**
 * Matches a {@link Uri} or path string against a glob pattern supporting `*`,
 * `?`, and `**` path-segment wildcards.
 */
export function matchUriGlob(
  uriOrPath: Uri | string,
  pattern: string,
): boolean {
  if (pattern.length === 0) return false;
  const hasSchemeInPattern = pattern.includes("://");
  const candidate = hasSchemeInPattern
    ? (typeof uriOrPath === "string"
        ? uriOrPath
        : uriOrPath.toString()
      ).replace(/\\/g, "/")
    : normalizePathForGlob(uriOrPath);
  const normPattern = pattern.replace(/\\/g, "/");
  const target =
    !hasSchemeInPattern &&
    !normPattern.startsWith("/") &&
    candidate.startsWith("/")
      ? candidate.slice(1)
      : candidate;
  return compileGlobPattern(normPattern).test(target);
}

function matchesWorkspaceFilters(
  uri: Uri,
  include?: readonly string[],
  exclude?: readonly string[],
): boolean {
  if (include && include.length > 0) {
    let matched = false;
    for (const pattern of include) {
      if (matchUriGlob(uri, pattern)) {
        matched = true;
        break;
      }
    }
    if (!matched) return false;
  }
  if (exclude && exclude.length > 0) {
    for (const pattern of exclude) {
      if (matchUriGlob(uri, pattern)) {
        return false;
      }
    }
  }
  return true;
}

function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function selectFilteredModels(
  registry: ModelRegistry,
  include?: readonly string[],
  exclude?: readonly string[],
): ITextModel[] {
  return registry
    .getModels()
    .filter(
      (model) =>
        !model.isDisposed() &&
        matchesWorkspaceFilters(model.uri, include, exclude),
    )
    .sort((a, b) => compareStrings(a.uri.toString(), b.uri.toString()));
}

function isValidRegex(pattern: string): boolean {
  try {
    return new RegExp(pattern) instanceof RegExp;
  } catch {
    return false;
  }
}

/**
 * Searches all matching models in a {@link ModelRegistry} deterministically
 * (sorted by canonical URI) with regex, case, whole-word, glob, and result-cap
 * support.
 */
export function searchWorkspace(
  query: string,
  options: WorkspaceSearchOptions = {},
): WorkspaceSearchResult {
  if (query.length === 0) {
    return { query, files: [], totalMatches: 0, truncated: false };
  }
  const isRegex = options.isRegex ?? false;
  if (isRegex && !isValidRegex(query)) {
    return { query, files: [], totalMatches: 0, truncated: false };
  }

  const registry = options.modelRegistry ?? getDefaultModelRegistry();
  const matchCase = options.matchCase ?? false;
  const wordSeparators = options.matchWholeWord
    ? (options.wordSeparators ?? DEFAULT_WORD_SEPARATORS)
    : null;
  const maxResults = Math.max(
    1,
    Math.floor(options.maxResults ?? DEFAULT_WORKSPACE_SEARCH_LIMIT),
  );

  const models = selectFilteredModels(
    registry,
    options.include,
    options.exclude,
  );
  const files: WorkspaceFileMatches[] = [];
  let totalMatches = 0;
  let truncated = false;

  for (const model of models) {
    const remaining = maxResults - totalMatches;
    if (remaining <= 0) {
      const probe = model.findMatches(
        query,
        false,
        isRegex,
        matchCase,
        wordSeparators,
        false,
        1,
      );
      if (probe.length > 0) {
        truncated = true;
        break;
      }
      continue;
    }

    const found = model.findMatches(
      query,
      false,
      isRegex,
      matchCase,
      wordSeparators,
      false,
      remaining + 1,
    );
    if (found.length === 0) continue;

    if (found.length > remaining) {
      truncated = true;
    }
    const slice = found.slice(0, remaining);
    const matches: WorkspaceMatch[] = slice.map((m) => ({
      range: m.range,
      lineNumber: m.range.startLineNumber,
      column: m.range.startColumn,
      matchText: model.getValueInRange(m.range),
      preview: model.getLineContent(m.range.startLineNumber),
    }));
    files.push({ uri: model.uri, matches });
    totalMatches += matches.length;
  }

  return { query, files, totalMatches, truncated };
}

/**
 * Performs an undoable bulk search-and-replace across all matching models in a
 * {@link ModelRegistry}. Each modified model receives a grouped undo entry so
 * `model.undo()` restores its previous text in one step.
 */
export function replaceInWorkspace(
  query: string,
  replacement: string,
  options: WorkspaceReplaceOptions = {},
): WorkspaceReplaceResult {
  if (query.length === 0) {
    return { replacedCount: 0, filesModified: 0, files: [] };
  }
  const isRegex = options.isRegex ?? false;
  if (isRegex && !isValidRegex(query)) {
    return { replacedCount: 0, filesModified: 0, files: [] };
  }

  const registry = options.modelRegistry ?? getDefaultModelRegistry();
  const matchCase = options.matchCase ?? false;
  const wordSeparators = options.matchWholeWord
    ? (options.wordSeparators ?? DEFAULT_WORD_SEPARATORS)
    : null;
  const preserveCase = options.preserveCase ?? false;

  const models = selectFilteredModels(
    registry,
    options.include,
    options.exclude,
  );
  const files: WorkspaceFileReplacement[] = [];
  let replacedCount = 0;

  for (const model of models) {
    if (model.isDisposed() || registry.getModel(model.uri) !== model) continue;
    const found = model.findMatches(
      query,
      false,
      isRegex,
      matchCase,
      wordSeparators,
      isRegex,
    );
    if (found.length === 0) continue;

    const edits: IIdentifiedSingleEditOperation[] = found.map((m) => {
      const matched = model.getValueInRange(m.range);
      let text: string;
      if (isRegex) {
        text = expandRegexReplacement(replacement, m, model.getEOL());
      } else if (preserveCase) {
        text = preserveCaseReplace(matched, replacement);
      } else {
        text = replacement;
      }
      return { range: m.range, text };
    });

    model.pushStackElement();
    model.pushEditOperations(null, edits, () => null, "workspace.replace");
    if (!model.isDisposed()) model.pushStackElement();

    files.push({ uri: model.uri, replacedCount: edits.length });
    replacedCount += edits.length;
  }

  return {
    replacedCount,
    filesModified: files.length,
    files,
  };
}

function scoreSymbolMatch(name: string, query: string): number {
  const trimmed = query.trim();
  if (trimmed.length === 0) return 1;

  const lowerName = name.toLowerCase();
  const lowerQuery = trimmed.toLowerCase();

  if (lowerName === lowerQuery) return 100;
  if (lowerName.startsWith(lowerQuery)) {
    return 80 + Math.max(0, 15 - (lowerName.length - lowerQuery.length));
  }
  const subIdx = lowerName.indexOf(lowerQuery);
  if (subIdx >= 0) {
    const boundaryBonus =
      subIdx > 0 && /[^a-z0-9]/i.test(name[subIdx - 1]) ? 8 : 0;
    return 60 + boundaryBonus - Math.min(20, subIdx);
  }

  let qi = 0;
  let consecutive = 0;
  let maxConsecutive = 0;
  for (let ni = 0; ni < lowerName.length && qi < lowerQuery.length; ni++) {
    if (lowerName[ni] === lowerQuery[qi]) {
      qi++;
      consecutive++;
      if (consecutive > maxConsecutive) maxConsecutive = consecutive;
    } else {
      consecutive = 0;
    }
  }
  if (qi < lowerQuery.length) return 0;
  return 30 + Math.min(20, maxConsecutive * 3);
}

function flattenSymbols(
  symbols: readonly DocumentSymbol[],
  uri: Uri,
  query: string,
  containerName: string | undefined,
  out: WorkspaceSymbolMatch[],
): void {
  for (const sym of symbols) {
    const score = scoreSymbolMatch(sym.name, query);
    if (score > 0) {
      out.push({
        name: sym.name,
        detail: sym.detail,
        kind: sym.kind,
        containerName,
        uri,
        range: sym.range,
        selectionRange: sym.selectionRange,
        score,
      });
    }
    if (sym.children && sym.children.length > 0) {
      flattenSymbols(sym.children, uri, query, sym.name, out);
    }
  }
}

/**
 * Queries document symbols across all matching models using `languageRegistry`
 * and returns fuzzy-ranked {@link WorkspaceSymbolMatch} results.
 */
export async function queryWorkspaceSymbols(
  query: string,
  options: WorkspaceSymbolQueryOptions = {},
): Promise<WorkspaceSymbolMatch[]> {
  const modelRegistry = options.modelRegistry ?? getDefaultModelRegistry();
  const languageRegistry =
    options.languageRegistry ?? getDefaultLanguageRegistry();
  const maxResults = Math.max(
    1,
    Math.floor(options.maxResults ?? DEFAULT_WORKSPACE_SYMBOL_LIMIT),
  );

  const models = selectFilteredModels(
    modelRegistry,
    options.include,
    options.exclude,
  );
  const matches: WorkspaceSymbolMatch[] = [];

  for (const model of models) {
    const symbols = await languageRegistry.provideDocumentSymbols(model);
    if (symbols.length > 0) {
      flattenSymbols(symbols, model.uri, query, undefined, matches);
    }
  }

  matches.sort((a, b) => {
    if (a.score !== b.score) return b.score - a.score;
    const uriCmp = compareStrings(a.uri.toString(), b.uri.toString());
    if (query.trim().length > 0 && a.name.length !== b.name.length) {
      return a.name.length - b.name.length;
    }
    if (uriCmp !== 0) return uriCmp;
    return a.range.startLineNumber - b.range.startLineNumber;
  });

  return matches.slice(0, maxResults);
}

/**
 * Collects and aggregates diagnostic markers from a {@link MarkerService}
 * across workspace files, grouped by URI with severity counts.
 */
export function collectWorkspaceProblems(
  options: WorkspaceProblemsOptions = {},
): WorkspaceProblemsResult {
  const markerService = options.markerService ?? getDefaultMarkerService();
  const minSeverity = options.minSeverity ?? MarkerSeverity.Hint;
  const rawMarkers = markerService.getModelMarkers(
    options.owner !== undefined ? { owner: options.owner } : undefined,
  );

  const grouped = new Map<string, { uri: Uri; markers: IMarker[] }>();
  let total = 0;
  let errors = 0;
  let warnings = 0;
  let infos = 0;
  let hints = 0;

  for (const marker of rawMarkers) {
    if (marker.severity < minSeverity) continue;
    if (
      !matchesWorkspaceFilters(
        marker.resource,
        options.include,
        options.exclude,
      )
    ) {
      continue;
    }
    const key = marker.resource.toString();
    let bucket = grouped.get(key);
    if (!bucket) {
      bucket = { uri: marker.resource, markers: [] };
      grouped.set(key, bucket);
    }
    bucket.markers.push(marker);
    total++;
    if (marker.severity === MarkerSeverity.Error) errors++;
    else if (marker.severity === MarkerSeverity.Warning) warnings++;
    else if (marker.severity === MarkerSeverity.Info) infos++;
    else hints++;
  }

  const keys = Array.from(grouped.keys()).sort(compareStrings);
  const files: WorkspaceFileProblems[] = keys.map((key) => {
    const bucket = grouped.get(key)!;
    let fileErrors = 0;
    let fileWarnings = 0;
    let fileInfos = 0;
    let fileHints = 0;
    for (const marker of bucket.markers) {
      if (marker.severity === MarkerSeverity.Error) fileErrors++;
      else if (marker.severity === MarkerSeverity.Warning) fileWarnings++;
      else if (marker.severity === MarkerSeverity.Info) fileInfos++;
      else fileHints++;
    }
    return {
      uri: bucket.uri,
      markers: bucket.markers,
      errors: fileErrors,
      warnings: fileWarnings,
      infos: fileInfos,
      hints: fileHints,
    };
  });

  return { total, errors, warnings, infos, hints, files };
}
