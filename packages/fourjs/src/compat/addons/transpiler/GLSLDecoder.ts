import {
  ASTNode,
  Accessor,
  AccessorElements,
  Break,
  Comment,
  Conditional,
  Continue,
  Discard,
  DynamicElement,
  Expression,
  For,
  FunctionCall,
  FunctionDeclaration,
  FunctionParameter,
  Number as NumberNode,
  Operator,
  Program,
  Return,
  StaticElement,
  String as StringNode,
  StructDefinition,
  StructMember,
  Switch,
  SwitchCase,
  Ternary,
  Unary,
  Uniform,
  VariableDeclaration,
  Varying,
  While,
} from "./AST.js";
import { isBuiltinType } from "./TranspilerUtils.js";

/** Single lexical token produced by {@link GLSLDecoder}. */
export interface GLSLToken {
  /** Token kind (`word`, `number`, `string`, `operator`, `comment`, `symbol`). */
  readonly type:
    "word" | "number" | "string" | "operator" | "comment" | "symbol";
  /** Raw lexical text. */
  readonly str: string;
}

interface MacroDef {
  readonly params: readonly string[] | null;
  readonly body: string;
}

const PRECEDENCE: Readonly<Record<string, number>> = {
  "=": 1,
  "+=": 1,
  "-=": 1,
  "*=": 1,
  "/=": 1,
  "%=": 1,
  "&=": 1,
  "|=": 1,
  "^=": 1,
  "<<=": 1,
  ">>=": 1,
  "||": 3,
  "&&": 4,
  "|": 5,
  "^": 6,
  "&": 7,
  "==": 8,
  "!=": 8,
  "<": 9,
  ">": 9,
  "<=": 9,
  ">=": 9,
  "<<": 10,
  ">>": 10,
  "+": 11,
  "-": 11,
  "*": 12,
  "/": 12,
  "%": 12,
};

const MULTI_CHAR_OPS = [
  "<<=",
  ">>=",
  "==",
  "!=",
  "<=",
  ">=",
  "&&",
  "||",
  "++",
  "--",
  "+=",
  "-=",
  "*=",
  "/=",
  "%=",
  "&=",
  "|=",
  "^=",
  "<<",
  ">>",
];

const SINGLE_CHAR_OPS = new Set([
  "+",
  "-",
  "*",
  "/",
  "%",
  "=",
  "<",
  ">",
  "!",
  "~",
  "&",
  "|",
  "^",
  "?",
  ":",
]);

const QUALIFIERS = new Set([
  "const",
  "highp",
  "mediump",
  "lowp",
  "flat",
  "smooth",
  "centroid",
  "invariant",
  "precision",
]);

/**
 * Recursive-descent GLSL preprocessor and parser producing a structured {@link Program} AST.
 */
class GLSLDecoder {
  index = 0;
  source = "";
  polyfills = new Map<string, string>();
  macros = new Map<string, MacroDef>();
  structNames = new Set<string>();
  #tokens: GLSLToken[] = [];

  /** Registers an optional GLSL helper polyfill snippet by name. */
  addPolyfill(name: string, polyfill: string): this {
    this.polyfills.set(name, polyfill);
    return this;
  }

  /** Evaluates a simple `#if` / `#elif` constant numeric or `defined(...)` expression. */
  evaluateCondition(
    expr: string,
    macros: ReadonlyMap<string, MacroDef> = this.macros,
  ): boolean {
    const trimmed = expr.trim();
    if (!trimmed) return false;
    const replaced = trimmed
      .replace(/defined\s*\(\s*([A-Za-z_]\w*)\s*\)/g, (_, name: string) =>
        macros.has(name) ? "1" : "0",
      )
      .replace(/defined\s+([A-Za-z_]\w*)/g, (_, name: string) =>
        macros.has(name) ? "1" : "0",
      )
      .replace(/\b([A-Za-z_]\w*)\b/g, (name) => {
        const macro = macros.get(name);
        return macro && macro.params === null ? macro.body.trim() || "1" : "0";
      });
    const orParts = replaced.split("||");
    for (const part of orParts) {
      const andParts = part.split("&&");
      const allTrue = andParts.every((clause) => {
        const c = clause.trim();
        if (c.startsWith("!"))
          return !this.evaluateCondition(c.slice(1), macros);
        const cmp = /^(-?\d+)\s*(==|!=|<=|>=|<|>)\s*(-?\d+)$/.exec(c);
        if (cmp) {
          const a = Number(cmp[1]);
          const b = Number(cmp[3]);
          switch (cmp[2]) {
            case "==":
              return a === b;
            case "!=":
              return a !== b;
            case "<=":
              return a <= b;
            case ">=":
              return a >= b;
            case "<":
              return a < b;
            default:
              return a > b;
          }
        }
        return Number(c) !== 0 && !Number.isNaN(Number(c));
      });
      if (allTrue) return true;
    }
    return false;
  }

