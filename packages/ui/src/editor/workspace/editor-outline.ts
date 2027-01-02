/**
 * Hierarchical document outline & active-cursor breadcrumb model for
 * `@fourjs/ui/editor`.
 *
 * Consumes Monaco-compatible {@link DocumentSymbol} trees from any registered
 * `DocumentSymbolProvider` (or direct symbol arrays), providing deterministic
 * sorting (`position`, `name`, `kind`), ancestor-preserving fuzzy & kind
 * filtering, expand/collapse state, and cursor breadcrumb tracking.
 */

import {
  CancellationTokenSource,
  EventSignal,
  type EditorDisposable,
  type IEvent,
} from "../model/uri-events.js";
import type { IPosition, IRange } from "../model/primitives.js";
import type { ITextModel } from "../model/text-model-types.js";
import type { LanguageRegistry } from "../language/language-registry.js";
import { getDefaultLanguageRegistry } from "../language/languages-facade.js";
import type { DocumentSymbol, SymbolKind } from "../language/provider-types.js";

/** Sorting order for sibling symbols in {@link EditorOutlineModel}. */
export type OutlineSortMode = "position" | "name" | "kind";

/** Reason emitted on {@link EditorOutlineModel.onDidChange}. */
export type OutlineChangeReason =
  "symbols" | "sort" | "filter" | "expand" | "active" | "selection";

/** Event payload emitted when outline state changes. */
export interface OutlineChangeEvent {
  readonly reason: OutlineChangeReason;
}

/** Flattened visible row produced by {@link EditorOutlineModel.getVisibleNodes}. */
export interface OutlineTreeItem {
  readonly id: string;
  readonly symbol: DocumentSymbol;
  readonly depth: number;
  readonly hasChildren: boolean;
  readonly expanded: boolean;
  readonly matched: boolean;
  readonly selected: boolean;
  readonly path: readonly string[];
}

interface IndexedSymbolNode {
  readonly id: string;
  readonly symbol: DocumentSymbol;
  readonly path: readonly string[];
  readonly children: readonly IndexedSymbolNode[];
}

function comparePositions(
  aLine: number,
  aCol: number,
  bLine: number,
  bCol: number,
): number {
  if (aLine !== bLine) return aLine - bLine;
  return aCol - bCol;
}

function containsPosition(range: IRange, position: IPosition): boolean {
  if (
    comparePositions(
      position.lineNumber,
      position.column,
      range.startLineNumber,
      range.startColumn,
    ) < 0
  ) {
    return false;
  }
  return (
    comparePositions(
      position.lineNumber,
      position.column,
      range.endLineNumber,
      range.endColumn,
    ) <= 0
  );
}

function compareSymbols(
  a: IndexedSymbolNode,
  b: IndexedSymbolNode,
  mode: OutlineSortMode,
): number {
  if (mode === "name") {
    const cmp = a.symbol.name.localeCompare(b.symbol.name);
    if (cmp !== 0) return cmp;
  } else if (mode === "kind") {
    if (a.symbol.kind !== b.symbol.kind) {
      return a.symbol.kind - b.symbol.kind;
    }
    const cmp = a.symbol.name.localeCompare(b.symbol.name);
    if (cmp !== 0) return cmp;
  }
  return comparePositions(
    a.symbol.selectionRange.startLineNumber,
    a.symbol.selectionRange.startColumn,
    b.symbol.selectionRange.startLineNumber,
    b.symbol.selectionRange.startColumn,
  );
}

function symbolKey(symbol: DocumentSymbol): string {
  return JSON.stringify([symbol.name, symbol.kind, symbol.detail ?? ""]);
}

function symbolPosition(symbol: DocumentSymbol): string {
  const { startLineNumber, startColumn } = symbol.selectionRange;
  return `${startLineNumber}:${startColumn}`;
}

