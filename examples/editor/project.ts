import { layerMask, maxLayers, validateLayers } from "./clip-layers.js";
import { checkCurves } from "./transform-curves.js";
import { hasPaint, restoreAppearance } from "./motion.js";
import { readMaterial, materialImageBytes } from "./material-options.js";
import { validateGeometry } from "./primitives.js";
import {
  kinds,
  initialSettings,
  type ClipRange,
  type EditorSettings,
  type MeshData,
  type Item,
  type Keyframe,
  type Kind,
  type Vec,
} from "./types.js";

/** Editable project data shared by the scene session and JSON file format. */
export interface Project {
  name: string;
  items: Item[];
  settings?: EditorSettings;
}

/** Versioned browser storage key for the most recent autosave. */
export const storageKey = "fourJS.scene-editor.v1";

/** Maximum project file size accepted by the file picker and drop handler. */
export const maxBytes = 64 * 1024 * 1024;
const format = "fourJS.scene-editor";
const invalid = "Choose a fourJS editor project saved as JSON.";

/** Generate a local ID even on HTTP origins without the secure-context UUID API. */
export function newId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  return Array.from(
    bytes,
    (byte, i) =>
      ([4, 6, 8, 10].includes(i) ? "-" : "") +
      byte.toString(16).padStart(2, "0"),
  ).join("");
}

/** Create a visible item with a fresh ID, zero rotation and unit scale. */
export function object(
  kind: Kind,
  position: Vec,
  color = "#8054e8",
  roughness = 0.4,
  metalness = 0.15,
): Item {
  return {
    id: newId(),
    ...(kind === "Group" || kind.endsWith(" Camera") || kind.endsWith(" Light")
      ? {}
      : { geometryId: newId(), materialId: newId() }),
    kind,
    name: kind,
    position,
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
    visible: true,
    color,
    roughness,
    metalness,
  };
}

/** Build the Lunar Rover starter project with independently editable assemblies. */
export function sample(): Project {
  return {
    name: "Lunar Rover",
    items: [
      object("Body", [0, 1.25, 0]),
      object("Cabin", [0, 2.25, 0.2], "#faf8f4", 0.35, 0.1),
      object("Wheels", [0, 0.69, 0], "#393847", 0.78, 0.04),
      object("Antenna", [0.55, 1.8, -1.1], "#ff9a18", 0.36, 0.12),
    ],
  };
}

/** Encode project data as versioned JSON for local storage or download. */
export function save(project: {
  name: string;
  items: readonly Item[];
  settings?: EditorSettings;
}): string {
  const data = JSON.stringify({
    format,
    version: 2,
    settings: project.settings,
    name: project.name,
    items: project.items.map((item) => {
      item = restoreAppearance(item);
      if (item.sampledWeights === undefined) return item;
      const { sampledWeights: _preview, ...authored } = item;
      return authored;
    }),
  });
  if (exceedsBudget(data))
    throw new RangeError(
      "Project exceeds 64 MiB. Undo or remove assets before saving.",
    );
  return data;
}

function exceedsBudget(data: string) {
  // Each UTF-16 unit takes at most three UTF-8 bytes. Avoid the extra copy for small edits.
  return (
    data.length > maxBytes ||
    (data.length > maxBytes / 3 &&
      new TextEncoder().encode(data).length > maxBytes)
  );
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw Error(invalid);
  return value as Record<string, unknown>;
}

function name(value: unknown): string {
  if (typeof value !== "string" || !value.trim() || value.length > 64)
    throw Error(invalid);
  return value.trim();
}

function numberIn(value: unknown, min: number, max: number): number {
  if (typeof value !== "number" || !(value >= min && value <= max))
    throw Error(invalid);
  return value;
}

function vector(value: unknown, min: number, max: number): Vec {
  if (!Array.isArray(value) || value.length !== 3) throw Error(invalid);
  return value.map((n) => numberIn(n, min, max)) as Vec;
}

type Rule =
  | readonly [number, number]
  | readonly string[]
  | "color"
  | "toggle"
  | "panorama"
  | "image"
  | "id";
