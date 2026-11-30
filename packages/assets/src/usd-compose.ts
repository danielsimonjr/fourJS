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
  return {
    ...weak,
    ...strong,
    specifier: strong.specifier === "over" ? weak.specifier : strong.specifier,
    typeName: strong.typeName || weak.typeName,
    children: [...children.values()],
    metadata: new Map([...weak.metadata, ...strong.metadata]),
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
  const resolved = new Map<string, UsdLayer>();
  function resolve(file: string, base: string) {
    if (!asset.files.length && /^[a-z]+:\/\//i.test(base))
      return new URL(file, base).href;
    return partPath(file, base, fail);
  }
  async function get(
    file: string,
    stack: readonly string[],
  ): Promise<UsdLayer> {
    if (stack.includes(file) || stack.length >= 128)
      fail("Cyclic or deeply nested USD layer reference.");
    const cached = resolved.get(file);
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
      const child = await get(resolve(sub, file), [...stack, file]);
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
      return { ...p, properties, children: p.children.map(tag) };
    }
    authored.roots.map(tag).forEach(overlay);
    authored.metadata.forEach((v, k) => metadata.set(k, v));
    const input = layer([...roots.values()], metadata);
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
      for (const key of ["payload", "references", "inherits"]) {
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
            target = await get(resolve(filePart, file), [...stack, file]);
            external = true;
            const explicit = dictionary?.get("primPath");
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
    const composed = layer(result, metadata);
    resolved.set(file, composed);
    return composed;
  }
  return { ...asset, ...(await get(asset.rootLayer, [])) };
}
