/**
 * Built-in pure-TypeScript JSON language service for `@fourjs/ui/editor`.
 *
 * Provides deterministic, zero-dependency JSON syntax validation, duplicate-key
 * warnings, lightweight JSON Schema diagnostics, document symbols, formatting,
 * hover documentation, and completion suggestions without external workers.
 */

import {
  getDefaultMarkerService,
  type IMarkerData,
  type MarkerService,
} from "../model/markers.js";
import {
  getDefaultModelRegistry,
  type ModelRegistry,
} from "../model/model-registry.js";
import { Range, type IRange } from "../model/primitives.js";
import type { ITextModel } from "../model/text-model-types.js";
import { MarkerSeverity, type EditorDisposable } from "../model/uri-events.js";
import { getDefaultLanguageRegistry } from "./languages-facade.js";
import type { LanguageRegistry } from "./language-registry.js";
import {
  CompletionItemInsertTextRule,
  CompletionItemKind,
  SymbolKind,
  type CompletionItem,
  type DocumentSymbol,
} from "./provider-types.js";

/** Primitive or structural JSON value kind supported by {@link JsonSchemaNode}. */
export type JsonValueType =
  "object" | "array" | "string" | "number" | "integer" | "boolean" | "null";

/** Lightweight JSON Schema descriptor for validation, completions, and hover docs. */
export interface JsonSchemaNode {
  /** Expected JSON value type or list of allowed types. */
  readonly type?: JsonValueType | readonly JsonValueType[];
  /** Human-readable description displayed in hover cards and completion docs. */
  readonly description?: string;
  /** Allowed properties when `type` includes `"object"`. */
  readonly properties?: Readonly<Record<string, JsonSchemaNode>>;
  /** Required property names on an object node. */
  readonly required?: readonly string[];
  /** Schema applied to elements when `type` includes `"array"`. */
  readonly items?: JsonSchemaNode;
  /** Enumerated allowed literal values. */
  readonly enum?: readonly (string | number | boolean | null)[];
  /** Default value hint shown in hover cards. */
  readonly default?: string | number | boolean | null;
}

/** Options controlling {@link analyzeJsonText}. */
export interface JsonAnalysisOptions {
  /** Optional lightweight schema for property/type/enum diagnostics. */
  readonly schema?: JsonSchemaNode;
  /** Allow `//` and `/* ... *\/` comments (JSONC). Defaults to `false`. */
  readonly allowComments?: boolean;
  /** Allow trailing commas in objects and arrays. Defaults to `false`. */
  readonly allowTrailingCommas?: boolean;
  /** Maximum container nesting depth. Defaults to `128`. */
  readonly maxDepth?: number;
}

/** Output of {@link analyzeJsonText}. */
export interface JsonValidationResult {
  /** Syntax errors, duplicate-key warnings, and schema diagnostics. */
  readonly markers: IMarkerData[];
  /** Top-level document outline symbols. */
  readonly symbols: DocumentSymbol[];
  /** Parsed JavaScript value when `valid` is `true`, otherwise `undefined`. */
  readonly value: unknown;
  /** Whether the text parsed without syntax errors. */
  readonly valid: boolean;
}

/** Options for {@link formatJsonText}. */
export interface JsonFormatOptions {
  /** Number of spaces per indentation level when `insertSpaces` is `true`. */
  readonly tabSize?: number;
  /** Use spaces (`true`, default) or tab characters (`false`). */
  readonly insertSpaces?: boolean;
}

/** Options for {@link registerJsonLanguageFeatures}. */
export interface JsonLanguageServiceOptions extends JsonAnalysisOptions {
  /** Owner identifier used when writing markers to {@link MarkerService}. Defaults to `"json"`. */
  readonly markerOwner?: string;
  /** Target {@link LanguageRegistry}. Defaults to {@link getDefaultLanguageRegistry}. */
  readonly registry?: LanguageRegistry;
  /** Target {@link ModelRegistry}. Defaults to {@link getDefaultModelRegistry}. */
  readonly modelRegistry?: ModelRegistry;
  /** Target {@link MarkerService}. Defaults to {@link getDefaultMarkerService}. */
  readonly markerService?: MarkerService;
}

