import {
  readColladaSkins,
  type ColladaSkin,
  type ColladaSkinInstance,
} from "./collada-skin.js";
import { readColladaMorphs, type ColladaMorph } from "./collada-morph.js";
import {
  readColladaOptics,
  type ColladaCamera,
  type ColladaLight,
} from "./collada-optics.js";
import type { ColladaMeshDraw } from "./collada-draw.js";
import {
  type Element,
  children,
  local,
  numbers,
  reject,
} from "./collada-xml.js";
import type { ModelBudget } from "./model-package.js";
import { multiplyModelMatrices } from "./model-matrix.js";

/** Material symbols bind independently for every geometry instance. */
export interface ColladaGeometryInstance {
  geometry: string;
  materials: ReadonlyMap<string, string>;
}
/** Local column-major transform in the document's authored coordinates. */
export interface ColladaSceneNode {
  id?: string;
  name?: string;
  sid?: string;
  joint: boolean;
  matrix: Float32Array;
  cameras: ColladaCamera[];
  lights: ColladaLight[];
  skins: ColladaSkinInstance[];
  morphs: ColladaMorph[];
  geometries: ColladaGeometryInstance[];
  children: ColladaSceneNode[];
}
/** Selected hierarchy, document units and shared geometry library. */
export interface ColladaScene {
  cameras: ReadonlyMap<string, ColladaCamera>;
  lights: ReadonlyMap<string, ColladaLight>;
  skins: ReadonlyMap<string, ColladaSkin>;
  morphs: ReadonlyMap<string, ColladaMorph>;
  scene: string;
  metersPerUnit: number;
  upAxis: "X_UP" | "Y_UP" | "Z_UP";
  nodes: ColladaSceneNode[];
  draws: ColladaMeshDraw[];
}
function identity() {
  return Float32Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1);
}
function normalized(x: number, y: number, z: number): number[] {
  const length = Math.hypot(x, y, z);
  if (!length) reject("Degenerate COLLADA look-at axes.");
  return [x / length, y / length, z / length];
}
function cross(a: number[], b: number[]) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}
function transform(el: Element, budget: ModelBudget) {
  const v = numbers(el, budget),
    m = identity();
  if (el.name === "lookat") {
    if (v.length !== 9) reject("Invalid COLLADA look-at length.");
    const back = normalized(v[0] - v[3], v[1] - v[4], v[2] - v[5]);
    const right = cross(v.slice(6), back);
    const x = normalized(right[0], right[1], right[2]);
    m.set(x);
    m.set(cross(back, x), 4);
    m.set(back, 8);
    m.set(v.slice(0, 3), 12);
    return m;
  }
  if (v.length !== (el.name === "matrix" ? 16 : el.name === "rotate" ? 4 : 3))
    reject("Invalid COLLADA transform length.");
  if (el.name === "matrix") {
    for (let i = 0; i < 16; i++) m[(i % 4) * 4 + (i >> 2)] = v[i];
  } else if (el.name === "translate") m.set(v, 12);
  else if (el.name === "scale") {
    m[0] = v[0];
    m[5] = v[1];
    m[10] = v[2];
  } else {
    if (v[3] === 0) return m;
    const length = Math.hypot(v[0], v[1], v[2]);
    if (!length) reject("Invalid COLLADA rotation axis.");
    const x = v[0] / length,
      y = v[1] / length,
      z = v[2] / length,
      angle = (v[3] * Math.PI) / 180,
      c = Math.cos(angle),
      s = Math.sin(angle),
      t = 1 - c;
    m.set([
      x * x * t + c,
      y * x * t + z * s,
      z * x * t - y * s,
      0,
      x * y * t - z * s,
      y * y * t + c,
      z * y * t + x * s,
      0,
      x * z * t + y * s,
      y * z * t - x * s,
      z * z * t + c,
      0,
    ]);
  }
  return m;
}
function bindings(part: Element, budget: ModelBudget) {
  const materials = new Map<string, string>();
  for (const binding of children(part, "bind_material")
    .flatMap((b) => children(b, "technique_common"))
    .flatMap((b) => children(b, "instance_material"))) {
    budget.take(64);
    materials.set(binding.attrs.symbol, local(binding.attrs.target));
  }
  return materials;
}
/** Instantiate the active visual scene and resolve its shared asset libraries. */
export function buildVisualScene(
  root: Element,
  draws: ColladaMeshDraw[],
  budget: ModelBudget,
  positions: Map<string, Float32Array>,
): ColladaScene {
  const asset = children(root, "asset")[0];
  const metersPerUnit = Number(
    asset?.children.find((e) => e.name === "unit")?.attrs.meter ?? 1,
  );
  const upAxis =
    asset?.children.find((e) => e.name === "up_axis")?.text.trim() ?? "Y_UP";
  if (
    !Number.isFinite(metersPerUnit) ||
    metersPerUnit <= 0 ||
    !(upAxis === "X_UP" || upAxis === "Y_UP" || upAxis === "Z_UP")
  )
    reject("Invalid COLLADA coordinate system.");
  const selected = children(root, "scene")[0]?.children.find(
    (e) => e.name === "instance_visual_scene",
  );
  const scene = local(selected?.attrs.url);
  const scenes = children(root, "library_visual_scenes").flatMap((lib) =>
    children(lib, "visual_scene"),
  );
  const active = scenes.find((s) => s.attrs.id === scene);
  if (!active) reject("Unknown COLLADA visual scene.");
  const definitions = new Map<string, Element>();
  function register(el: Element) {
    if (el.name === "node" && el.attrs.id) {
      if (definitions.has(el.attrs.id)) reject("Duplicate COLLADA node ID.");
      definitions.set(el.attrs.id, el);
    }
    for (const child of el.children) if (child.name === "node") register(child);
  }
  for (const container of [...scenes, ...children(root, "library_nodes")])
    register(container);
  const morphs = readColladaMorphs(root, positions, budget);
  const skins = readColladaSkins(root, positions, morphs, budget);
  const optics = readColladaOptics(root, budget);
  const ancestors = new Set<Element>();
  function instantiate(el: Element): ColladaSceneNode {
    if (ancestors.has(el) || ancestors.size >= 128)
      reject("Cyclic or oversized COLLADA node hierarchy.");
    budget.take(256);
    ancestors.add(el);
    const node: ColladaSceneNode = {
      id: el.attrs.id,
      sid: el.attrs.sid,
      name: el.attrs.name,
      joint: el.attrs.type === "JOINT",
      matrix: identity(),
      geometries: [],
      morphs: [],
      skins: [],
      cameras: [],
      lights: [],
      children: [],
    };
    for (const part of el.children) {
      if (
        ["matrix", "translate", "scale", "rotate", "lookat"].includes(part.name)
      )
        node.matrix = multiplyModelMatrices(
          node.matrix,
          transform(part, budget),
          () => reject("COLLADA transform overflow."),
        );
      else if (part.name === "skew")
        reject("Unsupported COLLADA node transform.");
      else if (part.name === "node") node.children.push(instantiate(part));
      else if (part.name === "instance_node") {
        const target = definitions.get(local(part.attrs.url));
        if (!target) reject("Unknown COLLADA instance node.");
        node.children.push(instantiate(target));
      } else if (part.name === "instance_controller") {
        const m = morphs.get(local(part.attrs.url));
        const skin = skins.get(local(part.attrs.url));
        if (skin) {
          budget.take(64);
          node.skins.push({
            skin,
            skeletons: children(part, "skeleton").map((e) =>
              local(e.text.trim()),
            ),
            materials: bindings(part, budget),
          });
        } else if (m) {
          budget.take(8);
          node.morphs.push(m);
        }
      } else if (part.name === "instance_light") {
        const light = optics.lights.get(local(part.attrs.url));
        if (!light) reject("Unknown COLLADA light.");
        budget.take(8);
        node.lights.push(light);
      } else if (part.name === "instance_camera") {
        const camera = optics.cameras.get(local(part.attrs.url));
        if (!camera) reject("Unknown COLLADA camera.");
        budget.take(8);
        node.cameras.push(camera);
      } else if (part.name === "instance_geometry") {
        const materials = bindings(part, budget);
        budget.take(64);
        node.geometries.push({ geometry: local(part.attrs.url), materials });
      }
    }
    ancestors.delete(el);
    return node;
  }
  return {
    ...optics,
    morphs,
    skins,
    scene,
    metersPerUnit,
    upAxis,
    nodes: children(active, "node").map(instantiate),
    draws,
  };
}
