import type { ColladaMeshDraw } from "./collada-draw.js";
import { sampleColladaMorph } from "./collada-morph.js";
import type { ColladaScene, ColladaSceneNode } from "./collada-visual.js";
import type { ColladaSkinInstance } from "./collada-skin.js";
import { reject } from "./collada-xml.js";
import { multiplyModelMatrices } from "./model-matrix.js";
function compose(a: Float32Array, b: Float32Array) {
  return multiplyModelMatrices(a, b, () =>
    reject("COLLADA skin transform overflow."),
  );
}
/** Sample posed positions in document world coordinates. Joint local matrices and optional morph weights may be animated by the caller. */
export function sampleColladaSkin(
  scene: ColladaScene,
  instance: ColladaSkinInstance,
  draw: ColladaMeshDraw,
  morphWeights?: ArrayLike<number>,
): Float32Array {
  const { skin, skeletons } = instance,
    roots = new Set(skeletons),
    found = new Set<string>(),
    worlds = new Map<string, Float32Array>();
  const names = new Set(skin.joints);
  function visit(
    node: ColladaSceneNode,
    parent: Float32Array,
    inSkeleton: boolean,
  ) {
    const world = compose(parent, node.matrix);
    if (node.id && roots.has(node.id)) {
      found.add(node.id);
      inSkeleton = true;
    }
    const name = node[skin.jointReference];
    if (inSkeleton && name && names.has(name)) {
      if (worlds.has(name)) reject("Ambiguous COLLADA skin joint.");
      worlds.set(name, world);
    }
    for (const child of node.children) visit(child, world, inSkeleton);
  }
  for (const root of scene.nodes)
    visit(
      root,
      new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]),
      roots.size === 0,
    );
  if (found.size !== roots.size) reject("Unknown COLLADA skeleton root.");
  const palette = skin.joints.map((name, i) => {
    const world = worlds.get(name);
    if (!world) reject("Unknown COLLADA skeleton joint.");
    return compose(compose(world, skin.inverseBinds[i]), skin.bindShape);
  });
  const attr = draw.attributes.get("POSITION"),
    ids = draw.positionIndices;
  if (
    draw.geometry !== skin.geometry ||
    attr?.width !== 3 ||
    !ids ||
    ids.length * 3 !== attr.array.length
  )
    reject("Incompatible COLLADA skin draw.");
  const base = skin.morph
    ? sampleColladaMorph(skin.morph, draw, morphWeights)
    : attr.array;
  const out = new Float32Array(base.length);
  const sums = new Float64Array(3);
  for (let i = 0; i < ids.length; i++) {
    const v = ids[i],
      x = base[3 * i],
      y = base[3 * i + 1],
      z = base[3 * i + 2];
    if (v + 1 >= skin.offsets.length) reject("Invalid COLLADA skin vertex.");
    sums.fill(0);
    let total = 0;
    for (let j = skin.offsets[v]; j < skin.offsets[v + 1]; j++) {
      const w = skin.weights[j];
      const m =
        skin.jointIndices[j] === -1
          ? skin.bindShape
          : palette[skin.jointIndices[j]];
      for (let k = 0; k < 3; k++)
        sums[k] += w * (m[k] * x + m[k + 4] * y + m[k + 8] * z + m[k + 12]);
      total += w;
    }
    for (let k = 0; k < 3; k++) {
      const b = skin.bindShape;
      out[3 * i + k] = total
        ? sums[k] / total
        : b[k] * x + b[k + 4] * y + b[k + 8] * z + b[k + 12];
      if (!Number.isFinite(out[3 * i + k]))
        reject("COLLADA skin position overflow.");
    }
  }
  return out;
}