type TokenKind =
  | "lbrace"
  | "rbrace"
  | "lbracket"
  | "rbracket"
  | "colon"
  | "comma"
  | "string"
  | "number"
  | "true"
  | "false"
  | "null"
  | "eof";

interface JsonToken {
  readonly kind: TokenKind;
  readonly value: unknown;
  readonly startLine: number;
  readonly startCol: number;
  readonly endLine: number;
  readonly endCol: number;
}

interface JsonAstNode {
  readonly type: "object" | "array" | "string" | "number" | "boolean" | "null";
  readonly value: unknown;
  readonly range: IRange;
  readonly properties?: JsonPropertyNode[];
  readonly elements?: JsonAstNode[];
}

interface JsonPropertyNode {
  readonly key: string;
  readonly keyRange: IRange;
  readonly value: JsonAstNode;
  readonly range: IRange;
}

function makeRange(
  startLineNumber: number,
  startColumn: number,
  endLineNumber: number,
  endColumn: number,
): IRange {
  return { startLineNumber, startColumn, endLineNumber, endColumn };
}

function tokenRange(t: JsonToken): IRange {
  return makeRange(t.startLine, t.startCol, t.endLine, t.endCol);
}

function pushMarker(
  markers: IMarkerData[],
  severity: MarkerSeverity,
  message: string,
  range: IRange,
): void {
  markers.push({
    severity,
    message,
    source: "json",
    startLineNumber: range.startLineNumber,
    startColumn: range.startColumn,
    endLineNumber: range.endLineNumber,
    endColumn: range.endColumn,
  });
}

