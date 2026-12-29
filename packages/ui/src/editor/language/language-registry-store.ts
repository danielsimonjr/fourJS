/**
 * Internal metadata tables, provider stores, override stacks, matching
 * utilities, and fan-out query helpers backing {@link LanguageRegistry}.
 */

import type { Position } from "../model/primitives.js";
import type { ITextModel } from "../model/text-model-types.js";
import type {
  CancellationToken,
  EditorDisposable,
} from "../model/uri-events.js";
import type {
  CompletionContext,
  CompletionItem,
  CompletionItemProvider,
  CompletionList,
  Definition,
  ILanguageExtensionPoint,
  LanguageSelector,
  Location,
  LocationLink,
  ProviderResult,
} from "./provider-types.js";

/** Shared no-op disposable used by {@link NEVER_CANCELLED_TOKEN} and already-activated hooks. */
export const NOOP_DISPOSABLE: EditorDisposable = {
  dispose(): void {},
};

/** Pure non-cancelled fallback token used when callers omit `token`. */
export const NEVER_CANCELLED_TOKEN: CancellationToken = {
  isCancellationRequested: false,
  onCancellationRequested: () => NOOP_DISPOSABLE,
};

// ---------------------------------------------------------------------------
// Built-In Language Metadata & Internal Provider Store
// ---------------------------------------------------------------------------

/**
 * Default language extension points pre-seeded into every new
 * {@link LanguageRegistry}.
 */
export const BUILTIN_LANGUAGE_EXTENSION_POINTS: readonly ILanguageExtensionPoint[] =
  [
    {
      id: "plaintext",
      extensions: [".txt", ".text", ".log"],
      aliases: ["Plain Text", "plaintext", "text"],
      mimetypes: ["text/plain"],
    },
    {
      id: "javascript",
      extensions: [".js", ".mjs", ".cjs", ".jsx", ".es6"],
      aliases: ["JavaScript", "javascript", "js"],
      mimetypes: ["text/javascript", "application/javascript"],
    },
    {
      id: "typescript",
      extensions: [".ts", ".mts", ".cts", ".tsx"],
      aliases: ["TypeScript", "typescript", "ts"],
      mimetypes: ["text/typescript"],
    },
    {
      id: "json",
      extensions: [".json", ".jsonc", ".webmanifest"],
      aliases: ["JSON", "json"],
      mimetypes: ["application/json"],
    },
    {
      id: "html",
      extensions: [".html", ".htm", ".shtml", ".xhtml"],
      aliases: ["HTML", "html", "htm"],
      mimetypes: ["text/html"],
    },
    {
      id: "css",
      extensions: [".css"],
      aliases: ["CSS", "css"],
      mimetypes: ["text/css"],
    },
    {
      id: "markdown",
      extensions: [".md", ".markdown", ".mdown", ".mkd", ".mdx"],
      aliases: ["Markdown", "markdown", "md"],
      mimetypes: ["text/markdown"],
    },
    {
      id: "python",
      extensions: [".py", ".pyw", ".pyi"],
      aliases: ["Python", "python", "py"],
      mimetypes: ["text/x-python"],
    },
    {
      id: "glsl",
      extensions: [
        ".glsl",
        ".vert",
        ".frag",
        ".geom",
        ".comp",
        ".tesc",
        ".tese",
        ".vs",
        ".fs",
      ],
      aliases: ["GLSL", "glsl"],
      mimetypes: ["text/x-glsl"],
    },
    {
      id: "wgsl",
      extensions: [".wgsl"],
      aliases: ["WGSL", "wgsl"],
      mimetypes: ["text/wgsl"],
    },
  ];

/**
 * Mutable internal record storing merged registration metadata for a language.
 */
export interface MutableLanguageEntry {
  readonly id: string;
  readonly encodedId: number;
  readonly extensions: string[];
  readonly filenames: string[];
  readonly aliases: string[];
  readonly mimetypes: string[];
}