const settingsRules = {
  orthographic: "toggle",
  background: "color",
  backgroundMode: ["color", "texture", "equirectangular"],
  backgroundColorSpace: ["none", "linear", "srgb"],
  backgroundBlur: [0, 1],
  backgroundRotation: [-180, 180],
  backgroundRotationX: [-180, 180],
  backgroundRotationZ: [-180, 180],
  backgroundIntensity: [0, 10],
  backgroundImage: "panorama",
  environment: [
    "studio",
    "none",
    "room",
    "outdoor",
    "background",
    "equirectangular",
  ],
  environmentImage: "panorama",
  environmentColorSpace: ["none", "linear", "srgb"],
  environmentIntensity: [0, 10],
  environmentRotation: [-180, 180],
  environmentRotationX: [-180, 180],
  environmentRotationZ: [-180, 180],
  shading: ["solid", "normals", "wireframe", "material", "realistic"],
  helpers: "toggle",
  lightHelpers: "toggle",
  skeletonHelpers: "toggle",
  cameraHelpers: "toggle",
  space: ["world", "local"],
  translationSnap: [0, 100],
  rotationSnap: [0, 360],
  scaleSnap: [0, 100],
  fog: ["none", "linear", "exp2"],
  fogColor: "color",
  fogNear: [0, 10000],
  fogFar: [0.001, 100000],
  fogDensity: [0, 10],
  exposure: [0, 10],
  shadows: "toggle",
  toneMapping: [
    "none",
    "linear",
    "reinhard",
    "cineon",
    "aces",
    "agx",
    "neutral",
  ],
  shadowResolution: ["256", "512", "1024", "2048"],
  duration: [0.1, 3600],
  timeScale: [-10, 10],
  loop: "toggle",
  editable: "toggle",
} as const satisfies Record<
  Exclude<keyof EditorSettings, "cameraId" | "clips" | "activeClip">,
  Rule
>;
const properties = {
  parentId: "id",
  geometryId: "id",
  materialId: "id",
  geometryName: "id",
  renderOrder: [-10000, 10000],
  castShadow: "toggle",
  receiveShadow: "toggle",
  frustumCulled: "toggle",
  showNormals: "toggle",
} as const satisfies Record<string, Rule>;