function tokenizeJson(
  text: string,
  allowComments: boolean,
  markers: IMarkerData[],
): JsonToken[] {
  const tokens: JsonToken[] = [];
  let i = 0;
  let line = 1;
  let col = 1;
  const len = text.length;

  const advance = (): string => {
    const ch = text[i++] ?? "";
    if (ch === "\n") {
      line++;
      col = 1;
    } else {
      col++;
    }
    return ch;
  };

  while (i < len) {
    const ch = text[i];
    if (ch === " " || ch === "\t" || ch === "\r" || ch === "\n") {
      advance();
      continue;
    }
    const startLine = line;
    const startCol = col;

    if (ch === "/") {
      const next = text[i + 1];
      if (next === "/") {
        while (i < len && text[i] !== "\n") advance();
        if (!allowComments) {
          pushMarker(
            markers,
            MarkerSeverity.Error,
            "Comments are not permitted in standard JSON.",
            makeRange(startLine, startCol, line, col),
          );
        }
        continue;
      }
      if (next === "*") {
        advance();
        advance();
        let closed = false;
        while (i < len) {
          if (text[i] === "*" && text[i + 1] === "/") {
            advance();
            advance();
            closed = true;
            break;
          }
          advance();
        }
        if (!closed) {
          pushMarker(
            markers,
            MarkerSeverity.Error,
            "Unterminated block comment.",
            makeRange(startLine, startCol, line, col),
          );
        } else if (!allowComments) {
          pushMarker(
            markers,
            MarkerSeverity.Error,
            "Comments are not permitted in standard JSON.",
            makeRange(startLine, startCol, line, col),
          );
        }
        continue;
      }
    }

    const punct: Record<string, TokenKind> = {
      "{": "lbrace",
      "}": "rbrace",
      "[": "lbracket",
      "]": "rbracket",
      ":": "colon",
      ",": "comma",
    };
    const punctKind = punct[ch];
    if (punctKind) {
      advance();
      tokens.push({
        kind: punctKind,
        value: ch,
        startLine,
        startCol,
        endLine: line,
        endCol: col,
      });
      continue;
    }

    if (ch === '"') {
      advance();
      let str = "";
      let closed = false;
      while (i < len) {
        const c = text[i];
        if (c === '"') {
          advance();
          closed = true;
          break;
        }
        if (c === "\n" || c === "\r") break;
        const code = c.charCodeAt(0);
        if (code < 0x20) {
          const el = line;
          const ec = col;
          advance();
          pushMarker(
            markers,
            MarkerSeverity.Error,
            "Unescaped control character in string literal.",
            makeRange(el, ec, line, col),
          );
          continue;
        }
        if (c === "\\") {
          const el = line;
          const ec = col;
          advance();
          if (i >= len) break;
          const esc = advance();
          const map: Record<string, string> = {
            '"': '"',
            "\\": "\\",
            "/": "/",
            b: "\b",
            f: "\f",
            n: "\n",
            r: "\r",
            t: "\t",
          };
          if (esc in map) {
            str += map[esc];
          } else if (esc === "u") {
            const hex = text.slice(i, i + 4);
            if (/^[0-9a-fA-F]{4}$/.test(hex)) {
              for (let k = 0; k < 4; k++) advance();
              str += String.fromCharCode(Number.parseInt(hex, 16));
            } else {
              pushMarker(
                markers,
                MarkerSeverity.Error,
                "Invalid Unicode escape sequence.",
                makeRange(el, ec, line, col),
              );
            }
          } else {
            pushMarker(
              markers,
              MarkerSeverity.Error,
              `Invalid escape character "\\${esc}".`,
              makeRange(el, ec, line, col),
            );
          }
          continue;
        }
        str += advance();
      }
      if (!closed) {
        pushMarker(
          markers,
          MarkerSeverity.Error,
          "Unterminated string literal.",
          makeRange(startLine, startCol, line, col),
        );
      }
      tokens.push({
        kind: "string",
        value: str,
        startLine,
        startCol,
        endLine: line,
        endCol: col,
      });
      continue;
    }

    if (ch === "-" || (ch >= "0" && ch <= "9")) {
      const startIdx = i;
      if (ch === "-") advance();
      const intStart = i;
      while (i < len && text[i] >= "0" && text[i] <= "9") advance();
      const intPart = text.slice(intStart, i);
      let badNum =
        intPart.length === 0 || (intPart.length > 1 && intPart[0] === "0");
      if (i < len && text[i] === ".") {
        advance();
        const fracStart = i;
        while (i < len && text[i] >= "0" && text[i] <= "9") advance();
        if (i === fracStart) badNum = true;
      }
      if (i < len && (text[i] === "e" || text[i] === "E")) {
        advance();
        if (i < len && (text[i] === "+" || text[i] === "-")) advance();
        const expStart = i;
        while (i < len && text[i] >= "0" && text[i] <= "9") advance();
        if (i === expStart) badNum = true;
      }
      const raw = text.slice(startIdx, i);
      const num = Number(raw);
      if (badNum || !Number.isFinite(num)) {
        pushMarker(
          markers,
          MarkerSeverity.Error,
          `Invalid number literal "${raw}".`,
          makeRange(startLine, startCol, line, col),
        );
      }
      tokens.push({
        kind: "number",
        value: num,
        startLine,
        startCol,
        endLine: line,
        endCol: col,
      });
      continue;
    }

    if (/[a-zA-Z_$]/.test(ch)) {
      const startIdx = i;
      while (i < len && /[a-zA-Z0-9_$]/.test(text[i])) advance();
      const word = text.slice(startIdx, i);
      if (word === "true" || word === "false" || word === "null") {
        tokens.push({
          kind: word,
          value: word === "true" ? true : word === "false" ? false : null,
          startLine,
          startCol,
          endLine: line,
          endCol: col,
        });
      } else {
        pushMarker(
          markers,
          MarkerSeverity.Error,
          `Unexpected identifier "${word}".`,
          makeRange(startLine, startCol, line, col),
        );
      }
      continue;
    }

    advance();
    pushMarker(
      markers,
      MarkerSeverity.Error,
      `Unexpected character "${ch}".`,
      makeRange(startLine, startCol, line, col),
    );
  }

  tokens.push({
    kind: "eof",
    value: null,
    startLine: line,
    startCol: col,
    endLine: line,
    endCol: col,
  });
  return tokens;
}

function symbolKindFor(type: JsonAstNode["type"]): SymbolKind {
  switch (type) {
    case "object":
      return SymbolKind.Object;
    case "array":
      return SymbolKind.Array;
    case "string":
      return SymbolKind.String;
    case "number":
      return SymbolKind.Number;
    case "boolean":
      return SymbolKind.Boolean;
    case "null":
      return SymbolKind.Null;
  }
}