interface ProviderRegistration<T> {
  readonly id: number;
  readonly selector: LanguageSelector;
  readonly provider: T;
}

/**
 * Returns `true` when `selector` matches `languageId` (supporting `"*"`
 * wildcards and arrays of selectors).
 */
export function selectorMatches(
  selector: LanguageSelector,
  languageId: string,
): boolean {
  if (typeof selector === "string") {
    return selector === "*" || selector === languageId;
  }
  for (let i = 0; i < selector.length; i++) {
    const entry = selector[i];
    if (entry === "*" || entry === languageId) {
      return true;
    }
  }
  return false;
}

/**
 * Ordered registry storing language-scoped provider registrations with
 * disposable handles.
 */
export class ProviderStore<T> {
  #nextId = 1;
  #entries: ProviderRegistration<T>[] = [];

  add(selector: LanguageSelector, provider: T): EditorDisposable {
    const id = this.#nextId++;
    this.#entries.push({ id, selector, provider });
    let active = true;
    return {
      dispose: (): void => {
        if (!active) return;
        active = false;
        this.#entries = this.#entries.filter((entry) => entry.id !== id);
      },
    };
  }

  get(languageId: string): T[] {
    const result: T[] = [];
    for (let i = 0; i < this.#entries.length; i++) {
      const entry = this.#entries[i];
      if (selectorMatches(entry.selector, languageId)) {
        result.push(entry.provider);
      }
    }
    return result;
  }

  clear(): void {
    this.#entries = [];
  }
}

interface StackedOverride<T> {
  readonly id: number;
  readonly value: T;
}

/**
 * Per-language LIFO override stack whose disposable handles restore previous
 * registrations on disposal.
 */
export class LanguageOverrideStack<T> {
  #nextId = 1;
  readonly #stacks = new Map<string, StackedOverride<T>[]>();

  push(languageId: string, value: T): EditorDisposable {
    const id = this.#nextId++;
    let stack = this.#stacks.get(languageId);
    if (!stack) {
      stack = [];
      this.#stacks.set(languageId, stack);
    }
    stack.push({ id, value });

    let active = true;
    return {
      dispose: (): void => {
        if (!active) return;
        active = false;
        const current = this.#stacks.get(languageId);
        if (!current) return;
        const next = current.filter((item) => item.id !== id);
        if (next.length === 0) {
          this.#stacks.delete(languageId);
        } else {
          this.#stacks.set(languageId, next);
        }
      },
    };
  }

  peek(languageId: string): T | null {
    const stack = this.#stacks.get(languageId);
    if (!stack || stack.length === 0) {
      return null;
    }
    return stack[stack.length - 1].value;
  }

  clear(): void {
    this.#stacks.clear();
  }
}

/**
 * Appends unique strings from `incoming` into `target` preserving insertion
 * order.
 */
export function mergeUniqueStrings(
  target: string[],
  incoming: readonly string[] | undefined,
): void {
  if (!incoming) return;
  for (let i = 0; i < incoming.length; i++) {
    const item = incoming[i];
    if (!target.includes(item)) {
      target.push(item);
    }
  }
}

/**
 * Type guard distinguishing an array of {@link Location} / {@link LocationLink}
 * entries from a single {@link Location}.
 */
export function isDefinitionArray(
  def: Definition,
): def is readonly Location[] | readonly LocationLink[] {
  return Array.isArray(def);
}

/**
 * Returns `true` when a provider's declared `providedCodeActionKinds` can
 * satisfy an optional `only` kind filter prefix.
 */