function subset(data: Record<string, unknown>, schema: Record<string, Rule>) {
  const result: Record<string, unknown> = {};
  for (const [key, rule] of Object.entries(schema)) {
    const value = data[key];
    if (value === undefined) continue;
    if (rule === "toggle") {
      if (typeof value !== "boolean") throw Error(invalid);
    } else if (rule === "color") {
      if (typeof value !== "string" || !/^#[a-f\d]{6}$/i.test(value))
        throw Error(invalid);
    } else if (rule === "panorama") {
      if (
        typeof value !== "string" ||
        value.length > 12 * 1024 * 1024 ||
        !/^data:image\/(?:png|jpeg|webp|vnd\.radiance|x-exr);base64,[a-z0-9+/]+=*$/i.test(
          value,
        )
      )
        throw Error(invalid);
    } else if (rule === "image") {
      if (
        typeof value !== "string" ||
        value.length > 4 * 1024 * 1024 ||
        !/^data:image\/(?:png|jpeg|webp);base64,[a-z0-9+/]+=*$/i.test(value)
      )
        throw Error(invalid);
    } else if (rule === "id") {
      result[key] = name(value);
      continue;
    } else if (typeof rule[0] === "number") {
      numberIn(value, rule[0], Number(rule[1]));
    } else if (!rule.some((option) => option === value)) throw Error(invalid);
    result[key] = value;
  }
  return result;
}

function readMesh(value: unknown): MeshData {
  const buffer = record(value);
  const mode = buffer.mode ?? "triangles";
  if (mode !== "triangles" && mode !== "points" && mode !== "lines")
    throw Error(invalid);
  function data(input: unknown, length?: number) {
    if (
      !Array.isArray(input) ||
      !input.length ||
      input.length > 4_000_000 ||
      (length !== undefined && input.length !== length) ||
      !input.every((n) => typeof n === "number" && Math.abs(n) <= 1e9)
    )
      throw Error(invalid);
    return input as number[];
  }
  const positions = data(buffer.positions);
  const count = positions.length / 3;
  if (!Number.isInteger(count) || count > 1_000_000) throw Error(invalid);
  const mesh: MeshData = { positions, mode };
  if (buffer.indices !== undefined) {
    mesh.indices = data(buffer.indices);
    if (mesh.indices.some((i) => !Number.isInteger(i) || i < 0 || i >= count))
      throw Error(invalid);
  }
  if (
    (mesh.indices?.length ?? count) %
      (mode === "triangles" ? 3 : mode === "lines" ? 2 : 1) !==
    0
  )
    throw Error(invalid);
  if (buffer.normals !== undefined)
    mesh.normals = data(buffer.normals, count * 3);
  if (buffer.tangents !== undefined)
    mesh.tangents = data(buffer.tangents, count * 4);
  if (buffer.uvs !== undefined) mesh.uvs = data(buffer.uvs, count * 2);
  if (buffer.uvs1 !== undefined) mesh.uvs1 = data(buffer.uvs1, count * 2);
  if (buffer.colors !== undefined) {
    const values = data(buffer.colors);
    if (values.length !== count * 3 && values.length !== count * 4)
      throw Error(invalid);
    mesh.colors = values;
  }
  if (buffer.morphs !== undefined) {
    if (
      !Array.isArray(buffer.morphs) ||
      !buffer.morphs.length ||
      buffer.morphs.length > 4
    )
      throw Error(invalid);
    mesh.morphs = buffer.morphs.map((value: unknown) => {
      const target = record(value);
      if (
        (target.normals !== undefined && !mesh.normals) ||
        (target.tangents !== undefined && !mesh.tangents)
      )
        throw Error(invalid);
      return {
        name: name(target.name),
        weight: numberIn(target.weight, -10, 10),
        positions: data(target.positions, count * 3),
        normals:
          target.normals === undefined
            ? undefined
            : data(target.normals, count * 3),
        tangents:
          target.tangents === undefined
            ? undefined
            : data(target.tangents, count * 3),
      };
    });
  }
  if (buffer.skin !== undefined) {
    const skin = record(buffer.skin);
    if (
      !Array.isArray(skin.bones) ||
      !skin.bones.length ||
      skin.bones.length > 256
    )
      throw Error(invalid);
    const bones = skin.bones.map(name);
    if (new Set(bones).size !== bones.length)
      throw Error("A skeleton cannot contain a repeated bone.");
    const joints = data(skin.joints, count * 4);
    const weights = data(skin.weights, count * 4);
    if (
      joints.some((i) => !Number.isInteger(i) || i < 0 || i >= bones.length) ||
      weights.some((w) => w < 0 || w > 1)
    )
      throw Error("Invalid joint index or skin weight.");
    for (let i = 0; i < weights.length; i += 4) {
      if (
        Math.abs(
          weights[i] + weights[i + 1] + weights[i + 2] + weights[i + 3] - 1,
        ) > 0.01
      )
        throw Error("Skin weights must sum to one per vertex.");
    }
    mesh.skin = {
      bones,
      joints,
      weights,
      inverseBindMatrices: data(skin.inverseBindMatrices, bones.length * 16),
    };
  }
  return mesh;
}

// Only a nonempty, strictly increasing proper subset can describe a mixed
// channel. The existing "step" spelling remains canonical for a complete hold.
function readHold(value: unknown, width: number) {
  if (value === "step") return "step" as const;
  if (!Array.isArray(value) || !value.length || value.length >= width)
    throw Error(invalid);
  const slots: number[] = [];
  for (const candidate of value) {
    const axis = numberIn(candidate, (slots.at(-1) ?? -1) + 1, width - 1);
    if (!Number.isInteger(axis)) throw Error(invalid);
    slots.push(axis);
  }
  return slots;
}

function transform(input: Record<string, unknown>) {
  return {
    position: vector(input.position, -10000, 10000),
    rotation: vector(input.rotation, -36000, 36000),
    scale: vector(input.scale, 0.001, 1000),
  };
}

/** Check the typed shape, parameter ranges and local resources of one node. */
export function readItem(value: unknown): Item {
  const input = record(value);
  const kind = kinds.find((k) => k === input.kind);
  const { visible, color } = input;
  if (
    !kind ||
    typeof visible !== "boolean" ||
    typeof color !== "string" ||
    !/^#[a-f\d]{6}$/i.test(color)
  )
    throw Error(invalid);
  const item: Item = {
    id: name(input.id),
    kind,
    name: name(input.name),
    visible,
    color,
    ...transform(input),
    metalness: numberIn(input.metalness, 0, 1),
    roughness: numberIn(input.roughness, 0, 1),
    ...subset(input, properties),
    ...readMaterial(input),
  };
  if (input.bone !== undefined) {
    if (kind !== "Group" || typeof input.bone !== "boolean")
      throw Error(invalid);
    item.bone = input.bone;
  }
  if (input.userData !== undefined) {
    item.userData = record(input.userData);
    if (JSON.stringify(item.userData).length > 65536) throw Error(invalid);
  }
  if (input.geometryData !== undefined) {
    item.geometryData = record(input.geometryData);
    if (JSON.stringify(item.geometryData).length > 65536) throw Error(invalid);
  }
  if (input.geometry !== undefined) {
    item.geometry = record(input.geometry) as NonNullable<Item["geometry"]>;
    if (JSON.stringify(item.geometry).length > 8192) throw Error(invalid);
  }
  if (kind === "Mesh") item.mesh = readMesh(input.mesh);
  if (input.light !== undefined)
    item.light = subset(record(input.light), {
      intensity: [0, 10000],
      distance: [0, 10000],
      decay: [0, 10],
      angle: [0.1, 90],
      penumbra: [0, 1],
      groundColor: "color",
      shadowIntensity: [0, 1],
      shadowBias: [-1, 1],
      shadowNormalBias: [0, 100],
      shadowRadius: [0, 64],
    });
  if (input.camera !== undefined) {
    item.camera = subset(record(input.camera), {
      near: [0.001, 1000],
      far: [0.01, 100000],
      fov: [1, 179],
      zoom: [0.01, 100],
      size: [0.01, 10000],
      customFrustum: "toggle",
      left: [-10000, 10000],
      right: [-10000, 10000],
      top: [-10000, 10000],
      bottom: [-10000, 10000],
    });
    const { left = -3, right = 3, top = 3, bottom = -3 } = item.camera;
    if (right - left < 0.001 || top - bottom < 0.001)
      throw Error("The camera frustum must have positive width and height.");
    if ((item.camera.near ?? 0.1) >= (item.camera.far ?? 1000))
      throw Error("Camera far must be greater than near.");
  }
  if (input.keyframes !== undefined) {
    if (!Array.isArray(input.keyframes) || input.keyframes.length > 2000)
      throw Error(invalid);
    let last = -1;
    let layout: string | undefined;
    item.keyframes = input.keyframes.map((frame: unknown) => {
      const raw = record(frame);
      const time = numberIn(raw.time, 0, 3600);
      if (time <= last) throw Error(invalid);
      last = time;
      const frameData: Keyframe = { time, ...transform(raw) };
      if (raw.tangents !== undefined) {
        const entries = Object.entries(record(raw.tangents));
        if (!entries.length) throw Error(invalid);
        frameData.tangents = {};
        for (const [key, sides] of entries) {
          if (key !== "position" && key !== "scale") throw Error(invalid);
          const pair = Object.entries(record(sides));
          if (!pair.length) throw Error(invalid);
          frameData.tangents[key] = {};
          for (const [side, value] of pair) {
            if (side !== "in" && side !== "out") throw Error(invalid);
            frameData.tangents[key][side] = vector(
              value,
              -Number.MAX_VALUE,
              Number.MAX_VALUE,
            );
          }
        }
      }
      const keys = raw.appearance === undefined ? {} : record(raw.appearance);
      const values: NonNullable<Keyframe["appearance"]> = {};
      if (keys.visible !== undefined) {
        if (typeof keys.visible !== "boolean") throw Error(invalid);
        values.visible = keys.visible;
      }
      if (
        (keys.color !== undefined || keys.opacity !== undefined) &&
        !hasPaint(item)
      )
        throw Error(invalid);
      if (keys.opacity !== undefined)
        values.opacity = numberIn(keys.opacity, 0, 1);
      if (keys.color !== undefined) values.color = vector(keys.color, 0, 1);
      const channels = Object.keys(values).join(",");
      if (raw.appearance !== undefined) {
        if (
          !channels ||
          Object.keys(values).length !== Object.keys(keys).length
        )
          throw Error(invalid);
        frameData.appearance = values;
      }
      layout ??= channels;
      if (layout !== channels) throw Error(invalid);
      if (raw.interpolation !== undefined) {
        const modes = record(raw.interpolation);
        frameData.interpolation = {};
        for (const [key, value] of Object.entries(modes)) {
          if (
            (key === "opacity" || key === "color") &&
            value === "step" &&
            values[key] !== undefined
          ) {
            frameData.interpolation[key] = value;
          } else if (key === "rotation" && value === "spherical") {
            frameData.interpolation.rotation = value;
          } else if (
            key === "position" ||
            key === "rotation" ||
            key === "scale" ||
            key === "weights"
          ) {
            const width =
              key === "weights" ? (item.mesh?.morphs?.length ?? 0) : 3;
            frameData.interpolation[key] = readHold(value, width);
          } else throw Error(invalid);
        }
      }
      if (raw.weights === undefined) return frameData;
      if (
        !Array.isArray(raw.weights) ||
        raw.weights.length !== item.mesh?.morphs?.length
      )
        throw Error(invalid);
      return {
        ...frameData,
        weights: raw.weights.map((weight) => numberIn(weight, -10, 10)),
      };
    });
    checkCurves(item.keyframes);
  }
  if (input.scripts !== undefined) {
    if (!Array.isArray(input.scripts) || input.scripts.length > 8)
      throw Error(invalid);
    item.scripts = input.scripts.map((entry: unknown) => {
      const { name: label, source } = record(entry);
      if (typeof source !== "string" || source.length > 65536)
        throw Error(invalid);
      return { name: name(label), source };
    });
  }
  return item;
}

/** Enforce budgets and an acyclic, fully resolved parent graph before mesh allocation. */
export function checkCapacity(items: readonly Item[]): void {
  const byId = new Map(items.map((it) => [it.id, it]));
  if (byId.size !== items.length) throw Error(invalid);
  let weight = 0,
    vertices = 0,
    indices = 0,
    frames = 0,
    images = 0;
  for (const it of items) {
    weight += ["Wheels", "Body", "Cabin", "Antenna", "Text"].includes(it.kind)
      ? 16
      : 1;
    vertices +=
      ((it.mesh?.positions.length ?? 0) / 3) *
      (1 + (it.mesh?.morphs?.length ?? 0));
    indices += it.mesh?.indices?.length ?? 0;
    frames += it.keyframes?.length ?? 0;
    images += materialImageBytes(it);
    if (it.surface?.sampling) {
      if (
        it.kind === "Sprite" ||
        (it.mesh?.mode && it.mesh.mode !== "triangles")
      )
        throw Error("Texture coordinates require a triangle surface.");
      if (
        !it.mesh?.uvs1 &&
        Object.values(it.surface.sampling).some(
          (binding) => binding.channel === 1,
        )
      )
        throw Error(
          "This material needs UV1. Unwrap UV1 or switch its texture maps to UV0.",
        );
    }
    if (it.mesh?.skin?.bones.some((id) => !byId.get(id)?.bone))
      throw Error("This mesh needs a missing bone. Keep the rig together.");
    let parent = it.parentId;
    for (let depth = 0; parent; depth++) {
      const next = byId.get(parent);
      if (!next || parent === it.id || depth >= 64)
        throw Error("Invalid or excessively deep object hierarchy.");
      parent = next.parentId;
    }
  }
  if (
    weight > 256 ||
    vertices > 1_000_000 ||
    indices > 3_000_000 ||
    frames > 20000 ||
    images > 24 * 1024 * 1024
  )
    throw Error("Scene exceeds the object, mesh, animation or texture budget.");
}

/** Validate a version one or two project before replacing the active scene. */
export function load(source: string): Project {
  if (exceedsBudget(source))
    throw Error("Project files must be 64 MiB or smaller.");
  const doc = record(JSON.parse(source));
  if (
    doc.format !== format ||
    (doc.version !== 1 && doc.version !== 2) ||
    !Array.isArray(doc.items) ||
    doc.items.length > 256
  )
    throw Error(invalid);
  const items = doc.items.map(readItem);
  checkCapacity(items);
  for (const item of items)
    if (item.geometry) validateGeometry(item.kind, item.geometry);
  const raw = record(doc.settings ?? {});
  const settings: EditorSettings = {
    ...initialSettings,
    ...subset(raw, settingsRules),
  };
  if (raw.clips !== undefined) {
    if (!Array.isArray(raw.clips) || raw.clips.length > 64)
      throw Error(invalid);
    const seen = new Set<string>();
    settings.clips = raw.clips.map((entry: unknown) => {
      const clip = record(entry);
      const start = numberIn(clip.start, 0, settings.duration);
      const end = numberIn(clip.end, 0, settings.duration);
      if (
        start >= end ||
        typeof clip.name !== "string" ||
        !clip.name ||
        clip.name.length > 128 ||
        clip.name.trim() !== clip.name ||
        seen.has(clip.name)
      )
        throw Error(invalid);
      seen.add(clip.name);
      const value: ClipRange = { name: clip.name, start, end };
      if (clip.layers !== undefined) {
        if (!Array.isArray(clip.layers) || clip.layers.length > maxLayers)
          throw Error(invalid);
        value.layers = clip.layers.map((entry: unknown) => {
          const layer = record(entry);
          if (
            typeof layer.source !== "string" ||
            Object.keys(layer).length !==
              5 +
                Number("targetId" in layer) +
                Number("targetIds" in layer) +
                Number("includeDescendants" in layer) +
                Number("additive" in layer) ||
            ("additive" in layer && layer.additive !== true)
          )
            throw Error(invalid);
          return {
            source: layer.source,
            ...layerMask(layer),
            ...(layer.additive === true && { additive: true as const }),
            from: numberIn(layer.from, 0, 1),
            to: numberIn(layer.to, 0, 1),
            startWeight: numberIn(layer.startWeight, 0, 1),
            endWeight: numberIn(layer.endWeight, 0, 1),
          };
        });
      }
      if (clip.layersMuted !== undefined) {
        if (!value.layers || typeof clip.layersMuted !== "boolean")
          throw Error(invalid);
        value.layersMuted = clip.layersMuted;
      }
      return value;
    });
    for (const clip of settings.clips)
      if (clip.layers) validateLayers(settings.clips, clip.name, clip.layers);
  }
  if (raw.activeClip !== undefined) {
    if (
      typeof raw.activeClip !== "string" ||
      !settings.clips?.some((clip) => clip.name === raw.activeClip)
    )
      throw Error(invalid);
    settings.activeClip = raw.activeClip;
  }
  if (raw.backgroundMode === undefined && raw.backgroundImage)
    settings.backgroundMode = "texture";
  if (
    raw.cameraId != null &&
    items.some(
      (item) => item.id === raw.cameraId && item.kind.endsWith(" Camera"),
    )
  )
    settings.cameraId = name(raw.cameraId);
  if (settings.fogFar <= settings.fogNear)
    throw Error("Fog far must be greater than near.");
  return { name: name(doc.name), items, settings };
}