function indexSymbols(
  symbols: readonly DocumentSymbol[],
  parentPath: readonly string[],
  previous: readonly IndexedSymbolNode[],
  byId: Map<string, IndexedSymbolNode>,
  allocateId: () => string,
): IndexedSymbolNode[] {
  const bySymbol = new Map<DocumentSymbol, IndexedSymbolNode | null>();
  const previousByKey = new Map<string, IndexedSymbolNode[]>();
  const keyCounts = new Map<string, number>();
  const ambiguousPositions = new Map<
    string,
    Map<string, IndexedSymbolNode | null>
  >();
  if (previous.length > 0) {
    for (const node of previous) {
      bySymbol.set(node.symbol, bySymbol.has(node.symbol) ? null : node);
      const key = symbolKey(node.symbol);
      const group = previousByKey.get(key);
      if (group) group.push(node);
      else previousByKey.set(key, [node]);
    }
    for (const symbol of symbols) {
      const key = symbolKey(symbol);
      keyCounts.set(key, (keyCounts.get(key) ?? 0) + 1);
    }
  }

  const reserved = new Set<string>();
  for (const symbol of symbols) {
    const node = bySymbol.get(symbol);
    if (node) reserved.add(node.id);
  }
  const result: IndexedSymbolNode[] = [];
  for (const symbol of symbols) {
    let prior = bySymbol.get(symbol) ?? undefined;
    bySymbol.delete(symbol);
    if (!prior && previous.length > 0) {
      const key = symbolKey(symbol);
      const group = previousByKey.get(key);
      if (group?.length === keyCounts.get(key)) {
        if (group?.length === 1) {
          prior = group[0];
        } else {
          // Without provider identity, reuse ambiguous siblings only at their old position.
          let positions = ambiguousPositions.get(key);
          if (!positions) {
            positions = new Map();
            ambiguousPositions.set(key, positions);
            for (const node of group ?? []) {
              const position = symbolPosition(node.symbol);
              positions.set(position, positions.has(position) ? null : node);
            }
          }
          prior = positions.get(symbolPosition(symbol)) ?? undefined;
        }
        if (prior && reserved.has(prior.id)) prior = undefined;
      }
    }
    const id = prior?.id ?? allocateId();
    if (prior) reserved.add(id);
    const path = [...parentPath, symbol.name];
    const children = symbol.children
      ? indexSymbols(
          symbol.children,
          path,
          prior?.children ?? [],
          byId,
          allocateId,
        )
      : [];
    const node: IndexedSymbolNode = { id, symbol, path, children };
    byId.set(id, node);
    result.push(node);
  }
  return result;
}

function matchesTextQuery(symbol: DocumentSymbol, query: string): boolean {
  if (!query) return true;
  const hay = `${symbol.name} ${symbol.detail ?? ""}`.toLowerCase();
  if (hay.includes(query)) return true;
  // Subsequence fuzzy match
  let qi = 0;
  for (let i = 0; i < hay.length && qi < query.length; i++) {
    if (hay[i] === query[qi]) qi++;
  }
  return qi === query.length;
}

/**
 * Stateful document outline and breadcrumb controller for `@fourjs/ui/editor`.
 */
export class EditorOutlineModel implements EditorDisposable {
  readonly #onDidChange = new EventSignal<OutlineChangeEvent>();
  #symbols: readonly DocumentSymbol[] = [];
  #roots: readonly IndexedSymbolNode[] = [];
  #byId = new Map<string, IndexedSymbolNode>();
  #collapsed = new Set<string>();
  #sortMode: OutlineSortMode = "position";
  #filter = "";
  #kindFilter: ReadonlySet<SymbolKind> | null = null;
  #activePosition: IPosition | null = null;
  #selectedNodeId: string | null = null;
  #disposed = false;
  #nextNodeId = 0;
  #pendingRefresh: CancellationTokenSource | null = null;
  #model: ITextModel | null = null;

  /** Fires whenever symbols, sorting, filtering, expansion, active position, or selection changes. */
  get onDidChange(): IEvent<OutlineChangeEvent> {
    return this.#onDidChange.event;
  }

  /** Active sorting mode (`"position" | "name" | "kind"`). */
  get sortMode(): OutlineSortMode {
    return this.#sortMode;
  }

  /** Active normalized text filter query. */
  get filter(): string {
    return this.#filter;
  }

  /** Active symbol-kind filter, or `null` when all kinds are shown. */
  get kindFilter(): ReadonlySet<SymbolKind> | null {
    return this.#kindFilter;
  }

