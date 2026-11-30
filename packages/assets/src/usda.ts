import { applyUsdListEdit, type UsdListEdit } from "./usd-list.js";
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
  /** Layer that authored a composed asset-valued property. */
  readonly assetLayer?: string;
  /** Authored relationship or connection target list operation. */
  readonly listOp?: UsdListEdit;
  readonly value?: UsdValue;
  readonly metadata: ReadonlyMap<string, UsdValue>;
}
/** A scene description prim in its authored hierarchy. */
export interface UsdPrim {
  readonly name: string;
  readonly path: string;
  readonly typeName: string;
  readonly specifier: string;
  /** Authored variant sets, isolated until a branch is selected during composition. */
  /** Authored operations for list-valued USD metadata. */
  readonly metadataListOps?: ReadonlyMap<string, UsdListEdit>;
  readonly variantSets?: ReadonlyMap<string, ReadonlyMap<string, UsdPrim>>;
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
    /\s+|#[^\n]*|\/\/[^\n]*|\/\*[\s\S]*?\*\/|"""(?:\\[\s\S]|(?!""")[^\\])*"""|'''(?:\\[\s\S]|(?!''')[^\\])*'''|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|@@@(?:\\@@@|(?!@@@)[\s\S])*@@@|@[^@]*@|<[^>]*>|[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?:|[{}()[\]=,;]|[^\s{}()[\]=,;#"'@<>]+/giy;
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
      if (
        /^[\s#]/.test(match[0]) ||
        match[0].startsWith("//") ||
        match[0].startsWith("/*") ||
        match[0] === ";"
      )
        continue;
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
    const quote = t[0];
    if (quote !== '"' && quote !== "'" && quote !== "@" && quote !== "<")
      return t;
    const width = t.startsWith(quote.repeat(3)) ? 3 : 1;
    const content = t.slice(width, -width);
    if (quote === "@" || quote === "<") return content.replace(/\\@@@/g, "@@@");
    const escapes: Readonly<Record<string, string>> = {
      n: "\n",
      r: "\r",
      t: "\t",
      b: "\b",
      f: "\f",
      v: "\v",
      a: "\x07",
    };
    return content.replace(
      /(?:\\(?:x[\da-fA-F]{0,2}|[0-7]{1,3}))+|\\[\s\S]/g,
      (run) => {
        const e = run[1];
        if (e !== "x" && !/[0-7]/.test(e))
          return e === "\n" ? "" : (escapes[e] ?? e);
        const bytes = Array.from(
          run.matchAll(/\\(x[\da-fA-F]{0,2}|[0-7]{1,3})/g),
          ([, code]) =>
            code[0] === "x"
              ? parseInt(code.slice(1) || "0", 16)
              : parseInt(code, 8),
        );
        return new TextDecoder("utf-8", { ignoreBOM: true }).decode(
          Uint8Array.from(bytes),
        );
      },
    );
  }
  type WideInteger = "signed" | "unsigned" | undefined;
  function wideType(type: string): WideInteger {
    if (type === "int64" || type === "int64[]") return "signed";
    if (type === "uint64" || type === "uint64[]") return "unsigned";
    return undefined;
  }
  function value(
    depth: number,
    integer64?: WideInteger,
    arc = false,
  ): UsdValue {
    if (depth > 128 || !token) fail("Invalid USDA value nesting.");
    budget.take(16);
    if (token === "[" || token === "(") {
      const end = next() === "[" ? "]" : ")";
      const result: UsdValue[] = [];
      while (String(token) !== end) {
        result.push(value(depth + 1, integer64, arc));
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
    if (arc && (t.startsWith("@") || t.startsWith("<"))) {
      const file = t.startsWith("@") ? literal(t) : "";
      const target = t.startsWith("<")
        ? literal(t)
        : token.startsWith("<")
          ? literal(next())
          : "";
      if (token === "(") {
        const params = fields("(", ")", depth + 1);
        const map = new Map<string, UsdValue>([
          ["assetPath", file],
          ["primPath", target],
          [
            "layerOffset",
            [params.get("offset") ?? 0, params.get("scale") ?? 1],
          ],
        ]);
        if (params.has("customData"))
          map.set("customData", params.get("customData")!);
        return map;
      }
      if (file && target)
        return new Map<string, UsdValue>([
          ["assetPath", file],
          ["primPath", target],
        ]);
      return file || target;
    }
    if (t === "true" || t === "false") return t === "true";
    if (t === "None") return null;
    if (t === "inf" || t === "+inf") return Infinity;
    if (t === "-inf") return -Infinity;
    if (t === "nan") return NaN;
    return /^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?$/i.test(t)
      ? Number(t)
      : literal(t);
  }
  const operators: Readonly<Record<string, keyof UsdListEdit>> = {
    prepend: "prepended",
    append: "appended",
    delete: "deleted",
    add: "added",
    reorder: "ordered",
  };
  function opinion(
    previous: UsdListEdit | undefined,
    operator: keyof UsdListEdit,
    data: UsdValue,
  ) {
    const items = Array.isArray(data) ? data : data === null ? [] : [data];
    const edit: UsdListEdit = { ...previous, [operator]: items };
    return { edit, value: applyUsdListEdit([], edit) };
  }
  function fields(
    start: string,
    end: string,
    depth: number,
    integer64?: WideInteger,
    edits?: Map<string, UsdListEdit>,
  ) {
    const result = new Map<string, UsdValue>();
    expect(start);
    while (String(token) !== end) {
      const declared = wideType(token);
      let key = "";
      const operator = operators[token];
      while (token && token !== "=" && token !== end && !key.endsWith(":"))
        key = literal(next());
      if (!key || !token) fail("Incomplete USDA metadata.");
      if (key.endsWith(":")) key = key.slice(0, -1);
      else expect("=");
      const data = value(
        depth,
        declared ?? integer64,
        ["references", "payload", "subLayers"].includes(key),
      );
      if (edits && operator) {
        const authored = opinion(edits.get(key), operator, data);
        edits.set(key, authored.edit);
        result.set(key, authored.value);
      } else result.set(key, data);
      if (String(token) === ",") next();
    }
    next();
    return result;
  }
  const prims = new Map<string, UsdPrim>();
  const primStart = () => ["def", "over", "class"].includes(token);
  function prim(
    parent: string,
    depth: number,
    index: Map<string, UsdPrim>,
  ): UsdPrim {
    if (depth > 128 || !primStart()) fail("Expected USDA prim declaration.");
    budget.take(128);
    const specifier = next();
    const typeName = /^["']/.test(token) ? "" : next();
    if (!/^["']/.test(token)) fail("Expected quoted USD prim name.");
    const name = literal(next()),
      path = parent + "/" + name;
    if (!name || name.includes("/") || index.has(path))
      fail("Invalid or duplicate prim path " + path);
    return body(name, path, specifier, typeName, depth, index);
  }
  function body(
    name: string,
    path: string,
    specifier: string,
    typeName: string,
    depth: number,
    index: Map<string, UsdPrim>,
  ): UsdPrim {
    if (depth > 128) fail("Invalid USD variant nesting.");
    const metadataListOps = new Map<string, UsdListEdit>();
    const metadata =
      token === "("
        ? fields("(", ")", depth, undefined, metadataListOps)
        : new Map<string, UsdValue>();
    const properties = new Map<string, UsdProperty>(),
      children: UsdPrim[] = [];
    const result = {
      ...(metadataListOps.size ? { metadataListOps } : {}),
      specifier,
      typeName,
      name,
      path,
      metadata,
      properties,
      children,
    };
    const variantSets = new Map<string, Map<string, UsdPrim>>();
    index.set(path, result);
    expect("{");
    while (token !== "}") {
      if (primStart()) {
        children.push(prim(path, depth + 1, index));
        continue;
      }
      if (token === "variantSet") {
        next();
        if (!/^["']/.test(token)) fail("Expected quoted USD variant set.");
        const setName = literal(next());
        if (variantSets.has(setName)) fail("Duplicate USD variant set.");
        expect("=");
        expect("{");
        const variants = new Map<string, UsdPrim>();
        variantSets.set(setName, variants);
        while (String(token) !== "}") {
          if (!/^["']/.test(token)) fail("Expected quoted USD variant.");
          const variant = literal(next());
          if (variants.has(variant)) fail("Duplicate USD variant.");
          budget.take(128);
          variants.set(
            variant,
            body(name, path, "over", "", depth + 1, new Map()),
          );
        }
        next();
        continue;
      }
      if (!token) fail("Unterminated USD prim " + path);
      let operator: keyof UsdListEdit | undefined;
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
      ) {
        operator = operators[token] ?? operator;
        next();
      }
      let type = next();
      if (String(token) === "[") {
        next();
        expect("]");
        type += "[]";
      }
      const key = next();
      if (!/^[\p{L}\p{N}_:.-]+$/u.test(key)) fail("Invalid USD property name.");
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
      if (operator && authored !== undefined) {
        const result = opinion(properties.get(key)?.listOp, operator, authored);
        properties.set(key, {
          typeName: type,
          value:
            !Array.isArray(authored) && result.value.length === 1
              ? result.value[0]
              : result.value,
          metadata: meta,
          listOp: result.edit,
        });
      } else
        properties.set(key, {
          typeName: type,
          value: authored,
          metadata: meta,
        });
    }
    next();
    if (variantSets.size) {
      const p = { ...result, variantSets };
      index.set(path, p);
      return p;
    }
    return result;
  }
  next();
  const metadata =
    token === "(" ? fields("(", ")", 0) : new Map<string, UsdValue>();
  const roots: UsdPrim[] = [];
  while (token) roots.push(prim("", 0, prims));
  return { metadata, roots, prims };
}
