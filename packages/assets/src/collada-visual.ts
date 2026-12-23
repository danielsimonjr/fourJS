import { readColladaKinematics } from "./collada-kinematics.js";
import {
  readColladaSkins,
  type ColladaSkin,
  type ColladaSkinInstance,
} from "./collada-skin.js";
import {
  readColladaMaterials,
  type ColladaMaterial,
} from "./collada-material.js";
import {
  readColladaAnimations,
  sampleColladaTrack,
  type ColladaAnimationClip,
} from "./collada-animation.js";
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
  integer,
  numbers,
  reject,
} from "./collada-xml.js";
import type { ModelBudget } from "./model-package.js";
import { multiplyModelMatrices } from "./model-matrix.js";

/** Material symbols bind independently for every geometry instance. */
export interface ColladaGeometryInstance {
  morph?: ColladaMorph;
  skin?: ColladaSkinInstance;
  geometry: string;
  materials: ReadonlyMap<string, string>;
  /** Texture-coordinate semantic to UV set for each bound material symbol. */
  textureCoordinates: ReadonlyMap<string, ReadonlyMap<string, number>>;
}
/** Local column-major transform in the document's authored coordinates. */
export interface ColladaSceneNode {
  transforms: { kind: string; sid?: string; values: readonly number[] }[];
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
  kinematics?: ReturnType<typeof readColladaKinematics>;
  materials: ReadonlyMap<string, ColladaMaterial>;
  animations: readonly ColladaAnimationClip[];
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
  if (!length) reject("Degenerate COLLADA transform axis.");
  return [x / length, y / length, z / length];
}
function cross(a: number[], b: number[]) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}
function transform(kind: string, v: readonly number[]) {
  const m = identity();
  if (kind === "skew") {
    if (v.length !== 7) reject("Invalid COLLADA skew length.");
    const direction = normalized(v[1], v[2], v[3]);
    const displacement = normalized(v[4], v[5], v[6]);
    const degrees = v[0] % 180;
    if (Math.abs(degrees) === 90) reject("Undefined COLLADA skew angle.");
    const slope = Math.tan((degrees * Math.PI) / 180);
    // Displace a point along the second axis by its projection on the first.
    for (let col = 0; col < 3; col++)
      for (let row = 0; row < 3; row++)
        m[col * 4 + row] += slope * direction[col] * displacement[row];
    return m;
  }
  if (kind === "lookat") {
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
  if (v.length !== (kind === "matrix" ? 16 : kind === "rotate" ? 4 : 3))
    reject("Invalid COLLADA transform length.");
  if (kind === "matrix") {
    for (let i = 0; i < 16; i++) m[(i % 4) * 4 + (i >> 2)] = v[i];
  } else if (kind === "translate") m.set(v, 12);
  else if (kind === "scale") {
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
      transforms: [],
      geometries: [],
      morphs: [],
      skins: [],
      cameras: [],
      lights: [],
      children: [],
    };
    for (const part of el.children) {
      if (
        ["matrix", "translate", "scale", "rotate", "lookat", "skew"].includes(
          part.name,
        )
      ) {
        const values = numbers(part, budget);
        node.transforms.push({ kind: part.name, sid: part.attrs.sid, values });
        node.matrix = multiplyModelMatrices(
          node.matrix,
          transform(part.name, values),
          () => reject("COLLADA transform overflow."),
        );
      } else if (part.name === "node") node.children.push(instantiate(part));
      else if (part.name === "instance_node") {
        const target = definitions.get(local(part.attrs.url));
        if (!target) reject("Unknown COLLADA instance node.");
        node.children.push(instantiate(target));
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
      } else if (
        part.name === "instance_geometry" ||
        part.name === "instance_controller"
      ) {
        const id = local(part.attrs.url);
        const morph =
          part.name === "instance_controller" ? morphs.get(id) : undefined;
        const skin =
          part.name === "instance_controller" ? skins.get(id) : undefined;
        if (part.name === "instance_controller" && !morph && !skin) continue;
        if (morph) node.morphs.push(morph);
        const materials = new Map<string, string>();
        const textureCoordinates = new Map<string, Map<string, number>>();
        for (const binding of children(part, "bind_material")
          .flatMap((b) => children(b, "technique_common"))
          .flatMap((b) => children(b, "instance_material"))) {
          budget.take(64);
          materials.set(binding.attrs.symbol, local(binding.attrs.target));
          const sets = new Map<string, number>();
          for (const input of children(binding, "bind_vertex_input")) {
            if (input.attrs.input_semantic !== "TEXCOORD") continue;
            if (!input.attrs.semantic)
              reject("Missing COLLADA texture coordinate binding.");
            sets.set(
              input.attrs.semantic,
              integer(input.attrs.input_set ?? "0"),
            );
          }
          if (sets.size) textureCoordinates.set(binding.attrs.symbol, sets);
        }
        budget.take(64);
        const skinInstance = skin && {
          skin,
          skeletons: children(part, "skeleton").map((e) =>
            local(e.text.trim()),
          ),
          materials,
        };
        if (skinInstance) node.skins.push(skinInstance);
        node.geometries.push({
          geometry: skin?.geometry ?? morph?.geometry ?? id,
          skin: skinInstance,
          morph,
          materials,
          textureCoordinates,
        });
      }
    }
    ancestors.delete(el);
    return node;
  }
  return {
    kinematics: readColladaKinematics(root, budget),
    animations: readColladaAnimations(root, budget),
    materials: readColladaMaterials(root, budget),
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

/** Applies targeted transforms at document time. Returns the number of updated node instances. */
export function applyColladaTransformAnimation(
  scene: ColladaScene,
  clip: ColladaAnimationClip,
  time: number,
): number {
  if (!Number.isFinite(time))
    throw new RangeError("Animation time must be finite.");
  // Node ID, then transform SID: a node may carry many transforms and many
  // channels, and each transform only needs the channels that name it.
  const channels = new Map<
    string,
    Map<
      string,
      {
        sid: string;
        member?: string;
        row?: string;
        column?: string;
        value: Float32Array;
      }[]
    >
  >();
  for (const track of clip.tracks) {
    const match =
      /^([^/]+)\/([^/(.]+)(?:\.(X|Y|Z|ANGLE)|\((\d+)\)(?:\((\d+)\))?)?$/.exec(
        track.target,
      );
    if (!match) continue;
    let bySid = channels.get(match[1]);
    if (!bySid) channels.set(match[1], (bySid = new Map()));
    let entries = bySid.get(match[2]);
    if (!entries) bySid.set(match[2], (entries = []));
    entries.push({
      sid: match[2],
      member: match[3],
      row: match[4],
      column: match[5],
      value: sampleColladaTrack(track, time),
    });
  }
  const matrices = new Map<ColladaSceneNode, Float32Array>();
  function visit(node: ColladaSceneNode) {
    const tracks = node.id ? channels.get(node.id) : undefined;
    if (
      tracks &&
      node.transforms.some((op) => op.sid !== undefined && tracks.has(op.sid))
    ) {
      let local: Float32Array = identity();
      for (const op of node.transforms) {
        const v = op.values.slice();
        for (const t of (op.sid !== undefined && tracks.get(op.sid)) || []) {
          let component: number | undefined;
          if (t.member)
            component =
              op.kind === "skew" && t.member === "ANGLE"
                ? 0
                : ["X", "Y", "Z", "ANGLE"].indexOf(t.member);
          else if (t.row !== undefined) {
            const row = Number(t.row);
            if (t.column !== undefined) {
              const column = Number(t.column);
              if (op.kind !== "matrix" || row >= 4 || column >= 4)
                reject("Invalid COLLADA matrix animation target.");
              component = row * 4 + column;
            } else component = row;
          }
          if (component === undefined) {
            if (t.value.length !== v.length)
              reject("Incompatible COLLADA animation target width.");
            for (let i = 0; i < v.length; i++) v[i] = t.value[i];
          } else {
            if (t.value.length !== 1 || component >= v.length)
              reject("Invalid COLLADA animation component.");
            v[component] = t.value[0];
          }
        }
        local = multiplyModelMatrices(local, transform(op.kind, v), () =>
          reject("COLLADA transform overflow."),
        );
      }
      matrices.set(node, local);
    }
    node.children.forEach(visit);
  }
  scene.nodes.forEach(visit);
  for (const [node, matrix] of matrices) node.matrix.set(matrix);
  return matrices.size;
}

/** Compose an ordered visual transform stack with per-operation joint overrides. */
export function composeColladaJointMatrix(
  node: ColladaSceneNode,
  overrides: ReadonlyMap<string, readonly number[]>,
): Float32Array {
  let result: Float32Array = identity();
  for (const op of node.transforms) {
    const values = op.sid ? (overrides.get(op.sid) ?? op.values) : op.values;
    result = multiplyModelMatrices(result, transform(op.kind, values), () =>
      reject("COLLADA joint transform overflow."),
    );
  }
  return result;
}
