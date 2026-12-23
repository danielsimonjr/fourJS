import type { UsdListEdit } from "./usd-list.js";
import type { ModelBudget } from "./model-package.js";
import { CrateReader, crateError } from "./usdc-reader.js";
import { crateValues, tableItem } from "./usdc-values.js";
import type { UsdLayer, UsdPrim, UsdProperty, UsdValue } from "./usda.js";

/** Decodes a compressed-table PXR crate directly into the common authored layer model. */
export function decodeUsdc(bytes: Uint8Array, budget: ModelBudget): UsdLayer {
  const file = new CrateReader(bytes, budget),
    utf8 = new TextDecoder("utf-8", { fatal: true });
  // Malformed UTF-8 is a crate defect, reported as one.
  const text = {
    decode(encoded: Uint8Array): string {
      try {
        return utf8.decode(encoded);
      } catch {
        return crateError("text encoding");
      }
    },
  };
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
  const lists = new WeakMap<UsdValue[], UsdListEdit>();
  const listOp = (value: UsdValue | undefined) =>
    Array.isArray(value) ? lists.get(value) : undefined;
  const decode = crateValues(file, minor, tokens, strings, paths, lists),
    cached = new Map<number, UsdValue>();
  type Prim = Omit<UsdPrim, "variantSets" | "properties" | "children"> & {
    children: UsdPrim[];
    properties: Map<string, UsdProperty>;
    variantSets?: Map<string, Map<string, UsdPrim>>;
  };
  const scopes = new Map<string, Prim>(),
    prims = new Map<string, Prim>(),
    roots: UsdPrim[] = [];
  const pending: { owner: string; key: string; property: UsdProperty }[] = [];
  const variants: {
    owner: string;
    set: string;
    choice: string;
    overlay?: Prim;
  }[] = [];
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
    if (kind === 11 || kind === 10 || kind === 6) {
      const slash = path.lastIndexOf("/"),
        owner = path.slice(0, slash);
      const branch =
        kind === 6
          ? undefined
          : /^\{([^={}/]+)=([^{}/]*)\}$/.exec(path.slice(slash + 1));
      if (kind !== 6 && (!branch || Boolean(branch[2]) !== (kind === 10)))
        crateError("variant spec path");
      if (kind === 11) {
        variants.push({ owner, set: branch![1], choice: "" });
        continue;
      }
      const publicPath = path.replace(/\/\{[^{}]*\}/g, "");
      const name = publicPath.slice(publicPath.lastIndexOf("/") + 1),
        spec = Number(take("specifier") ?? 1);
      if (scopes.has(path)) crateError("duplicate prim");
      take("variantSetChildren");
      const selection = take("variantSelection"),
        sets = take("variantSetNames");
      if (selection !== undefined) fields.set("variants", selection);
      if (sets !== undefined) fields.set("variantSets", sets);
      const prim: Prim = {
        name,
        path: publicPath,
        specifier: branch ? "over" : tableItem(["def", "over", "class"], spec),
        typeName,
        metadata: fields,
        children: [],
        properties: new Map(),
      };
      const metadataOps = new Map<string, UsdListEdit>();
      for (const [key, value] of fields) {
        const op = listOp(value);
        if (op) metadataOps.set(key, op);
      }
      const variantOps = listOp(sets);
      if (variantOps) metadataOps.set("variantSets", variantOps);
      if (metadataOps.size)
        Object.assign(prim, { metadataListOps: metadataOps });
      scopes.set(path, prim);
      if (branch)
        variants.push({
          owner,
          set: branch[1],
          choice: branch[2],
          overlay: prim,
        });
      else if (path === publicPath) prims.set(path, prim);
    } else if (kind === 1 || kind === 8) {
      const value = take("default"),
        target = take("targetPaths"),
        connect = take("connectionPaths"),
        times = take("timeSamples");
      take("connectionChildren");
      take("targetChildren");
      const authored = (v: UsdValue | undefined) =>
        Array.isArray(v) && v.length === 1 ? v[0] : v;
      const prop = (
        suffix: string,
        v: UsdValue | undefined,
        op?: UsdListEdit,
      ) =>
        pending.push({
          owner: path.slice(0, path.lastIndexOf(".")),
          key: path.slice(path.lastIndexOf(".") + 1) + suffix,
          property: {
            typeName: kind === 8 ? "rel" : typeName,
            value: v,
            metadata: fields,
            ...(op ? { listOp: op } : {}),
          },
        });
      prop("", kind === 8 ? authored(target) : value, listOp(target));
      if (connect !== undefined)
        prop(".connect", authored(connect), listOp(connect));
      if (times !== undefined) prop(".timeSamples", times);
    } else crateError("unsupported spec " + kind);
  }
  for (const { owner, set, choice, overlay } of variants) {
    const p = scopes.get(owner);
    if (!p) crateError("variant owner");
    p.variantSets ??= new Map();
    let choices = p.variantSets.get(set);
    if (!choices) {
      choices = new Map();
      p.variantSets.set(set, choices);
    }
    if (overlay) choices.set(choice, overlay);
  }
  for (const [path, p] of scopes) {
    const slash = path.lastIndexOf("/");
    if (path[slash + 1] === "{") continue;
    const children =
      slash === 0 ? roots : scopes.get(path.slice(0, slash))?.children;
    if (!children) crateError("missing prim parent");
    children.push(p);
  }
  for (const { owner, key, property } of pending) {
    const parent = scopes.get(owner);
    if (!parent) crateError("missing property parent");
    parent.properties.set(key, property);
  }
  for (const [path, names] of order) {
    const children = path === "/" ? roots : scopes.get(path)?.children;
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
