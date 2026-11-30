import type { ModelBudget } from "./model-package.js";
import { CrateReader, crateError } from "./usdc-reader.js";
import { crateValues, tableItem } from "./usdc-values.js";
import type { UsdLayer, UsdPrim, UsdProperty, UsdValue } from "./usda.js";

/** Decodes a compressed-table PXR crate directly into the common authored layer model. */
export function decodeUsdc(bytes: Uint8Array, budget: ModelBudget): UsdLayer {
  const file = new CrateReader(bytes, budget),
    text = new TextDecoder("utf-8", { fatal: true });
  if (text.decode(file.read(8)) !== "PXR-USDC") crateError("magic");
  const major = file.u8(),
    minor = file.u8();
  file.read(6);
  if (major !== 0 || minor < 4 || minor > 16)
    crateError("unsupported crate version");
  const toc = file.wide();
  if (toc > bytes.length - 8) crateError("table of contents");
  file.at = toc;
  const sections = new Map<string, CrateReader>();
  const sectionCount = file.count(80);
  for (let i = 0; i < sectionCount; i++) {
    const name = text.decode(file.read(16)).split("\0", 1)[0],
      at = file.wide(),
      size = file.wide();
    if (at > bytes.length - size || sections.has(name))
      crateError("section directory");
    sections.set(name, new CrateReader(bytes.subarray(at, at + size), budget));
  }
  const section = (name: string) =>
    sections.get(name) ?? crateError("missing " + name);
  const tokenReader = section("TOKENS"),
    tokenCount = tokenReader.count(16),
    tokenBytes = tokenReader.wide();
  const encoded = tokenReader.inflate(tokenBytes);
  budget.take(tokenBytes * 2);
  if (encoded.length !== tokenBytes) crateError("token payload");
  const tokens: string[] = [];
  let begin = 0;
  for (let i = 0; i < tokenCount; i++) {
    const end = encoded.indexOf(0, begin);
    if (end < 0) crateError("token terminator");
    tokens.push(text.decode(encoded.subarray(begin, end)));
    begin = end + 1;
  }
  const stringReader = section("STRINGS");
  const strings = Array.from({ length: stringReader.count(8) }, () =>
    stringReader.u32(),
  );
  const fieldReader = section("FIELDS"),
    fields = fieldReader.count(32),
    names = fieldReader.ints(fields);
  const reps = new CrateReader(fieldReader.inflate(fields * 8), budget);
  if (reps.bytes.length !== fields * 8) crateError("field representations");
  const setReader = section("FIELDSETS"),
    sets = setReader.ints(setReader.count(4));
  const pathReader = section("PATHS"),
    pathCount = pathReader.count(32),
    encodedPaths = pathReader.wide();
  if (encodedPaths > pathCount || !encodedPaths) crateError("path count");
  const ids = pathReader.ints(encodedPaths),
    elements = pathReader.ints(encodedPaths),
    jumps = pathReader.ints(encodedPaths);
  const paths = new Array<string>(pathCount);
  const stack: [number, string][] = [[0, ""]],
    seen = new Set<number>();
  while (stack.length) {
    const [i, parent] = stack.pop()!;
    if (i >= encodedPaths || seen.has(i)) crateError("path traversal");
    seen.add(i);
    const id = ids[i],
      element = elements[i],
      name = tableItem(tokens, Math.abs(element));
    if (id < 0 || id >= pathCount || paths[id] !== undefined)
      crateError("path index");
    let path = "/";
    if (parent) {
      // Charge the full path without first allocating a potentially long concatenation.
      budget.take((parent.length + name.length + 1) * 2);
      path = parent + (element < 0 ? "." : parent === "/" ? "" : "/") + name;
    }
    paths[id] = path;
    const jump = jumps[i];
    if (jump > 0) stack.push([i + jump, parent]);
    if (jump >= -1) stack.push([i + 1, jump === 0 ? parent : path]);
    else if (jump !== -2) crateError("path jump");
  }
  if (seen.size !== encodedPaths) crateError("unreachable paths");
  const specs = section("SPECS"),
    numSpecs = specs.count(128),
    specPaths = specs.ints(numSpecs),
    fieldSets = specs.ints(numSpecs),
    types = specs.ints(numSpecs);
  const decode = crateValues(file, minor, tokens, strings, paths),
    cached = new Map<number, UsdValue>();
  type Prim = UsdPrim & {
    children: UsdPrim[];
    properties: Map<string, UsdProperty>;
  };
  const prims = new Map<string, Prim>(),
    roots: UsdPrim[] = [];
  const pending: { path: string; property: UsdProperty }[] = [];
  let metadata: ReadonlyMap<string, UsdValue> = new Map();
  const order = new Map<string, UsdValue>();
  for (let i = 0; i < numSpecs; i++) {
    const path = tableItem(paths, specPaths[i]),
      kind = types[i];
    if (kind === 2 || kind === 9) continue; // connection and target specs have no independent scene property
    const fields = new Map<string, UsdValue>();
    let index = fieldSets[i];
    for (;;) {
      const id = tableItem(sets, index++);
      if (id === -1) break;
      budget.take(32);
      const key = tableItem(tokens, tableItem(names, id));
      let value = cached.get(id);
      if (value === undefined) {
        reps.at = id * 8;
        value = decode(reps.u32(), reps.u32());
        cached.set(id, value);
      }
      fields.set(key, value);
    }
    function take(key: string) {
      const v = fields.get(key);
      fields.delete(key);
      return v;
    }
    const childNames = take("primChildren");
    if (childNames) order.set(path, childNames);
    take("properties");
    take("custom");
    take("variability");
    const typeName = take("typeName") ?? "";
    if (typeof typeName !== "string") crateError("type name");
    if (kind === 7) {
      metadata = fields;
      continue;
    }
    if (kind === 6) {
      const name = path.slice(path.lastIndexOf("/") + 1),
        spec = Number(take("specifier"));
      if (prims.has(path)) crateError("duplicate prim");
      prims.set(path, {
        name,
        path,
        specifier: tableItem(["def", "over", "class"], spec),
        typeName,
        metadata: fields,
        children: [],
        properties: new Map(),
      });
    } else if (kind === 1 || kind === 8) {
      const value = take("default"),
        target = take("targetPaths"),
        connect = take("connectionPaths"),
        times = take("timeSamples");
      take("connectionChildren");
      take("targetChildren");
      const authored = (v: UsdValue | undefined) =>
        Array.isArray(v) && v.length === 1 ? v[0] : v;
      const prop = (suffix: string, v: UsdValue | undefined) =>
        pending.push({
          path: path + suffix,
          property: {
            typeName: kind === 8 ? "rel" : typeName,
            value: v,
            metadata: fields,
          },
        });
      prop("", kind === 8 ? authored(target) : value);
      if (connect !== undefined) prop(".connect", authored(connect));
      if (times !== undefined) prop(".timeSamples", times);
    } else crateError("unsupported spec " + kind);
  }
  for (const p of prims.values()) {
    const slash = p.path.lastIndexOf("/");
    const children =
      slash === 0 ? roots : prims.get(p.path.slice(0, slash))?.children;
    if (!children) crateError("missing prim parent");
    children.push(p);
  }
  for (const { path, property } of pending) {
    const dot = path.indexOf("."),
      parent = prims.get(path.slice(0, dot));
    if (!parent) crateError("missing property parent");
    parent.properties.set(path.slice(dot + 1), property);
  }
  for (const [path, names] of order) {
    const children = path === "/" ? roots : prims.get(path)?.children;
    if (!children || !Array.isArray(names) || names.length !== children.length)
      crateError("child ordering");
    const index = new Map(children.map((p) => [p.name, p]));
    for (let i = 0; i < names.length; i++) {
      const name = names[i];
      if (typeof name !== "string") crateError("child name");
      const child = index.get(name);
      if (!child) crateError("child name");
      children[i] = child;
      index.delete(name);
    }
  }
  return { metadata, prims, roots };
}
