/**
 * r187 `nodes/code` — the `CodeNode`, `ExpressionNode`, `FunctionNode` and
 * `FunctionCallNode` families (three@0.187.0). Mirrors
 * {@link https://github.com/mrdoob/three.js/blob/r187/src/nodes/code/}.
 *
 * ## Source text is compiled at authoring time, never by a backend
 *
 * §60 (revision 1.11, RFC 0001 Q1) makes fourJS's shader surface a closed graph
 * of operators and forbids a source-string material at every tier, so these
 * helpers are a **compiler for one closed arithmetic subset**, not a channel for
 * shader text. {@link shaderCodeNode} and {@link shaderFunctionNode} read their
 * argument into graph nodes while the application is being written, and nothing
 * downstream ever sees the string: a backend still compiles only the
 * `ShaderGraph` (RFC 0001 §2), so a graph built here keeps the render graph's
 * feedback and ordering checks. r187 defers the language to whichever backend
 * renders; this compiler cannot, so `code` and `FunctionNode` take the language
 * r187 gives as their third argument.
 *
 * The subset is decimal literals, parameters and locals, `+ - * /`, unary
 * minus, parentheses, `xyzw` swizzles, scalar and vector construction
 * (`float`/`vec2`/`vec3`/`vec4`; WGSL `f32`/`vecN<f32>`/`vecNf`), calls to the
 * functions a node declares or includes, and a final `return`. Control flow,
 * samplers, matrices and `out`/`inout` parameters are refused rather than
 * approximated — the last is #1385's packet, and an unsupported construct is a
 * compile error, never a silently dropped value (§60, §96).
 */
import { FourError } from "@fourjs/core";
import {
  ShaderExpression,
  type ShaderGraphBuilder,
  type ShaderOperand,
} from "./node-material-builder.js";
import {
  SHADER_VALUE_COMPONENTS,
  type ShaderValueType,
} from "./shader-graph.js";
import {
  MAX_SNIPPET_NESTING,
  MAX_SNIPPET_OPERANDS,
} from "./shader-snippet-limits.js";

/** Scalar and vector types the snippet compiler understands. */
export type ShaderSnippetType = Extract<
  ShaderValueType,
  "float" | "vec2" | "vec3" | "vec4"
>;

/** Source language of a declaration; r187's third `CodeNode` argument. */
export type ShaderCodeLanguage = "glsl" | "wgsl";

/**
 * Type spellings per language. `expression()` takes no language in r187 (the
 * active builder formats the snippet), so it accepts {@link EXPRESSION_TYPES},
 * the union of both tables.
 */
const GLSL_TYPES: Readonly<Record<string, ShaderSnippetType>> = {
  float: "float",
  vec2: "vec2",
  vec3: "vec3",
  vec4: "vec4",
};

const WGSL_TYPES: Readonly<Record<string, ShaderSnippetType>> = {
  f32: "float",
  vec2: "vec2",
  "vec2<f32>": "vec2",
  vec2f: "vec2",
  vec3: "vec3",
  "vec3<f32>": "vec3",
  vec3f: "vec3",
  vec4: "vec4",
  "vec4<f32>": "vec4",
  vec4f: "vec4",
};

const EXPRESSION_TYPES: Readonly<Record<string, ShaderSnippetType>> = {
  ...GLSL_TYPES,
  ...WGSL_TYPES,
};

/** One value expression as written in the source. */
type SnippetExpression =
  | { readonly kind: "number"; readonly value: number }
  | { readonly kind: "name"; readonly name: string }
  | {
      readonly kind: "constructor";
      readonly type: ShaderSnippetType;
      readonly args: readonly SnippetExpression[];
    }
  | {
      readonly kind: "invoke";
      readonly name: string;
      readonly args: readonly SnippetExpression[];
    }
  | { readonly kind: "negate"; readonly value: SnippetExpression }
  | {
      readonly kind: "binary";
      readonly op: "+" | "-" | "*" | "/";
      readonly left: SnippetExpression;
      readonly right: SnippetExpression;
    }
  | {
      readonly kind: "swizzle";
      readonly value: SnippetExpression;
      readonly pattern: string;
    };

/** One parameter of a parsed declaration. */
export interface ShaderSnippetInput {
  readonly name: string;
  readonly type: ShaderSnippetType;
}

/** A statement in a parsed body; the final one is `return`. */
type SnippetStatement =
  | {
      readonly kind: "local";
      readonly name: string;
      readonly value: SnippetExpression;
    }
  | { readonly kind: "return"; readonly value: SnippetExpression };

/** One parsed declaration: its signature and body. */
export interface ShaderSnippetFunction {
  readonly name: string;
  readonly returnType: ShaderSnippetType;
  readonly inputs: readonly ShaderSnippetInput[];
  readonly body: readonly SnippetStatement[];
}

/**
 * Why the §96 boundary refused a raw shader source string (RFC 0012). Every
 * reason is a category of r187 source text that a closed graph must not
 * compile, recorded so a host can log the policy that fired without parsing
 * the message.
 */
type RawSourceReason =
  /** A `#include` / `#version` directive: r187 `ShaderChunk` splice text. */
  | "shader-chunk-include"
  /** GLSL program text: a `main` entry point or a `gl_` built-in. */
  | "glsl-program-source"
  /** WGSL program text: entry-point or resource attributes. */
  | "wgsl-program-source"
  /** A reference r187 would resolve against its open node grammar. */
  | "dynamic-node-expression";

