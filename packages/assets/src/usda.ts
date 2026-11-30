import { ModelBudget, modelError } from "./model-package.js";

/** An authored scalar, tuple, array or dictionary in a USD layer. */
export type UsdValue =
  | string
  | number
  | bigint
  | boolean
  | null
  | UsdValue[]
  | ReadonlyMap<string, UsdValue>;
/** An attribute or relationship and its authored metadata. */
export interface UsdProperty {
  readonly typeName: string;
  readonly value?: UsdValue;
  readonly metadata: ReadonlyMap<string, UsdValue>;
}
/** A scene description prim in its authored hierarchy. */
export interface UsdPrim {
  readonly name: string;
  readonly path: string;
  readonly typeName: string;
  readonly specifier: string;
  readonly metadata: ReadonlyMap<string, UsdValue>;
  readonly properties: ReadonlyMap<string, UsdProperty>;
  readonly children: readonly UsdPrim[];
}
/** Parsed layer metadata, roots, and absolute prim lookup. */
export interface UsdLayer {
  readonly metadata: ReadonlyMap<string, UsdValue>;
  readonly roots: readonly UsdPrim[];
  readonly prims: ReadonlyMap<string, UsdPrim>;
}

/** Parses a USDA 1.0 text layer under the shared package allocation budget. */
export function parseUsda(text: string, budget: ModelBudget): UsdLayer {
  function fail(message: string): never {
    return modelError("usd", message);
  }
  if (!/^\uFEFF?#usda 1\.0(?:\s|$)/.test(text))
    fail("Expected a USDA 1.0 header.");
  const lexer =
    /\s+|#[^\n]*|"{3}(?:\\[\s\S]|(?!"{3})[^\\])*"{3}|'{3}(?:\\[\s\S]|(?!'{3})[^\\])*'{3}|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|@[^@]*@|<[^>]*>|[{}()[\]=,;]|[^\s{}()[\]=,;#"'@<>]+/gy;
  let cursor = 0,
    token = "";
  function next(): string {
    const previous = token;
    token = "";
    while (cursor < text.length) {
      lexer.lastIndex = cursor;
      const match = lexer.exec(text);
      if (!match) fail("Invalid USDA token at " + cursor);
      cursor = lexer.lastIndex;
      if (/^[\s#]/.test(match[0]) || match[0] === ";") continue;
      token = match[0];
      break;
    }
    return previous;
  }
  function expect(t: string) {
    if (token !== t) fail("Expected " + t + " at " + cursor);
    next();
  }
  function literal(t: string): string {
    if (t[0] === "@" || t[0] === "<") return t.slice(1, -1);
    if (t[0] !== '"' && t[0] !== "'") return t;
    const delimiter = t.startsWith(t[0].repeat(3)) ? 3 : 1;
    const escapes: Record<string, string> = {
      n: "\n",
      t: "\t",
      r: "\r",
      b: "\b",
      f: "\f",
      v: "\v",
      a: "\x07",
    };
    return t
      .slice(delimiter, -delimiter)
      .replace(/\\(x[\da-fA-F]{2}|[ntrbfva"'\\])/g, (_, e: string) =>
        e.startsWith("x")
          ? String.fromCharCode(parseInt(e.slice(1), 16))
          : (escapes[e] ?? e),
      );
  }
  type WideInteger = "signed" | "unsigned" | undefined;
  function wideType(type: string): WideInteger {
    if (type === "int64" || type === "int64[]") return "signed";
    if (type === "uint64" || type === "uint64[]") return "unsigned";
    return undefined;
  }
  function value(depth: number, integer64?: WideInteger): UsdValue {
    if (depth > 128 || !token) fail("Invalid USDA value nesting.");
    budget.take(16);
    if (token === "[" || token === "(") {
      const end = next() === "[" ? "]" : ")";
      const result: UsdValue[] = [];
      while (String(token) !== end) {
        result.push(value(depth + 1, integer64));
        if (String(token) === ",") next();
      }
      next();
      return result;
    }
    if (token === "{") return fields("{", "}", depth + 1, integer64);
    if (/^[}\]),=]$/.test(token)) fail("Unexpected delimiter in USDA value.");
    const t = next();
    if (integer64 && t !== "None") {
      if (!/^[-+]?\d+$/.test(t)) return fail("Invalid 64-bit integer literal.");
      const short = t.replace(/^([+-]?)0+(?=\d)/, "$1");
      if (short.replace(/^[+-]/, "").length > 20)
        return fail("Integer outside USD 64-bit range.");
      const n = BigInt(short);
      if (
        (integer64 === "unsigned"
          ? BigInt.asUintN(64, n)
          : BigInt.asIntN(64, n)) !== n
      )
        return fail("Integer outside USD 64-bit range.");
      const numeric = Number(n);
      return Number.isSafeInteger(numeric) ? numeric : n;
    }
    if (t === "true" || t === "false") return t === "true";
    if (t === "None") return null;
    return /^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?$/i.test(t)
      ? Number(t)
      : literal(t);
  }
  function fields(
    start: string,
    end: string,
    depth: number,
    integer64?: WideInteger,
  ) {
    const result = new Map<string, UsdValue>();
    expect(start);
    while (String(token) !== end) {
      const declared = wideType(token);
      let key = "";
      while (token && token !== "=" && token !== end && !key.endsWith(":"))
        key = literal(next());
      if (!key || !token) fail("Incomplete USDA metadata.");
      if (key.endsWith(":")) key = key.slice(0, -1);
      else expect("=");
      result.set(key, value(depth, declared ?? integer64));
      if (String(token) === ",") next();
    }
    next();
    return result;
  }
  const prims = new Map<string, UsdPrim>();
  const primStart = () => ["def", "over", "class"].includes(token);
  function prim(parent: string, depth: number): UsdPrim {
    if (depth > 128 || !primStart()) fail("Expected USDA prim declaration.");
    budget.take(128);
    const specifier = next();
    const typeName = /^["']/.test(token) ? "" : next();
    if (!/^["']/.test(token)) fail("Expected quoted USD prim name.");
    const name = literal(next()),
      path = parent + "/" + name;
    if (!name || name.includes("/") || prims.has(path))
      fail("Invalid or duplicate prim path " + path);
    const metadata =
      token === "(" ? fields("(", ")", depth) : new Map<string, UsdValue>();
    const properties = new Map<string, UsdProperty>(),
      children: UsdPrim[] = [];
    const result = {
      specifier,
      typeName,
      name,
      path,
      metadata,
      properties,
      children,
    };
    prims.set(path, result);
    expect("{");
    while (token !== "}") {
      if (primStart()) {
        children.push(prim(path, depth + 1));
        continue;
      }
      if (!token) fail("Unterminated USD prim " + path);
      while (
        [
          "custom",
          "uniform",
          "varying",
          "prepend",
          "append",
          "delete",
          "reorder",
          "add",
        ].includes(token)
      )
        next();
      let type = next();
      if (String(token) === "[") {
        next();
        expect("]");
        type += "[]";
      }
      const key = next();
      if (!/^[\w:.-]+$/.test(key)) fail("Invalid USD property name.");
      budget.take(48);
      let authored: UsdValue | undefined;
      if (String(token) === "=") {
        next();
        authored = value(depth, wideType(type));
      }
      const meta =
        String(token) === "("
          ? fields("(", ")", depth)
          : new Map<string, UsdValue>();
      properties.set(key, { typeName: type, value: authored, metadata: meta });
    }
    next();
    return result;
  }
  next();
  const metadata =
    token === "(" ? fields("(", ")", 0) : new Map<string, UsdValue>();
  const roots: UsdPrim[] = [];
  while (token) roots.push(prim("", 0));
  return { metadata, roots, prims };
}
