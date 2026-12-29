/**
 * r187 `js(src, includes)` — the host-only member of the `nodes/code` family
 * (three@0.187.0). r187 spells it `code(src, includes, "js")` in
 * {@link https://github.com/mrdoob/three.js/blob/r187/src/nodes/code/CodeNode.js | src/nodes/code/CodeNode.js},
 * and a `js` code node never compiles as a WebGL or WebGPU fragment, so its
 * comparison is a package test against recorded r187 results, not a browser
 * readback (see `packages/materials/tests/shader-js-host.test.mjs`).
 *
 * ## The source is evaluated on the host, never injected anywhere
 *
 * §60 (revision 1.11, RFC 0001 Q1) forbids a source-string material at every
 * tier and §96 treats externally supplied content as untrusted, so
 * {@link ShaderJsNode.evaluate} does not hand the text to `Function`, `eval` or
 * any backend. Like the `nodes/code` compiler in `shader-code-nodes.ts`, the
 * helper parses one closed arithmetic subset at authoring time — decimal
 * literals, parameters, unary `+`/`-`, `+ - * /`, parentheses and calls to the
 * declarations the includes carry — and evaluates that tree on the CPU.
 * Control flow, assignment, member access and every other JavaScript construct
 * are refused rather than approximated.
 */

import {
  MAX_SNIPPET_NESTING,
  MAX_SNIPPET_OPERANDS,
} from "./shader-snippet-limits.js";

/** The one language a host-only code node carries. */
export const SHADER_JS_LANGUAGE = "js" as const;

/** Numeric-literal spellings the subset accepts (decimal, exponent, leading dot). */
const NUMBER = /^(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/;

type Token =
  | { readonly kind: "number"; readonly value: number; readonly at: number }
  | { readonly kind: "name"; readonly value: string; readonly at: number }
  | { readonly kind: "operator"; readonly value: string; readonly at: number };

/** JavaScript words that are never a value or a name in this subset. */
const RESERVED = /* @__PURE__ */ new Set([
  "async",
  "await",
  "break",
  "case",
  "catch",
  "class",
  "const",
  "continue",
  "debugger",
  "delete",
  "do",
  "else",
  "export",
  "extends",
  "false",
  "finally",
  "for",
  "function",
  "if",
  "import",
  "in",
  "instanceof",
  "let",
  "new",
  "null",
  "of",
  "return",
  "static",
  "super",
  "switch",
  "this",
  "throw",
  "true",
  "try",
  "typeof",
  "undefined",
  "var",
  "void",
  "while",
  "yield",
  "Infinity",
  "NaN",
]);

/** One expression as written in the source. */
type JsExpression =
  | { readonly kind: "number"; readonly value: number }
  | { readonly kind: "parameter"; readonly name: string }
  | {
      readonly kind: "call";
      readonly name: string;
      readonly args: readonly JsExpression[];
    }
  | { readonly kind: "negate"; readonly value: JsExpression }
  | {
      readonly kind: "binary";
      readonly op: "+" | "-" | "*" | "/";
      readonly left: JsExpression;
      readonly right: JsExpression;
    };

/** One parsed declaration: an arrow function, or a named `function` form. */
interface JsDeclaration {
  /** `null` for the arrow spelling; the declared name for `function name(...)`. */
  readonly name: string | null;
  readonly params: string[];
  readonly body: JsExpression;
}

/** Refuses a construct outside the documented subset, naming its source offset. */
function refuse(at: number, message: string): never {
  throw new RangeError(`shaderJs: ${message} at offset ${String(at)}.`);
}

/** Splits source text into numbers, identifiers and the subset's operators. */
function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  let index = 0;
  while (index < source.length) {
    const character = source[index];
    if (/\s/.test(character)) {
      index += 1;
      continue;
    }
    if (source.startsWith("//", index)) {
      const newline = source.indexOf("\n", index);
      index = newline < 0 ? source.length : newline + 1;
      continue;
    }
    if (source.startsWith("/*", index)) {
      const end = source.indexOf("*/", index + 2);
      if (end < 0) refuse(index, "unterminated comment");
      index = end + 2;
      continue;
    }
    if (source.startsWith("=>", index)) {
      tokens.push({ kind: "operator", value: "=>", at: index });
      index += 2;
      continue;
    }
    const number = NUMBER.exec(source.slice(index));
    if (number !== null) {
      tokens.push({ kind: "number", value: Number(number[0]), at: index });
      index += number[0].length;
      continue;
    }
    const name = /^[A-Za-z_$][A-Za-z0-9_$]*/.exec(source.slice(index));
    if (name !== null) {
      tokens.push({ kind: "name", value: name[0], at: index });
      index += name[0].length;
      continue;
    }
    if ("+-*/(),;{}".includes(character)) {
      tokens.push({ kind: "operator", value: character, at: index });
      index += 1;
      continue;
    }
    refuse(index, `unsupported character ${JSON.stringify(character)}`);
  }
  return tokens;
}

