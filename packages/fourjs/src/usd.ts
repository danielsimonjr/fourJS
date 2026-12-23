import { requireHierarchyDepth } from "./hierarchy-limit.js";
import { usdImportShapes } from "./usd-blend-shapes.js";
import type { UsdAsset, UsdPrim, UsdValue } from "@fourjs/assets";
import { Matrix4, Vector3 } from "@fourjs/math";
import { StandardMaterial } from "@fourjs/materials";
import { Mesh } from "@fourjs/render";
import {
  Camera,
  DirectionalLight,
  RectAreaLight,
  PointLight,
  SpotLight,
  Group,
} from "@fourjs/scene";
import { usdTransform, usdSamples, type UsdTimeline } from "./usd-time.js";
import { usdSkeletons } from "./usd-skeleton.js";
import { usdSurface } from "./usd-surface.js";
import { usdOptics } from "./usd-optics.js";
import { usdLinearGeometry } from "./usd-linear-geometry.js";
import { usdNumbers, usdGeometries } from "./usd-geometry.js";

/** A native USD hierarchy with path lookup and owned mesh resources. */
export interface UsdInstance {
  readonly scene: Group;
  readonly timeline: UsdTimeline;
  /** Preview Surface shader for each bound native material. */
  readonly shaders: ReadonlyMap<StandardMaterial, UsdPrim>;
  readonly nodes: ReadonlyMap<string, Group>;
  readonly cameras: readonly Camera[];
  readonly lights: readonly (
    DirectionalLight | RectAreaLight | PointLight | SpotLight
  )[];
  readonly meshes: readonly Mesh<StandardMaterial>[];
  dispose(): void;
}

function scalar(v: UsdValue | undefined, fallback: number) {
  if (v === undefined) return fallback;
  if (typeof v !== "number" || !Number.isFinite(v))
    throw new Error("Invalid USD scalar.");
  return v;
}

