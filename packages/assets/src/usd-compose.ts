import { parseUsdLayer, type UsdAsset } from "./usd.js";
import {
  type UsdLayer,
  type UsdPrim,
  type UsdProperty,
  type UsdValue,
} from "./usda.js";
import {
  meshLoaderSettings,
  type MeshLoaderOptions,
} from "./mesh-loader-support.js";
import { ModelBudget, modelError, partPath } from "./model-package.js";

/** Resolution and working limits for USD composition arcs. */
export interface UsdComposeOptions extends MeshLoaderOptions {
  /** Strong selections by composed prim path and variant set name. */
  variantSelections?: ReadonlyMap<string, ReadonlyMap<string, string>>;
  /** Reads a referenced standalone layer by its resolved identifier. */
  readExternalLayer?: (identifier: string) => Promise<Uint8Array>;
}
const fail = (message: string): never => modelError("usd", message);
function list(value: UsdValue | undefined): readonly UsdValue[] {
  return value == null ? [] : Array.isArray(value) ? value : [value];
}
function stronger(weak: UsdPrim | undefined, strong: UsdPrim): UsdPrim {
  if (!weak) return strong;
  const children = new Map(weak.children.map((x) => [x.name, x]));
  for (const child of strong.children)
    children.set(child.name, stronger(children.get(child.name), child));
  const properties = new Map(weak.properties);
  for (const [key, value] of strong.properties) {
    const base = properties.get(key);
    properties.set(
      key,
      base
        ? {
            ...base,
            ...value,
            value: value.value === undefined ? base.value : value.value,
            metadata: new Map([...base.metadata, ...value.metadata]),
          }
        : value,
    );
  }
  const variantSets = new Map(weak.variantSets);
  for (const [name, set] of strong.variantSets ?? []) {
    const choices = new Map(variantSets.get(name));
    for (const [v, p] of set) choices.set(v, stronger(choices.get(v), p));
    variantSets.set(name, choices);
  }
  const metadata = new Map([...weak.metadata, ...strong.metadata]);
  const ws = weak.metadata.get("variants"),
    ss = strong.metadata.get("variants");
  if (ws instanceof Map && ss instanceof Map)
    metadata.set(
      "variants",
      new Map([
        ...(ws as ReadonlyMap<string, UsdValue>),
        ...(ss as ReadonlyMap<string, UsdValue>),
      ]),
    );
  return {
    ...weak,
    ...strong,
    specifier: strong.specifier === "over" ? weak.specifier : strong.specifier,
    typeName: strong.typeName || weak.typeName,
    children: [...children.values()],
    metadata,
    variantSets,
    properties,
  };
}
function layer(
  roots: UsdPrim[],
  metadata: ReadonlyMap<string, UsdValue>,
): UsdLayer {
  const prims = new Map<string, UsdPrim>();
  function index(p: UsdPrim) {
    prims.set(p.path, p);
    p.children.forEach(index);
  }
  roots.forEach(index);
  return { roots, metadata, prims };
}

