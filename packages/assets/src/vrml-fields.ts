import { ModelBudget, modelError } from "./model-package.js";
import { quotedTextEnd } from "./quoted-text.js";

/** Parsed VRML node with document-scoped DEF/USE identity and typed fields. */
export interface VrmlNode {
  kind: string;
  name: string;
  fields: Map<string, VrmlField>;
}
type VrmlField = number[] | string[] | boolean | VrmlNode | null | VrmlNode[];
/** Reject an invalid or unsupported VRML97 scene. */
export function invalidVrml(message: string): never {
  return modelError("vrml", message);
}
/** Parse VRML97 nodes without following external resources or executing scripts. */
export function parseVrmlNodes(text: string, budget: ModelBudget) {
  if (!/^\uFEFF?#VRML V2\.0 utf8(?:\s|$)/.test(text))
    invalidVrml("Expected a VRML97 UTF-8 header.");
  const tokens: string[] = [];
  const pattern = /#[^\r\n]*|[{}[\]]|[^\s,{}[\]"#]+|"/g;
  for (let match = pattern.exec(text); match; match = pattern.exec(text)) {
    let token = match[0];
    if (token[0] === "#") continue;
    if (token === '"') {
      const end = quotedTextEnd(text, match.index);
      if (end < 0) invalidVrml("Unterminated VRML string.");
      token = text.slice(match.index, end);
      pattern.lastIndex = end;
    }
    budget.take(16 + 2 * token.length);
    tokens.push(token);
  }
  let at = 0;
  const defs = new Map<string, VrmlNode>();
  const numeric = (s: string) =>
    /^0x[\da-f]+$/i.test(s) ||
    /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(s);
  const expect = (s: string) => {
    if (tokens[at++] !== s) invalidVrml("Expected VRML token " + s);
  };
  function word() {
    const token = tokens[at++];
    if (!token || !/^[_A-Za-z][^\s{}[\]"]*$/.test(token))
      invalidVrml("Invalid VRML identifier.");
    return token;
  }
  function node(depth: number): VrmlNode {
    if (depth > 128) invalidVrml("VRML node nesting exceeds 128.");
    let kind = word(),
      name = "";
    if (kind === "USE") {
      const existing = defs.get(word());
      if (!existing) invalidVrml("Unknown VRML USE.");
      return existing;
    }
    if (kind === "DEF") {
      name = word();
      kind = word();
    }
    expect("{");
    budget.take(96);
    const fields = new Map<string, VrmlField>();
    while (tokens[at] !== "}") {
      const key = word();
      if (fields.has(key)) invalidVrml("Duplicate VRML field.");
      const list = tokens[at] === "[";
      if (list) at++;
      const first = tokens[at];
      let value: VrmlField;
      if (list && first === "]") value = [];
      else if (numeric(first)) {
        const values: number[] = [];
        while (numeric(tokens[at])) {
          const n = Number(tokens[at++]);
          if (!Number.isFinite(Math.fround(n)))
            invalidVrml("VRML numeric overflow.");
          values.push(n);
        }
        value = values;
      } else if (first?.startsWith('"')) {
        const values: string[] = [];
        while (tokens[at]?.startsWith('"'))
          values.push(tokens[at++].slice(1, -1).replace(/\\(["\\])/g, "$1"));
        value = values;
      } else if (first === "TRUE" || first === "FALSE") {
        value = tokens[at++] === "TRUE";
      } else if (first === "NULL") {
        at++;
        value = null;
      } else if (list) {
        const values: VrmlNode[] = [];
        while (tokens[at] !== "]") values.push(node(depth + 1));
        value = values;
      } else value = node(depth + 1);
      if (list) expect("]");
      fields.set(key, value);
    }
    at++;
    const result = { kind, name, fields };
    if (name) defs.set(name, result);
    return result;
  }
  const roots: VrmlNode[] = [];
  while (at < tokens.length) {
    if (tokens[at] === "ROUTE") {
      // Static scene imports retain the initial state and skip event connections.
      at++;
      const source = word();
      expect("TO");
      const target = word();
      const endpoint = /^[_A-Za-z][^.]*\.[_A-Za-z][^.]*$/;
      if (!endpoint.test(source) || !endpoint.test(target))
        invalidVrml("Invalid VRML ROUTE endpoint.");
    } else roots.push(node(0));
  }
  return roots;
}
/** Numeric field, with an optional fixed arity and default. */
export function vrmlNumbers(
  n: VrmlNode,
  key: string,
  length?: number,
  fallback: number[] = [],
): number[] {
  const v = n.fields.get(key) ?? fallback;
  if (
    !Array.isArray(v) ||
    !v.every((x) => typeof x === "number") ||
    (length !== undefined && v.length !== length)
  )
    invalidVrml("Invalid VRML numeric field " + key);
  return v;
}
/** Single child node, optionally constrained to a VRML node type. */
export function vrmlChild(
  n: VrmlNode,
  key: string,
  kind?: string,
): VrmlNode | undefined {
  const v = n.fields.get(key);
  if (v == null) return;
  if (typeof v !== "object" || Array.isArray(v) || (kind && v.kind !== kind))
    invalidVrml("Invalid VRML node field " + key);
  return v;
}
/** Boolean field with VRML's declared default. */
export function vrmlFlag(n: VrmlNode, key: string, fallback: boolean) {
  const v = n.fields.get(key) ?? fallback;
  if (typeof v !== "boolean") invalidVrml("Invalid VRML boolean field " + key);
  return v;
}
