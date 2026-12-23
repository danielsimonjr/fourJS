import { requireHierarchyDepth } from "./hierarchy-limit.js";
import type { UsdAsset, UsdPrim, UsdValue } from "@fourjs/assets";
import { Matrix4 } from "@fourjs/math";
import { Bone, Group, Skeleton } from "@fourjs/scene";
import type { Mesh } from "@fourjs/render";
import type { StandardMaterial } from "@fourjs/materials";
import { usdNumbers } from "./usd-geometry.js";
import { usdSamples } from "./usd-time.js";
const property = (p: UsdPrim, key: string) => p.properties.get(key)?.value;
function tokens(v: UsdValue | undefined) {
  if (!Array.isArray(v) || !v.every((x): x is string => typeof x === "string"))
    throw new Error("Invalid USD skeleton joint names.");
  return v;
}
function matrix(v: UsdValue) {
  if (!Array.isArray(v) || v.length !== 4)
    throw new Error("Invalid USD skeleton matrix.");
  return new Matrix4().fromArray(v.flatMap((row) => usdNumbers(row, 4)));
}
/** Resolves the nearest authored skeleton binding along a prim’s ancestor path. */
export function inherited(asset: UsdAsset, prim: UsdPrim, key: string) {
  let path = prim.path;
  while (path) {
    const value = asset.prims.get(path)?.properties.get(key)?.value;
    if (value !== undefined) return value;
    path = path.slice(0, path.lastIndexOf("/"));
  }
}
/** Connects expanded mesh corners to native skeletons and compiles their animation sources. */
export function usdSkeletons(
  asset: UsdAsset,
  nodes: ReadonlyMap<string, Group>,
  parts: readonly {
    mesh: Mesh<StandardMaterial>;
    prim: UsdPrim;
    points: number[];
  }[],
) {
  const playback: ((time: number) => void)[] = [];
  const rigs = new Map<
    string,
    { joints: string[]; bones: Bone[]; bind: Matrix4[] }
  >();
  for (const prim of asset.prims.values()) {
    const node = nodes.get(prim.path);
    if (prim.typeName !== "Skeleton" || !node) continue;
    const joints = tokens(property(prim, "joints") ?? []),
      rest = property(prim, "restTransforms"),
      bind = property(prim, "bindTransforms");
    if (
      new Set(joints).size !== joints.length ||
      (rest !== undefined &&
        (!Array.isArray(rest) || rest.length !== joints.length)) ||
      (bind !== undefined &&
        (!Array.isArray(bind) || bind.length !== joints.length))
    )
      throw new Error("Invalid USD skeleton bind or rest pose.");
    // Joints hang below the skeleton prim, so its own nesting counts.
    const primDepth = prim.path.split("/").length - 1;
    const bones = joints.map(() => new Bone()),
      byName = new Map(joints.map((name, i) => [name, bones[i]]));
    for (const [i, name] of joints.entries()) {
      const bone = bones[i];
      const path = name.split("/");
      requireHierarchyDepth(primDepth + path.length, "USD skeleton joint");
      bone.name = path.at(-1)!;
      const parent = byName.get(
        name.includes("/") ? name.slice(0, name.lastIndexOf("/")) : "",
      );
      (parent ?? node).add(bone);
      if (rest)
        matrix(rest[i]).decompose(
          bone.transform.position,
          bone.transform.rotation,
          bone.transform.scale,
        );
    }
    rigs.set(prim.path, {
      joints,
      bones,
      bind: bind
        ? bind.map((v) => matrix(v).invert())
        : joints.map(() => new Matrix4()),
    });
    const target = inherited(asset, prim, "skel:animationSource");
    if (typeof target !== "string") continue;
    const anim = asset.prims.get(target);
    if (!anim) throw new Error("Missing USD skeletal animation.");
    const order = tokens(property(anim, "joints") ?? []).map((name) =>
        byName.get(name),
      ),
      samples = usdSamples(anim);
    function pose(values: ReadonlyMap<string, UsdValue>) {
      for (const key of ["translations", "rotations", "scales"]) {
        const value = values.get(key) ?? property(anim!, key);
        if (value === undefined) continue;
        if (!Array.isArray(value) || value.length !== order.length)
          throw new Error("Invalid USD skeletal animation channel.");
        order.forEach((bone, i) => {
          if (!bone) return;
          if (key === "rotations") {
            const [w, x, y, z] = usdNumbers(value[i], 4);
            bone.transform.rotation.set(x, y, z, w).normalize();
          } else
            (key === "translations"
              ? bone.transform.position
              : bone.transform.scale
            ).fromArray(usdNumbers(value[i], 3));
        });
      }
    }
    pose(new Map());
    playback.push((time) => pose(samples.at(time)));
  }
  for (const { mesh, prim, points } of parts) {
    const relation = inherited(asset, prim, "skel:skeleton");
    const indices = prim.properties.get("primvars:skel:jointIndices"),
      weights = prim.properties.get("primvars:skel:jointWeights");
    if (!indices && !weights) continue;
    const rig = typeof relation === "string" ? rigs.get(relation) : undefined;
    if (!rig || !indices || !weights)
      throw new Error(
        "USD skin requires a skeleton and paired influence arrays.",
      );
    const source = usdNumbers(indices.value),
      w = usdNumbers(weights.value);
    const size = indices.metadata.get("elementSize") ?? 1,
      mode = indices.metadata.get("interpolation") ?? "constant";
    if (
      typeof size !== "number" ||
      !Number.isSafeInteger(size) ||
      size < 1 ||
      source.length !== w.length ||
      source.length % size ||
      size !== (weights.metadata.get("elementSize") ?? 1) ||
      mode !== (weights.metadata.get("interpolation") ?? "constant") ||
      typeof mode !== "string" ||
      !["constant", "vertex", "varying"].includes(mode)
    )
      throw new Error("Invalid USD skin influence layout.");
    const local = property(prim, "skel:joints"),
      order = local === undefined ? rig.joints : tokens(local);
    const jointIndices = new Map(rig.joints.map((name, i) => [name, i])),
      lookup = order.map((x) => jointIndices.get(x));
    const jointArray = new Uint16Array(points.length * 4),
      weightArray = new Float32Array(points.length * 4);
    // A constant binding gives every point the same influences: read them once.
    let shared: { index: number; weight: number }[] | undefined;
    for (const [i, point] of points.entries()) {
      if (shared) {
        shared.forEach((x, j) => {
          jointArray[i * 4 + j] = x.index;
          weightArray[i * 4 + j] = x.weight;
        });
        continue;
      }
      const start = mode === "constant" ? 0 : point * size;
      const influences = [];
      for (let j = 0; j < size; j++) {
        const k = start + j,
          index = lookup[source[k]],
          weight = w[k];
        if (index === undefined || index > 65535 || !(weight >= 0))
          throw new Error("Invalid USD skin influence.");
        if (weight > 0) influences.push({ index, weight });
      }
      influences.sort((a, b) => b.weight - a.weight);
      const strongest = influences.slice(0, 4),
        sum = strongest.reduce((a, b) => a + b.weight, 0);
      if (!sum) throw new Error("USD skin vertex has no positive influence.");
      strongest.forEach((x, j) => {
        jointArray[i * 4 + j] = x.index;
        weightArray[i * 4 + j] = x.weight / sum;
      });
      if (mode === "constant")
        shared = strongest.map((x) => ({
          index: x.index,
          weight: x.weight / sum,
        }));
    }
    const geomBind = property(prim, "primvars:skel:geomBindTransform");
    const geometryBind =
      geomBind === undefined ? new Matrix4() : matrix(geomBind);
    const inverse = new Float32Array(rig.bones.length * 16);
    rig.bind.forEach((m, i) =>
      inverse.set(m.clone().multiply(geometryBind).elements, i * 16),
    );
    mesh.bindGeometry.joints = jointArray;
    mesh.bindGeometry.weights = weightArray;
    mesh.skinningMode = "cpu";
    mesh.skeleton = new Skeleton(rig.bones, inverse);
  }
  return (time: number) => {
    for (const pose of playback) pose(time);
  };
}