function nodeToSymbols(node: JsonAstNode): DocumentSymbol[] {
  if (node.properties) {
    return node.properties.map((prop) => ({
      name: prop.key,
      detail: prop.value.type,
      kind: symbolKindFor(prop.value.type),
      range: prop.range,
      selectionRange: prop.keyRange,
      children: nodeToSymbols(prop.value),
    }));
  }
  if (node.elements) {
    return node.elements.map((el, idx) => ({
      name: String(idx),
      detail: el.type,
      kind: symbolKindFor(el.type),
      range: el.range,
      selectionRange: el.range,
      children: nodeToSymbols(el),
    }));
  }
  return [];
}

function matchesSchemaType(
  node: JsonAstNode,
  allowed: readonly JsonValueType[],
): boolean {
  for (const t of allowed) {
    if (t === "integer") {
      if (
        node.type === "number" &&
        typeof node.value === "number" &&
        Number.isInteger(node.value)
      )
        return true;
    } else if (node.type === t) {
      return true;
    }
  }
  return false;
}

function validateSchema(
  node: JsonAstNode,
  schema: JsonSchemaNode,
  markers: IMarkerData[],
): void {
  if (schema.type !== undefined) {
    const allowed = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (!matchesSchemaType(node, allowed)) {
      pushMarker(
        markers,
        MarkerSeverity.Warning,
        `Expected type "${allowed.join(" | ")}", found "${node.type}".`,
        node.range,
      );
    }
  }
  if (schema.enum && !schema.enum.some((v) => v === node.value)) {
    pushMarker(
      markers,
      MarkerSeverity.Warning,
      `Value must be one of: ${schema.enum.map((v) => JSON.stringify(v)).join(", ")}.`,
      node.range,
    );
  }
  if (node.properties) {
    const present = new Set<string>();
    for (const prop of node.properties) {
      present.add(prop.key);
      const propSchema = schema.properties?.[prop.key];
      if (propSchema && Object.hasOwn(schema.properties ?? {}, prop.key))
        validateSchema(prop.value, propSchema, markers);
    }
    if (schema.required) {
      for (const req of schema.required) {
        if (!present.has(req)) {
          pushMarker(
            markers,
            MarkerSeverity.Warning,
            `Missing required property "${req}".`,
            node.range,
          );
        }
      }
    }
  }
  if (node.elements && schema.items) {
    for (const el of node.elements) {
      validateSchema(el, schema.items, markers);
    }
  }
}

