import type { ColladaMeshDraw } from "./collada-mesh.js";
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
  geometries: ColladaGeometryInstance[];
  children: ColladaSceneNode[];
}
/** Selected hierarchy, document units and shared geometry library. */
export interface ColladaScene {
  scene: string;
  metersPerUnit: number;
  upAxis: "X_UP" | "Y_UP" | "Z_UP";
  nodes: ColladaSceneNode[];
  draws: ColladaMeshDraw[];
}
function identity() {
  return Float32Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1);
}
function transform(el: Element, budget: ModelBudget) {
  const v = numbers(el, budget),
    m = identity();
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
export function buildVisualScene(
  root: Element,
  draws: ColladaMeshDraw[],
  budget: ModelBudget,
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
      children: [],
    };
    for (const part of el.children) {
      if (["matrix", "translate", "scale", "rotate"].includes(part.name))
        node.matrix = multiplyModelMatrices(
          node.matrix,
          transform(part, budget),
          () => reject("COLLADA transform overflow."),
        );
      else if (part.name === "lookat" || part.name === "skew")
        reject("Unsupported COLLADA node transform.");
      else if (part.name === "node") node.children.push(instantiate(part));
      else if (part.name === "instance_node") {
        const target = definitions.get(local(part.attrs.url));
        if (!target) reject("Unknown COLLADA instance node.");
        node.children.push(instantiate(target));
      } else if (part.name === "instance_geometry") {
        const materials = new Map<string, string>();
        for (const binding of children(part, "bind_material")
          .flatMap((b) => children(b, "technique_common"))
          .flatMap((b) => children(b, "instance_material"))) {
          budget.take(64);
          materials.set(binding.attrs.symbol, local(binding.attrs.target));
        }
        budget.take(64);
        node.geometries.push({ geometry: local(part.attrs.url), materials });
      }
    }
    ancestors.delete(el);
    return node;
  }
  return {
    scene,
    metersPerUnit,
    upAxis,
    nodes: children(active, "node").map(instantiate),
    draws,
  };
}
