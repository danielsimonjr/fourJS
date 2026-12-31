import type { Material, StandardMaterial } from "fourJS/materials";
import { parseColor } from "fourJS/math";
import type { Texture } from "fourJS/render";
import {
  bindFactors,
  materialColors,
  materialNumbers,
  type MapSlot,
  type SurfaceOptions,
} from "./material-options.js";
import { applySampling, meshUV, type MapSampling } from "./texture-uv.js";
import { linearColor } from "./objects.js";
import type { Item } from "./types.js";

/** Loaded maps for one surface. Keys are also the sampler names in the shader graph. */
export type Maps = Partial<Record<MapSlot | "albedo" | "world", Texture>>;
/** Collect only decoded textures used by this material. */
export function materialMaps(
  item: Item,
  lookup: (name?: string, binding?: MapSampling) => Texture | null,
) {
  const result: Maps = {};
  const sampling = item.surface?.sampling;
  const albedo = lookup(item.texture, sampling?.texture);
  if (albedo) result.albedo = albedo;
  const maps = item.surface?.maps ?? {};
  for (const slot of Object.keys(maps) as MapSlot[]) {
    const map = lookup(maps[slot], meshUV(slot) ? sampling?.[slot] : undefined);
    if (map) result[slot] = map;
  }
  return result;
}

/** Common blending and depth settings for all preview pipelines. */
export function renderState(
  target: Material,
  source: StandardMaterial,
  options: SurfaceOptions,
) {
  target.side = source.side;
  target.transparent = source.transparent;
  target.depthWrite = options.depthWrite ?? source.opacity >= 1;
  target.depthTest = options.depthTest ?? true;
  target.forceSinglePass = options.forceSinglePass ?? false;
  target.blendMode = options.blending ?? "normal";
}

/** Retain editable standard PBR values for GLB and other native mesh exporters. */
export function authoredFinish(mat: StandardMaterial, item: Item, maps: Maps) {
  const s = item.surface ?? {};
  const rgb = item.sampledAppearance?.rgb;
  if (rgb) mat.setBaseColor(...rgb, 1);
  else mat.setBaseColor(...linearColor(item.color));
  mat.metalness = item.metalness;
  mat.roughness = item.roughness;
  mat.unlit = item.material === "basic";
  const [r, g, b] = linearColor(item.emissive ?? "#000000");
  const emission = s.emissiveIntensity ?? 1;
  mat.setEmissive(r * emission, g * emission, b * emission);
  mat.map = maps.albedo ?? null;
  mat.normalMap = maps.normal ?? maps.bump ?? null;
  mat.heightMapped = !!maps.bump && !maps.normal;
  mat.normalMapFlipY = false;
  mat.normalScale = mat.heightMapped
    ? (s.bumpScale ?? 1)
    : (s.normalScale ?? 1);
  mat.normalScaleY = mat.heightMapped
    ? mat.normalScale
    : (s.normalScaleY ?? mat.normalScale);
  bindFactors(mat, maps.roughness, maps.metalness);
  mat.occlusionMap = maps.ao ?? null;
  mat.occlusionStrength = s.aoIntensity ?? 1;
  mat.lightMap = maps.light ?? null;
  mat.lightMapIntensity = s.lightIntensity ?? 1;
  applySampling(mat, s.sampling);
  mat.emissiveMap = maps.emissive ?? null;
  mat.specularIntensity = s.specularIntensity ?? 1;
  const [sr, sg, sb] = linearColor(s.specularColor ?? "#ffffff");
  mat.setSpecularColor(sr, sg, sb);
  mat.specularColorMap = maps.specular ?? null;
  const physical = item.material === "physical";
  mat.clearcoat = physical ? (s.clearcoat ?? 0) : 0;
  mat.clearcoatRoughness = s.clearcoatRoughness ?? 0.1;
  mat.clearcoatMap = maps.clearcoat ?? null;
  mat.clearcoatNormalMap = maps.clearcoatNormal ?? null;
  mat.clearcoatRoughnessMap = maps.clearcoatRoughness ?? null;
  mat.ior = physical ? (s.ior ?? 1.5) : 1.5;
  mat.iridescence = physical ? (s.iridescence ?? 0) : 0;
  mat.iridescenceIOR = s.iridescenceIOR ?? 1.3;
  const thickness = s.iridescenceThickness ?? 400;
  mat.iridescenceThicknessRange = [Math.min(100, thickness), thickness];
  mat.iridescenceMap = maps.iridescence ?? null;
  mat.iridescenceThicknessMap = maps.iridescenceThickness ?? null;
  const sheen = physical ? (s.sheen ?? 0) : 0;
  const [red, green, blue] = linearColor(s.sheenColor ?? "#ffffff");
  mat.setSheenColor(red * sheen, green * sheen, blue * sheen);
  mat.sheenRoughness = s.sheenRoughness ?? 0.5;
  mat.sheenColorMap = maps.sheenColor ?? null;
  mat.sheenRoughnessMap = maps.sheenRoughness ?? null;
  mat.transmission = physical ? (s.transmission ?? 0) : 0;
  mat.transmissionMap = maps.transmission ?? null;
  mat.thickness = s.thickness ?? 0;
  mat.thicknessMap = maps.thickness ?? null;
  mat.attenuationDistance = s.attenuationDistance ?? 1;
  const [ar, ag, ab] = linearColor(s.attenuationColor ?? "#ffffff");
  mat.setAttenuationColor(ar, ag, ab);
}

/** Numeric and color values bound independently of the generated shader program. */
export function surfaceUniforms(s: SurfaceOptions) {
  const values: Record<string, number | readonly number[]> = {};
  for (const key of Object.keys(
    materialNumbers,
  ) as (keyof typeof materialNumbers)[])
    values[key] = s[key] ?? materialNumbers[key][1];
  for (const key of Object.keys(
    materialColors,
  ) as (keyof typeof materialColors)[])
    values[key] = parseColor(s[key] ?? "#ffffff").slice(0, 3);
  values.normalScaleY = s.normalScaleY ?? s.normalScale ?? 1;
  return values;
}
