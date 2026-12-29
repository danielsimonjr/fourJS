import type { BufferGeometry } from "@fourjs/geometry";
import { MorphWeights } from "@fourjs/scene";
import { doc, records } from "./three-object-data.js";

/** Preserve the authored order of morph streams: Three derives default mesh names from the first stream. */
const geometryNames = /* @__PURE__ */ new WeakMap<
  BufferGeometry,
  Map<string, string[]>
>();

/** Record authored morph attribute names so meshes without dictionaries can recover target bindings. */
export function readThreeGeometryMorphNames(
  geometry: BufferGeometry,
  source: unknown,
): void {
  if (
    (!geometry.positions1 && !geometry.morphColors) ||
    !source ||
    typeof source !== "object" ||
    Array.isArray(source)
  )
    return;
  const streams = new Map<string, string[]>();
  for (const [key, targets] of Object.entries(
    doc(doc(source).morphAttributes ?? {}),
  )) {
    streams.set(
      key,
      records(targets).map((target) => {
        const name = doc(target).name;
        return typeof name === "string" ? name : "";
      }),
    );
  }
  if (streams.size) geometryNames.set(geometry, streams);
}

/** Restore original geometry-level attribute names even when individual meshes supply aliases. */
export function writeThreeGeometryMorphs(
  geometry: BufferGeometry,
  morphs: Record<string, Record<string, unknown>[]>,
) {
  const ordered: typeof morphs = {};
  for (const [semantic, names] of geometryNames.get(geometry) ?? []) {
    const targets = morphs[semantic];
    if (!targets) continue;
    targets.forEach((target, i) => {
      if (names[i]) target.name = names[i];
    });
    ordered[semantic] = targets;
  }
  return Object.assign(ordered, morphs);
}

/** Three permits multiple names for one index and a different dictionary on each mesh. */
export const importedMorphIndices = /* @__PURE__ */ new WeakMap<
  MorphWeights,
  Readonly<Record<string, number>>
>();

/** Retains an imported mesh's exact aliases and supplies native target names in geometry order. */
export function readThreeMorphWeights(
  weights: Float32Array,
  source: unknown,
  geometry: BufferGeometry,
): MorphWeights {
  if (source === undefined) {
    const names = geometryNames.get(geometry)?.values().next().value;
    return new MorphWeights(
      weights,
      names && Array.from(weights, (_, i) => names[i] || String(i)),
    );
  }
  const indices = Object.create(null) as Record<string, number>;
  const names = Array.from(weights, (_, i) => String(i));
  for (const [name, value] of Object.entries(doc(source))) {
    if (
      typeof value !== "number" ||
      !Number.isInteger(value) ||
      value < 0 ||
      value >= weights.length
    )
      throw new RangeError("Invalid Three morph target index for " + name);
    indices[name] = value;
    names[value] = name;
  }
  const component = new MorphWeights(weights, names);
  importedMorphIndices.set(component, indices);
  return component;
}

/** Writes imported aliases or the names on a natively authored component. */
export function writeThreeMorphIndices(component: MorphWeights) {
  return (
    importedMorphIndices.get(component) ??
    (component.targetNames &&
      Object.fromEntries(component.targetNames.map((name, i) => [name, i])))
  );
}