function parseJsonWithAst(
  text: string,
  options: JsonAnalysisOptions = {},
): {
  markers: IMarkerData[];
  root: JsonAstNode | null;
  hasSyntaxError: boolean;
} {
  const allowComments = options.allowComments ?? false;
  const allowTrailingCommas = options.allowTrailingCommas ?? false;
  const maxDepth = options.maxDepth ?? 128;
  const markers: IMarkerData[] = [];
  const tokens = tokenizeJson(text, allowComments, markers);
  let pos = 0;

  const peek = (): JsonToken => tokens[pos] ?? tokens[tokens.length - 1];
  const next = (): JsonToken => {
    const t = peek();
    if (pos < tokens.length - 1) pos++;
    return t;
  };

  function parseValue(depth: number): JsonAstNode | null {
    if (depth > maxDepth) {
      pushMarker(
        markers,
        MarkerSeverity.Error,
        `Maximum JSON nesting depth (${String(maxDepth)}) exceeded.`,
        tokenRange(peek()),
      );
      return null;
    }
    const tok = peek();
    switch (tok.kind) {
      case "lbrace":
        return parseObject(depth);
      case "lbracket":
        return parseArray(depth);
      case "string":
      case "number":
      case "true":
      case "false":
      case "null": {
        next();
        const type =
          tok.kind === "true" || tok.kind === "false" ? "boolean" : tok.kind;
        return { type, value: tok.value, range: tokenRange(tok) };
      }
      default:
        pushMarker(
          markers,
          MarkerSeverity.Error,
          tok.kind === "eof"
            ? "Expected a JSON value."
            : `Unexpected token "${String(tok.value)}".`,
          tokenRange(tok),
        );
        return null;
    }
  }

  function parseObject(depth: number): JsonAstNode {
    const open = next();
    const obj = Object.create(null) as Record<string, unknown>;
    const properties: JsonPropertyNode[] = [];
    const seenKeys = new Set<string>();

    if (peek().kind !== "rbrace") {
      while (peek().kind !== "eof") {
        const keyTok = peek();
        if (keyTok.kind !== "string") {
          pushMarker(
            markers,
            MarkerSeverity.Error,
            "Expected property name string.",
            tokenRange(keyTok),
          );
          if (keyTok.kind === "rbrace") break;
          next();
          continue;
        }
        next();
        const key = String(keyTok.value);
        const keyRange = tokenRange(keyTok);
        if (seenKeys.has(key)) {
          pushMarker(
            markers,
            MarkerSeverity.Warning,
            `Duplicate key "${key}".`,
            keyRange,
          );
        } else {
          seenKeys.add(key);
        }

        if (peek().kind === "colon") {
          next();
        } else {
          pushMarker(
            markers,
            MarkerSeverity.Error,
            'Expected ":" after property name.',
            tokenRange(peek()),
          );
        }

        const valNode = parseValue(depth + 1);
        if (valNode) {
          Object.defineProperty(obj, key, {
            value: valNode.value,
            enumerable: true,
            writable: true,
            configurable: true,
          });
          properties.push({
            key,
            keyRange,
            value: valNode,
            range: makeRange(
              keyRange.startLineNumber,
              keyRange.startColumn,
              valNode.range.endLineNumber,
              valNode.range.endColumn,
            ),
          });
        }

        if (peek().kind === "comma") {
          const comma = next();
          if (peek().kind === "rbrace") {
            if (!allowTrailingCommas) {
              pushMarker(
                markers,
                MarkerSeverity.Error,
                "Trailing comma is not permitted in JSON.",
                tokenRange(comma),
              );
            }
            break;
          }
          continue;
        }
        if (peek().kind === "rbrace") break;
        pushMarker(
          markers,
          MarkerSeverity.Error,
          'Expected "," or "}" in object.',
          tokenRange(peek()),
        );
        break;
      }
    }

    let closeTok = open;
    if (peek().kind === "rbrace") {
      closeTok = next();
    } else {
      pushMarker(
        markers,
        MarkerSeverity.Error,
        'Expected "}" to close object.',
        tokenRange(peek()),
      );
      closeTok = peek();
    }

    return {
      type: "object",
      value: obj,
      properties,
      range: makeRange(
        open.startLine,
        open.startCol,
        closeTok.endLine,
        closeTok.endCol,
      ),
    };
  }

  function parseArray(depth: number): JsonAstNode {
    const open = next();
    const arr: unknown[] = [];
    const elements: JsonAstNode[] = [];

    if (peek().kind !== "rbracket") {
      while (peek().kind !== "eof") {
        const el = parseValue(depth + 1);
        if (el) {
          arr.push(el.value);
          elements.push(el);
        }
        if (peek().kind === "comma") {
          const comma = next();
          if (peek().kind === "rbracket") {
            if (!allowTrailingCommas) {
              pushMarker(
                markers,
                MarkerSeverity.Error,
                "Trailing comma is not permitted in JSON.",
                tokenRange(comma),
              );
            }
            break;
          }
          continue;
        }
        if (peek().kind === "rbracket") break;
        pushMarker(
          markers,
          MarkerSeverity.Error,
          'Expected "," or "]" in array.',
          tokenRange(peek()),
        );
        break;
      }
    }

    let closeTok = open;
    if (peek().kind === "rbracket") {
      closeTok = next();
    } else {
      pushMarker(
        markers,
        MarkerSeverity.Error,
        'Expected "]" to close array.',
        tokenRange(peek()),
      );
      closeTok = peek();
    }

    return {
      type: "array",
      value: arr,
      elements,
      range: makeRange(
        open.startLine,
        open.startCol,
        closeTok.endLine,
        closeTok.endCol,
      ),
    };
  }

  const root = parseValue(0);
  if (peek().kind !== "eof") {
    pushMarker(
      markers,
      MarkerSeverity.Error,
      `Unexpected trailing token "${String(peek().value)}".`,
      tokenRange(peek()),
    );
  }
  const hasSyntaxError = markers.some(
    (m) => m.severity === MarkerSeverity.Error,
  );
  if (!hasSyntaxError && root && options.schema) {
    validateSchema(root, options.schema, markers);
  }
  return { markers, root, hasSyntaxError };
}