  /** Returns the raw root document symbols currently loaded. */
  getSymbols(): readonly DocumentSymbol[] {
    return this.#symbols;
  }

  /** Replaces the outline symbol tree directly. */
  setSymbols(symbols: readonly DocumentSymbol[]): void {
    if (this.#disposed) return;
    const pending = this.#pendingRefresh;
    this.#pendingRefresh = null;
    this.#replaceSymbols(symbols);
    pending?.dispose(true);
  }

  #replaceSymbols(symbols: readonly DocumentSymbol[]): void {
    this.#symbols = [...symbols];
    this.#byId = new Map();
    this.#roots = indexSymbols(this.#symbols, [], this.#roots, this.#byId, () =>
      String(this.#nextNodeId++),
    );
    for (const id of this.#collapsed) {
      if (!this.#byId.has(id)) this.#collapsed.delete(id);
    }
    if (this.#selectedNodeId && !this.#byId.has(this.#selectedNodeId)) {
      this.#selectedNodeId = null;
    }
    this.#emit("symbols");
  }

  /**
   * Queries registered `DocumentSymbolProvider`s for `model` on `registry` and
   * updates the outline tree with the returned symbols.
   */
  async refresh(
    model: ITextModel,
    registry: LanguageRegistry = getDefaultLanguageRegistry(),
  ): Promise<readonly DocumentSymbol[]> {
    if (this.#disposed) return this.#symbols;
    const previous = this.#pendingRefresh;
    const cts = new CancellationTokenSource();
    this.#pendingRefresh = cts;
    previous?.dispose(true);

    const collected: DocumentSymbol[] = [];
    try {
      const providers = registry.getDocumentSymbolProviders(
        model.getLanguageId(),
      );
      for (const provider of providers) {
        if (this.#pendingRefresh !== cts) return this.#symbols;
        const result = await provider.provideDocumentSymbols(model, cts.token);
        if (this.#pendingRefresh !== cts) return this.#symbols;
        for (const symbol of result ?? []) collected.push(symbol);
      }
      if (this.#pendingRefresh === cts) {
        this.#pendingRefresh = null;
        if (this.#model && this.#model !== model) this.#roots = [];
        this.#model = model;
        this.#replaceSymbols(collected);
      }
    } catch (error) {
      if (!cts.token.isCancellationRequested) throw error;
    } finally {
      if (this.#pendingRefresh === cts) this.#pendingRefresh = null;
      cts.dispose();
    }
    return this.#symbols;
  }

  /** Changes sibling sort order. */
  setSortMode(mode: OutlineSortMode): void {
    if (this.#sortMode === mode) return;
    this.#sortMode = mode;
    this.#emit("sort");
  }

  /** Sets the fuzzy/substring filter query (case-insensitive). */
  setFilter(query: string): void {
    const normalized = query.trim().toLowerCase();
    if (this.#filter === normalized) return;
    this.#filter = normalized;
    this.#emit("filter");
  }

  /** Restricts visible symbols to the specified `SymbolKind`s (or clears with `null`). */
  setKindFilter(kinds: readonly SymbolKind[] | null): void {
    this.#kindFilter = kinds && kinds.length > 0 ? new Set(kinds) : null;
    this.#emit("filter");
  }

  /** Collapses the symbol node with the given `id`. */
  collapse(id: string): void {
    if (!this.#byId.has(id) || this.#collapsed.has(id)) return;
    this.#collapsed.add(id);
    this.#emit("expand");
  }

  /** Expands the symbol node with the given `id`. */
  expand(id: string): void {
    if (!this.#collapsed.delete(id)) return;
    this.#emit("expand");
  }

  /** Toggles collapsed/expanded state for `id`. */
  toggle(id: string): void {
    if (this.#collapsed.has(id)) {
      this.expand(id);
    } else {
      this.collapse(id);
    }
  }

  /** Returns `true` when `id` is currently collapsed. */
  isCollapsed(id: string): boolean {
    return this.#collapsed.has(id);
  }

  /** Collapses all symbol nodes that have children. */
  collapseAll(): void {
    let changed = false;
    for (const node of this.#byId.values()) {
      if (node.children.length > 0 && !this.#collapsed.has(node.id)) {
        this.#collapsed.add(node.id);
        changed = true;
      }
    }
    if (changed) this.#emit("expand");
  }

  /** Expands all collapsed symbol nodes. */
  expandAll(): void {
    if (this.#collapsed.size === 0) return;
    this.#collapsed.clear();
    this.#emit("expand");
  }

  /** Updates the cursor position used for breadcrumb path calculation. */
  setActivePosition(position: IPosition | null): void {
    this.#activePosition = position
      ? { lineNumber: position.lineNumber, column: position.column }
      : null;
    this.#emit("active");
  }

  /**
   * Returns the ordered root-to-deepest `DocumentSymbol` chain containing the
   * current active cursor position.
   */
  getBreadcrumbPath(): readonly DocumentSymbol[] {
    return this.#findActiveChain().map((node) => node.symbol);
  }

  /** Returns the deepest outline item enclosing the active cursor position, if any. */
  getActiveItem(): OutlineTreeItem | null {
    const chain = this.#findActiveChain();
    if (chain.length === 0) return null;
    const leaf = chain[chain.length - 1];
    return {
      id: leaf.id,
      symbol: leaf.symbol,
      depth: chain.length - 1,
      hasChildren: leaf.children.length > 0,
      expanded: !this.#collapsed.has(leaf.id),
      matched: this.#matchesNode(leaf.symbol),
      selected: this.#selectedNodeId === leaf.id,
      path: leaf.path,
    };
  }

  /** Selects a node by ID and returns its `selectionRange` for editor navigation. */
  selectNode(id: string): IRange | null {
    const node = this.#byId.get(id);
    if (!node) return null;
    this.#selectedNodeId = id;
    this.#emit("selection");
    return node.symbol.selectionRange;
  }

  /** Returns the currently selected outline node ID, if any. */
  getSelectedNodeId(): string | null {
    return this.#selectedNodeId;
  }

  /**
   * Returns the flattened list of currently visible outline rows, honoring
   * sorting, filtering (preserving ancestors of matching descendants), and
   * collapse state.
   */
  getVisibleNodes(): readonly OutlineTreeItem[] {
    const items: OutlineTreeItem[] = [];
    const filtering = this.#filter.length > 0 || this.#kindFilter !== null;

    const visit = (
      nodes: readonly IndexedSymbolNode[],
      depth: number,
    ): void => {
      const sorted = [...nodes].sort((a, b) =>
        compareSymbols(a, b, this.#sortMode),
      );
      for (const node of sorted) {
        const directMatch = this.#matchesNode(node.symbol);
        const expanded = filtering || !this.#collapsed.has(node.id);
        const row = items.length;
        items.push({
          id: node.id,
          symbol: node.symbol,
          depth,
          hasChildren: node.children.length > 0,
          expanded,
          matched: directMatch,
          selected: this.#selectedNodeId === node.id,
          path: node.path,
        });
        if (expanded && node.children.length > 0)
          visit(node.children, depth + 1);
        if (filtering && !directMatch && items.length === row + 1) items.pop();
      }
    };

    visit(this.#roots, 0);
    return items;
  }

  /** Disposes event listeners held by this model. */
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    const pending = this.#pendingRefresh;
    this.#pendingRefresh = null;
    pending?.dispose(true);
    this.#onDidChange.dispose();
  }

  #matchesNode(symbol: DocumentSymbol): boolean {
    if (this.#kindFilter && !this.#kindFilter.has(symbol.kind)) {
      return false;
    }
    return matchesTextQuery(symbol, this.#filter);
  }

  #findActiveChain(): readonly IndexedSymbolNode[] {
    if (!this.#activePosition) return [];
    const pos = this.#activePosition;
    const chain: IndexedSymbolNode[] = [];
    let current = this.#roots;
    while (current.length > 0) {
      let found: IndexedSymbolNode | null = null;
      for (const node of current) {
        if (containsPosition(node.symbol.range, pos)) {
          found = node;
          break;
        }
      }
      if (!found) break;
      chain.push(found);
      current = found.children;
    }
    return chain;
  }

  #emit(reason: OutlineChangeReason): void {
    if (this.#disposed) return;
    this.#onDidChange.fire({ reason });
  }
}