/**
 * Line-anchored GLSL preprocessor directives. The r187 `ShaderChunk` route is
 * `#include <name>`; `#version` only appears in whole-program text. Anchoring
 * to a line start keeps a comment that merely mentions the directive from
 * being refused.
 */
const PREPROCESSOR_DIRECTIVE = /^[ \t]*#[ \t]*(?:include|version)\b/m;

/** GLSL program text: the `main` entry point or a `gl_` built-in identifier. */
const GLSL_PROGRAM_TEXT = /\b(?:void\s+main\s*\(|gl_[A-Za-z])/;

/** WGSL program text: entry-point and resource attributes never appear in a snippet. */
const WGSL_PROGRAM_TEXT =
  /@(?:vertex|fragment|compute|builtin|location|group|binding)\b/;

/** Whether to run GLSL-only or WGSL-only program markers on stripped text. */
type RawSourceLanguageScope = ShaderCodeLanguage | "expression";

/**
 * Strips GLSL/WGSL comments to whitespace for boundary marker detection.
 * Newlines are preserved; every other comment character becomes a space so an
 * inline block comment cannot join tokens such as void and main. Block comments
 * do not nest: the first close delimiter wins. An unterminated block comment
 * leaves the tail verbatim so a directive that only appears there is still
 * refused at the boundary; the original source still reaches the tokenizer for
 * subset errors.
 */
function stripCommentsForMarkers(source: string): string {
  const body = source.startsWith("\uFEFF") ? source.slice(1) : source;
  let out = "";
  let index = 0;
  while (index < body.length) {
    if (body.startsWith("//", index)) {
      while (index < body.length && body[index] !== "\n") {
        out += " ";
        index += 1;
      }
      if (index < body.length) {
        out += "\n";
        index += 1;
      }
      continue;
    }
    if (body.startsWith("/*", index)) {
      const end = body.indexOf("*/", index + 2);
      if (end < 0) {
        out += body.slice(index);
        break;
      }
      for (let at = index; at < end + 2; at += 1)
        out += body[at] === "\n" ? "\n" : " ";
      index = end + 2;
      continue;
    }
    out += body[index];
    index += 1;
  }
  return out;
}

/**
 * Classifies raw r187 shader source text before anything parses it. Returns
 * the boundary reason, or `undefined` when the string carries none of the
 * program markers and may proceed to the subset compiler.
 */
function rawSourceReason(
  source: string,
  language: RawSourceLanguageScope,
): RawSourceReason | undefined {
  const stripped = stripCommentsForMarkers(source);
  if (PREPROCESSOR_DIRECTIVE.test(stripped)) return "shader-chunk-include";
  const checkGlsl = language === "glsl" || language === "expression";
  const checkWgsl = language === "wgsl" || language === "expression";
  if (checkGlsl && GLSL_PROGRAM_TEXT.test(stripped))
    return "glsl-program-source";
  if (checkWgsl && WGSL_PROGRAM_TEXT.test(stripped))
    return "wgsl-program-source";
  return undefined;
}

const RAW_SOURCE_MESSAGES: Readonly<Record<RawSourceReason, string>> = {
  "shader-chunk-include":
    "a shader-chunk include is raw program text, not a graph; fourJS compiles typed shader graphs (§60, RFC 0012).",
  "glsl-program-source":
    "raw GLSL program text is not accepted; author a graph or use the offline transpiler (§60, RFC 0012).",
  "wgsl-program-source":
    "raw WGSL program text is not accepted; author a graph or use the offline transpiler (§60, RFC 0012).",
  "dynamic-node-expression":
    "a dynamic node expression resolves against r187's open node grammar, which a closed graph cannot; only declared types, constructors and included functions resolve here (§60, RFC 0012).",
};

/**
 * Refuses raw r187 shader source at the §96 boundary, before the string is
 * parsed, walked, or compiled (RFC 0012). The message names the entry point
 * and the category; the `context` carries both.
 */
function rejectRawShaderSource(
  source: string,
  entry: string,
  language: RawSourceLanguageScope,
): void {
  const reason = rawSourceReason(source, language);
  if (reason === undefined) return;
  throw new FourError(
    "UNTRUSTED_INPUT_REJECTED",
    `${entry}: ${RAW_SOURCE_MESSAGES[reason]}`,
    { context: { entry, reason } },
  );
}

/** Refuses one dynamic reference in an expression snippet (RFC 0012). */
function refuseDynamicReference(at: number, name: string): never {
  throw new FourError(
    "UNTRUSTED_INPUT_REJECTED",
    `shader code nodes: unknown value ${JSON.stringify(name)} is a dynamic node expression, not a subset value; ${RAW_SOURCE_MESSAGES["dynamic-node-expression"]}`,
    {
      context: {
        entry: "shaderExpressionNode",
        reason: "dynamic-node-expression",
        name,
        at,
      },
    },
  );
}

type Token =
  | { readonly kind: "number"; readonly value: number; readonly at: number }
  | { readonly kind: "name"; readonly value: string; readonly at: number }
  | { readonly kind: "operator"; readonly value: string; readonly at: number };

const RESERVED = /* @__PURE__ */ new Set([
  "return",
  "if",
  "else",
  "for",
  "while",
  "discard",
  "out",
  "inout",
  "switch",
]);

const PRECISION = /* @__PURE__ */ new Set(["highp", "mediump", "lowp"]);

/** Splits source text into numbers, identifiers and single-character operators. */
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
    const number = /^(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/.exec(
      source.slice(index),
    );
    if (number !== null) {
      tokens.push({ kind: "number", value: Number(number[0]), at: index });
      index += number[0].length;
      continue;
    }
    const name = /^[A-Za-z_][A-Za-z0-9_]*/.exec(source.slice(index));
    if (name !== null) {
      tokens.push({ kind: "name", value: name[0], at: index });
      index += name[0].length;
      continue;
    }
    const pair = source.slice(index, index + 2);
    if (pair === "->") {
      tokens.push({ kind: "operator", value: pair, at: index });
      index += 2;
      continue;
    }
    if ("+-*/().,;:{}<=>".includes(character)) {
      tokens.push({ kind: "operator", value: character, at: index });
      index += 1;
      continue;
    }
    refuse(index, `unsupported character ${JSON.stringify(character)}`);
  }
  return tokens;
}

