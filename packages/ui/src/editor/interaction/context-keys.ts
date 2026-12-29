/**
 * Context key storage and Monaco/VS Code `when`-clause expression parser and
 * evaluator for the `@fourjs/ui` code editor subsystem.
 */

import {
  EventSignal,
  type EditorDisposable,
  type IEvent,
} from "../model/uri-events.js";

/**
 * Allowed primitive values stored in a {@link ContextKeyService}.
 */
export type ContextKeyValue = boolean | number | string | null | undefined;

/**
 * Typed handle for reading, updating, and resetting a single context key.
 */
export interface IContextKey<T> {
  /** Updates the context key to `value`. */
  set(value: T): void;
  /** Restores the context key to its default value. */
  reset(): void;
  /** Returns the current context key value, or `undefined` if unset. */
  get(): T | undefined;
}

type WhenTokenKind =
  | "or"
  | "and"
  | "not"
  | "lparen"
  | "rparen"
  | "eq"
  | "neq"
  | "string"
  | "number"
  | "boolean"
  | "null"
  | "undefined"
  | "ident"
  | "eof";

interface WhenToken {
  readonly kind: WhenTokenKind;
  readonly value: string;
}

function isIdentStart(ch: string): boolean {
  const code = ch.charCodeAt(0);
  return (
    (code >= 65 && code <= 90) || (code >= 97 && code <= 122) || code === 95
  );
}

function isDigit(ch: string): boolean {
  const code = ch.charCodeAt(0);
  return code >= 48 && code <= 57;
}

function isIdentPart(ch: string): boolean {
  return (
    isIdentStart(ch) ||
    isDigit(ch) ||
    ch === "." ||
    ch === ":" ||
    ch === "-" ||
    ch === "/"
  );
}

function tokenizeWhen(source: string): WhenToken[] | null {
  const tokens: WhenToken[] = [];
  let i = 0;
  const len = source.length;

  while (i < len) {
    const ch = source[i];
    if (ch === " " || ch === "\t" || ch === "\n" || ch === "\r") {
      i++;
      continue;
    }
    if (ch === "|" && source[i + 1] === "|") {
      tokens.push({ kind: "or", value: "||" });
      i += 2;
      continue;
    }
    if (ch === "&" && source[i + 1] === "&") {
      tokens.push({ kind: "and", value: "&&" });
      i += 2;
      continue;
    }
    if (ch === "=" && source[i + 1] === "=") {
      tokens.push({ kind: "eq", value: "==" });
      i += 2;
      continue;
    }
    if (ch === "!" && source[i + 1] === "=") {
      tokens.push({ kind: "neq", value: "!=" });
      i += 2;
      continue;
    }
    if (ch === "!") {
      tokens.push({ kind: "not", value: "!" });
      i++;
      continue;
    }
    if (ch === "(") {
      tokens.push({ kind: "lparen", value: "(" });
      i++;
      continue;
    }
    if (ch === ")") {
      tokens.push({ kind: "rparen", value: ")" });
      i++;
      continue;
    }
    if (ch === "'" || ch === '"') {
      const quote = ch;
      i++;
      let str = "";
      let closed = false;
      while (i < len) {
        const cur = source[i];
        if (cur === "\\" && i + 1 < len) {
          str += source[i + 1];
          i += 2;
          continue;
        }
        if (cur === quote) {
          closed = true;
          i++;
          break;
        }
        str += cur;
        i++;
      }
      if (!closed) {
        return null;
      }
      tokens.push({ kind: "string", value: str });
      continue;
    }
    if (isDigit(ch) || (ch === "-" && i + 1 < len && isDigit(source[i + 1]))) {
      const start = i;
      if (ch === "-") {
        i++;
      }
      while (i < len && isDigit(source[i])) {
        i++;
      }
      if (
        i < len &&
        source[i] === "." &&
        i + 1 < len &&
        isDigit(source[i + 1])
      ) {
        i++;
        while (i < len && isDigit(source[i])) {
          i++;
        }
      }
      tokens.push({ kind: "number", value: source.slice(start, i) });
      continue;
    }
    if (isIdentStart(ch)) {
      const start = i;
      i++;
      while (i < len && isIdentPart(source[i])) {
        i++;
      }
      const raw = source.slice(start, i);
      if (raw === "true" || raw === "false") {
        tokens.push({ kind: "boolean", value: raw });
      } else if (raw === "null") {
        tokens.push({ kind: "null", value: raw });
      } else if (raw === "undefined") {
        tokens.push({ kind: "undefined", value: raw });
      } else {
        tokens.push({ kind: "ident", value: raw });
      }
      continue;
    }
    return null;
  }

  tokens.push({ kind: "eof", value: "" });
  return tokens;
}

class WhenParser {
  readonly #tokens: readonly WhenToken[];
  readonly #lookup: (key: string) => ContextKeyValue;
  #index = 0;
  #failed = false;

  constructor(
    tokens: readonly WhenToken[],
    lookup: (key: string) => ContextKeyValue,
  ) {
    this.#tokens = tokens;
    this.#lookup = lookup;
  }