/** Recursive-descent parser for the arrow-function and named-function subset. */
class JsParser {
  readonly #tokens: Token[];
  #index = 0;
  #depth = 0;
  #operands = 0;

  constructor(tokens: Token[]) {
    this.#tokens = tokens;
  }

  #peek(): Token | undefined {
    return this.#tokens[this.#index];
  }

  #at(): number {
    return this.#peek()?.at ?? Number.MAX_SAFE_INTEGER;
  }

  #next(): Token {
    const token = this.#tokens[this.#index];
    if (token === undefined) refuse(this.#at(), "unexpected end of source");
    this.#index += 1;
    return token;
  }

  #isOperator(value: string): boolean {
    const token = this.#peek();
    return token?.kind === "operator" && token.value === value;
  }

  #isName(value?: string): boolean {
    const token = this.#peek();
    if (token?.kind !== "name") return false;
    return value === undefined || token.value === value;
  }

  #expectOperator(value: string): void {
    if (!this.#isOperator(value))
      refuse(this.#at(), `expected ${JSON.stringify(value)}`);
    this.#index += 1;
  }

  /** Reads a parameter name, refusing a reserved word or a non-name token. */
  #expectParameterName(): string {
    const token = this.#next();
    if (token.kind !== "name" || RESERVED.has(token.value))
      refuse(
        token.at,
        token.kind === "name"
          ? `${JSON.stringify(token.value)} is not allowed here`
          : "expected a parameter name",
      );
    return token.value;
  }

  /**
   * Parses the whole source as exactly one declaration. Either the arrow
   * spelling — `(x, y) => expression` or the bare `x => expression` — or the
   * named form `function name(params) { return expression; }`. A second
   * declaration, or a body with statements, is refused.
   */
  parseDeclaration(): JsDeclaration {
    if (this.#isName("function")) {
      this.#index += 1;
      const name = this.#expectParameterName();
      this.#expectOperator("(");
      const params = this.#parseParameterList();
      this.#expectOperator("{");
      this.#expectName("return");
      const body = this.#parseBinary(0);
      this.#expectOperator(";");
      this.#expectOperator("}");
      if (this.#peek() !== undefined)
        refuse(this.#at(), "trailing text after the declaration");
      return { name, params, body };
    }
    let params: string[];
    if (this.#isOperator("(")) {
      this.#index += 1;
      params = this.#parseParameterList();
    } else {
      params = [this.#expectParameterName()];
    }
    this.#expectOperator("=>");
    // #parseBody already refuses trailing text, so the arrow form ends here.
    return { name: null, params, body: this.#parseBody() };
  }

  /** Reads `(name, ...)` after the opening parenthesis is consumed. */
  #parseParameterList(): string[] {
    const params: string[] = [];
    while (!this.#isOperator(")")) {
      const name = this.#expectParameterName();
      if (params.includes(name))
        refuse(this.#at(), `duplicate parameter ${JSON.stringify(name)}`);
      params.push(name);
      if (this.#isOperator(",")) this.#index += 1;
      else break;
    }
    this.#expectOperator(")");
    return params;
  }

  /** Reads the arrow body: one expression to the end of the source. */
  #parseBody(): JsExpression {
    const body = this.#parseBinary(0);
    if (this.#peek() !== undefined)
      refuse(this.#at(), "trailing text after the expression");
    return body;
  }

  /** Reads an identifier that must spell `value`, refusing a reserved word. */
  #expectName(value: string): string {
    const token = this.#next();
    if (token.kind !== "name" || token.value !== value)
      refuse(
        token.at,
        token.kind === "name"
          ? `expected ${JSON.stringify(value)}, got ${JSON.stringify(token.value)}`
          : `expected ${JSON.stringify(value)}`,
      );
    return token.value;
  }

  #parseBinary(precedence: number): JsExpression {
    let left = this.#parseUnary();
    for (;;) {
      const token = this.#peek();
      if (token?.kind !== "operator") break;
      const op = token.value;
      const level =
        op === "+" || op === "-" ? 1 : op === "*" || op === "/" ? 2 : 0;
      if (level <= precedence) break;
      this.#index += 1;
      left = {
        kind: "binary",
        op: op as "+" | "-" | "*" | "/",
        left,
        right: this.#parseBinary(level),
      };
    }
    return left;
  }

  /** Parses one operand inside the nesting and size bounds of an expression. */
  #parseUnary(): JsExpression {
    this.#operands += 1;
    if (this.#operands > MAX_SNIPPET_OPERANDS)
      refuse(
        this.#at(),
        `expression exceeds ${String(MAX_SNIPPET_OPERANDS)} operands`,
      );
    this.#depth += 1;
    if (this.#depth > MAX_SNIPPET_NESTING)
      refuse(
        this.#at(),
        `expression nests deeper than ${String(MAX_SNIPPET_NESTING)} levels`,
      );
    const value = this.#parseSigned();
    this.#depth -= 1;
    return value;
  }

  #parseSigned(): JsExpression {
    if (this.#isOperator("-")) {
      this.#index += 1;
      return { kind: "negate", value: this.#parseUnary() };
    }
    if (this.#isOperator("+")) {
      this.#index += 1;
      return this.#parseUnary();
    }
    return this.#parsePrimary();
  }

  #parsePrimary(): JsExpression {
    const token = this.#next();
    if (token.kind === "number") return { kind: "number", value: token.value };
    if (token.kind === "operator" && token.value === "(") {
      const value = this.#parseBinary(0);
      this.#expectOperator(")");
      return value;
    }
    if (token.kind !== "name") refuse(token.at, "expected a value");
    if (RESERVED.has(token.value))
      refuse(token.at, `${JSON.stringify(token.value)} is outside this subset`);
    if (this.#isOperator("(")) {
      this.#index += 1;
      const args: JsExpression[] = [];
      while (!this.#isOperator(")")) {
        args.push(this.#parseBinary(0));
        if (this.#isOperator(",")) this.#index += 1;
        else break;
      }
      this.#expectOperator(")");
      return { kind: "call", name: token.value, args };
    }
    return { kind: "parameter", name: token.value };
  }
}

/** Validates the include list shape, refusing a non-array or a foreign node. */
function includeList(includes: readonly ShaderJsNode[]): ShaderJsNode[] {
  if (!Array.isArray(includes))
    throw new TypeError("shaderJs: includes must be an array.");
  return Array.from(includes, (include) => {
    if (!(include instanceof ShaderJsNode))
      throw new TypeError("shaderJs: every include must be a js code node.");
    return include;
  });
}

/**
 * r187 `js` as a class — the host-only carrier for JavaScript source. Like the
 * r187 `CodeNode` it comes from, it contributes no shader value of its own; its
 * behavioral comparison is the CPU evaluation {@link ShaderJsNode.evaluate}
 * performs, next to the r187 node's `code`, `language` and `includes`.
 */
export class ShaderJsNode {
  /** Mirrors the r187 `isCodeNode` flag. */
  readonly isCodeNode = true;
  /** The JavaScript source this node carries, as written. */
  readonly source: string;
  /** Other js code nodes whose declarations this node's body may call. */
  includes: readonly ShaderJsNode[];
  /** Always `"js"`; r187's `js` factory passes the language explicitly. */
  readonly language: typeof SHADER_JS_LANGUAGE = SHADER_JS_LANGUAGE;
  #declaration: JsDeclaration | null = null;

  constructor(source: string, includes: readonly ShaderJsNode[] = []) {
    if (typeof source !== "string")
      throw new TypeError("shaderJs: source must be a string.");
    this.source = source;
    this.includes = includeList(includes);
    // Parse once, eagerly: a source outside the subset is an error where it
    // was written, not a surprise at evaluation time.
    this.#parse();
  }

  /** r187 `CodeNode.setIncludes`. */
  setIncludes(includes: readonly ShaderJsNode[]): this {
    this.includes = [...includeList(includes)];
    return this;
  }

  /** r187 `CodeNode.getIncludes`. */
  getIncludes(): readonly ShaderJsNode[] {
    return this.includes;
  }

  /** The parsed declaration of this node's source, parsed on first use. */
  #parse(): JsDeclaration {
    if (this.#declaration !== null) return this.#declaration;
    const parsed = new JsParser(tokenize(this.source)).parseDeclaration();
    this.#declaration = parsed;
    return parsed;
  }

  /**
   * Evaluates this node's source on the CPU at the given positional arguments,
   * in declaration order. The result is a plain `number`, computed without any
   * renderer — the role r187 defers to whichever host runs the code. A call in
   * the body resolves against this node's includes by declared name.
   */
  evaluate(args: readonly number[] = []): number {
    const declaration = this.#parse();
    if (args.length !== declaration.params.length)
      throw new RangeError(
        `shaderJs: the function takes ${String(declaration.params.length)} argument(s), got ${String(args.length)}.`,
      );
    const scope = new Map<string, number>();
    for (const [index, name] of declaration.params.entries()) {
      const value = args[index];
      if (typeof value !== "number" || !Number.isFinite(value))
        throw new RangeError(
          `shaderJs: argument ${String(index)} must be a finite number.`,
        );
      scope.set(name, value);
    }
    return this.#evaluate(declaration.body, scope, new Set([this]));
  }

  /** Evaluates one parsed expression against argument values and includes. */
  #evaluate(
    ast: JsExpression,
    scope: ReadonlyMap<string, number>,
    active: ReadonlySet<ShaderJsNode>,
  ): number {
    switch (ast.kind) {
      case "number":
        return ast.value;
      // The parser proved every bare name is a declared parameter, so the
      // scope always holds it.
      case "parameter":
        return scope.get(ast.name)!;
      case "negate":
        return -this.#evaluate(ast.value, scope, active);
      case "binary": {
        const left = this.#evaluate(ast.left, scope, active);
        const right = this.#evaluate(ast.right, scope, active);
        return ast.op === "+"
          ? left + right
          : ast.op === "-"
            ? left - right
            : ast.op === "*"
              ? left * right
              : left / right;
      }
      case "call": {
        // The include list is the only place a call resolves, the way r187
        // emits included code before the code node that calls it.
        const declaration = this.includes.find(
          (include) => include.#parse().name === ast.name,
        );
        if (declaration === undefined)
          throw new RangeError(
            `shaderJs: unknown function ${JSON.stringify(ast.name)}.`,
          );
        if (active.has(declaration))
          throw new RangeError(
            `shaderJs: recursive call to ${JSON.stringify(ast.name)} is outside this subset.`,
          );
        const { params } = declaration.#parse();
        if (params.length !== ast.args.length)
          throw new RangeError(
            `shaderJs: ${JSON.stringify(ast.name)} takes ${String(params.length)} argument(s), got ${String(ast.args.length)}.`,
          );
        const inner = new Map<string, number>();
        for (const [index, name] of params.entries())
          inner.set(name, this.#evaluate(ast.args[index], scope, active));
        return declaration.#evaluate(
          declaration.#parse().body,
          inner,
          new Set([...active, declaration]),
        );
      }
    }
  }
}

/**
 * r187 `js(src, includes)` — a host-only code node whose language is `"js"`.
 * The source is parsed and evaluated on the CPU; it is never shader text a
 * backend receives.
 */
export function shaderJs(
  source: string,
  includes: readonly ShaderJsNode[] = [],
): ShaderJsNode {
  return new ShaderJsNode(source, includes);
}
