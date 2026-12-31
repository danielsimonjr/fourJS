import { Matrix3 } from "fourJS/math";
import {
  STANDARD_TEXTURE_SLOTS,
  type StandardMaterial,
  type StandardTextureSlot,
} from "fourJS/materials";
import type {
  Texture,
  TextureFilter,
  TextureMinFilter,
  TextureWrap,
} from "fourJS/render";
import type { MapSlot } from "./material-options.js";

/** The independent bindings for one image. All coordinates are bottom-left in the editor. */
export interface MapSampling {
  channel?: 0 | 1;
  offsetU?: number;
  offsetV?: number;
  repeatU?: number;
  repeatV?: number;
  rotation?: number;
  /** Object JSON multiplies after rotation; glTF multiplies before rotation. */
  scaleAfterRotation?: boolean;
  wrapS?: TextureWrap;
  wrapT?: TextureWrap;
  filter?: TextureFilter;
  minFilter?: TextureMinFilter;
}
/** Generated environment, matcap and ramp coordinates never use mesh UV attributes. */
export type UvSlot =
  "texture" | Exclude<MapSlot, "environment" | "matcap" | "gradient">;
/** Per-slot settings keyed independently of filenames or shared pixel data. */
export type Bindings = Partial<Record<UvSlot, MapSampling>>;
/** Exclude the generated-coordinate maps. */
export function meshUV(slot: MapSlot | "texture"): slot is UvSlot {
  return slot !== "environment" && slot !== "matcap" && slot !== "gradient";
}
/** Allowed modes from the native 2D texture sampler. */
export const wraps = ["clamp-to-edge", "repeat", "mirrored-repeat"] as const;
/** Magnification modes. */
export const filters = ["linear", "nearest"] as const;
/** Minification modes, including generated mip chains. */
export const minFilters = [
  ...filters,
  "linear-mipmap-linear",
  "linear-mipmap-nearest",
  "nearest-mipmap-linear",
  "nearest-mipmap-nearest",
] as const;
/** Inspector labels and defaults shared with project validation. */
export const uvNumbers = {
  offsetU: ["Offset U", 0],
  offsetV: ["Offset V", 0],
  repeatU: ["Repeat U", 1],
  repeatV: ["Repeat V", 1],
  rotation: ["UV rotation (°)", 0],
} as const;

function invalid(): never {
  throw Error("Invalid UV transform or texture sampler.");
}

function allowed<T extends string>(
  values: readonly T[],
  value: unknown,
): value is T {
  return values.some((candidate) => candidate === value);
}

/** Strict read for project and material imports. */
export function readSampling(raw: unknown, slot: UvSlot): MapSampling {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) invalid();
  const result: MapSampling = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (key === "channel" && (value === 0 || value === 1))
      result.channel = value;
    else if (
      key === "scaleAfterRotation" &&
      typeof value === "boolean" &&
      slot !== "light"
    )
      result.scaleAfterRotation = value;
    else if ((key === "wrapS" || key === "wrapT") && allowed(wraps, value))
      result[key] = value;
    else if (key === "filter" && allowed(filters, value)) result.filter = value;
    else if (key === "minFilter" && allowed(minFilters, value))
      result.minFilter = value;
    else if (
      Object.hasOwn(uvNumbers, key) &&
      slot !== "light" &&
      typeof value === "number" &&
      Math.abs(value) <= 1e6
    )
      result[key as keyof typeof uvNumbers] = value;
    else invalid();
  }
  return result;
}

/** Signed repeat and rotation around UV origin. Offsets include any imported pivot. */
export function uvMatrix(mapping: MapSampling): Matrix3 {
  const {
    offsetU = 0,
    offsetV = 0,
    repeatU = 1,
    repeatV = 1,
    rotation = 0,
    scaleAfterRotation = false,
  } = mapping;
  const angle = (rotation * Math.PI) / 180;
  if (scaleAfterRotation)
    return new Matrix3().setUvTransform(
      offsetU,
      offsetV,
      repeatU,
      repeatV,
      -angle,
      0,
      0,
    );
  const c = Math.cos(angle),
    s = Math.sin(angle);
  return new Matrix3().set(
    c * repeatU,
    -s * repeatV,
    offsetU,
    s * repeatU,
    c * repeatV,
    offsetV,
    0,
    0,
    1,
  );
}

/** Identity bindings share the original shader and need no matrix uniform. */
export function transformed(binding?: MapSampling) {
  return (
    !!binding &&
    (!!binding.offsetU ||
      !!binding.offsetV ||
      !!binding.rotation ||
      (binding.repeatU ?? 1) !== 1 ||
      (binding.repeatV ?? 1) !== 1)
  );
}

