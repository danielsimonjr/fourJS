import { meshUV, readSampling, type Bindings } from "./texture-uv.js";
import { readNodeGraph } from "./node-graphs.js";
import type { Texture } from "fourJS/render";
import type { ShaderGraph, StandardMaterial } from "fourJS/materials";

/** Surface models implemented by the editor preview. */
export const materials = [
  "standard",
  "basic",
  "normal",
  "phong",
  "lambert",
  "physical",
  "toon",
  "matcap",
  "depth",
  "distance",
  "shadow",
  "node",
] as const;
/** Supported fourJS blend operations. */
export const blends = ["normal", "additive", "multiply", "screen"] as const;
/** Display styles for imported line segments. */
export const lineStyles = ["basic", "dashed"] as const;
/** Surface texture labels, keyed by their role in the lighting graph. */
export const mapSlots = {
  alpha: "Alpha",
  ao: "Ambient occlusion",
  light: "Light",
  emissive: "Emissive",
  roughness: "Roughness",
  metalness: "Metalness",
  normal: "Normal",
  bump: "Bump",
  displacement: "Displacement",
  specular: "Specular",
  environment: "Environment",
  clearcoat: "Clearcoat",
  clearcoatNormal: "Clearcoat normal",
  clearcoatRoughness: "Clearcoat roughness",
  sheenColor: "Sheen color",
  sheenRoughness: "Sheen roughness",
  iridescence: "Iridescence",
  iridescenceThickness: "Film thickness",
  transmission: "Transmission",
  thickness: "Thickness",
  gradient: "Gradient",
  matcap: "Matcap",
} as const;
/** Key for a local image in an advanced surface. */
export type MapSlot = keyof typeof mapSlots;

/** Slots that can be assigned from the texture library and the material inspector. */
export function textureSlots(
  model: MaterialFields["material"],
  mode?: "triangles" | "lines" | "points" | "sprite",
): ("texture" | MapSlot)[] {
  if (mode === "lines") return [];
  if (mode === "points" || mode === "sprite") return ["texture"];
  if (model === "node") return [];
  const physical = [
    "clearcoat",
    "sheen",
    "iridescence",
    "transmission",
    "thickness",
  ];
  const extras = (Object.keys(mapSlots) as MapSlot[]).filter((slot) => {
    if (slot === "gradient") return model === "toon";
    if (slot === "matcap") return model === "matcap";
    return (
      model === "physical" || !physical.some((key) => slot.startsWith(key))
    );
  });
  return ["texture", ...extras];
}
/** Label, default value and accepted range for each shader or render setting. */
export const materialNumbers = {
  emissiveIntensity: ["Emission strength", 1, 0, 20],
  alphaTest: ["Alpha test", 0, 0, 1],
  spriteRotation: ["Screen rotation (°)", 0, -36000, 36000],
  pointSize: ["Point size", 3, 0, 1000],
  dashSize: ["Dash size", 0.3, 0.0001, 10000],
  gapSize: ["Gap size", 0.15, 0, 10000],
  dashScale: ["Dash scale", 1, 0.0001, 10000],
  normalScale: ["Normal scale", 1, -10, 10],
  normalScaleY: ["Normal scale Y", 1, -10, 10],
  bumpScale: ["Bump scale", 1, -10, 10],
  displacementScale: ["Displacement", 1, -100, 100],
  displacementBias: ["Bias", 0, -100, 100],
  aoIntensity: ["Occlusion", 1, 0, 1],
  lightIntensity: ["Light strength", 1, 0, 20],
  shininess: ["Shininess", 30, 0, 1000],
  specularIntensity: ["Specular", 1, 0, 1],
  reflectivity: ["Reflection", 0.5, 0, 1],
  clearcoat: ["Clearcoat", 0, 0, 1],
  clearcoatRoughness: ["Coat roughness", 0.1, 0, 1],
  ior: ["Refraction index", 1.5, 1, 2.333],
  iridescence: ["Iridescence", 0, 0, 1],
  iridescenceIOR: ["Film index", 1.3, 1, 2.333],
  iridescenceThickness: ["Film nm", 400, 0, 2000],
  sheen: ["Sheen", 0, 0, 1],
  sheenRoughness: ["Sheen roughness", 0.5, 0, 1],
  transmission: ["Transmission", 0, 0, 1],
  thickness: ["Thickness", 0, 0, 100],
  attenuationDistance: ["Attenuation", 1, 0.001, 1000],
} as const;
/** Color controls shared by project validation and inspector widgets. */
export const materialColors = {
  specularColor: "Specular tint",
  sheenColor: "Sheen color",
  attenuationColor: "Absorption",
} as const;
const toggles = [
  "transparent",
  "depthTest",
  "depthWrite",
  "forceSinglePass",
  "vertexColors",
  "sizeAttenuation",
  "alphaHash",
] as const;
type Numeric = keyof typeof materialNumbers;
type Tint = keyof typeof materialColors;
/** Optional, portable settings beyond the standard PBR inputs. */
export type SurfaceOptions = Partial<
  Record<Numeric, number> &
    Record<Tint, string> &
    Record<(typeof toggles)[number], boolean>