  evaluate(): boolean {
    const result = this.#parseOr();
    if (this.#failed || this.#peek().kind !== "eof") {
      return false;
    }
    return result;
  }

  #peek(): WhenToken {
    return this.#tokens[this.#index];
  }

  #advance(): WhenToken {
    const token = this.#tokens[this.#index];
    if (this.#index < this.#tokens.length - 1) {
      this.#index++;
    }
    return token;
  }

  #parseOr(): boolean {
    let result = this.#parseAnd();
    while (!this.#failed && this.#peek().kind === "or") {
      this.#advance();
      const rhs = this.#parseAnd();
      result = result || rhs;
    }
    return result;
  }

  #parseAnd(): boolean {
    let result = this.#parseNot();
    while (!this.#failed && this.#peek().kind === "and") {
      this.#advance();
      const rhs = this.#parseNot();
      result = result && rhs;
    }
    return result;
  }

  #parseNot(): boolean {
    if (this.#peek().kind === "not") {
      this.#advance();
      return !this.#parseNot();
    }
    return this.#parseComparison();
  }

  #parseComparison(): boolean {
    const left = this.#parsePrimary();
    if (this.#failed) {
      return false;
    }
    const next = this.#peek();
    if (next.kind === "eq" || next.kind === "neq") {
      this.#advance();
      const right = this.#parsePrimary();
      if (this.#failed) {
        return false;
      }
      return next.kind === "eq" ? left === right : left !== right;
    }
    return Boolean(left);
  }

  #parsePrimary(): ContextKeyValue {
    const token = this.#peek();
    switch (token.kind) {
      case "lparen": {
        this.#advance();
        const inner = this.#parseOr();
        if (this.#failed || this.#peek().kind !== "rparen") {
          this.#failed = true;
          return false;
        }
        this.#advance();
        return inner;
      }
      case "string":
        this.#advance();
        return token.value;
      case "number":
        this.#advance();
        return Number(token.value);
      case "boolean":
        this.#advance();
        return token.value === "true";
      case "null":
        this.#advance();
        return null;
      case "undefined":
        this.#advance();
        return undefined;
      case "ident":
        this.#advance();
        return this.#lookup(token.value);
      default:
        this.#failed = true;
        return false;
    }
  }
}

/**
 * Stores reactive context keys and evaluates Monaco/VS Code `when`-clause
 * expressions.
 */
export class ContextKeyService implements EditorDisposable {
  readonly #values = new Map<string, ContextKeyValue>();
  readonly #changeSignal = new EventSignal<string>();
  #disposed = false;

  /**
   * Event fired with the affected key name whenever a context value changes.
   */
  readonly onDidChangeContext: IEvent<string> = this.#changeSignal.event;

  /**
   * Creates a typed {@link IContextKey} handle initialized to `defaultValue`.
   */
  createKey<T extends ContextKeyValue>(
    key: string,
    defaultValue: T,
  ): IContextKey<T> {
    this.setContext(key, defaultValue);
    return {
      set: (value: T): void => {
        this.setContext(key, value);
      },
      reset: (): void => {
        this.setContext(key, defaultValue);
      },
      get: (): T | undefined => {
        return this.getContextValue(key) as T | undefined;
      },
    };
  }

  /**
   * Sets or clears a context key value, emitting {@link onDidChangeContext}
   * when the stored value actually changes.
   */
  setContext(key: string, value: ContextKeyValue): void {
    if (this.#disposed) {
      return;
    }
    if (value === undefined) {
      if (!this.#values.has(key)) {
        return;
      }
      this.#values.delete(key);
      this.#changeSignal.fire(key);
      return;
    }
    if (this.#values.has(key) && Object.is(this.#values.get(key), value)) {
      return;
    }
    this.#values.set(key, value);
    this.#changeSignal.fire(key);
  }

  /**
   * Returns the current value of `key`, or `undefined` if not set.
   */
  getContextValue(key: string): ContextKeyValue {
    return this.#values.get(key);
  }

  /**
   * Evaluates a Monaco/VS Code `when`-clause expression against this service's
   * current context keys.
   *
   * Supports `||`, `&&`, `!`, parentheses `(...)`, `==`, `!=`, single- and
   * double-quoted string literals, `true`/`false`/`null`/`undefined`, numeric
   * literals, and context key identifiers. An empty, `null`, or `undefined`
   * expression evaluates to `true`. Syntactically malformed expressions safely
   * evaluate to `false`.
   */
  evaluateWhen(when?: string | null): boolean {
    if (when === undefined || when === null) {
      return true;
    }
    const trimmed = when.trim();
    if (trimmed.length === 0) {
      return true;
    }
    const tokens = tokenizeWhen(trimmed);
    if (!tokens) {
      return false;
    }
    const parser = new WhenParser(tokens, (key) => this.getContextValue(key));
    return parser.evaluate();
  }

  /**
   * Clears all context values and disposes change listeners.
   */
  dispose(): void {
    if (this.#disposed) {
      return;
    }
    this.#disposed = true;
    this.#values.clear();
    this.#changeSignal.dispose();
  }
}
