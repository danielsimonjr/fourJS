import { applyUsdListEdit, type UsdListEdit } from "./usd-list.js";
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
import { isAbsoluteUri } from "./asset-uri.js";

/** Resolution and working limits for USD composition arcs. */
export interface UsdComposeOptions extends MeshLoaderOptions {
  /** Strong selections by composed prim path and variant set name. */
  variantSelections?: ReadonlyMap<string, ReadonlyMap<string, string>>;
  /** Reads a referenced standalone layer by its resolved identifier. */
  readExternalLayer?: (identifier: string) => Promise<Uint8Array>;
  /**
   * Whether a standalone layer loaded from a URL may name another layer by an
   * absolute or root-relative URI (`https://…`, `//host/…`, `/path`, any
   * `scheme:`). Defaults to `false`: a layer is untrusted content, and one
   * that can pick the origin its references come from can direct
   * `readExternalLayer` anywhere. Relative references resolve against the
   * layer's own URL and stay on its origin. Set `true` for a trusted layout.
   */
  allowAbsoluteUris?: boolean;
}
/** Deepest prim a composed stage may hold, counted in path segments. */
const MAXIMUM_COMPOSED_DEPTH = 256;
const fail = (message: string): never => modelError("usd", message);
function list(value: UsdValue | undefined): readonly UsdValue[] {
  return value == null ? [] : Array.isArray(value) ? value : [value];
}
// Preserve the full operator sequence when already-merged sublayers are themselves
// overlaid onto a weaker layer. Intermediate opinions are owned by this module.
const sequences = new WeakMap<UsdListEdit, readonly UsdListEdit[]>();
function combinedEdit(weak: UsdListEdit | undefined, strong: UsdListEdit) {
  if (!weak) return strong;
  const edit = { ...strong };
  sequences.set(edit, [
    ...(sequences.get(weak) ?? [weak]),
    ...(sequences.get(strong) ?? [strong]),
  ]);
  return edit;
}
function applyList(value: UsdValue | undefined, edit: UsdListEdit): UsdValue[] {
  return (sequences.get(edit) ?? [edit]).reduce<UsdValue[]>(
    (out, e) => applyUsdListEdit(out, e),
    [...list(value)],
  );
}
function targets(key: string, values: UsdValue[]): UsdValue {
  return values.length === 1 &&
    (key.endsWith(".connect") ||
      key === "material:binding" ||
      key.startsWith("skel:"))
    ? values[0]
    : values;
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
            value: value.listOp
              ? targets(key, applyList(base.value, value.listOp))
              : value.value === undefined
                ? base.value
                : value.value,
            listOp: value.listOp
              ? combinedEdit(
                  base.listOp ?? { explicit: list(base.value) },
                  value.listOp,
                )
              : undefined,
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
  const metadataListOps = new Map(weak.metadataListOps);
  for (const [k, v] of strong.metadata) {
    const edit = strong.metadataListOps?.get(k);
    if (edit) {
      metadata.set(k, applyList(weak.metadata.get(k), edit));
      const lower =
        weak.metadataListOps?.get(k) ??
        (weak.metadata.has(k)
          ? { explicit: list(weak.metadata.get(k)) }
          : undefined);
      metadataListOps.set(k, combinedEdit(lower, edit));
    } else if (metadataListOps.has(k))
      metadataListOps.set(k, { explicit: list(v) });
  }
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
    metadataListOps,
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
  function clock(metadata: ReadonlyMap<string, UsdValue>) {
    const rate =
      metadata.get("timeCodesPerSecond") ??
      metadata.get("framesPerSecond") ??
      24;
    if (typeof rate !== "number" || !Number.isFinite(rate) || rate <= 0)
      return fail("Invalid USD layer clock.");
    return rate;
  }
  function retime(
    p: UsdPrim,
    offset: UsdValue | undefined,
    ratio: number,
  ): UsdPrim {
    const pair = offset ?? [0, 1];
    if (
      !Array.isArray(pair) ||
      pair.length !== 2 ||
      typeof pair[0] !== "number" ||
      !Number.isFinite(pair[0]) ||
      typeof pair[1] !== "number" ||
      !Number.isFinite(pair[1]) ||
      pair[1] <= 0
    )
      return fail("Invalid USD layer time offset.");
    const [shift, speed] = pair,
      scale = speed * ratio;
    if (!shift && scale === 1) return p;
    budget.take(128 + 48 * p.properties.size);
    const properties = new Map(p.properties);
    for (const [key, prop] of properties) {
      if (!key.endsWith(".timeSamples") || !(prop.value instanceof Map))
        continue;
      const samples = new Map<string, UsdValue>();
      for (const [t, value] of prop.value as ReadonlyMap<string, UsdValue>) {
        const time = shift + scale * Number(t);
        if (!Number.isFinite(time))
          return fail("Invalid USD layer sample time.");
        samples.set(String(time), value);
      }
      properties.set(key, { ...prop, value: samples });
    }
    const variantSets = new Map<string, ReadonlyMap<string, UsdPrim>>();
    for (const [name, set] of p.variantSets ?? [])
      variantSets.set(
        name,
        new Map(Array.from(set, ([v, c]) => [v, retime(c, pair, ratio)])),
      );
    const metadata = new Map(p.metadata);
    function offsetArc(value: UsdValue): UsdValue {
      if (Array.isArray(value)) return value.map(offsetArc);
      const arc =
        value instanceof Map
          ? new Map(value as ReadonlyMap<string, UsdValue>)
          : new Map<string, UsdValue>([
              ["assetPath", ""],
              ["primPath", value],
            ]);
      const own = arc.get("layerOffset") ?? [0, 1];
      if (
        !Array.isArray(own) ||
        typeof own[0] !== "number" ||
        typeof own[1] !== "number"
      )
        return fail("Invalid nested USD time offset.");
      if (!arc.get("assetPath")) return value;
      arc.set("layerOffset", [shift + scale * own[0], own[1] * speed]);
      return arc;
    }
    for (const key of ["references", "payload"]) {
      const v = metadata.get(key);
      if (v !== undefined) metadata.set(key, offsetArc(v));
    }
    return {
      ...p,
      properties,
      variantSets,
      metadata,
      children: p.children.map((c) => retime(c, pair, ratio)),
    };
  }
  function resolve(file: string, base: string) {
    if (!asset.files.length && /^[a-z]+:\/\//i.test(base)) {
      if (options.allowAbsoluteUris) return new URL(file, base).href;
      if (isAbsoluteUri(file))
        return fail(
          "USD layer names another layer by an absolute or root-relative URI; " +
            "only references relative to the layer are read unless composeUsd " +
            "is given { allowAbsoluteUris: true }: " +
            file,
        );
      const from = new URL(base),
        to = new URL(file, from);
      if (to.protocol !== from.protocol || to.host !== from.host)
        return fail("USD layer reference leaves the origin of its layer.");
      return to.href;
    }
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
    const subs = list(authored.metadata.get("subLayers")),
      offsets = list(authored.metadata.get("subLayerOffsets"));
    for (let i = subs.length - 1; i >= 0; i--) {
      const sub = subs[i],
        record =
          sub instanceof Map
            ? (sub as ReadonlyMap<string, UsdValue>)
            : undefined;
      const name = record?.get("assetPath") ?? sub;
      if (typeof name !== "string")
        return fail("Invalid USD sublayer identifier.");
      const child = await stackLayers(resolve(name, file), [...stack, file]);
      const rate = clock(authored.metadata) / clock(child.metadata);
      child.roots.forEach((p) =>
        overlay(retime(p, record?.get("layerOffset") ?? offsets[i], rate)),
      );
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
          if (typeof path === "string" && path)
            map.set("assetPath", resolve(path, file));
          return map;
        }
        return v;
      }
      const metadata = new Map(p.metadata);
      const metadataListOps = new Map(p.metadataListOps);
      for (const key of ["payload", "references"]) {
        const edit = metadataListOps.get(key);
        if (!edit) continue;
        const normalized: Partial<Record<keyof UsdListEdit, UsdValue[]>> = {};
        for (const field of Object.keys(edit) as (keyof UsdListEdit)[])
          normalized[field] = edit[field]!.map(anchor);
        metadataListOps.set(key, normalized);
      }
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
        metadataListOps,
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
    // Only a string selects a variant, so no other choice can change the result.
    const cacheKey = JSON.stringify([
      file,
      over?.path,
      over
        ? Array.from(over.choices).filter(
            (choice) => typeof choice[1] === "string",
          )
        : null,
    ]);
    const cached = resolved.get(cacheKey);
    if (cached) return cached;
    const input = await stackLayers(file, []);
    const def = input.metadata.get("defaultPrim");
    const overridePath =
      over?.path ?? (typeof def === "string" ? "/" + def : undefined);
    function relocate(
      p: UsdPrim,
      from: string,
      to: string,
      depth = to.split("/").length - 1,
    ): UsdPrim {
      // Each referenced layer can graft its deepest prim under another's, and
      // every later pass over the stage recurses once per level.
      if (depth > MAXIMUM_COMPOSED_DEPTH)
        return fail("Composed USD prims are nested too deeply.");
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
        children: p.children.map((child) =>
          relocate(child, from, to, depth + 1),
        ),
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
            if (filePart)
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
            external = !!filePart;
            const defaultPrim = target.metadata.get("defaultPrim");
            path =
              explicit ||
              (typeof defaultPrim === "string" ? "/" + defaultPrim : undefined);
          }
          const prim =
            typeof path === "string" ? target.prims.get(path) : undefined;
          if (!prim) return fail("Missing referenced USD prim.");
          const base = external ? prim : await expand(prim, [...trail, p.path]);
          const offset =
            arc instanceof Map
              ? (arc as ReadonlyMap<string, UsdValue>).get("layerOffset")
              : undefined;
          const timed = retime(
            base,
            offset,
            clock(input.metadata) / clock(target.metadata),
          );
          acc = stronger(acc, relocate(timed, base.path, p.path));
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