/** Composes sublayers, inherits, references and payloads into one native stage. */
export async function composeUsd(
  asset: UsdAsset,
  options: UsdComposeOptions = {},
): Promise<UsdAsset> {
  const settings = meshLoaderSettings(options, "USD");
  const budget = new ModelBudget(settings.maximumDecodedBytes, "usd");
  const resolved = new Map<string, UsdLayer>(),
    stacks = new Map<string, UsdLayer>();
  function resolve(file: string, base: string) {
    if (!asset.files.length && /^[a-z]+:\/\//i.test(base))
      return new URL(file, base).href;
    return partPath(file, base, fail);
  }
  async function stackLayers(
    file: string,
    stack: readonly string[],
  ): Promise<UsdLayer> {
    if (stack.includes(file) || stack.length >= 128)
      fail("Cyclic or deeply nested USD layer reference.");
    const cached = stacks.get(file);
    if (cached) return cached;
    let authored: UsdLayer;
    if (file === asset.rootLayer) authored = asset;
    else {
      const bytes = asset.files.length
        ? await asset.readFile(file)
        : await options.readExternalLayer?.(file);
      if (!bytes || bytes.length > settings.maximumBytes || !settings.decode)
        return fail(
          "USD referenced layer unavailable or exceeds its byte limit: " + file,
        );
      authored = parseUsdLayer(bytes, settings.decode, budget);
    }
    const metadata = new Map<string, UsdValue>(),
      roots = new Map<string, UsdPrim>();
    function overlay(p: UsdPrim) {
      roots.set(p.name, stronger(roots.get(p.name), p));
    }
    for (const sub of [...list(authored.metadata.get("subLayers"))].reverse()) {
      if (typeof sub !== "string")
        return fail("Invalid USD sublayer identifier.");
      const child = await stackLayers(resolve(sub, file), [...stack, file]);
      child.roots.forEach(overlay);
      child.metadata.forEach((v, k) => metadata.set(k, v));
    }
    function tag(p: UsdPrim): UsdPrim {
      const properties = new Map<string, UsdProperty>();
      for (const [k, v] of p.properties)
        properties.set(
          k,
          v.typeName === "asset" ? { ...v, assetLayer: file } : v,
        );
      function anchor(v: UsdValue): UsdValue {
        if (Array.isArray(v)) return v.map(anchor);
        if (typeof v === "string")
          return v.startsWith("/")
            ? v
            : new Map<string, UsdValue>([["assetPath", resolve(v, file)]]);
        if (v instanceof Map) {
          const map = new Map(v as ReadonlyMap<string, UsdValue>),
            path = map.get("assetPath");
          if (typeof path === "string")
            map.set("assetPath", resolve(path, file));
          return map;
        }
        return v;
      }
      const metadata = new Map(p.metadata);
      for (const key of ["payload", "references"]) {
        const arc = metadata.get(key);
        if (arc !== undefined) metadata.set(key, anchor(arc));
      }
      const variantSets = new Map<string, ReadonlyMap<string, UsdPrim>>();
      for (const [name, set] of p.variantSets ?? [])
        variantSets.set(
          name,
          new Map(Array.from(set, ([k, v]) => [k, tag(v)])),
        );
      return {
        ...p,
        metadata,
        variantSets,
        properties,
        children: p.children.map(tag),
      };
    }
    authored.roots.map(tag).forEach(overlay);
    authored.metadata.forEach((v, k) => metadata.set(k, v));
    const result = layer([...roots.values()], metadata);
    stacks.set(file, result);
    return result;
  }
  async function get(
    file: string,
    stack: readonly string[],
    over?: { path: string | undefined; choices: ReadonlyMap<string, UsdValue> },
  ): Promise<UsdLayer> {
    if (stack.includes(file) || stack.length >= 128)
      return fail("Cyclic or deeply nested USD layer reference.");
    const cacheKey = JSON.stringify([
      file,
      over?.path,
      over ? Array.from(over.choices) : null,
    ]);
    const cached = resolved.get(cacheKey);
    if (cached) return cached;
    const input = await stackLayers(file, []);
    const def = input.metadata.get("defaultPrim");
    const overridePath =
      over?.path ?? (typeof def === "string" ? "/" + def : undefined);
    function relocate(p: UsdPrim, from: string, to: string): UsdPrim {
      budget.take(128 + p.properties.size * 48);
      function replace(v: UsdValue | undefined): UsdValue | undefined {
        if (Array.isArray(v)) return v.map((x) => replace(x) ?? null);
        if (
          typeof v === "string" &&
          (v === from || v.startsWith(from + "/") || v.startsWith(from + "."))
        )
          return to + v.slice(from.length);
        return v;
      }
      const properties = new Map<string, UsdProperty>();
      for (const [k, v] of p.properties)
        properties.set(
          k,
          v.typeName === "rel" || k.endsWith(".connect")
            ? { ...v, value: replace(v.value) }
            : v,
        );
      const path = to + p.path.slice(from.length);
      return {
        ...p,
        path,
        name: path.split("/").at(-1)!,
        properties,
        children: p.children.map((child) => relocate(child, from, to)),
      };
    }
    async function expand(
      p: UsdPrim,
      trail: readonly string[],
    ): Promise<UsdPrim> {
      budget.take(96);
      if (trail.includes(p.path) || trail.length > 128)
        return fail("Cyclic or deeply nested USD prim composition.");
      let acc: UsdPrim | undefined;
      const authored = p.metadata.get("variants");
      const choices = new Map<string, UsdValue>(
        authored instanceof Map
          ? (authored as ReadonlyMap<string, UsdValue>)
          : [],
      );
      for (const [k, v] of options.variantSelections?.get(p.path) ?? [])
        choices.set(k, v);
      if (over && p.path === overridePath)
        for (const [k, v] of over.choices) choices.set(k, v);
      for (const key of ["payload", "references", "variants", "inherits"]) {
        if (key === "variants") {
          for (const [name, set] of [...(p.variantSets ?? [])].reverse()) {
            const selection = choices.get(name);
            const variant =
              typeof selection === "string" ? set.get(selection) : undefined;
            if (variant) acc = stronger(acc, await expand(variant, trail));
          }
          continue;
        }
        for (const arc of [...list(p.metadata.get(key))].reverse()) {
          let target: UsdLayer = input,
            external = false,
            path;
          if (typeof arc === "string" && arc.startsWith("/")) path = arc;
          else {
            const dictionary: ReadonlyMap<string, UsdValue> | undefined =
              arc instanceof Map
                ? (arc as ReadonlyMap<string, UsdValue>)
                : undefined;
            const filePart =
              typeof arc === "string" ? arc : dictionary?.get("assetPath");
            if (typeof filePart !== "string")
              return fail("Invalid USD composition target.");
            const explicit = dictionary?.get("primPath");
            target = await get(
              filePart,
              [...stack, file],
              choices.size
                ? {
                    path: typeof explicit === "string" ? explicit : undefined,
                    choices,
                  }
                : undefined,
            );
            external = true;
            const defaultPrim = target.metadata.get("defaultPrim");
            path =
              explicit ??
              (typeof defaultPrim === "string" ? "/" + defaultPrim : undefined);
          }
          const prim =
            typeof path === "string" ? target.prims.get(path) : undefined;
          if (!prim) return fail("Missing referenced USD prim.");
          const base = external ? prim : await expand(prim, [...trail, p.path]);
          acc = stronger(acc, relocate(base, base.path, p.path));
        }
      }
      const children: UsdPrim[] = [];
      for (const child of p.children)
        children.push(await expand(child, [...trail, p.path]));
      const metadata = new Map(p.metadata);
      for (const arc of ["payload", "references", "inherits"])
        metadata.delete(arc);
      return stronger(acc, { ...p, metadata, children });
    }
    const result: UsdPrim[] = [];
    for (const prim of input.roots) result.push(await expand(prim, []));
    const composed = layer(result, input.metadata);
    resolved.set(cacheKey, composed);
    return composed;
  }
  return { ...asset, ...(await get(asset.rootLayer, [])) };
}