  /** Extracts comma-separated argument strings from a function-like macro invocation. */
  extractMacroArgs(
    source: string,
    openParenIndex: number,
  ): { args: string[]; endIndex: number } | null {
    if (source[openParenIndex] !== "(") return null;
    const args: string[] = [];
    let depth = 0;
    let current = "";
    for (let i = openParenIndex + 1; i < source.length; i++) {
      const ch = source[i];
      if (ch === "(") {
        depth++;
        current += ch;
      } else if (ch === ")") {
        if (depth === 0) {
          if (current.trim() || args.length > 0) args.push(current.trim());
          return { args, endIndex: i + 1 };
        }
        depth--;
        current += ch;
      } else if (ch === "," && depth === 0) {
        args.push(current.trim());
        current = "";
      } else {
        current += ch;
      }
    }
    return null;
  }

  /** Expands registered object-like and function-like `#define` macros in a source line. */
  expandMacros(
    line: string,
    macros: ReadonlyMap<string, MacroDef> = this.macros,
    depth = 0,
  ): string {
    if (depth > 16 || macros.size === 0) return line;
    let out = "";
    let i = 0;
    let changed = false;
    while (i < line.length) {
      if (/[A-Za-z_]/.test(line[i])) {
        let j = i + 1;
        while (j < line.length && /\w/.test(line[j])) j++;
        const ident = line.slice(i, j);
        const macro = macros.get(ident);
        if (macro) {
          if (macro.params === null) {
            out += macro.body;
            i = j;
            changed = true;
            continue;
          }
          let k = j;
          while (k < line.length && /\s/.test(line[k])) k++;
          const extracted = this.extractMacroArgs(line, k);
          if (extracted && extracted.args.length === macro.params.length) {
            let expanded = macro.body;
            for (let p = 0; p < macro.params.length; p++) {
              expanded = expanded.replace(
                new RegExp(`\\b${macro.params[p]}\\b`, "g"),
                extracted.args[p],
              );
            }
            out += expanded;
            i = extracted.endIndex;
            changed = true;
            continue;
          }
        }
        out += ident;
        i = j;
      } else {
        out += line[i++];
      }
    }
    return changed ? this.expandMacros(out, macros, depth + 1) : out;
  }

