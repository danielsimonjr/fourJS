import type { ColladaMeshDraw } from "./collada-draw.js";
import {
  children,
  integer,
  local,
  one,
  reject,
  type Element,
} from "./collada-xml.js";
import type { ModelBudget } from "./model-package.js";

/** Indexed target positions are absolute for NORMALIZED and offsets for RELATIVE morphing. */
export interface ColladaMorph {
  id: string;
  geometry: string;
  method: "NORMALIZED" | "RELATIVE";
  targets: readonly string[];
  positions: readonly Float32Array[];
  weights: Float32Array;
}

function channel(morph: Element, semantic: string, budget: ModelBudget) {
  const input = children(one(morph, "targets"), "input").find(
    (e) => e.attrs.semantic === semantic,
  );
  const id = local(input?.attrs.source);
  const stream = children(morph, "source").find((e) => e.attrs.id === id);
  if (!stream) reject("Missing COLLADA morph source.");
  const a = one(one(stream, "technique_common"), "accessor"),
    ref = local(a.attrs.source);
  const array = stream.children.find(
    (e) =>
      e.attrs.id === ref &&
      (semantic === "MORPH_WEIGHT"
        ? e.name === "float_array"
        : ["IDREF_array", "Name_array"].includes(e.name)),
  );
  if (!array) reject("Invalid COLLADA morph array.");
  const size = integer(array.attrs.count),
    count = integer(a.attrs.count),
    offset = integer(a.attrs.offset ?? "0"),
    stride = integer(a.attrs.stride ?? "1");
  const params = children(a, "param"),
    component = params.findIndex((p) => p.attrs.name === semantic);
  if (
    component < 0 ||
    component >= stride ||
    offset > size ||
    (count && offset + (count - 1) * stride + component >= size)
  )
    reject("Invalid COLLADA morph accessor.");
  budget.take(size * 8 + count * 8);
  const words = array.text.trim().split(/\s+/);
  if (words.length !== size) reject("Invalid COLLADA morph array count.");
  return Array.from(
    { length: count },
    (_, i) => words[offset + i * stride + component],
  );
}

/** Resolve morph controller targets and their authored weights. */
export function readColladaMorphs(
  root: Element,
  positions: Map<string, Float32Array>,
  budget: ModelBudget,
) {
  const result = new Map<string, ColladaMorph>();
  for (const controller of children(root, "library_controllers").flatMap((c) =>
    children(c, "controller"),
  )) {
    const m = children(controller, "morph")[0];
    if (!m) continue;
    const geometry = local(m.attrs.source),
      base = positions.get(geometry);
    const method = m.attrs.method ?? "NORMALIZED";
    if (
      !base ||
      (method !== "NORMALIZED" && method !== "RELATIVE") ||
      !controller.attrs.id ||
      result.has(controller.attrs.id)
    )
      reject("Invalid COLLADA morph controller.");
    const targets = channel(m, "MORPH_TARGET", budget);
    const values = channel(m, "MORPH_WEIGHT", budget);
    if (targets.length !== values.length)
      reject("COLLADA morph weight count differs from targets.");
    budget.take(values.length * 4);
    const weights = Float32Array.from(values, Number);
    if (!weights.every(Number.isFinite))
      reject("Invalid COLLADA morph weights.");
    // A geometry is charged where it is read. Sampling visits every listed
    // target, so each further mention of one is charged as its own positions.
    const listed = new Set<string>();
    const arrays = targets.map((id) => {
      const xyz = positions.get(id);
      if (!xyz || xyz.length !== base.length)
        reject("Incompatible COLLADA morph target.");
      if (listed.has(id)) budget.take(xyz.byteLength);
      else listed.add(id);
      return xyz;
    });
    result.set(controller.attrs.id, {
      id: controller.attrs.id,
      geometry,
      method,
      targets,
      weights,
      positions: arrays,
    });
  }
  return result;
}

/** Blend authored position targets in base draw corner order, preserving seams and indices. */
export function sampleColladaMorph(
  m: ColladaMorph,
  draw: ColladaMeshDraw,
  weights: ArrayLike<number> = m.weights,
): Float32Array {
  const base = draw.attributes.get("POSITION"),
    ids = draw.positionIndices;
  if (
    draw.geometry !== m.geometry ||
    !ids ||
    base?.width !== 3 ||
    weights.length !== m.targets.length ||
    base.array.length !== ids.length * 3
  )
    reject("Incompatible COLLADA morph draw or weights.");
  const out = new Float64Array(base.array);
  for (let target = 0; target < weights.length; target++) {
    const w = weights[target],
      xyz = m.positions[target];
    if (!Number.isFinite(w)) reject("Invalid COLLADA morph weight.");
    for (let i = 0; i < ids.length; i++) {
      const index = ids[i] * 3;
      if (index + 2 >= xyz.length)
        reject("Invalid COLLADA morph vertex index.");
      for (let k = 0; k < 3; k++) {
        const j = i * 3 + k;
        out[j] +=
          w *
          (xyz[index + k] - (m.method === "NORMALIZED" ? base.array[j] : 0));
      }
    }
  }
  return Float32Array.from(out);
}