> & {
  name?: string;
  blending?: (typeof blends)[number];
  lineStyle?: (typeof lineStyles)[number];
  maps?: Partial<Record<MapSlot, string>>;
  sampling?: Bindings;
  graph?: ShaderGraph;
  userData?: Record<string, unknown>;
};
// The native packed ORM path requires equal dimensions and sampler state.
// Keep independent maps for preview, stills and Object JSON when glTF cannot
// represent the pair. Never substitute one channel for the other.
const separateFactors = new WeakMap<
  StandardMaterial,
  { roughness: Texture; metalness: Texture }
>();

/** Bind to the native packing path whenever the two resources can share one sampler. */
export function bindFactors(
  material: StandardMaterial,
  roughness?: Texture,
  metalness?: Texture,
) {
  if (
    roughness &&
    metalness &&
    roughness !== metalness &&
    roughness.width * roughness.height > 1 &&
    metalness.width * metalness.height > 1 &&
    (
      [
        "width",
        "height",
        "filter",
        "minFilter",
        "mipmaps",
        "wrapS",
        "wrapT",
      ] as const
    ).some((k) => roughness[k] !== metalness[k])
  ) {
    material.setMetalRoughnessMaps(null, null);
    separateFactors.set(material, { roughness, metalness });
    return;
  }
  separateFactors.delete(material);
  material.setMetalRoughnessMaps(roughness ?? null, metalness ?? null);
}

/** glTF has only a single sampler for the two packed channels. */
export function requirePackedFactors(material: StandardMaterial) {
  if (!material.unlit && separateFactors.has(material))
    throw Error(
      "glTF requires matching image dimensions, wrapping and filters for roughness and metalness. Use Object JSON or save the project.",
    );
}

/** Resolve a packed glTF or shared Object JSON image to both texture slots.
 * A single independently assigned map must leave the other factor alone.
 */
export function factorMaps(material: StandardMaterial) {
  const separate = separateFactors.get(material);
  if (separate) return separate;
  const { roughnessMap, metalnessMap } = material;
  const packed =
    roughnessMap || metalnessMap ? null : material.metalRoughnessMap;
  return {
    roughness: roughnessMap ?? packed,
    metalness: metalnessMap ?? packed,
  };
}

/** Keep pixel and perspective point sizing consistent across the inspector, viewport and Object JSON. */
export function pointStyle(options: SurfaceOptions = {}) {
  const sizeAttenuation = options.sizeAttenuation ?? false;
  return {
    size: options.pointSize ?? (sizeAttenuation ? 0.05 : 3),
    sizeAttenuation,
  };
}

/** Shape of the editable material fields on an item. */
export interface MaterialFields {
  material?: (typeof materials)[number];
  surface?: SurfaceOptions;
  side?: "front" | "back" | "double";
  opacity?: number;
  emissive?: string;
  wireframe?: boolean;
  flatShading?: boolean;
  texture?: string;
}