  /** Evaluates GLSL preprocessor directives (`#define`, `#undef`, `#ifdef`, `#ifndef`, `#if`, `#elif`, `#else`, `#endif`). */
  preprocess(source: string): string {
    this.macros.clear();
    const lines = source.replace(/\r\n?/g, "\n").split("\n");
    const output: string[] = [];
    const branchStack: {
      parentActive: boolean;
      active: boolean;
      matched: boolean;
    }[] = [];
    const isActive = () =>
      branchStack.length === 0 || branchStack[branchStack.length - 1].active;

    for (const rawLine of lines) {
      const trimmed = rawLine.trim();
      if (trimmed.startsWith("#")) {
        const match = /^#\s*([A-Za-z_]\w*)(.*)$/.exec(trimmed);
        if (!match) continue;
        const directive = match[1];
        const rest = match[2].trim();
        if (directive === "ifdef" || directive === "ifndef") {
          const parentActive = isActive();
          const has = this.macros.has(rest.split(/\s+/)[0]);
          const cond = directive === "ifdef" ? has : !has;
          branchStack.push({
            parentActive,
            active: parentActive && cond,
            matched: cond,
          });
        } else if (directive === "if") {
          const parentActive = isActive();
          const cond =
            parentActive && this.evaluateCondition(rest, this.macros);
          branchStack.push({ parentActive, active: cond, matched: cond });
        } else if (directive === "elif") {
          const top = branchStack[branchStack.length - 1];
          if (top) {
            const cond =
              top.parentActive &&
              !top.matched &&
              this.evaluateCondition(rest, this.macros);
            top.active = cond;
            if (cond) top.matched = true;
          }
        } else if (directive === "else") {
          const top = branchStack[branchStack.length - 1];
          if (top) {
            top.active = top.parentActive && !top.matched;
            top.matched = true;
          }
        } else if (directive === "endif") {
          branchStack.pop();
        } else if (isActive() && directive === "define") {
          const fnMacro = /^([A-Za-z_]\w*)\(([^)]*)\)\s*(.*)$/.exec(rest);
          if (fnMacro) {
            const params = fnMacro[2]
              .split(",")
              .map((p) => p.trim())
              .filter(Boolean);
            this.macros.set(fnMacro[1], { params, body: fnMacro[3] });
          } else {
            const objMacro = /^([A-Za-z_]\w*)(?:\s+(.*))?$/.exec(rest);
            if (objMacro) {
              this.macros.set(objMacro[1], {
                params: null,
                body: objMacro[2] ?? "1",
              });
            }
          }
        } else if (isActive() && directive === "undef") {
          this.macros.delete(rest.split(/\s+/)[0]);
        }
        continue;
      }
      if (isActive()) {
        output.push(this.expandMacros(rawLine, this.macros));
      }
    }
    return output.join("\n");
  }

  /** Tokenizes preprocessed GLSL text into lexical {@link GLSLToken} entries. */
  tokens(source: string): GLSLToken[] {
    const list: GLSLToken[] = [];
    let i = 0;
    const len = source.length;
    while (i < len) {
      const ch = source[i];
      if (/\s/.test(ch)) {
        i++;
        continue;
      }
      if (ch === "/" && source[i + 1] === "/") {
        const start = i + 2;
        let end = source.indexOf("\n", start);
        if (end < 0) end = len;
        list.push({ type: "comment", str: source.slice(start, end).trim() });
        i = end;
        continue;
      }
      if (ch === "/" && source[i + 1] === "*") {
        const start = i + 2;
        const end = source.indexOf("*/", start);
        const stop = end < 0 ? len : end;
        list.push({ type: "comment", str: source.slice(start, stop).trim() });
        i = end < 0 ? len : end + 2;
        continue;
      }
      if (ch === '"' || ch === "'") {
        let j = i + 1;
        while (j < len && source[j] !== ch) {
          if (source[j] === "\\") j++;
          j++;
        }
        list.push({ type: "string", str: source.slice(i + 1, j) });
        i = Math.min(len, j + 1);
        continue;
      }
      if (
        /\d/.test(ch) ||
        (ch === "." && i + 1 < len && /\d/.test(source[i + 1]))
      ) {
        const numMatch = /^(?:\d+\.\d*|\.\d+|\d+)(?:[eE][+-]?\d+)?[fFuU]?/.exec(
          source.slice(i),
        );
        if (numMatch) {
          list.push({ type: "number", str: numMatch[0] });
          i += numMatch[0].length;
          continue;
        }
      }
      if (/[A-Za-z_]/.test(ch)) {
        let j = i + 1;
        while (j < len && /\w/.test(source[j])) j++;
        list.push({ type: "word", str: source.slice(i, j) });
        i = j;
        continue;
      }
      const multi = MULTI_CHAR_OPS.find((op) => source.startsWith(op, i));
      if (multi) {
        list.push({ type: "operator", str: multi });
        i += multi.length;
        continue;
      }
      if (SINGLE_CHAR_OPS.has(ch)) {
        list.push({ type: "operator", str: ch });
        i++;
        continue;
      }
      list.push({ type: "symbol", str: ch });
      i++;
    }
    return list;
  }

  /** Returns the current token index. */
  getTokenPosition(): number {
    return this.index;
  }

  /** Peeks at a token at `offset` relative to the current index without consuming. */
  getToken(offset = 0): GLSLToken | null {
    return this.#tokens[this.index + offset] ?? null;
  }

  /** Consumes and returns the next token, or `null` at end of input. */
  readToken(): GLSLToken | null {
    return this.#tokens[this.index++] ?? null;
  }

  /** Peeks all tokens until a delimiter string at balanced delimiter depth. */
  getTokensUntil(stop: string): GLSLToken[] {
    const start = this.index;
    const result = this.readTokensUntil(stop);
    this.index = start;
    return result;
  }

  /** Reads and consumes tokens until `stop` at balanced parenthesis/bracket/brace depth. */
  readTokensUntil(stop: string): GLSLToken[] {
    const out: GLSLToken[] = [];
    let paren = 0;
    let bracket = 0;
    let brace = 0;
    while (this.index < this.#tokens.length) {
      const tok = this.#tokens[this.index];
      if (paren === 0 && bracket === 0 && brace === 0 && tok.str === stop) {
        this.index++;
        break;
      }
      if (tok.str === "(") paren++;
      else if (tok.str === ")") paren = Math.max(0, paren - 1);
      else if (tok.str === "[") bracket++;
      else if (tok.str === "]") bracket = Math.max(0, bracket - 1);
      else if (tok.str === "{") brace++;
      else if (tok.str === "}") brace = Math.max(0, brace - 1);
      out.push(tok);
      this.index++;
    }
    return out;
  }

  #isTypeName(name: string): boolean {
    return isBuiltinType(name) || this.structNames.has(name);
  }

  /** Parses chained `.member` and `[index]` accessor elements from a token slice. */
  parseAccessorElementsFromTokens(
    base: ASTNode,
    tokens: readonly GLSLToken[],
    startIndex: number,
  ): { node: ASTNode; nextIndex: number } {
    const elements: (StaticElement | DynamicElement)[] = [];
    let i = startIndex;
    while (i < tokens.length) {
      if (tokens[i].str === "." && i + 1 < tokens.length) {
        elements.push(new StaticElement(tokens[i + 1].str));
        i += 2;
      } else if (tokens[i].str === "[") {
        let depth = 1;
        const inner: GLSLToken[] = [];
        i++;
        while (i < tokens.length && depth > 0) {
          if (tokens[i].str === "[") depth++;
          else if (tokens[i].str === "]") {
            depth--;
            if (depth === 0) {
              i++;
              break;
            }
          }
          inner.push(tokens[i++]);
        }
        elements.push(
          new DynamicElement(this.parseExpressionFromTokens(inner)),
        );
      } else {
        break;
      }
    }
    return {
      node: elements.length > 0 ? new AccessorElements(base, elements) : base,
      nextIndex: i,
    };
  }

  /** Parses comma-separated function call argument expressions from a token slice. */
  parseFunctionParametersFromTokens(tokens: readonly GLSLToken[]): ASTNode[] {
    if (tokens.length === 0) return [];
    const args: ASTNode[] = [];
    let current: GLSLToken[] = [];
    let depth = 0;
    for (const tok of tokens) {
      if (tok.str === "(" || tok.str === "[") depth++;
      else if (tok.str === ")" || tok.str === "]")
        depth = Math.max(0, depth - 1);
      if (tok.str === "," && depth === 0) {
        if (current.length > 0)
          args.push(this.parseExpressionFromTokens(current));
        current = [];
      } else {
        current.push(tok);
      }
    }
    if (current.length > 0) args.push(this.parseExpressionFromTokens(current));
    return args;
  }

  /** Parses an arbitrary GLSL expression from a slice of tokens with operator precedence. */
  parseExpressionFromTokens(tokens: readonly GLSLToken[]): ASTNode {
    const clean = tokens.filter((t) => t.type !== "comment");
    if (clean.length === 0) return new NumberNode("0", "int");

    // Strip redundant outer parentheses wrapping the entire expression.
    if (clean[0].str === "(" && clean[clean.length - 1].str === ")") {
      let depth = 0;
      let wrapsAll = true;
      for (let i = 0; i < clean.length - 1; i++) {
        if (clean[i].str === "(") depth++;
        else if (clean[i].str === ")") {
          depth--;
          if (depth === 0) {
            wrapsAll = false;
            break;
          }
        }
      }
      if (wrapsAll) {
        return this.parseExpressionFromTokens(clean.slice(1, -1));
      }
    }

    // Check top-level ternary operator (precedence 2, right-associative).
    let depth = 0;
    let lowestPrec = Infinity;
    let splitIdx = -1;
    let ternaryQ = -1;
    let ternaryColon = -1;
    for (let i = 0; i < clean.length; i++) {
      const s = clean[i].str;
      if (s === "(" || s === "[") {
        depth++;
        continue;
      }
      if (s === ")" || s === "]") {
        depth = Math.max(0, depth - 1);
        continue;
      }
      if (depth !== 0) continue;
      if (s === "?" && ternaryQ < 0) {
        ternaryQ = i;
      } else if (s === ":" && ternaryQ >= 0 && ternaryColon < 0) {
        ternaryColon = i;
      }
      if (Object.hasOwn(PRECEDENCE, s)) {
        // Distinguish binary +/- from unary +/-
        const prev = i > 0 ? clean[i - 1] : null;
        const isUnaryPos =
          i === 0 ||
          (prev !== null &&
            (prev.type === "operator" ||
              prev.str === "(" ||
              prev.str === "[" ||
              prev.str === ","));
        if ((s === "+" || s === "-") && isUnaryPos) continue;
        const prec = PRECEDENCE[s];
        const rightAssoc = prec === 1;
        if (rightAssoc ? prec < lowestPrec : prec <= lowestPrec) {
          lowestPrec = prec;
          splitIdx = i;
        }
      }
    }

    if (splitIdx >= 0 && lowestPrec === 1) {
      return new Operator(
        clean[splitIdx].str,
        this.parseExpressionFromTokens(clean.slice(0, splitIdx)),
        this.parseExpressionFromTokens(clean.slice(splitIdx + 1)),
      );
    }

    if (ternaryQ > 0 && ternaryColon > ternaryQ && lowestPrec > 2) {
      return new Ternary(
        this.parseExpressionFromTokens(clean.slice(0, ternaryQ)),
        this.parseExpressionFromTokens(clean.slice(ternaryQ + 1, ternaryColon)),
        this.parseExpressionFromTokens(clean.slice(ternaryColon + 1)),
      );
    }

    if (splitIdx > 0) {
      return new Operator(
        clean[splitIdx].str,
        this.parseExpressionFromTokens(clean.slice(0, splitIdx)),
        this.parseExpressionFromTokens(clean.slice(splitIdx + 1)),
      );
    }

    // Prefix unary operators
    const first = clean[0];
    if (
      ["-", "+", "!", "~", "++", "--"].includes(first.str) &&
      clean.length > 1
    ) {
      return new Unary(
        first.str,
        this.parseExpressionFromTokens(clean.slice(1)),
        false,
      );
    }

    // Postfix ++ / --
    const last = clean[clean.length - 1];
    if ((last.str === "++" || last.str === "--") && clean.length > 1) {
      return new Unary(
        last.str,
        this.parseExpressionFromTokens(clean.slice(0, -1)),
        true,
      );
    }

    // Primary atom + trailing accessors / calls
    let primary: ASTNode;
    let nextIdx = 1;
    if (first.type === "number") {
      const stripped = first.str.replace(/[fFuU]$/, "");
      const numType = /[uU]$/.test(first.str)
        ? "uint"
        : stripped.includes(".") ||
            /[eE]/.test(stripped) ||
            /[fF]$/.test(first.str)
          ? "float"
          : "int";
      primary = new NumberNode(stripped, numType);
    } else if (first.type === "string") {
      primary = new StringNode(first.str);
    } else if (first.str === "(") {
      let d = 1;
      let j = 1;
      while (j < clean.length && d > 0) {
        if (clean[j].str === "(") d++;
        else if (clean[j].str === ")") d--;
        j++;
      }
      primary = this.parseExpressionFromTokens(clean.slice(1, j - 1));
      nextIdx = j;
    } else if (
      first.type === "word" &&
      clean.length > 1 &&
      clean[1].str === "("
    ) {
      let d = 1;
      let j = 2;
      while (j < clean.length && d > 0) {
        if (clean[j].str === "(") d++;
        else if (clean[j].str === ")") d--;
        j++;
      }
      const params = this.parseFunctionParametersFromTokens(
        clean.slice(2, j - 1),
      );
      primary = new FunctionCall(first.str, params);
      nextIdx = j;
    } else {
      primary = new Accessor(first.str);
    }

    if (nextIdx < clean.length) {
      const accessed = this.parseAccessorElementsFromTokens(
        primary,
        clean,
        nextIdx,
      );
      return accessed.node;
    }
    return primary;
  }

  /** Parses an expression statement terminated by `;`. */
  parseExpression(): Expression {
    const tokens = this.readTokensUntil(";");
    return new Expression(this.parseExpressionFromTokens(tokens));
  }

  /** Parses a `uniform <type> <name>;` declaration. */
  parseUniform(): Uniform {
    this.readToken(); // 'uniform'
    while (this.getToken() && QUALIFIERS.has(this.getToken()!.str)) {
      this.readToken();
    }
    const type = this.readToken()?.str ?? "float";
    const name = this.readToken()?.str ?? "uValue";
    this.readTokensUntil(";");
    return new Uniform(type, name);
  }

  /** Parses a `varying` / `in` / `out` declaration. */
  parseVarying(): Varying {
    this.readToken(); // 'varying' / 'in' / 'out'
    while (this.getToken() && QUALIFIERS.has(this.getToken()!.str)) {
      this.readToken();
    }
    const type = this.readToken()?.str ?? "vec2";
    const name = this.readToken()?.str ?? "vValue";
    this.readTokensUntil(";");
    return new Varying(type, name);
  }

  /** Parses a `struct Name { type field; ... };` definition. */
  parseStructDefinition(): StructDefinition {
    this.readToken(); // 'struct'
    const name = this.readToken()?.str ?? "Struct";
    this.structNames.add(name);
    if (this.getToken()?.str === "{") this.readToken();
    const members: StructMember[] = [];
    while (this.getToken() && this.getToken()!.str !== "}") {
      const tok = this.getToken()!;
      if (tok.type === "comment") {
        this.readToken();
        continue;
      }
      const memberType = this.readToken()?.str ?? "float";
      const memberName = this.readToken()?.str ?? "field";
      this.readTokensUntil(";");
      members.push(new StructMember(memberType, memberName));
    }
    if (this.getToken()?.str === "}") this.readToken();
    if (this.getToken()?.str === ";") this.readToken();
    return new StructDefinition(name, members);
  }

  /** Parses typed variable declarations starting from a known type token. */
  parseVariablesFromToken(
    type: string,
    immutable = false,
  ): VariableDeclaration {
    const tokens = this.readTokensUntil(";");
    const segments: GLSLToken[][] = [];
    let current: GLSLToken[] = [];
    let depth = 0;
    for (const tok of tokens) {
      if (tok.str === "(" || tok.str === "[") depth++;
      else if (tok.str === ")" || tok.str === "]")
        depth = Math.max(0, depth - 1);
      if (tok.str === "," && depth === 0) {
        segments.push(current);
        current = [];
      } else {
        current.push(tok);
      }
    }
    if (current.length > 0) segments.push(current);

    let head: VariableDeclaration | null = null;
    let tail: VariableDeclaration | null = null;
    for (const seg of segments) {
      const name = seg[0]?.str ?? "v";
      const eqIdx = seg.findIndex((t) => t.str === "=");
      const value =
        eqIdx >= 0
          ? this.parseExpressionFromTokens(seg.slice(eqIdx + 1))
          : null;
      const decl = new VariableDeclaration(type, name, value, null, immutable);
      if (!head) {
        head = decl;
        tail = decl;
      } else if (tail) {
        tail.next = decl;
        tail = decl;
      }
    }
    return head ?? new VariableDeclaration(type, "v", null, null, immutable);
  }

  /** Parses a variable declaration at the current token position. */
  parseVariables(): VariableDeclaration {
    let immutable = false;
    while (this.getToken() && QUALIFIERS.has(this.getToken()!.str)) {
      if (this.getToken()!.str === "const") immutable = true;
      this.readToken();
    }
    const type = this.readToken()?.str ?? "float";
    return this.parseVariablesFromToken(type, immutable);
  }

  /** Parses a function's formal parameter list inside `(...)`. */
  parseFunctionParams(): FunctionParameter[] {
    if (this.getToken()?.str === "(") this.readToken();
    const raw = this.readTokensUntil(")");
    const params: FunctionParameter[] = [];
    let seg: GLSLToken[] = [];
    for (const tok of raw) {
      if (tok.str === ",") {
        if (seg.length > 0) params.push(this.#buildParam(seg));
        seg = [];
      } else {
        seg.push(tok);
      }
    }
    if (seg.length > 0) params.push(this.#buildParam(seg));
    return params;
  }

  #buildParam(tokens: readonly GLSLToken[]): FunctionParameter {
    let qualifier: string | null = null;
    let immutable = false;
    let idx = 0;
    while (idx < tokens.length) {
      const s = tokens[idx].str;
      if (s === "in" || s === "out" || s === "inout") {
        qualifier = s;
        idx++;
      } else if (s === "const") {
        immutable = true;
        idx++;
      } else if (QUALIFIERS.has(s)) {
        idx++;
      } else {
        break;
      }
    }
    const type = tokens[idx]?.str ?? "float";
    const name = tokens[idx + 1]?.str ?? "arg";
    return new FunctionParameter(type, name, qualifier, immutable);
  }

  /** Parses a function declaration and its body block. */
  parseFunction(): FunctionDeclaration {
    while (this.getToken() && QUALIFIERS.has(this.getToken()!.str)) {
      this.readToken();
    }
    const returnType = this.readToken()?.str ?? "void";
    const name = this.readToken()?.str ?? "main";
    const params = this.parseFunctionParams();
    const body =
      this.getToken()?.str === "{"
        ? this.parseBlock()
        : (this.readTokensUntil(";"), []);
    return new FunctionDeclaration(returnType, name, params, body);
  }

  /** Parses a `return [expr];` statement. */
  parseReturn(): Return {
    this.readToken(); // 'return'
    const exprTokens = this.readTokensUntil(";");
    const value =
      exprTokens.length > 0 ? this.parseExpressionFromTokens(exprTokens) : null;
    return new Return(value);
  }

  /** Parses an `if (...) ... [else ...]` conditional statement. */
  parseIf(): Conditional {
    this.readToken(); // 'if'
    if (this.getToken()?.str === "(") this.readToken();
    const condTokens = this.readTokensUntil(")");
    const cond = this.parseExpressionFromTokens(condTokens);
    const body =
      this.getToken()?.str === "{"
        ? this.parseBlock()
        : [this.#parseStatement()].filter((n): n is ASTNode => n !== null);
    let elseBranch: Conditional | ASTNode[] | null = null;
    if (this.getToken()?.str === "else") {
      this.readToken();
      if (this.getToken()?.str === "if") {
        elseBranch = this.parseIf();
      } else if (this.getToken()?.str === "{") {
        elseBranch = this.parseBlock();
      } else {
        const stmt = this.#parseStatement();
        elseBranch = stmt ? [stmt] : [];
      }
    }
    return new Conditional(cond, body, elseBranch);
  }

  /** Parses a `for (init; cond; after) ...` loop statement. */
  parseFor(): For {
    this.readToken(); // 'for'
    if (this.getToken()?.str === "(") this.readToken();
    let init: ASTNode | null = null;
    if (this.getToken()?.str === ";") {
      this.readToken();
    } else if (
      this.getToken() &&
      (this.#isTypeName(this.getToken()!.str) ||
        QUALIFIERS.has(this.getToken()!.str))
    ) {
      init = this.parseVariables();
    } else {
      const initTokens = this.readTokensUntil(";");
      init =
        initTokens.length > 0
          ? this.parseExpressionFromTokens(initTokens)
          : null;
    }
    const condTokens = this.readTokensUntil(";");
    const cond =
      condTokens.length > 0 ? this.parseExpressionFromTokens(condTokens) : null;
    const afterTokens = this.readTokensUntil(")");
    const after =
      afterTokens.length > 0
        ? this.parseExpressionFromTokens(afterTokens)
        : null;
    const body =
      this.getToken()?.str === "{"
        ? this.parseBlock()
        : [this.#parseStatement()].filter((n): n is ASTNode => n !== null);
    return new For(init, cond, after, body);
  }

  /** Parses a `while (cond) ...` loop statement. */
  parseWhile(): While {
    this.readToken(); // 'while'
    if (this.getToken()?.str === "(") this.readToken();
    const cond = this.parseExpressionFromTokens(this.readTokensUntil(")"));
    const body =
      this.getToken()?.str === "{"
        ? this.parseBlock()
        : [this.#parseStatement()].filter((n): n is ASTNode => n !== null);
    return new While(cond, body, false);
  }

  /** Parses a `do { ... } while (cond);` loop statement. */
  parseDoWhile(): While {
    this.readToken(); // 'do'
    const body =
      this.getToken()?.str === "{"
        ? this.parseBlock()
        : [this.#parseStatement()].filter((n): n is ASTNode => n !== null);
    if (this.getToken()?.str === "while") this.readToken();
    if (this.getToken()?.str === "(") this.readToken();
    const cond = this.parseExpressionFromTokens(this.readTokensUntil(")"));
    if (this.getToken()?.str === ";") this.readToken();
    return new While(cond, body, true);
  }

  /** Parses `case ...:` and `default:` clauses inside a `switch` block. */
  parseSwitchCases(): SwitchCase[] {
    const cases: SwitchCase[] = [];
    if (this.getToken()?.str === "{") this.readToken();
    while (this.getToken() && this.getToken()!.str !== "}") {
      const tok = this.getToken()!;
      if (tok.str === "case" || tok.str === "default") {
        const isDefault = tok.str === "default";
        this.readToken();
        const conditions: ASTNode[] = [];
        if (!isDefault) {
          conditions.push(
            this.parseExpressionFromTokens(this.readTokensUntil(":")),
          );
        } else {
          this.readTokensUntil(":");
        }
        const body: ASTNode[] = [];
        while (
          this.getToken() &&
          this.getToken()!.str !== "case" &&
          this.getToken()!.str !== "default" &&
          this.getToken()!.str !== "}"
        ) {
          const stmt = this.#parseStatement();
          if (stmt) body.push(stmt);
        }
        cases.push(new SwitchCase(conditions, body, isDefault));
      } else {
        this.readToken();
      }
    }
    if (this.getToken()?.str === "}") this.readToken();
    return cases;
  }

  /** Parses a `switch (expr) { ... }` statement. */
  parseSwitch(): Switch {
    this.readToken(); // 'switch'
    if (this.getToken()?.str === "(") this.readToken();
    const discriminant = this.parseExpressionFromTokens(
      this.readTokensUntil(")"),
    );
    const cases = this.parseSwitchCases();
    return new Switch(discriminant, cases);
  }

  /** Parses a brace-delimited `{ ... }` block of statements. */
  parseBlock(): ASTNode[] {
    const statements: ASTNode[] = [];
    if (this.getToken()?.str === "{") this.readToken();
    while (this.getToken() && this.getToken()!.str !== "}") {
      const stmt = this.#parseStatement();
      if (stmt) statements.push(stmt);
    }
    if (this.getToken()?.str === "}") this.readToken();
    return statements;
  }

  #looksLikeFunction(): boolean {
    let offset = 0;
    while (
      this.getToken(offset) &&
      QUALIFIERS.has(this.getToken(offset)!.str)
    ) {
      offset++;
    }
    const typeTok = this.getToken(offset);
    const nameTok = this.getToken(offset + 1);
    const parenTok = this.getToken(offset + 2);
    return Boolean(
      typeTok &&
      this.#isTypeName(typeTok.str) &&
      nameTok?.type === "word" &&
      parenTok?.str === "(",
    );
  }

  #looksLikeVariable(): boolean {
    let offset = 0;
    while (
      this.getToken(offset) &&
      QUALIFIERS.has(this.getToken(offset)!.str)
    ) {
      offset++;
    }
    const typeTok = this.getToken(offset);
    const nameTok = this.getToken(offset + 1);
    return Boolean(
      typeTok && this.#isTypeName(typeTok.str) && nameTok?.type === "word",
    );
  }

  #parseStatement(): ASTNode | null {
    const tok = this.getToken();
    if (!tok) return null;
    if (tok.type === "comment") {
      this.readToken();
      return new Comment(tok.str);
    }
    if (tok.str === ";") {
      this.readToken();
      return null;
    }
    if (tok.str === "precision") {
      this.readTokensUntil(";");
      return null;
    }
    if (tok.str === "uniform") return this.parseUniform();
    if (tok.str === "varying" || tok.str === "attribute")
      return this.parseVarying();
    if (tok.str === "struct") return this.parseStructDefinition();
    if (tok.str === "return") return this.parseReturn();
    if (tok.str === "if") return this.parseIf();
    if (tok.str === "for") return this.parseFor();
    if (tok.str === "while") return this.parseWhile();
    if (tok.str === "do") return this.parseDoWhile();
    if (tok.str === "switch") return this.parseSwitch();
    if (tok.str === "break") {
      this.readTokensUntil(";");
      return new Break();
    }
    if (tok.str === "continue") {
      this.readTokensUntil(";");
      return new Continue();
    }
    if (tok.str === "discard") {
      this.readTokensUntil(";");
      return new Discard();
    }
    if (this.#looksLikeFunction()) return this.parseFunction();
    if (this.#looksLikeVariable()) return this.parseVariables();
    return this.parseExpression();
  }

  /** Preprocesses, tokenizes, and parses GLSL source into a {@link Program} AST. */
  parse(source: string): Program {
    this.source = this.preprocess(source);
    this.#tokens = this.tokens(this.source);
    this.index = 0;
    this.structNames.clear();

    const program = new Program();
    while (this.index < this.#tokens.length) {
      const stmt = this.#parseStatement();
      if (stmt) {
        stmt.initialize(program);
        program.body.push(stmt);
      }
    }
    return program;
  }
}

// oxlint-disable-next-line import/no-default-export -- matches r187 default export surface
export default GLSLDecoder;
