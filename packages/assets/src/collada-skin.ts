import type { ColladaMorph } from "./collada-morph.js";
import {
  children,
  integer,
  local,
  one,
  numbers,
  reject,
  type Element,
} from "./collada-xml.js";
import type { ModelBudget } from "./model-package.js";

/** Variable-length influences indexed by the original POSITION vertex, including the -1 bind-shape joint. */
export interface ColladaSkin {
  id: string;
  geometry: string;
  morph?: ColladaMorph;
  joints: string[];
  jointReference: "id" | "sid";
  inverseBinds: Float32Array[];
  bindShape: Float32Array;
  offsets: Uint32Array;
  jointIndices: Int32Array;
  weights: Float32Array;
}
/** Each instance selects its own skeleton roots and material symbol bindings. */
export interface ColladaSkinInstance {
  skin: ColladaSkin;
  skeletons: string[];
  materials: ReadonlyMap<string, string>;
}
const identity = () =>
  Float32Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1);
function matrix(values: number[], start: number) {
  return Float32Array.from(
    { length: 16 },
    (_, i) => values[start + (i % 4) * 4 + (i >> 2)],
  );
}
function input(el: Element, semantic: string) {
  const inputs = children(el, "input").filter(
    (e) => e.attrs.semantic === semantic,
  );
  if (inputs.length !== 1) reject("Missing or duplicate COLLADA skin input.");
  return inputs[0];
}
function source(
  skin: Element,
  input: Element,
  semantic: string,
  width: number,
  budget: ModelBudget,
) {
  const stream = children(skin, "source").find(
    (e) => e.attrs.id === local(input.attrs.source),
  );
  if (!stream) reject("Unknown COLLADA skin source.");
  const a = one(one(stream, "technique_common"), "accessor"),
    ref = local(a.attrs.source);
  const array = stream.children.find((e) => e.attrs.id === ref);
  if (
    !array ||
    !(
      semantic === "JOINT" ? ["Name_array", "IDREF_array"] : ["float_array"]
    ).includes(array.name)
  )
    reject("Invalid COLLADA skin array.");
  const count = integer(a.attrs.count),
    size = integer(array.attrs.count),
    stride = integer(a.attrs.stride ?? "1"),
    offset = integer(a.attrs.offset ?? "0");
  const param = children(a, "param").findIndex(
    (p) => p.attrs.name === semantic,
  );
  if (
    param < 0 ||
    param + width > stride ||
    offset > size ||
    (count && offset + (count - 1) * stride + param + width > size)
  )
    reject("Invalid COLLADA skin accessor.");
  budget.take(size * 8 + count * width * 8);
  const words = array.text.trim().split(/\s+/).filter(Boolean);
  if (words.length !== size) reject("Invalid COLLADA skin array count.");
  return {
    kind: array.name,
    values: Array.from(
      { length: count * width },
      (_, i) =>
        words[offset + Math.floor(i / width) * stride + param + (i % width)],
    ),
  };
}
function finite(s: string) {
  const n = Number(s);
  if (!Number.isFinite(Math.fround(n))) reject("Invalid COLLADA skin float.");
  return n;
}
/** Resolve skin controller sources, bind matrices and variable-length vertex influences. */
export function readColladaSkins(
  root: Element,
  positions: Map<string, Float32Array>,
  morphs: Map<string, ColladaMorph>,
  budget: ModelBudget,
) {
  const skins = new Map<string, ColladaSkin>();
  for (const controller of children(root, "library_controllers").flatMap((c) =>
    children(c, "controller"),
  )) {
    const skin = children(controller, "skin")[0];
    if (!skin) continue;
    const id = controller.attrs.id,
      target = local(skin.attrs.source),
      morph = morphs.get(target),
      geometry = morph?.geometry ?? target,
      base = positions.get(geometry);
    if (!id || skins.has(id) || morphs.has(id) || !base)
      reject("Invalid COLLADA skin controller.");
    const j = one(skin, "joints"),
      jointInput = input(j, "JOINT"),
      jointSource = source(skin, jointInput, "JOINT", 1, budget),
      joints = jointSource.values;
    if (new Set(joints).size !== joints.length)
      reject("Duplicate COLLADA skin joint.");
    const binds = source(
      skin,
      input(j, "INV_BIND_MATRIX"),
      "TRANSFORM",
      16,
      budget,
    ).values.map(finite);
    if (binds.length !== joints.length * 16)
      reject("Invalid COLLADA inverse bind count.");
    const shape = children(skin, "bind_shape_matrix")[0];
    const shapeValues = shape && numbers(shape, budget);
    if (shapeValues && shapeValues.length !== 16)
      reject("Invalid COLLADA bind shape.");
    const v = one(skin, "vertex_weights"),
      ji = input(v, "JOINT"),
      wi = input(v, "WEIGHT");
    if (ji.attrs.source !== jointInput.attrs.source)
      reject("Inconsistent COLLADA skin joint streams.");
    const table = source(skin, wi, "WEIGHT", 1, budget).values.map(finite);
    const count = integer(v.attrs.count),
      counts = numbers(one(v, "vcount"), budget, true),
      indices = numbers(one(v, "v"), budget);
    const jo = integer(ji.attrs.offset),
      wo = integer(wi.attrs.offset),
      stride = children(v, "input").reduce(
        (s, e) => Math.max(s, integer(e.attrs.offset) + 1),
        0,
      );
    const total = counts.reduce((sum, n) => sum + n, 0);
    if (
      count !== base.length / 3 ||
      count !== counts.length ||
      indices.length !== total * stride
    )
      reject("Invalid COLLADA vertex influence counts.");
    budget.take(4 * (count + 1) + 8 * total);
    const offsets = new Uint32Array(count + 1),
      jointIndices = new Int32Array(total),
      weights = new Float32Array(total);
    for (let i = 0; i < count; i++) offsets[i + 1] = offsets[i] + counts[i];
    for (let i = 0; i < total; i++) {
      const joint = indices[i * stride + jo],
        w = indices[i * stride + wo];
      if (
        !Number.isInteger(joint) ||
        joint < -1 ||
        joint >= joints.length ||
        !Number.isInteger(w) ||
        w < 0 ||
        w >= table.length ||
        table[w] < 0
      )
        reject("Invalid COLLADA skin influence.");
      jointIndices[i] = joint;
      weights[i] = table[w];
    }
    skins.set(id, {
      id,
      geometry,
      morph,
      joints,
      jointReference: jointSource.kind === "IDREF_array" ? "id" : "sid",
      bindShape: shapeValues ? matrix(shapeValues, 0) : identity(),
      inverseBinds: joints.map((_, i) => matrix(binds, i * 16)),
      offsets,
      jointIndices,
      weights,
    });
  }
  return skins;
}