function valid(condition: unknown): asserts condition {
  if (!condition) throw Error("Invalid material settings in this project.");
}
function member<T extends string>(value: unknown, values: readonly T[]): T {
  const match = values.find((v) => v === value);
  valid(match);
  return match;
}
function record(value: unknown) {
  valid(value && typeof value === "object" && !Array.isArray(value));
  return value as Record<string, unknown>;
}
function image(value: unknown) {
  valid(
    typeof value === "string" &&
      value.length <= 4 * 1024 * 1024 &&
      /^data:image\/(?:png|webp|jpeg);base64,[a-z0-9+/]+=*$/i.test(value),
  );
  return value;
}
function color(value: unknown) {
  valid(typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value));
  return value;
}

/** Accept only supported surface options and local images when loading a project. */
export function readMaterial(input: Record<string, unknown>): MaterialFields {
  const result: MaterialFields = {};
  if (input.material !== undefined)
    result.material = member(input.material, materials);
  if (input.side !== undefined)
    result.side = member(input.side, ["front", "back", "double"] as const);
  if (input.opacity !== undefined) {
    valid(
      typeof input.opacity === "number" &&
        input.opacity >= 0 &&
        input.opacity <= 1,
    );
    result.opacity = input.opacity;
  }
  if (input.emissive !== undefined) result.emissive = color(input.emissive);
  if (input.texture !== undefined) result.texture = image(input.texture);
  for (const k of ["flatShading", "wireframe"] as const) {
    const value = input[k];
    if (value !== undefined) {
      valid(typeof value === "boolean");
      result[k] = value;
    }
  }
  if (input.surface === undefined) return result;
  const raw = record(input.surface);
  const surface: SurfaceOptions = {};
  if (raw.name !== undefined) {
    valid(typeof raw.name === "string" && raw.name.length <= 64);
    surface.name = raw.name;
  }
  if (raw.blending !== undefined)
    surface.blending = member(raw.blending, blends);
  if (raw.lineStyle !== undefined)
    surface.lineStyle = member(raw.lineStyle, lineStyles);
  if (raw.userData !== undefined) surface.userData = record(raw.userData);
  for (const k of toggles) {
    const v = raw[k];
    if (v !== undefined) {
      valid(typeof v === "boolean");
      surface[k] = v;
    }
  }
  for (const k of Object.keys(materialColors) as Tint[])
    if (raw[k] !== undefined) surface[k] = color(raw[k]);
  for (const k of Object.keys(materialNumbers) as Numeric[]) {
    const [, , min, max] = materialNumbers[k];
    const v = raw[k];
    if (v !== undefined) {
      valid(typeof v === "number" && v >= min && v <= max);
      surface[k] = v;
    }
  }
  if (raw.graph !== undefined) surface.graph = readNodeGraph(raw.graph);
  if (raw.maps !== undefined) {
    const maps = record(raw.maps);
    // FourJS ShaderGraph binds at most eight textures per material.
    valid(Object.keys(maps).length + Number(!!result.texture) <= 8);
    surface.maps = {};
    for (const k of Object.keys(maps)) {
      valid(Object.hasOwn(mapSlots, k));
      surface.maps[k as MapSlot] = image(maps[k]);
    }
  }
  if (raw.sampling !== undefined) {
    const entries = record(raw.sampling);
    surface.sampling = {};
    for (const name of Object.keys(entries)) {
      const slot = name as "texture" | MapSlot;
      valid(
        slot === "texture"
          ? result.texture
          : Object.hasOwn(surface.maps ?? {}, slot),
      );
      valid(meshUV(slot));
      surface.sampling[slot] = readSampling(entries[name], slot);
    }
  }
  result.surface = surface;
  return result;
}

/** Account for all embedded material images in the scene admission budget. */
export function materialImageBytes(item: MaterialFields) {
  return (
    (item.texture?.length ?? 0) +
    Object.values(item.surface?.maps ?? {}).reduce(
      (sum, v) => sum + v.length,
      0,
    )
  );
}