/** Refuses a construct outside the documented subset, naming its source offset. */
function refuse(at: number, message: string): never {
  throw new RangeError(
    `shader code nodes: ${message} at offset ${String(at)} (§60).`,
  );
}

/** Recursive-descent parser for the declaration subset. */
class SnippetParser {
  readonly #tokens: Token[];
  readonly #types: Readonly<Record<string, ShaderSnippetType>>;
  readonly #known: ReadonlyMap<string, ShaderSnippetFunction>;
  #index = 0;
  #depth = 0;
  #operands = 0;
  #scope = new Map<string, ShaderSnippetType>();
  #signatures = new Map<string, ShaderSnippetFunction>();

  constructor(
    tokens: Token[],
    types: Readonly<Record<string, ShaderSnippetType>>,
    known: ReadonlyMap<string, ShaderSnippetFunction>,
    /** True when parsing an `ExpressionNode` snippet, where every unresolved
     * reference is a dynamic node expression rather than a scope typo. */
    private readonly expression = false,
  ) {
    this.#tokens = tokens;
    this.#types = types;
    this.#known = known;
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

  /** Skips any `highp`/`mediump`/`lowp` qualifier in front of a declaration. */
  #skipPrecision(): void {
    const token = this.#peek();
    if (token?.kind === "name" && PRECISION.has(token.value)) this.#index += 1;
  }

  #expectOperator(value: string): void {
    if (!this.#isOperator(value))
      refuse(this.#at(), `expected ${JSON.stringify(value)}`);
    this.#index += 1;
  }

  /** Reads an identifier, refusing a reserved word or a non-name token. */
  #expectName(): string {
    const token = this.#next();
    if (token.kind !== "name" || RESERVED.has(token.value))
      refuse(
        token.at,
        token.kind === "name"
          ? `${JSON.stringify(token.value)} is not allowed here`
          : "expected a name",
      );
    return token.value;
  }