const standard = {
  texture: "map",
  roughness: "metalRoughnessMap",
  metalness: "metalnessMap",
  normal: "normalMap",
  bump: "normalMap",
  ao: "occlusionMap",
  specular: "specularColorMap",
  emissive: "emissiveMap",
  clearcoat: "clearcoatMap",
  clearcoatNormal: "clearcoatNormalMap",
  clearcoatRoughness: "clearcoatRoughnessMap",
  iridescence: "iridescenceMap",
  iridescenceThickness: "iridescenceThicknessMap",
  sheenColor: "sheenColorMap",
  sheenRoughness: "sheenRoughnessMap",
  thickness: "thicknessMap",
  transmission: "transmissionMap",
} satisfies Partial<Record<UvSlot, StandardTextureSlot>>;

function standardSlot(
  material: StandardMaterial,
  slot: UvSlot,
): StandardTextureSlot | undefined {
  if (slot === "light" || slot === "alpha" || slot === "displacement") return;
  if (slot === "bump" && !material.heightMapped) return;
  if (
    slot === "metalness" &&
    material.metalRoughnessMap &&
    !material.metalnessMap &&
    !material.roughnessMap
  )
    return "metalRoughnessMap";
  return standard[slot];
}

const assigned = new WeakMap<StandardMaterial, Set<StandardTextureSlot>>();
/** Update authored native bindings for export and stills, clearing stale edits on reset and undo. */
export function applySampling(material: StandardMaterial, sampling?: Bindings) {
  material.lightMapChannel = sampling?.light?.channel ?? 0;
  const old = assigned.get(material);
  if (!sampling && !old) return;
  const next = new Set<StandardTextureSlot>();
  for (const slot of Object.keys(sampling ?? {}) as UvSlot[]) {
    const binding = sampling![slot]!;
    const native = standardSlot(material, slot);
    if (!native || (!binding.channel && !transformed(binding))) continue;
    next.add(native);
    material.setTextureTransform(native, {
      texCoord: binding.channel,
      matrix: uvMatrix(binding),
    });
  }
  for (const native of old ?? [])
    if (!next.has(native)) material.setTextureTransform(native, null);
  if (next.size) assigned.set(material, next);
  else assigned.delete(material);
}

// Decompose signed scales in either multiplication order. Work from the
// longer axis when one channel collapses to zero. Check the reconstruction
// against the precision of native, identity-relative Float32 rows.
function decompose(a: number, b: number, d: number, e: number) {
  const angle =
    Math.hypot(a, d) >= Math.hypot(b, e) ? Math.atan2(d, a) : Math.atan2(-b, e);
  const c = Math.cos(angle),
    s = Math.sin(angle);
  const x = c * a + s * d,
    y = c * e - s * b;
  if (
    Math.abs(c * d - s * a) > 2e-6 * Math.max(1, Math.abs(x)) ||
    Math.abs(c * b + s * e) > 2e-6 * Math.max(1, Math.abs(y))
  )
    return;
  return { x, y, angle };
}

/** Read native sampling for one map. Preserve signed scale and both affine transform orders. */
export function nativeSampling(
  material: StandardMaterial,
  slot: UvSlot,
  texture?: Texture,
): MapSampling | undefined {
  const binding: MapSampling = {};
  if (texture) {
    if (texture.wrapS !== "clamp-to-edge") binding.wrapS = texture.wrapS;
    if (texture.wrapT !== "clamp-to-edge") binding.wrapT = texture.wrapT;
    if (texture.filter !== "linear") binding.filter = texture.filter;
    if (texture.minFilter !== texture.filter)
      binding.minFilter = texture.minFilter;
  }
  const key = standardSlot(material, slot);
  const rows = material.textureTransformRows;
  if (slot === "light" && material.lightMapChannel === 1) binding.channel = 1;
  if (key && rows) {
    const start = STANDARD_TEXTURE_SLOTS.indexOf(key) * 8;
    if (rows[start + 3]) binding.channel = 1;
    if (rows[start + 2]) binding.offsetU = rows[start + 2];
    if (rows[start + 6]) binding.offsetV = rows[start + 6];
    const a = 1 + rows[start],
      b = rows[start + 1],
      d = rows[start + 4],
      e = 1 + rows[start + 5];
    const before = decompose(a, b, d, e);
    const params = before ?? decompose(a, d, b, e);
    if (!params) throw Error("Sheared UV transforms cannot be edited.");
    if (!before) binding.scaleAfterRotation = true;
    if (params.angle)
      binding.rotation = (params.angle * (before ? 180 : -180)) / Math.PI;
    if (params.x !== 1) binding.repeatU = params.x;
    if (params.y !== 1) binding.repeatV = params.y;
  }
  return Object.keys(binding).length ? binding : undefined;
}

/** Convert to the rotation-then-repeat convention of Object JSON without silently introducing shear. */
export function objectUV(material: StandardMaterial, slot: UvSlot) {
  const binding = nativeSampling(material, slot);
  if (!binding) return;
  const [a, d, , b, e, , u, v] = uvMatrix(binding).elements;
  const params = decompose(a, d, b, e);
  if (!params)
    throw Error(
      "Object JSON cannot represent this rotated nonuniform UV scale. Use glTF or save the project.",
    );
  return {
    channel: binding.channel,
    uv: {
      offset: [u, v] as const,
      repeat: [params.x, params.y] as const,
      rotation: params.angle,
    },
  };
}