/** Builds the static polygonal scene at the layer's authored default values. */
export function instantiateUsd(asset: UsdAsset): UsdInstance {
  const cameras: Camera[] = [],
    lights: (DirectionalLight | RectAreaLight | PointLight | SpotLight)[] = [];
  const shaders = new Map<StandardMaterial, UsdPrim>();
  const scene = new Group(),
    nodes = new Map<string, Group>(),
    meshes: Mesh<StandardMaterial>[] = [];
  const parts: {
    prim: UsdPrim;
    mesh: Mesh<StandardMaterial>;
    points: number[];
  }[] = [];
  let poseSkeletons: (time: number) => void;
  const updates: ((time: number, world: Map<Group, Matrix4>) => void)[] = [];
  const rate = scalar(
    asset.metadata.get("timeCodesPerSecond") ??
      asset.metadata.get("framesPerSecond"),
    24,
  );
  if (rate <= 0) throw new Error("USD timeCodesPerSecond must be positive.");
  let earliest = Infinity,
    latest = -Infinity;
  const units = scalar(asset.metadata.get("metersPerUnit"), 0.01);
  scene.transform.scale.set(units, units, units);
  if (asset.metadata.get("upAxis") === "Z")
    scene.transform.rotation.setFromAxisAngle(
      new Vector3(1, 0, 0),
      -Math.PI / 2,
    );
  function dispose() {
    scene.parent?.remove(scene);
    for (const m of meshes) {
      m.bindGeometry.dispose();
      m.material.dispose();
      m.dispose();
    }
  }
  function visit(
    prim: UsdPrim,
    parent: Group,
    parentWorld: Matrix4,
    binding: string | undefined,
    locked: boolean,
    depth: number,
  ) {
    if (prim.specifier === "class" || prim.metadata.get("active") === false)
      return;
    requireHierarchyDepth(depth, "USD prim");
    const node = new Group();
    node.name = prim.name;
    node.visible = prim.properties.get("visibility")?.value !== "invisible";
    const samples = usdSamples(prim);
    for (const t of samples.tracks.values()) {
      earliest = Math.min(earliest, t.times[0]);
      latest = Math.max(latest, t.times[t.times.length - 1]);
    }
    const { local, reset } = usdTransform(prim);
    updates.push((time, worlds) => {
      const values = samples.at(time);
      const pose = samples.tracks.size
        ? usdTransform(prim, values)
        : { local, reset };
      const parentMatrix = worlds.get(parent) ?? new Matrix4();
      const matrix = pose.reset
        ? pose.local
        : new Matrix4().multiplyMatrices(parentMatrix, pose.local);
      worlds.set(node, matrix);
      if (samples.tracks.size || pose.reset)
        node.transform.setLocalMatrix(
          pose.reset
            ? parentMatrix.clone().invert().multiply(pose.local)
            : pose.local,
        );
      const visibility = values.get("visibility");
      if (visibility !== undefined) node.visible = visibility !== "invisible";
    });
    const world = reset
      ? local
      : new Matrix4().multiplyMatrices(parentWorld, local);
    node.transform.matrixAutoUpdate = false;
    node.transform.setLocalMatrix(
      reset ? parentWorld.clone().invert().multiply(local) : local,
    );
    parent.add(node);
    nodes.set(prim.path, node);
    const optical = usdOptics(prim, units);
    if (optical) {
      node.add(optical);
      optical.name = prim.name;
      if (optical instanceof Camera) cameras.push(optical);
      else lights.push(optical);
    }
    const opinion = prim.properties.get("material:binding");
    const path = opinion?.value;
    const materialPath = locked || typeof path !== "string" ? binding : path;
    const childLocked =
      locked ||
      opinion?.metadata.get("bindMaterialAs") === "strongerThanDescendants";
    const linear =
      prim.typeName === "Points" ||
      (prim.typeName === "BasisCurves" &&
        prim.properties.get("type")?.value === "linear");
    const draw = linear ? usdLinearGeometry(prim) : undefined;
    const geometries = draw
      ? [
          {
            geometry: draw.geometry,
            binding: materialPath,
            points: draw.points,
          },
        ]
      : usdGeometries(prim, materialPath, childLocked);
    for (const { geometry: geom, binding, points } of geometries) {
      try {
        const { shader, options } = usdSurface(asset, binding);
        const input = (k: string) =>
          shader?.properties.get("inputs:" + k)?.value;
        const rgb = usdNumbers(
            input("diffuseColor") ?? (shader ? [0.18, 0.18, 0.18] : [1, 1, 1]),
            3,
          ),
          a = scalar(input("opacity"), 1);

        const threshold = scalar(input("opacityThreshold"), 0);
        const material = new StandardMaterial({
          baseColor: [rgb[0], rgb[1], rgb[2], a],
          emissive: usdNumbers(input("emissiveColor") ?? [0, 0, 0], 3) as [
            number,
            number,
            number,
          ],
          metalness: scalar(input("metallic"), 0),
          roughness: scalar(input("roughness"), 0.5),
          ior: scalar(input("ior"), 1.5),
          clearcoat: scalar(input("clearcoat"), 0),
          clearcoatRoughness: scalar(input("clearcoatRoughness"), 0.01),
          alphaCutoff: threshold || null,
          transparent:
            !threshold &&
            (a < 1 || !!geom.colors?.some((v, i) => i % 4 === 3 && v < 1)),
          vertexColors: !!geom.colors,
          ...options,
        });
        if (shader) shaders.set(material, shader);
        const mesh = new Mesh(geom, material);
        if (draw?.ids) mesh.metadata.usdPointIds = draw.ids;
        if (draw?.widths) mesh.metadata.usdWidths = draw.widths;
        meshes.push(mesh);
        parts.push({ prim, mesh, points });

        const shapeUpdate = usdImportShapes(asset, prim, mesh, points);
        if (shapeUpdate) updates.push(shapeUpdate);
        mesh.name = prim.name;
        node.add(mesh);
      } catch (error) {
        geom.dispose();
        throw error;
      }
    }
    for (const child of prim.children)
      visit(child, node, world, materialPath, childLocked, depth + 1);
  }
  try {
    for (const prim of asset.roots)
      visit(prim, scene, new Matrix4(), undefined, false, 1);
    poseSkeletons = usdSkeletons(asset, nodes, parts);
  } catch (error) {
    dispose();
    throw error;
  }
  const timeline: UsdTimeline = {
    timeCodesPerSecond: rate,
    startTime:
      scalar(
        asset.metadata.get("startTimeCode"),
        Number.isFinite(earliest) ? earliest : 0,
      ) / rate,
    endTime:
      scalar(
        asset.metadata.get("endTimeCode"),
        Number.isFinite(latest) ? latest : 0,
      ) / rate,
    setTime(seconds) {
      if (!Number.isFinite(seconds))
        throw new Error("Invalid USD playback time.");
      const worlds = new Map<Group, Matrix4>();
      for (const update of updates) update(seconds * rate, worlds);
      poseSkeletons(seconds * rate);
    },
  };
  return { scene, timeline, nodes, meshes, cameras, lights, shaders, dispose };
}