/**
 * Parses and validates JSON text deterministically, returning diagnostics,
 * outline symbols, and the parsed value when valid.
 */
export function analyzeJsonText(
  text: string,
  options: JsonAnalysisOptions = {},
): JsonValidationResult {
  const { markers, root, hasSyntaxError } = parseJsonWithAst(text, options);
  const symbols = root ? nodeToSymbols(root) : [];
  return {
    markers,
    symbols,
    value: !hasSyntaxError && root ? root.value : undefined,
    valid: !hasSyntaxError && root !== null,
  };
}

/**
 * Lays out valid JSON text again. Only whitespace between tokens changes: each
 * number, string and key keeps its source text, so no value loses precision.
 */
function layoutJson(text: string, indent: string): string {
  const tokens =
    text.match(/"[^"\\]*(?:\\.[^"\\]*)*"|[{}[\],:]|[^\s{}[\],:"]+/g) ?? [];
  const parts: string[] = [];
  let depth = 0;
  const breakLine = () => parts.push("\n", indent.repeat(depth));
  for (const [index, token] of tokens.entries()) {
    const next = tokens[index + 1];
    if (token === "{" || token === "[") {
      parts.push(token);
      depth++;
      if (next !== "}" && next !== "]") breakLine();
    } else if (token === "}" || token === "]") {
      depth--;
      const previous = tokens[index - 1];
      if (previous !== "{" && previous !== "[") breakLine();
      parts.push(token);
    } else if (token === ",") {
      parts.push(token);
      breakLine();
    } else {
      parts.push(token === ":" ? ": " : token);
    }
  }
  return parts.join("");
}

/**
 * Formats valid JSON text using the requested indentation. Returns `null` when
 * the input has JSON syntax errors so malformed documents are not altered.
 */
export function formatJsonText(
  text: string,
  options: JsonFormatOptions = {},
): string | null {
  const res = analyzeJsonText(text);
  if (!res.valid) return null;
  const requested = options.tabSize ?? 2;
  const tabSize = Number.isFinite(requested)
    ? Math.min(10, Math.max(1, Math.floor(requested)))
    : 2;
  const indent = options.insertSpaces === false ? "\t" : " ".repeat(tabSize);
  return layoutJson(text, indent);
}

function rangeContains(range: IRange, line: number, col: number): boolean {
  if (line < range.startLineNumber || line > range.endLineNumber) return false;
  if (line === range.startLineNumber && col < range.startColumn) return false;
  if (line === range.endLineNumber && col > range.endColumn) return false;
  return true;
}

function findPropertyAt(
  node: JsonAstNode,
  line: number,
  col: number,
  schema?: JsonSchemaNode,
  path: string[] = [],
): { prop: JsonPropertyNode; schema?: JsonSchemaNode; path: string[] } | null {
  if (node.properties) {
    for (const prop of node.properties) {
      if (rangeContains(prop.range, line, col)) {
        const nextPath = [...path, prop.key];
        const propSchema = schema?.properties?.[prop.key];
        const deeper = findPropertyAt(
          prop.value,
          line,
          col,
          propSchema,
          nextPath,
        );
        return deeper ?? { prop, schema: propSchema, path: nextPath };
      }
    }
  }
  if (node.elements) {
    for (let i = 0; i < node.elements.length; i++) {
      const el = node.elements[i];
      if (rangeContains(el.range, line, col)) {
        return findPropertyAt(el, line, col, schema?.items, [
          ...path,
          String(i),
        ]);
      }
    }
  }
  return null;
}

type SchemaPathStep =
  | { readonly kind: "property"; readonly key: string }
  | { readonly kind: "item" };

function resolveSchemaAtPath(
  rootSchema: JsonSchemaNode | undefined,
  path: readonly SchemaPathStep[],
): JsonSchemaNode | undefined {
  let cur = rootSchema;
  for (const step of path) {
    if (!cur) return undefined;
    if (step.kind === "item") {
      cur = cur.items;
    } else {
      cur =
        cur.properties && Object.hasOwn(cur.properties, step.key)
          ? cur.properties[step.key]
          : undefined;
    }
  }
  return cur;
}

function computeCompletionContext(
  text: string,
  offset: number,
): {
  path: SchemaPathStep[];
  expectingKey: boolean;
  inQuotes: boolean;
  existingKeys: Set<string>;
} {
  const prefix = text.slice(0, offset);
  const stack: Array<{
    kind: "object" | "array";
    key?: string;
    keys: Set<string>;
    afterColon: boolean;
  }> = [];
  let inString = false;
  let escape = false;
  let stringStart = -1;
  let lastString: string | null = null;

  for (let i = 0; i < prefix.length; i++) {
    const ch = prefix[i];
    if (inString) {
      if (escape) {
        escape = false;
      } else if (ch === "\\") {
        escape = true;
      } else if (ch === '"') {
        lastString = prefix.slice(stringStart + 1, i);
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      stringStart = i;
      continue;
    }
    const top = stack[stack.length - 1];
    if (ch === "{") {
      stack.push({ kind: "object", keys: new Set(), afterColon: false });
      lastString = null;
    } else if (ch === "[") {
      stack.push({ kind: "array", keys: new Set(), afterColon: false });
      lastString = null;
    } else if (ch === "}" || ch === "]") {
      stack.pop();
      lastString = null;
    } else if (ch === ":" && top?.kind === "object") {
      if (lastString !== null) {
        top.key = lastString;
        top.keys.add(lastString);
      }
      top.afterColon = true;
      lastString = null;
    } else if (ch === "," && top?.kind === "object") {
      top.key = undefined;
      top.afterColon = false;
      lastString = null;
    }
  }

  const top = stack[stack.length - 1];
  const path: SchemaPathStep[] = [];
  for (const frame of stack) {
    if (
      frame.kind === "object" &&
      frame.afterColon &&
      frame.key !== undefined
    ) {
      path.push({ kind: "property", key: frame.key });
    } else if (frame.kind === "array") {
      path.push({ kind: "item" });
    }
  }
  const expectingKey = top?.kind === "object" && !top.afterColon;
  return {
    path,
    expectingKey,
    inQuotes: inString,
    existingKeys: top?.keys ?? new Set(),
  };
}

/**
 * Registers built-in JSON diagnostics, formatting, outline symbols,
 * completions, and hover documentation on `@fourjs/ui/editor`.
 */
export function registerJsonLanguageFeatures(
  options: JsonLanguageServiceOptions = {},
): EditorDisposable {
  const registry = options.registry ?? getDefaultLanguageRegistry();
  const modelRegistry = options.modelRegistry ?? getDefaultModelRegistry();
  const markerService = options.markerService ?? getDefaultMarkerService();
  const owner = options.markerOwner ?? "json";
  const disposables: EditorDisposable[] = [];
  const trackedModels = new Map<
    string,
    { model: ITextModel; sub: EditorDisposable }
  >();

  const validateModel = (model: ITextModel): void => {
    if (model.getLanguageId() !== "json") return;
    const { markers } = analyzeJsonText(model.getValue(), options);
    markerService.setModelMarkers(model, owner, markers);
  };

  const trackModel = (model: ITextModel): void => {
    const key = model.uri.toString();
    if (trackedModels.has(key) || model.getLanguageId() !== "json") return;
    validateModel(model);
    const sub = model.onDidChangeContent(() => validateModel(model));
    trackedModels.set(key, { model, sub });
  };

  for (const existing of modelRegistry.getModels()) {
    trackModel(existing);
  }
  disposables.push(modelRegistry.onDidCreateModel((m) => trackModel(m)));
  disposables.push(
    modelRegistry.onWillDisposeModel((m) => {
      const key = m.uri.toString();
      const entry = trackedModels.get(key);
      if (entry) {
        entry.sub.dispose();
        trackedModels.delete(key);
      }
      markerService.setModelMarkers(m, owner, []);
    }),
  );

  disposables.push(
    registry.registerDocumentFormattingEditProvider("json", {
      provideDocumentFormattingEdits(model, fmtOptions) {
        const formatted = formatJsonText(model.getValue(), fmtOptions);
        if (formatted === null) return [];
        const lastLine = model.getLineCount();
        const lastCol = model.getLineMaxColumn(lastLine);
        return [
          {
            range: new Range(1, 1, lastLine, lastCol),
            text: formatted,
          },
        ];
      },
    }),
  );

  disposables.push(
    registry.registerDocumentSymbolProvider("json", {
      provideDocumentSymbols(model) {
        return analyzeJsonText(model.getValue(), options).symbols;
      },
    }),
  );

  disposables.push(
    registry.registerHoverProvider("json", {
      provideHover(model, position) {
        const { root } = parseJsonWithAst(model.getValue(), options);
        if (!root) return null;
        const found = findPropertyAt(
          root,
          position.lineNumber,
          position.column,
          options.schema,
        );
        if (!found) return null;
        const lines = [
          `**${found.path.join(".")}** (\`${found.prop.value.type}\`)`,
        ];
        if (found.schema?.description) lines.push(found.schema.description);
        if (found.schema?.enum) {
          lines.push(
            `Allowed values: ${found.schema.enum.map((v) => `\`${JSON.stringify(v)}\``).join(", ")}`,
          );
        }
        if (found.schema?.default !== undefined) {
          lines.push(`Default: \`${JSON.stringify(found.schema.default)}\``);
        }
        return {
          range: found.prop.keyRange,
          contents: [{ value: lines.join("\n\n") }],
        };
      },
    }),
  );

  disposables.push(
    registry.registerCompletionItemProvider("json", {
      triggerCharacters: ['"', ":", " "],
      provideCompletionItems(model, position) {
        const offset = model.getOffsetAt(position);
        const ctx = computeCompletionContext(model.getValue(), offset);
        const word = model.getWordUntilPosition(position);
        const range = new Range(
          position.lineNumber,
          word.startColumn,
          position.lineNumber,
          word.endColumn,
        );
        const targetSchema = resolveSchemaAtPath(options.schema, ctx.path);
        const suggestions: CompletionItem[] = [];

        if (ctx.expectingKey && targetSchema?.properties) {
          for (const [name, propSchema] of Object.entries(
            targetSchema.properties,
          )) {
            if (ctx.existingKeys.has(name)) continue;
            const insertText = ctx.inQuotes ? name : `"${name}": $1`;
            suggestions.push({
              label: name,
              kind: CompletionItemKind.Property,
              detail:
                typeof propSchema.type === "string"
                  ? propSchema.type
                  : propSchema.type?.join(" | "),
              documentation: propSchema.description,
              insertText,
              insertTextRules: ctx.inQuotes
                ? CompletionItemInsertTextRule.None
                : CompletionItemInsertTextRule.InsertAsSnippet,
              range,
            });
          }
          return { suggestions };
        }

        if (targetSchema?.enum) {
          for (const val of targetSchema.enum) {
            const label = typeof val === "string" ? val : JSON.stringify(val);
            const insertText =
              typeof val === "string" && ctx.inQuotes
                ? val
                : JSON.stringify(val);
            suggestions.push({
              label,
              kind: CompletionItemKind.EnumMember,
              insertText,
              range,
            });
          }
          return { suggestions };
        }

        for (const lit of ["true", "false", "null"]) {
          suggestions.push({
            label: lit,
            kind: CompletionItemKind.Keyword,
            insertText: lit,
            range,
          });
        }
        return { suggestions };
      },
    }),
  );

  return {
    dispose(): void {
      for (const d of disposables) d.dispose();
      disposables.length = 0;
      for (const { model, sub } of trackedModels.values()) {
        sub.dispose();
        markerService.setModelMarkers(model, owner, []);
      }
      trackedModels.clear();
    },
  };
}