export function codeActionKindMatchesFilter(
  providedKinds: readonly string[] | undefined,
  only: string | undefined,
): boolean {
  if (!only || !providedKinds || providedKinds.length === 0) {
    return true;
  }
  for (let i = 0; i < providedKinds.length; i++) {
    const kind = providedKinds[i];
    if (
      kind === only ||
      kind.startsWith(`${only}.`) ||
      only.startsWith(`${kind}.`)
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Resolves a registered language ID from `languages` by exact filename or
 * longest matching file extension (supporting `.ts`, `ts`, and `foo.d.ts`).
 */
export function resolveLanguageIdByExtension(
  languages: ReadonlyMap<string, MutableLanguageEntry>,
  filenameOrExt: string,
): string | null {
  const trimmed = filenameOrExt.trim();
  if (trimmed.length === 0) {
    return null;
  }

  const normalizedPath = trimmed.replace(/\\/g, "/");
  const lastSlash = normalizedPath.lastIndexOf("/");
  const basename =
    lastSlash >= 0 ? normalizedPath.slice(lastSlash + 1) : normalizedPath;
  const lowerBasename = basename.toLowerCase();

  // 1. Exact filename match (e.g. "Makefile", "Dockerfile").
  for (const entry of languages.values()) {
    for (let i = 0; i < entry.filenames.length; i++) {
      if (entry.filenames[i].toLowerCase() === lowerBasename) {
        return entry.id;
      }
    }
  }

  // 2. Determine candidate extensions (supporting ".ts", "ts", and "foo.d.ts").
  const candidateExts: string[] = [];
  if (lowerBasename.startsWith(".") && lowerBasename.indexOf(".", 1) === -1) {
    candidateExts.push(lowerBasename);
  } else if (lowerBasename.includes(".")) {
    let dotIdx = lowerBasename.indexOf(".");
    while (dotIdx !== -1) {
      if (dotIdx > 0) {
        candidateExts.push(lowerBasename.slice(dotIdx));
      }
      dotIdx = lowerBasename.indexOf(".", dotIdx + 1);
    }
    // Prefer longest matching extension (e.g. ".d.ts" over ".ts") if registered.
    candidateExts.sort((a, b) => b.length - a.length);
  } else {
    candidateExts.push(`.${lowerBasename}`);
  }

  for (let c = 0; c < candidateExts.length; c++) {
    const ext = candidateExts[c];
    for (const entry of languages.values()) {
      for (let i = 0; i < entry.extensions.length; i++) {
        if (entry.extensions[i].toLowerCase() === ext) {
          return entry.id;
        }
      }
    }
  }

  return null;
}

/**
 * Fans out a provider query returning a single item per provider, honoring
 * cooperative cancellation.
 */
export async function fanOutSingle<P, R>(
  providers: readonly P[],
  invoke: (provider: P) => ProviderResult<R>,
  token: CancellationToken,
): Promise<R[]> {
  const results: R[] = [];
  if (token.isCancellationRequested) {
    return results;
  }
  for (let i = 0; i < providers.length; i++) {
    const result = await invoke(providers[i]);
    if (token.isCancellationRequested) break;
    if (result) {
      results.push(result);
    }
  }
  return results;
}

/**
 * Fans out a provider query returning a list or list wrapper per provider,
 * optionally skipping providers that fail `filter`, and honoring cooperative
 * cancellation.
 */
export async function fanOutList<P, R, Item>(
  providers: readonly P[],
  invoke: (provider: P) => ProviderResult<R>,
  extract: (result: R) => readonly Item[],
  token: CancellationToken,
  filter?: (provider: P) => boolean,
): Promise<Item[]> {
  const items: Item[] = [];
  if (token.isCancellationRequested) {
    return items;
  }
  for (let i = 0; i < providers.length; i++) {
    const provider = providers[i];
    if (filter && !filter(provider)) {
      continue;
    }
    const result = await invoke(provider);
    if (token.isCancellationRequested) break;
    if (result) {
      items.push(...extract(result));
    }
  }
  return items;
}

/**
 * Queries providers sequentially and returns the first non-null result,
 * optionally skipping providers that fail `filter`, and honoring cooperative
 * cancellation.
 */
export async function firstProviderResult<P, R>(
  providers: readonly P[],
  invoke: (provider: P) => ProviderResult<R>,
  token: CancellationToken,
  filter?: (provider: P) => boolean,
): Promise<R | null> {
  if (token.isCancellationRequested) {
    return null;
  }
  for (let i = 0; i < providers.length; i++) {
    const provider = providers[i];
    if (filter && !filter(provider)) {
      continue;
    }
    const result = await invoke(provider);
    if (token.isCancellationRequested) break;
    if (result) {
      return result;
    }
  }
  return null;
}

/**
 * Fans out navigation lookups across providers returning {@link Definition}
 * and flattens single or array results into `(Location | LocationLink)[]`.
 */
export async function fanOutDefinitions<P>(
  providers: readonly P[],
  invoke: (provider: P) => ProviderResult<Definition>,
  token: CancellationToken,
): Promise<(Location | LocationLink)[]> {
  const results: (Location | LocationLink)[] = [];
  if (token.isCancellationRequested) {
    return results;
  }
  for (let i = 0; i < providers.length; i++) {
    const def = await invoke(providers[i]);
    if (token.isCancellationRequested) break;
    if (!def) {
      continue;
    }
    if (isDefinitionArray(def)) {
      results.push(...def);
    } else {
      results.push(def);
    }
  }
  return results;
}

/**
 * Tracks one-shot language activation hooks and already-activated language IDs.
 */
export class LanguageActivationStore {
  readonly #activatedLanguages = new Set<string>();
  #nextActivationListenerId = 1;
  readonly #activationListeners = new Map<
    string,
    Array<{ readonly id: number; readonly callback: () => void }>
  >();

  onLanguage(languageId: string, callback: () => void): EditorDisposable {
    if (this.#activatedLanguages.has(languageId)) {
      callback();
      return NOOP_DISPOSABLE;
    }

    const id = this.#nextActivationListenerId++;
    let listeners = this.#activationListeners.get(languageId);
    if (!listeners) {
      listeners = [];
      this.#activationListeners.set(languageId, listeners);
    }
    listeners.push({ id, callback });

    let active = true;
    return {
      dispose: (): void => {
        if (!active) return;
        active = false;
        const current = this.#activationListeners.get(languageId);
        if (!current) return;
        const remaining = current.filter((item) => item.id !== id);
        if (remaining.length === 0) {
          this.#activationListeners.delete(languageId);
        } else {
          this.#activationListeners.set(languageId, remaining);
        }
      },
    };
  }

  trigger(languageId: string): void {
    if (this.#activatedLanguages.has(languageId)) {
      return;
    }
    this.#activatedLanguages.add(languageId);
    const listeners = this.#activationListeners.get(languageId);
    if (!listeners) {
      return;
    }
    this.#activationListeners.delete(languageId);
    for (let i = 0; i < listeners.length; i++) {
      listeners[i].callback();
    }
  }

  clear(): void {
    this.#activationListeners.clear();
    this.#activatedLanguages.clear();
  }
}

/**
 * Fans out completion requests across providers and merges suggestions,
 * `incomplete` flags, and list disposers into a single {@link CompletionList}.
 */
export async function fanOutCompletionItems(
  providers: readonly CompletionItemProvider[],
  model: ITextModel,
  position: Position,
  context: CompletionContext,
  token: CancellationToken,
): Promise<CompletionList> {
  const suggestions: CompletionItem[] = [];
  let incomplete = false;
  const disposers: (() => void)[] = [];

  if (!token.isCancellationRequested) {
    for (let i = 0; i < providers.length; i++) {
      const result = await providers[i].provideCompletionItems(
        model,
        position,
        context,
        token,
      );
      if (token.isCancellationRequested) break;
      if (result) {
        suggestions.push(...result.suggestions);
        if (result.incomplete) {
          incomplete = true;
        }
        if (result.dispose) {
          const listToDispose = result;
          disposers.push(() => {
            listToDispose.dispose?.();
          });
        }
      }
    }
  }

  return {
    suggestions,
    incomplete,
    dispose(): void {
      for (let i = 0; i < disposers.length; i++) {
        disposers[i]();
      }
    },
  };
}
