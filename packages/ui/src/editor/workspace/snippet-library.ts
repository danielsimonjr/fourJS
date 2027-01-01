/**
 * VS Code / Monaco-compatible user snippet library and deterministic variable
 * resolver for `@fourjs/ui/editor`. Built on top of {@link parseSnippet} in
 * `language/snippets.ts`.
 */

import { Range, type IPosition } from "../model/primitives.js";
import type { EditorDisposable } from "../model/uri-events.js";
import type { LanguageRegistry } from "../language/language-registry.js";
import { getDefaultLanguageRegistry } from "../language/languages-facade.js";
import {
  CompletionItemInsertTextRule,
  CompletionItemKind,
  type CompletionItem,
} from "../language/provider-types.js";
import {
  parseSnippet,
  type ParsedSnippet,
  type SnippetVariables,
} from "../language/snippets.js";

/** Single named user snippet entry registered in a {@link SnippetLibrary}. */
export interface UserSnippetDefinition {
  readonly name: string;
  readonly prefix: string | readonly string[];
  readonly body: string | readonly string[];
  readonly description?: string;
}

/** VS Code `*.code-snippets` JSON object map shape. */
export type UserSnippetJsonMap = Record<
  string,
  {
    readonly prefix: string | readonly string[];
    readonly body: string | readonly string[];
    readonly description?: string;
  }
>;

/** Deterministic context passed to {@link expandUserSnippet}. */
export interface SnippetExpansionContext {
  readonly filePath?: string;
  readonly selectedText?: string;
  readonly currentLine?: string;
  readonly lineNumber?: number;
  readonly column?: number;
  readonly lineComment?: string;
  /** Instant for the `$CURRENT_*` variables, in UTC. Without it they are undefined. */
  readonly now?: Date;
  readonly extraVariables?: Readonly<Record<string, string>>;
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

function normalizePrefixes(prefix: string | readonly string[]): string[] {
  const list = typeof prefix === "string" ? [prefix] : [...prefix];
  return list.map((p) => p.trim()).filter((p) => p.length > 0);
}

function normalizeBody(body: string | readonly string[]): string {
  return typeof body === "string" ? body : body.join("\n");
}

function splitFilePath(filePath: string): {
  readonly filename: string;
  readonly filenameBase: string;
  readonly directory: string;
} {
  const normalized = filePath.replaceAll("\\", "/");
  const slashIdx = normalized.lastIndexOf("/");
  const filename =
    slashIdx === -1 ? normalized : normalized.slice(slashIdx + 1);
  const directory = slashIdx === -1 ? "" : normalized.slice(0, slashIdx);
  const dotIdx = filename.lastIndexOf(".");
  const filenameBase = dotIdx > 0 ? filename.slice(0, dotIdx) : filename;
  return { filename, filenameBase, directory };
}

/**
 * Expands a {@link UserSnippetDefinition} into text and ordered tabstops using
 * {@link parseSnippet} and standard VS Code / TextMate variables.
 */
export function expandUserSnippet(
  snippet: UserSnippetDefinition,
  context: SnippetExpansionContext = {},
): ParsedSnippet {
  const { now } = context;
  const { filename, filenameBase, directory } = splitFilePath(
    context.filePath ?? "untitled",
  );
  const variables: SnippetVariables = {
    TM_FILENAME: filename,
    TM_FILENAME_BASE: filenameBase,
    TM_DIRECTORY: directory,
    TM_FILEPATH: context.filePath ?? "untitled",
    TM_SELECTED_TEXT: context.selectedText ?? "",
    TM_CURRENT_LINE: context.currentLine ?? "",
    TM_LINE_NUMBER: String(context.lineNumber ?? 1),
    LINE_COMMENT: context.lineComment ?? "//",
    ...(now && {
      CURRENT_YEAR: String(now.getUTCFullYear()),
      CURRENT_YEAR_SHORT: String(now.getUTCFullYear()).slice(-2),
      CURRENT_MONTH: pad2(now.getUTCMonth() + 1),
      CURRENT_DATE: pad2(now.getUTCDate()),
      CURRENT_HOUR: pad2(now.getUTCHours()),
      CURRENT_MINUTE: pad2(now.getUTCMinutes()),
      CURRENT_SECOND: pad2(now.getUTCSeconds()),
    }),
    ...(context.extraVariables ?? {}),
  };
  return parseSnippet(
    normalizeBody(snippet.body),
    {
      lineNumber: context.lineNumber ?? 1,
      column: context.column ?? 1,
    },
    variables,
  );
}

/** Per-language storage, JSON import/export, and completion provider for user snippets. */
export class SnippetLibrary {
  readonly #byLanguage = new Map<string, Map<string, UserSnippetDefinition>>();

