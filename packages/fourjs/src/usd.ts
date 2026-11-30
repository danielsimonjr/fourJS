import type { UsdAsset, UsdPrim, UsdValue } from "@fourjs/assets";
import { Matrix4, Quaternion, Vector3 } from "@fourjs/math";
import { StandardMaterial } from "@fourjs/materials";
import { Mesh } from "@fourjs/render";
import {
  Camera,
  DirectionalLight,
  PointLight,
  SpotLight,
  Group,
} from "@fourjs/scene";
import { usdOptics } from "./usd-optics.js";
import { usdNumbers, usdGeometries } from "./usd-geometry.js";

/** A native USD hierarchy with path lookup and owned mesh resources. */
export interface UsdInstance {
  readonly scene: Group;
  /** Preview Surface shader for each bound native material. */
  readonly shaders: ReadonlyMap<StandardMaterial, UsdPrim>;
  readonly nodes: ReadonlyMap<string, Group>;
  readonly cameras: readonly Camera[];
  readonly lights: readonly (DirectionalLight | PointLight | SpotLight)[];
  readonly meshes: readonly Mesh<StandardMaterial>[];
  dispose(): void;
}

function scalar(v: UsdValue | undefined, fallback: number) {
  if (v === undefined) return fallback;
  if (typeof v !== "number" || !Number.isFinite(v))
    throw new Error("Invalid USD scalar.");
  return v;
}

function transform(prim: UsdPrim) {
  const order = prim.properties.get("xformOpOrder")?.value ?? [];
  if (!Array.isArray(order)) throw new Error("Invalid USD xformOpOrder.");
  const local = new Matrix4();
  for (const raw of order) {
    if (raw === "!resetXformStack!") continue;
    if (typeof raw !== "string") throw new Error("Invalid USD transform name.");
    const name = raw.replace(/^!invert!/, ""),
      op = name.split(":")[1],
      value = prim.properties.get(name)?.value;
    const m = new Matrix4();
    if (op === "translate" || op === "scale") {
      const [x, y, z] = usdNumbers(value, 3);
      if (op === "translate") m.makeTranslation(x, y, z);
      else m.makeScale(x, y, z);
    } else if (op === "transform" && Array.isArray(value))
      m.fromArray(
        usdNumbers(
          value.flatMap((row) => usdNumbers(row, 4)),
          16,
        ),
      );
    else if (op === "orient") {
      const [w, x, y, z] = usdNumbers(value, 4);
      m.makeRotationFromQuaternion(new Quaternion(x, y, z, w).normalize());
    } else if (/^rotate(?:[XYZ]|XYZ|XZY|YXZ|YZX|ZXY|ZYX)$/.test(op)) {
      const axes = op.slice(6),
        angles = axes.length === 1 ? [scalar(value, 0)] : usdNumbers(value, 3);
      for (const axis of axes) {
        const angle =
            (angles[axes.length === 1 ? 0 : "XYZ".indexOf(axis)] * Math.PI) /
            180,
          rot = new Matrix4();
        if (axis === "X") rot.makeRotationX(angle);
        else if (axis === "Y") rot.makeRotationY(angle);
        else rot.makeRotationZ(angle);
        m.premultiply(rot);
      }
    } else throw new Error("Unsupported USD transform " + name);
    local.multiply(raw !== name ? m.invert() : m);
  }
  return { local, reset: order.includes("!resetXformStack!") };
}

/** Builds the static polygonal scene at the layer's authored default values. */
export function instantiateUsd(asset: UsdAsset): UsdInstance {
  const cameras: Camera[] = [],
    lights: (DirectionalLight | PointLight | SpotLight)[] = [];
  const shaders = new Map<StandardMaterial, UsdPrim>();
  const scene = new Group(),
    nodes = new Map<string, Group>(),
    meshes: Mesh<StandardMaterial>[] = [];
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
      m.geometry.dispose();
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
  ) {
    if (prim.specifier === "class" || prim.metadata.get("active") === false)
      return;
    const node = new Group();
    node.name = prim.name;
    node.visible = prim.properties.get("visibility")?.value !== "invisible";
    const { local, reset } = transform(prim);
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
    if (prim.typeName === "Mesh")
      for (const { geometry: geom, binding } of usdGeometries(
        prim,
        materialPath,
        childLocked,
      )) {
        try {
          const surface =
            typeof binding === "string"
              ? asset.prims
                  .get(binding)
                  ?.properties.get("outputs:surface.connect")?.value
              : undefined;
          const shader =
            typeof surface === "string"
              ? asset.prims.get(surface.split(".")[0])
              : undefined;
          const input = (k: string) =>
            shader?.properties.get("inputs:" + k)?.value;
          const rgb = usdNumbers(
              input("diffuseColor") ??
                (shader ? [0.18, 0.18, 0.18] : [1, 1, 1]),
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
          });
          if (shader) shaders.set(material, shader);
          const mesh = new Mesh(geom, material);
          meshes.push(mesh);
          mesh.name = prim.name;
          node.add(mesh);
        } catch (error) {
          geom.dispose();
          throw error;
        }
      }
    for (const child of prim.children)
      visit(child, node, world, materialPath, childLocked);
  }
  try {
    for (const prim of asset.roots)
      visit(prim, scene, new Matrix4(), undefined, false);
  } catch (error) {
    dispose();
    throw error;
  }
  return { scene, nodes, meshes, cameras, lights, shaders, dispose };
}