  /** Reads a type spelling through this language's table. */
  #parseType(): ShaderSnippetType {
    const token = this.#next();
    if (token.kind !== "name") refuse(token.at, "expected a type");
    return this.#typeOfSpelling(
      token.value,
      token.at,
      this.#isOperator("<") ? this.#readGenericArgument() : "",
    );
  }

  /** Consumes `<type>` and returns the inner spelling. */
  #readGenericArgument(): string {
    this.#index += 1;
    const inner = this.#next();
    if (inner.kind !== "name") refuse(inner.at, "expected a scalar type");
    this.#expectOperator(">");
    return inner.value;
  }

  /** Maps a base spelling and optional generic argument to a snippet type. */
  #typeOfSpelling(base: string, at: number, generic = ""): ShaderSnippetType {
    const spelling = generic === "" ? base : `${base}<${generic}>`;
    const type = this.#types[spelling];
    if (type === undefined)
      refuse(at, `unsupported type ${JSON.stringify(spelling)}`);
    return type;
  }

  /** Parses one expression and requires the whole input to be consumed. */
  parseExpression(): { type: ShaderSnippetType; ast: SnippetExpression } {
    const value = this.#parseRoot();
    if (this.#peek() !== undefined)
      refuse(this.#at(), "trailing text after the expression");
    return value;
  }

  /** Parses every declaration. Signatures are collected first (each recorded
   * with the token position of its body), then every body is parsed with all
   * signatures in scope — that is what lets one declaration call another and a
   * body call an included declaration.
   */
  parseModule(): Map<string, ShaderSnippetFunction> {
    const headers = this.#collectHeaders();
    const signatures = new Map<string, ShaderSnippetFunction>(this.#known);
    for (const header of headers)
      signatures.set(header.declaration.name, header.declaration);
    const parsed = new Map<string, ShaderSnippetFunction>();
    for (const header of headers) {
      this.#index = header.bodyStart;
      this.#scope = new Map(
        header.declaration.inputs.map((input) => [input.name, input.type]),
      );
      this.#signatures = signatures;
      const body = this.#parseBody(header.declaration);
      parsed.set(header.declaration.name, {
        name: header.declaration.name,
        returnType: header.declaration.returnType,
        inputs: header.declaration.inputs,
        body,
      });
    }
    return parsed;
  }

  /** Parses only the first declaration's signature, for `FunctionNode`. */
  parseSignature(): ShaderSnippetFunction | null {
    const headers = this.#collectHeaders();
    const [first] = headers;
    if (first === undefined) return null;
    if (headers.length > 1)
      refuse(
        headers[1].declaration.at,
        "a function node declares exactly one function",
      );
    return first.declaration;
  }

  #collectHeaders(): {
    readonly declaration: ShaderSnippetFunction & { readonly at: number };
    readonly bodyStart: number;
  }[] {
    const headers: {
      declaration: ShaderSnippetFunction & { readonly at: number };
      bodyStart: number;
    }[] = [];
    while (this.#peek() !== undefined) {
      const declaration = this.#parseHeader();
      if (this.#known.has(declaration.name))
        refuse(
          declaration.at,
          `duplicate declaration ${JSON.stringify(declaration.name)}`,
        );
      if (
        headers.some((header) => header.declaration.name === declaration.name)
      )
        refuse(
          declaration.at,
          `duplicate declaration ${JSON.stringify(declaration.name)}`,
        );
      headers.push({ declaration, bodyStart: this.#index });
      this.#skipBody();
    }
    return headers;
  }

  /** Consumes a body's tokens up to and including its closing brace. */
  #skipBody(): void {
    let depth = 1;
    while (depth > 0) {
      const token = this.#next();
      if (token.kind !== "operator") continue;
      if (token.value === "{") depth += 1;
      else if (token.value === "}") depth -= 1;
    }
  }

  #parseHeader(): ShaderSnippetFunction & { readonly at: number } {
    const at = this.#at();
    let name: string;
    let returnType: ShaderSnippetType;
    const inputs: ShaderSnippetInput[] = [];
    if (this.#isName("fn")) {
      this.#index += 1;
      name = this.#expectName();
      if (this.#types[name] !== undefined)
        refuse(
          at,
          `declaration name ${JSON.stringify(name)} is a type spelling`,
        );
      this.#expectOperator("(");
      while (!this.#isOperator(")")) {
        const inputName = this.#expectName();
        this.#expectOperator(":");
        inputs.push({ name: inputName, type: this.#parseType() });
        if (this.#isOperator(",")) this.#index += 1;
        else break;
      }
      this.#expectOperator(")");
      this.#expectOperator("->");
      returnType = this.#parseType();
    } else {
      this.#skipPrecision();
      returnType = this.#parseType();
      name = this.#expectName();
      if (this.#types[name] !== undefined)
        refuse(
          at,
          `declaration name ${JSON.stringify(name)} is a type spelling`,
        );
      this.#expectOperator("(");
      while (!this.#isOperator(")")) {
        if (this.#isName("in")) this.#index += 1;
        else if (this.#isName("out") || this.#isName("inout"))
          refuse(
            this.#at(),
            "out and inout parameters are outside this subset",
          );
        // GLSL parameters may carry their own precision qualifier.
        this.#skipPrecision();
        const inputType = this.#parseType();
        inputs.push({ name: this.#expectName(), type: inputType });
        if (this.#isOperator(",")) this.#index += 1;
        else break;
      }
      this.#expectOperator(")");
    }
    this.#expectOperator("{");
    return { name, returnType, inputs, body: [], at };
  }

  #parseBody(
    header: ShaderSnippetFunction & { readonly at: number },
  ): SnippetStatement[] {
    const statements: SnippetStatement[] = [];
    for (;;) {
      if (this.#peek() === undefined)
        refuse(
          header.at,
          `function ${JSON.stringify(header.name)} ends without a return`,
        );
      const token = this.#next();
      if (token.kind !== "name") refuse(token.at, "expected a statement");
      if (token.value === "return") {
        const value = this.#parseRoot();
        this.#expectOperator(";");
        this.#expectOperator("}");
        if (value.type !== header.returnType)
          refuse(
            token.at,
            `function ${JSON.stringify(header.name)} returns ${header.returnType}, not ${value.type}`,
          );
        statements.push({ kind: "return", value: value.ast });
        return statements;
      }
      statements.push(this.#parseLocal(token));
      if (statements.length > 64)
        refuse(token.at, "function body exceeds 64 statements");
    }
  }

  #parseLocal(token: Token): SnippetStatement {
    if (token.kind !== "name") refuse(token.at, "expected a statement");
    let name: string;
    let type: ShaderSnippetType | undefined;
    if (token.value === "let" || token.value === "var") {
      name = this.#expectName();
      if (this.#isOperator(":")) {
        this.#index += 1;
        type = this.#parseType();
      }
    } else {
      // A GLSL local may carry its own precision qualifier before the type.
      // The leading token was already consumed as the precision or the type.
      if (PRECISION.has(token.value)) {
        const next = this.#next();
        if (next.kind !== "name") refuse(next.at, "expected a type");
        type = this.#typeOfSpelling(next.value, next.at);
      } else {
        type = this.#typeOfSpelling(token.value, token.at);
      }
      name = this.#expectName();
    }
    this.#expectOperator("=");
    const value = this.#parseRoot();
    this.#expectOperator(";");
    type ??= value.type;
    if (value.type !== type)
      refuse(
        token.at,
        `local ${JSON.stringify(name)} is ${type}, not ${value.type}`,
      );
    if (this.#scope.has(name))
      refuse(token.at, `duplicate local ${JSON.stringify(name)}`);
    this.#scope.set(name, type);
    return { kind: "local", name, value: value.ast };
  }

  #parseBinary(precedence: number): {
    type: ShaderSnippetType;
    ast: SnippetExpression;
  } {
    let left = this.#parseUnary();
    for (;;) {
      const token = this.#peek();
      if (token?.kind !== "operator") break;
      const op = token.value;
      const level =
        op === "+" || op === "-" ? 1 : op === "*" || op === "/" ? 2 : 0;
      if (level <= precedence) break;
      this.#index += 1;
      const right = this.#parseBinary(level);
      const type = this.#combine(left.type, right.type, op);
      left = {
        type,
        ast: {
          kind: "binary",
          op: op as "+" | "-" | "*" | "/",
          left: left.ast,
          right: right.ast,
        },
      };
    }
    return left;
  }

  #combine(
    left: ShaderSnippetType,
    right: ShaderSnippetType,
    op: string,
  ): ShaderSnippetType {
    const leftWidth = SHADER_VALUE_COMPONENTS[left];
    const rightWidth = SHADER_VALUE_COMPONENTS[right];
    if (leftWidth === rightWidth) return left;
    if (leftWidth === 1) return right;
    if (rightWidth === 1) return left;
    refuse(this.#at(), `cannot combine ${left} and ${right} with ${op}`);
  }

  /** Parses one statement-level expression with a fresh operand budget. */
  #parseRoot(): { type: ShaderSnippetType; ast: SnippetExpression } {
    this.#operands = 0;
    return this.#parseBinary(0);
  }

  #countOperand(): void {
    this.#operands += 1;
    if (this.#operands > MAX_SNIPPET_OPERANDS)
      refuse(
        this.#at(),
        `expression exceeds ${String(MAX_SNIPPET_OPERANDS)} operands`,
      );
  }

  /** Parses one operand inside the nesting and size bounds of an expression. */
  #parseUnary(): { type: ShaderSnippetType; ast: SnippetExpression } {
    this.#countOperand();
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

  #parseSigned(): { type: ShaderSnippetType; ast: SnippetExpression } {
    if (this.#isOperator("-")) {
      this.#index += 1;
      const value = this.#parseUnary();
      return { type: value.type, ast: { kind: "negate", value: value.ast } };
    }
    if (this.#isOperator("+")) {
      this.#index += 1;
      return this.#parseUnary();
    }
    return this.#parsePostfix();
  }

  #parsePostfix(): { type: ShaderSnippetType; ast: SnippetExpression } {
    let value = this.#parsePrimary();
    while (this.#isOperator(".")) {
      this.#countOperand();
      this.#index += 1;
      const token = this.#next();
      if (token.kind !== "name")
        refuse(token.at, "a swizzle needs a lane name");
      if (!/^[xyzw]{1,4}$/.test(token.value))
        refuse(token.at, `unsupported swizzle ${JSON.stringify(token.value)}`);
      if (SHADER_VALUE_COMPONENTS[value.type] === 1)
        refuse(token.at, "a scalar has no swizzle lanes");
      const type =
        token.value.length === 1
          ? "float"
          : (`vec${token.value.length}` as ShaderSnippetType);
      value = {
        type,
        ast: { kind: "swizzle", value: value.ast, pattern: token.value },
      };
    }
    return value;
  }

  #parsePrimary(): { type: ShaderSnippetType; ast: SnippetExpression } {
    const token = this.#next();
    if (token.kind === "number")
      return { type: "float", ast: { kind: "number", value: token.value } };
    if (token.kind === "operator" && token.value === "(") {
      const value = this.#parseBinary(0);
      this.#expectOperator(")");
      return value;
    }
    if (token.kind !== "name") refuse(token.at, "expected a value");
    if (this.#isOperator("(")) return this.#parseCall(token.at, token.value);
    if (this.#isOperator("<")) {
      // `vecN<f32>(...)` — a generic constructor spelling, only in WGSL.
      this.#index += 1;
      const inner = this.#next();
      if (inner.kind !== "name") refuse(inner.at, "expected a scalar type");
      this.#expectOperator(">");
      return this.#parseCall(token.at, `${token.value}<${inner.value}>`);
    }
    if (RESERVED.has(token.value))
      refuse(token.at, `${JSON.stringify(token.value)} is outside this subset`);
    const type = this.#scope.get(token.value);
    if (type === undefined) {
      // In an expression snippet there is no scope to have a typo in: every
      // unresolved name is a reference r187 would resolve against its node
      // grammar, which fourJS refuses outright (RFC 0012).
      if (this.expression) refuseDynamicReference(token.at, token.value);
      refuse(token.at, `unknown value ${JSON.stringify(token.value)}`);
    }
    return { type, ast: { kind: "name", name: token.value } };
  }

  #parseCall(
    at: number,
    name: string,
  ): {
    type: ShaderSnippetType;
    ast: SnippetExpression;
  } {
    this.#expectOperator("(");
    const args: SnippetExpression[] = [];
    const types: ShaderSnippetType[] = [];
    while (!this.#isOperator(")")) {
      const value = this.#parseBinary(0);
      args.push(value.ast);
      types.push(value.type);
      if (this.#isOperator(",")) this.#index += 1;
      else break;
    }
    this.#expectOperator(")");
    const constructor = this.#types[name];
    if (constructor !== undefined) {
      if (constructor === "float" && args.length !== 1)
        refuse(at, "float() takes one argument");
      if (
        constructor === "float" &&
        args.length === 1 &&
        name === "f32" &&
        types[0] !== "float"
      )
        refuse(at, "f32() does not convert from a vector");
      return {
        type: constructor,
        ast: { kind: "constructor", type: constructor, args },
      };
    }
    const callee = this.#known.get(name) ?? this.#signatures.get(name);
    if (callee === undefined) {
      // Same expression-mode rule as an unresolved name: a call r187's grammar
      // would resolve is a dynamic node expression (RFC 0012).
      if (this.expression) refuseDynamicReference(at, name);
      refuse(at, `unknown function ${JSON.stringify(name)}`);
    }
    if (callee.inputs.length !== args.length)
      refuse(
        at,
        `${name} takes ${String(callee.inputs.length)} argument(s), got ${String(args.length)}`,
      );
    for (const [index, input] of callee.inputs.entries()) {
      if (types[index] !== input.type)
        refuse(
          at,
          `${name} argument ${String(index)} is ${input.type}, not ${types[index]}`,
        );
    }
    return { type: callee.returnType, ast: { kind: "invoke", name, args } };
  }
}

/** Builds the graph node a constructor's arguments describe. */
function buildConstructor(
  builder: ShaderGraphBuilder,
  type: ShaderSnippetType,
  args: readonly ShaderExpression[],
): ShaderExpression {
  const width = SHADER_VALUE_COMPONENTS[type];
  const only = args[0];
  if (width === 1) {
    const sourceWidth = SHADER_VALUE_COMPONENTS[builder.typeOf(only)];
    if (sourceWidth === 1) return only;
    // GLSL float(vecN) is the first component (same as .x / .r).
    return only.swizzle("x");
  }
  if (args.length === 1) {
    const sourceWidth = SHADER_VALUE_COMPONENTS[builder.typeOf(only)];
    if (sourceWidth === width) return only;
    if (sourceWidth === 1) {
      const parts = Array<ShaderExpression>(width).fill(only);
      return width === 2
        ? builder.vec2(...parts)
        : width === 3
          ? builder.vec3(...parts)
          : builder.vec4(...parts);
    }
  }
  let total = 0;
  for (const arg of args) total += SHADER_VALUE_COMPONENTS[builder.typeOf(arg)];
  if (total !== width)
    refuse(
      0,
      `${type} takes ${String(width)} component(s), got ${String(total)}`,
    );
  return width === 2
    ? builder.vec2(...args)
    : width === 3
      ? builder.vec3(...args)
      : builder.vec4(...args);
}

/** Inlines one parsed declaration with already-typed graph arguments. */
function callDeclaration(
  declaration: ShaderSnippetFunction,
  builder: ShaderGraphBuilder,
  args: readonly ShaderExpression[],
  declarations: ReadonlyMap<string, ShaderSnippetFunction>,
  active: ReadonlySet<string>,
): ShaderExpression {
  if (args.length !== declaration.inputs.length)
    refuse(
      0,
      `${declaration.name} takes ${String(declaration.inputs.length)} argument(s), got ${String(args.length)}`,
    );
  for (const [index, input] of declaration.inputs.entries()) {
    const actual = builder.typeOf(args[index]);
    if (actual !== input.type)
      refuse(
        0,
        `${declaration.name} argument ${String(index)} is ${input.type}, not ${actual}`,
      );
  }
  const scope = new Map<string, ShaderExpression>();
  for (const [index, input] of declaration.inputs.entries())
    scope.set(input.name, args[index]);
  for (const statement of declaration.body) {
    if (statement.kind === "local") {
      scope.set(
        statement.name,
        evaluate(statement.value, builder, scope, declarations, active),
      );
      continue;
    }
    return evaluate(statement.value, builder, scope, declarations, active);
  }
  return refuse(0, `${declaration.name} has no return statement`);
}

/** Evaluates one parsed expression against live graph nodes. */
function evaluate(
  ast: SnippetExpression,
  builder: ShaderGraphBuilder,
  scope: ReadonlyMap<string, ShaderExpression>,
  declarations: ReadonlyMap<string, ShaderSnippetFunction>,
  active: ReadonlySet<string>,
): ShaderExpression {
  switch (ast.kind) {
    case "number":
      return builder.constant(ast.value);
    // The parser proved every name is a parameter or an earlier local, so the
    // scope always binds it.
    case "name":
      return scope.get(ast.name)!;
    case "constructor":
      return buildConstructor(
        builder,
        ast.type,
        ast.args.map((arg) =>
          evaluate(arg, builder, scope, declarations, active),
        ),
      );
    case "invoke": {
      // The parser resolved the callee against this same declaration set.
      const callee = declarations.get(ast.name)!;
      if (active.has(ast.name))
        refuse(
          0,
          `recursive call to ${JSON.stringify(ast.name)} is outside this subset`,
        );
      return callDeclaration(
        callee,
        builder,
        ast.args.map((arg) =>
          evaluate(arg, builder, scope, declarations, active),
        ),
        declarations,
        new Set([...active, ast.name]),
      );
    }
    case "negate":
      return evaluate(ast.value, builder, scope, declarations, active).negate();
    case "binary": {
      const left = evaluate(ast.left, builder, scope, declarations, active);
      const right = evaluate(ast.right, builder, scope, declarations, active);
      return ast.op === "+"
        ? left.add(right)
        : ast.op === "-"
          ? left.subtract(right)
          : ast.op === "*"
            ? left.multiply(right)
            : left.divide(right);
    }
    case "swizzle":
      return evaluate(ast.value, builder, scope, declarations, active).swizzle(
        ast.pattern,
      );
  }
}

/** True for the ordered-array form of a call's parameters. */
function isParameterList(
  parameters:
    readonly ShaderOperand[] | Readonly<Record<string, ShaderOperand>>,
): parameters is readonly ShaderOperand[] {
  return Array.isArray(parameters);
}

/** True for the plain object form of a call's parameters. */
function isNamedArguments(
  value: unknown,
): value is Readonly<Record<string, ShaderOperand>> {
  return (
    typeof value === "object" &&
    value !== null &&
    !(value instanceof ShaderExpression) &&
    !Array.isArray(value)
  );
}

/**
 * Validates the include list shape. Splitting the check out keeps the class
 * free of an `any[]` spread while still refusing a non-array at runtime.
 */
function includeList(includes: readonly ShaderCodeNode[]): ShaderCodeNode[] {
  if (!Array.isArray(includes))
    throw new TypeError("shaderCodeNode: includes must be an array.");
  return Array.from<ShaderCodeNode>(includes);
}

/**
 * r187 `CodeNode` — a carrier for native declarations, not a value. Like the
 * r187 class it contributes no graph node of its own; it only supplies the
 * functions other nodes call. `source` is compiled by
 * {@link ShaderCodeNode.declarations} and never reaches a backend (§60).
 */
export class ShaderCodeNode {
  /** Mirrors the r187 `isCodeNode` flag. */
  readonly isCodeNode = true;
  /** The declarations this node carries, as written. */
  readonly source: string;
  /** Other code nodes whose declarations this node may call. */
  includes: readonly ShaderCodeNode[];
  /** Spelling `source` is written in. */
  readonly language: ShaderCodeLanguage;
  #declarations: ReadonlyMap<string, ShaderSnippetFunction> | null = null;

  constructor(
    source = "",
    includes: readonly ShaderCodeNode[] = [],
    language: ShaderCodeLanguage = "glsl",
    entry: "shaderCodeNode" | "shaderFunctionNode" = "shaderCodeNode",
  ) {
    if (typeof source !== "string")
      throw new TypeError("shaderCodeNode: source must be a string.");
    // The §96 boundary runs before language validation: an invalid spelling still
    // carries raw program markers, so check both families until the language is
    // known to be glsl or wgsl (RFC 0012).
    const boundaryLanguage: RawSourceLanguageScope =
      language === "wgsl"
        ? "wgsl"
        : language === "glsl"
          ? "glsl"
          : "expression";
    rejectRawShaderSource(source, entry, boundaryLanguage);
    for (const include of includeList(includes))
      if (!(include instanceof ShaderCodeNode))
        throw new TypeError(
          "shaderCodeNode: every include must be a code node.",
        );
    if (language !== "glsl" && language !== "wgsl")
      throw new RangeError(
        'shaderCodeNode: language must be "glsl" or "wgsl" — the spelling is chosen here, not by a backend (§60).',
      );
    this.source = source;
    this.includes = includeList(includes);
    this.language = language;
    // Compile once, eagerly: a snippet outside the subset is a compile error
    // where it was written, not a surprise at material build time.
    this.declarations();
  }

  /** r187 `CodeNode.setIncludes`. */
  setIncludes(includes: readonly ShaderCodeNode[]): this {
    this.includes = [...includeList(includes)];
    this.#declarations = null;
    return this;
  }

  /** r187 `CodeNode.getIncludes`. */
  getIncludes(): readonly ShaderCodeNode[] {
    return this.includes;
  }

  /**
   * Every declaration this node resolves: included ones first, then its own.
   * Declaring a name an include already declares is an error, never a silent
   * override, and an empty include set means a call into it cannot resolve.
   */
  declarations(): ReadonlyMap<string, ShaderSnippetFunction> {
    return this.#resolveDeclarations(new Set());
  }

  /** Resolves declarations while detecting include cycles and duplicate names. */
  #resolveDeclarations(
    visiting: Set<ShaderCodeNode>,
  ): ReadonlyMap<string, ShaderSnippetFunction> {
    if (this.#declarations !== null) return this.#declarations;
    if (visiting.has(this))
      throw new RangeError(
        "shaderCodeNode: include cycle is outside this subset (§60).",
      );
    visiting.add(this);
    try {
      const inherited = new Map<string, ShaderSnippetFunction>();
      for (const include of this.includes)
        for (const [name, declaration] of include.#resolveDeclarations(
          visiting,
        )) {
          if (inherited.has(name))
            throw new RangeError(
              `shaderCodeNode: duplicate declaration ${JSON.stringify(name)} from includes (§60).`,
            );
          inherited.set(name, declaration);
        }
      const own = new SnippetParser(
        tokenize(this.source),
        this.language === "wgsl" ? WGSL_TYPES : GLSL_TYPES,
        inherited,
      ).parseModule();
      const merged = new Map(inherited);
      for (const [name, declaration] of own) merged.set(name, declaration);
      this.#declarations = merged;
      return merged;
    } finally {
      visiting.delete(this);
    }
  }
}

/**
 * r187 `code(src, includes?, language?)` — a code node built from native
 * declarations. The source is parsed here; it is never shader text a backend
 * receives.
 */
export function shaderCodeNode(
  source = "",
  includes: readonly ShaderCodeNode[] = [],
  language: ShaderCodeLanguage = "glsl",
): ShaderCodeNode {
  return new ShaderCodeNode(source, includes, language);
}

/**
 * r187 `ExpressionNode` / `expression(snippet, nodeType?)` — one snippet that
 * evaluates to a value. The optional second argument is the node type; when it
 * is given it must agree with the type the snippet proves, because a graph
 * cannot defer a type to a backend.
 */
export function shaderExpressionNode(
  builder: ShaderGraphBuilder,
  snippet: string,
  nodeType?: ShaderSnippetType,
): ShaderExpression {
  if (typeof snippet !== "string")
    throw new TypeError("shaderExpressionNode: snippet must be a string.");
  rejectRawShaderSource(snippet, "shaderExpressionNode", "expression");
  const parsed = new SnippetParser(
    tokenize(snippet),
    EXPRESSION_TYPES,
    new Map(),
    true,
  ).parseExpression();
  if (nodeType !== undefined && nodeType !== parsed.type)
    throw new RangeError(
      `shaderExpressionNode: snippet is ${parsed.type}, declared ${nodeType}.`,
    );
  return evaluate(parsed.ast, builder, new Map(), new Map(), new Set());
}

/**
 * r187 `FunctionNode(code, includes?, language?)` — one declaration with a typed
 * signature that {@link ShaderFunctionNode.call} inlines. The language is the
 * third constructor argument, as in r187. `js` is host-side and belongs to the
 * `shader-js` helper, so it is refused here.
 */
export class ShaderFunctionNode extends ShaderCodeNode {
  /** Name of the single declaration `source` carries. */
  readonly name: string;
  /** Declared return type. */
  readonly returnType: ShaderSnippetType;
  /** Declared parameters in order. */
  readonly inputs: readonly ShaderSnippetInput[];

  constructor(
    source = "",
    includes: readonly ShaderCodeNode[] = [],
    language: ShaderCodeLanguage = "glsl",
  ) {
    super(source, includes, language, "shaderFunctionNode");
    const signature = new SnippetParser(
      tokenize(source),
      language === "wgsl" ? WGSL_TYPES : GLSL_TYPES,
      new Map(),
    ).parseSignature();
    if (signature === null)
      throw new RangeError(
        "shaderFunctionNode: source must declare one function.",
      );
    this.name = signature.name;
    this.returnType = signature.returnType;
    this.inputs = signature.inputs;
  }

  /**
   * Inlines one call with positional arguments or a parameter-name record —
   * never both, matching how r187's `call` chooses between `nodeArray` and
   * `nodeObjects`.
   */
  call(
    builder: ShaderGraphBuilder,
    parameters:
      readonly ShaderOperand[] | Readonly<Record<string, ShaderOperand>>,
  ): ShaderExpression {
    let args: ShaderExpression[];
    if (isParameterList(parameters)) {
      args = parameters.map((value) => builder.expression(value));
    } else {
      const record: Readonly<Record<string, ShaderOperand>> = parameters;
      const extra = Object.keys(record).filter(
        (key) => !this.inputs.some((input) => input.name === key),
      );
      if (extra.length)
        throw new RangeError(
          `shaderFunctionNode ${this.name}: unknown argument ${JSON.stringify(extra[0])}.`,
        );
      args = this.inputs.map((input) => {
        if (!Object.hasOwn(record, input.name))
          throw new RangeError(
            `shaderFunctionNode ${this.name}: missing argument ${JSON.stringify(input.name)}.`,
          );
        return builder.expression(record[input.name]);
      });
    }
    // The constructor refused a snippet that does not declare `this.name`, so
    // the map always holds it here.
    const declarations = this.declarations();
    return callDeclaration(
      declarations.get(this.name)!,
      builder,
      args,
      this.declarations(),
      new Set([this.name]),
    );
  }
}

/** r187 `FunctionNode(code, includes?, language?)`. */
export function shaderFunctionNode(
  source = "",
  includes: readonly ShaderCodeNode[] = [],
  language: ShaderCodeLanguage = "glsl",
): ShaderFunctionNode {
  return new ShaderFunctionNode(source, includes, language);
}

/**
 * r187 `FunctionCallNode(functionNode, parameters)` — the parameters are an
 * ordered array or a parameter-name record. r187 stores them and generates
 * later; a graph is eager, so the body is inlined here and the value returned.
 */
export function shaderFunctionCallNode(
  builder: ShaderGraphBuilder,
  func: ShaderFunctionNode,
  parameters:
    readonly ShaderOperand[] | Readonly<Record<string, ShaderOperand>>,
): ShaderExpression {
  if (!(func instanceof ShaderFunctionNode))
    throw new TypeError(
      "shaderFunctionCallNode: func must be a function node.",
    );
  return func.call(builder, parameters);
}

/**
 * r187 `call(func, ...params)` — the function is always the first argument.
 * Two or more parameters, or one that is already a node, are positional; one
 * plain object is the named form, the same choice r187's `call` makes.
 */
export function shaderCall(
  builder: ShaderGraphBuilder,
  func: ShaderFunctionNode,
  ...params: readonly ShaderOperand[]
): ShaderExpression;
/** Named-parameter form of {@link shaderCall}. */
export function shaderCall(
  builder: ShaderGraphBuilder,
  func: ShaderFunctionNode,
  parameters: Readonly<Record<string, ShaderOperand>>,
): ShaderExpression;
export function shaderCall(
  builder: ShaderGraphBuilder,
  func: ShaderFunctionNode,
  ...params: readonly (
    ShaderOperand | Readonly<Record<string, ShaderOperand>>
  )[]
): ShaderExpression {
  if (!(func instanceof ShaderFunctionNode))
    throw new TypeError(
      "shaderCall: the first argument must be a function node.",
    );
  const [first] = params;
  if (params.length === 1 && isNamedArguments(first))
    return shaderFunctionCallNode(builder, func, first);
  const positional: ShaderOperand[] = [];
  for (const param of params) {
    if (isNamedArguments(param))
      throw new RangeError(
        "shaderCall: use either named or positional arguments, not both.",
      );
    positional.push(param);
  }
  return shaderFunctionCallNode(builder, func, positional);
}
