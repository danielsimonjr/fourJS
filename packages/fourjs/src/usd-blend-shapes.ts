import type { StandardMaterial } from "@fourjs/materials";
import type { UsdAsset, UsdPrim, UsdValue } from "@fourjs/assets";
import { MAX_MORPH_TARGETS } from "@fourjs/geometry";
import type { Mesh } from "@fourjs/render";
import { MorphWeights } from "@fourjs/scene";
import { usdNumbers } from "./usd-geometry.js";
import { inherited } from "./usd-skeleton.js";
import { usdSamples } from "./usd-time.js";

function strings(value: UsdValue | undefined) {
  const list = typeof value === "string" ? [value] : value;
  if (
    !Array.isArray(list) ||
    !list.every((x): x is string => typeof x === "string")
  )
    throw new Error("Invalid USD blend shape binding.");
  return list;
}

/** Imports sparse or dense USD offsets into each draw's absolute native target streams. */
export function usdImportShapes(
  asset: UsdAsset,
  prim: UsdPrim,
  mesh: Mesh<StandardMaterial>,
  points: number[],
) {
  const field = (p: UsdPrim, key: string) => p.properties.get(key)?.value;
  const names = field(prim, "skel:blendShapes"),
    paths = field(prim, "skel:blendShapeTargets");
  if (names === undefined && paths === undefined) return;
  const order = strings(names),
    targets = strings(paths);
  if (
    !order.length ||
    order.length > MAX_MORPH_TARGETS ||
    order.length !== targets.length ||
    new Set(order).size !== order.length
  )
    throw new Error("Invalid USD blend shape count or ordering.");
  mesh.metadata.usdBlendShapes = order;
  const g = mesh.bindGeometry;
  const source = field(prim, "points");
  if (!Array.isArray(source))
    throw new Error("Missing USD blend shape points.");
  const pointCount = source.length;
  const streams = targets.map((path) => {
    const shape = asset.prims.get(path);
    if (shape?.typeName !== "BlendShape")
      throw new Error("Missing USD BlendShape target.");
    if ([...shape.properties.keys()].some((k) => k.startsWith("inbetweens:")))
      throw new Error(
        "USD in-between blend shapes require additional target slots.",
      );
    const indices = field(shape, "pointIndices");
    const sparse = indices === undefined ? undefined : usdNumbers(indices);
    if (
      sparse &&
      (sparse.some(
        (i) => !Number.isInteger(i) || i < 0 || i >= source.length,
      ) ||
        new Set(sparse).size !== sparse.length)
    )
      throw new Error("Invalid USD blend shape point indices.");
    const lookup = new Map(sparse?.map((point, i) => [point, i]));
    function stream(key: string, base: Float32Array) {
      const offsets = field(shape!, key);
      if (offsets === undefined) return;
      if (
        !Array.isArray(offsets) ||
        offsets.length !== (sparse?.length ?? pointCount)
      )
        throw new Error("Invalid USD blend shape offset count.");
      const vectors = offsets.map((x) => usdNumbers(x, 3));
      const result = base.slice();
      for (const [i, p] of points.entries()) {
        const j = sparse ? lookup.get(p) : p;
        if (j !== undefined)
          for (let c = 0; c < 3; c++) result[i * 3 + c] += vectors[j][c];
      }
      return result;
    }
    return {
      positions: stream("offsets", g.positions) ?? g.positions.slice(),
      normals: g.normals ? stream("normalOffsets", g.normals) : undefined,
    };
  });
  g.positions1 = streams[0].positions;
  g.normals1 = streams[0].normals;
  g.extraMorphTargets = streams.slice(1);
  const component = new MorphWeights(order.length);
  mesh.addComponent(component);
  const rig = inherited(asset, prim, "skel:skeleton");
  const skeleton = typeof rig === "string" ? asset.prims.get(rig) : undefined;
  const path =
    (skeleton && inherited(asset, skeleton, "skel:animationSource")) ??
    inherited(asset, prim, "skel:animationSource");
  const anim = typeof path === "string" ? asset.prims.get(path) : undefined;
  if (!anim) return;
  const mapped = strings(field(anim, "blendShapes") ?? []);
  const slots = order.map((name) => mapped.indexOf(name));
  const samples = usdSamples(anim);
  const defaults = field(anim, "blendShapeWeights");
  function pose(weights: UsdValue | undefined) {
    if (weights === undefined) return;
    const values = usdNumbers(weights, mapped.length);
    slots.forEach((slot, i) => (component.weights[i] = values[slot] ?? 0));
  }
  pose(defaults);
  return (time: number) =>
    pose(samples.at(time).get("blendShapeWeights") ?? defaults);
}