  /** Adds or replaces a named snippet for `languageId`. */
  addSnippet(languageId: string, snippet: UserSnippetDefinition): void {
    const lang = languageId.trim();
    const name = snippet.name.trim();
    const prefixes = normalizePrefixes(snippet.prefix);
    if (lang.length === 0 || name.length === 0 || prefixes.length === 0) {
      throw new Error(
        "Snippet requires non-empty languageId, name, and at least one prefix.",
      );
    }
    let map = this.#byLanguage.get(lang);
    if (!map) {
      map = new Map();
      this.#byLanguage.set(lang, map);
    }
    map.set(name, {
      name,
      prefix: prefixes.length === 1 ? prefixes[0] : prefixes,
      body: normalizeBody(snippet.body),
      ...(snippet.description !== undefined
        ? { description: snippet.description }
        : {}),
    });
  }

  /** Removes a named snippet from `languageId`; returns `true` when deleted. */
  removeSnippet(languageId: string, name: string): boolean {
    return this.#byLanguage.get(languageId)?.delete(name) ?? false;
  }

  /** Lists all snippets registered for `languageId`. */
  getSnippets(languageId: string): readonly UserSnippetDefinition[] {
    const map = this.#byLanguage.get(languageId);
    return map ? Array.from(map.values()) : [];
  }

  /** Finds snippets for `languageId` whose prefix starts with `query` (case-insensitive). */
  findByPrefix(
    languageId: string,
    query: string,
  ): readonly UserSnippetDefinition[] {
    const q = query.toLowerCase();
    return this.getSnippets(languageId).filter((snippet) =>
      normalizePrefixes(snippet.prefix).some((p) =>
        p.toLowerCase().startsWith(q),
      ),
    );
  }

  /**
   * Imports a VS Code `*.code-snippets` JSON map for `languageId`, validating
   * untrusted JSON input before mutating the library.
   */
  addFromJson(languageId: string, json: string): number {
    let parsed: unknown;
    try {
      parsed = JSON.parse(json);
    } catch (err) {
      throw new Error("Invalid snippet JSON payload.", { cause: err });
    }
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      Array.isArray(parsed)
    ) {
      throw new Error(
        "Expected a JSON object mapping snippet names to entries.",
      );
    }
    const entries = Object.entries(parsed as Record<string, unknown>);
    const validated: UserSnippetDefinition[] = [];
    for (const [name, raw] of entries) {
      if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
        throw new Error(`Malformed snippet entry '${name}'.`);
      }
      const r = raw as Record<string, unknown>;
      const validPrefix =
        typeof r.prefix === "string" ||
        (Array.isArray(r.prefix) &&
          r.prefix.every((p) => typeof p === "string"));
      const validBody =
        typeof r.body === "string" ||
        (Array.isArray(r.body) && r.body.every((b) => typeof b === "string"));
      if (!validPrefix || !validBody) {
        throw new Error(
          `Snippet '${name}' requires string/string[] prefix and body.`,
        );
      }
      const prefix = r.prefix as string | readonly string[];
      if (name.trim().length === 0 || normalizePrefixes(prefix).length === 0) {
        throw new Error(`Snippet '${name}' requires a name and a prefix.`);
      }
      validated.push({
        name,
        prefix,
        body: r.body as string | readonly string[],
        ...(typeof r.description === "string"
          ? { description: r.description }
          : {}),
      });
    }
    for (const item of validated) {
      this.addSnippet(languageId, item);
    }
    return validated.length;
  }

  /** Serializes all snippets for `languageId` into a VS Code-compatible JSON map. */
  toJson(languageId: string): string {
    const out: Record<
      string,
      {
        prefix: string | readonly string[];
        body: string[];
        description?: string;
      }
    > = {};
    for (const snippet of this.getSnippets(languageId)) {
      out[snippet.name] = {
        prefix: snippet.prefix,
        body: normalizeBody(snippet.body).split("\n"),
        ...(snippet.description !== undefined
          ? { description: snippet.description }
          : {}),
      };
    }
    return JSON.stringify(out, null, 2);
  }

  /**
   * Registers a live completion provider on `registry` that surfaces this
   * library's snippets for `languageId` with `CompletionItemKind.Snippet`.
   */
  registerWithLanguageRegistry(
    registry: LanguageRegistry = getDefaultLanguageRegistry(),
    languageId = "plaintext",
  ): EditorDisposable {
    return registry.registerCompletionItemProvider(languageId, {
      provideCompletionItems: (model, position: IPosition) => {
        const line = model.getLineContent(position.lineNumber);
        const before = line.slice(0, position.column - 1);
        const wordMatch = /([a-z0-9_$-]*)$/i.exec(before);
        const word = wordMatch ? wordMatch[1] : "";
        const range = new Range(
          position.lineNumber,
          position.column - word.length,
          position.lineNumber,
          position.column,
        );
        const suggestions: CompletionItem[] = [];
        for (const snippet of this.findByPrefix(languageId, word)) {
          const insertText = normalizeBody(snippet.body);
          for (const prefix of normalizePrefixes(snippet.prefix)) {
            if (
              word.length > 0 &&
              !prefix.toLowerCase().startsWith(word.toLowerCase())
            ) {
              continue;
            }
            suggestions.push({
              label: prefix,
              kind: CompletionItemKind.Snippet,
              detail: snippet.name,
              documentation: snippet.description,
              insertText,
              insertTextRules: CompletionItemInsertTextRule.InsertAsSnippet,
              range,
            });
          }
        }
        return { suggestions };
      },
    });
  }
}
