import { MorphWeights } from "@fourjs/scene";
import { doc } from "./three-object-data.js";

/** Three permits multiple names for one index and a different dictionary on each mesh. */
export const importedMorphIndices = new WeakMap<
  MorphWeights,
  Readonly<Record<string, number>>
>();

/** Retains an imported mesh's exact aliases and supplies native target names in geometry order. */
export function readThreeMorphWeights(
  weights: Float32Array,
  source: unknown,
): MorphWeights {
  if (source === undefined) return new MorphWeights(weights);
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
