import type { MeshBasicMaterial } from "../../../basic.js";
import type {
  MeshPhysicalMaterial,
  MeshStandardMaterial,
} from "../../../standard.js";

/** Constant scalar, vector, or boolean MaterialX surface input value. */
export type MaterialXSurfaceValue = number | readonly number[] | boolean;
/** Map of named MaterialX surface shader input values. */
export type MaterialXSurfaceInputs = Readonly<
  Record<string, MaterialXSurfaceValue | undefined>
>;

/** Function applying MaterialX surface inputs onto a compatibility material. */
export type MaterialXSurfaceMapper = (
  material: MeshPhysicalMaterial | MeshStandardMaterial | MeshBasicMaterial,
  inputs: MaterialXSurfaceInputs,
) => void;

/** MaterialX `standard_surface` parameter names mapped onto FourJS physical materials. */
export const mappedStandardSurfaceInputs: readonly string[] = Object.freeze([
  "base",
  "base_color",
  "diffuse_roughness",
  "metalness",
  "specular",
  "specular_color",
  "specular_roughness",
  "specular_IOR",
  "specular_anisotropy",
  "specular_rotation",
  "transmission",
  "transmission_color",
  "transmission_depth",
  "coat",
  "coat_color",
  "coat_roughness",
  "sheen",
  "sheen_color",
  "sheen_roughness",
  "thin_film_thickness",
  "thin_film_IOR",
  "emission",
  "emission_color",
  "opacity",
]);

/** MaterialX `open_pbr_surface` parameter names mapped onto FourJS physical materials. */
export const mappedOpenPbrInputs: readonly string[] = Object.freeze([
  "base_weight",
  "base_color",
  "base_metalness",
  "specular_weight",
  "specular_color",
  "specular_roughness",
  "specular_ior",
  "specular_roughness_anisotropy",
  "transmission_weight",
  "transmission_color",
  "transmission_depth",
  "transmission_dispersion_scale",
  "transmission_dispersion_abbe_number",
  "coat_weight",
  "coat_roughness",
  "coat_ior",
  "fuzz_weight",
  "fuzz_color",
  "fuzz_roughness",
  "thin_film_weight",
  "thin_film_thickness",
  "thin_film_ior",
  "emission_luminance",
  "emission_color",
  "geometry_opacity",
  "geometry_thin_walled",
]);

/** MaterialX `gltf_pbr` parameter names mapped onto FourJS physical materials. */
export const mappedGltfPbrInputs: readonly string[] = Object.freeze([
  "base_color",
  "metallic",
  "roughness",
  "transmission",
  "specular",
  "specular_color",
  "ior",
  "alpha",
  "alpha_mode",
  "alpha_cutoff",
  "iridescence",
  "iridescence_ior",
  "iridescence_thickness",
  "sheen_color",
  "sheen_roughness",
  "clearcoat",
  "clearcoat_roughness",
  "emissive",
  "emissive_strength",
  "thickness",
  "attenuation_distance",
  "attenuation_color",
  "dispersion",
  "anisotropy_strength",
  "anisotropy_rotation",
]);

function isNumberArray(value: unknown): value is readonly number[] {
  return Array.isArray(value);
}

function readScalar(
  inputs: MaterialXSurfaceInputs,
  key: string,
  fallback: number,
): number {
  const value = inputs[key];
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "boolean") return value ? 1 : 0;
  if (isNumberArray(value) && typeof value[0] === "number") return value[0];
  return fallback;
}

function readRgb(
  inputs: MaterialXSurfaceInputs,
  key: string,
  fallback: number,
): [number, number, number] {
  const value = inputs[key];
  if (isNumberArray(value) && value.length >= 3) {
    return [value[0], value[1], value[2]];
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    return [value, value, value];
  }
  return [fallback, fallback, fallback];
}

function isPhysical(
  material: MeshPhysicalMaterial | MeshStandardMaterial | MeshBasicMaterial,
): material is MeshPhysicalMaterial {
  return (material as MeshPhysicalMaterial).isMeshPhysicalMaterial === true;
}

function isStandard(
  material: MeshPhysicalMaterial | MeshStandardMaterial | MeshBasicMaterial,
): material is MeshStandardMaterial {
  return (material as MeshStandardMaterial).isMeshStandardMaterial === true;
}

/** Applies MaterialX `standard_surface` parameters matching native `instantiateMaterialXSurface`. */
export function applyStandardSurface(
  material: MeshPhysicalMaterial | MeshStandardMaterial | MeshBasicMaterial,
  inputs: MaterialXSurfaceInputs,
): void {
  const baseWeight = readScalar(inputs, "base", 1);
  const baseColor = readRgb(inputs, "base_color", 0.8);
  const coat = readScalar(inputs, "coat", 0);
  const coatColor = readRgb(inputs, "coat_color", 1);
  const transmission = readScalar(inputs, "transmission", 0);
  const transmissionColor = readRgb(inputs, "transmission_color", 1);
  const r =
    (1 - transmission) * baseColor[0] * baseWeight * (coat ? coatColor[0] : 1) +
    transmission * transmissionColor[0];
  const g =
    (1 - transmission) * baseColor[1] * baseWeight * (coat ? coatColor[1] : 1) +
    transmission * transmissionColor[1];
  const b =
    (1 - transmission) * baseColor[2] * baseWeight * (coat ? coatColor[2] : 1) +
    transmission * transmissionColor[2];
  material.color.setRGB(r, g, b);

  const opacity = readRgb(inputs, "opacity", 1)[0];
  material.opacity = opacity;
  material.transparent = opacity < 1 || transmission > 0;

  if (isStandard(material)) {
    material.metalness = readScalar(inputs, "metalness", 0);
    material.roughness = readScalar(inputs, "specular_roughness", 0.2);
    const emissive = readRgb(inputs, "emission_color", 1);
    const emission = readScalar(inputs, "emission", 0);
    material.emissive.setRGB(emissive[0], emissive[1], emissive[2]);
    material.emissiveIntensity = emission;
  }
  if (isPhysical(material)) {
    material.ior = readScalar(inputs, "specular_IOR", 1.5);
    material.specularIntensity = readScalar(inputs, "specular", 1);
    const specColor = readRgb(inputs, "specular_color", 1);
    material.specularColor.setRGB(specColor[0], specColor[1], specColor[2]);
    material.anisotropy = readScalar(inputs, "specular_anisotropy", 0);
    material.anisotropyRotation = readScalar(inputs, "specular_rotation", 0);
    material.clearcoat = coat;
    material.clearcoatRoughness = readScalar(inputs, "coat_roughness", 0.1);
    material.transmission = transmission;
    material.attenuationColor.setRGB(
      transmissionColor[0],
      transmissionColor[1],
      transmissionColor[2],
    );
    const depth = readScalar(inputs, "transmission_depth", 0);
    material.attenuationDistance = depth || Infinity;
    material.thickness = transmission ? depth || 1 : 0;
    material.sheen = readScalar(inputs, "sheen", 0);
    const sheenColor = readRgb(inputs, "sheen_color", 1);
    material.sheenColor.setRGB(sheenColor[0], sheenColor[1], sheenColor[2]);
    material.sheenRoughness = readScalar(inputs, "sheen_roughness", 0.3);
    material.diffuseRoughness = readScalar(inputs, "diffuse_roughness", 0);
    const film = readScalar(inputs, "thin_film_thickness", 0);
    material.iridescence = film > 0 ? 1 : 0;
    material.iridescenceIOR = readScalar(inputs, "thin_film_IOR", 1.5);
    material.native.iridescenceThicknessRange = [film, film];
  }
}

/** Applies MaterialX `open_pbr_surface` parameters matching native `instantiateMaterialXSurface`. */
export function applyOpenPbrSurface(
  material: MeshPhysicalMaterial | MeshStandardMaterial | MeshBasicMaterial,
  inputs: MaterialXSurfaceInputs,
): void {
  const baseWeight = readScalar(inputs, "base_weight", 1);
  const baseColor = readRgb(inputs, "base_color", 0.8);
  material.color.setRGB(
    baseColor[0] * baseWeight,
    baseColor[1] * baseWeight,
    baseColor[2] * baseWeight,
  );
  const opacity = readScalar(inputs, "geometry_opacity", 1);
  const transmission = readScalar(inputs, "transmission_weight", 0);
  material.opacity = opacity;
  material.transparent = opacity < 1 || transmission > 0;

  if (isStandard(material)) {
    material.roughness = readScalar(inputs, "specular_roughness", 0.3);
    material.metalness = readScalar(inputs, "base_metalness", 0);
    const emissive = readRgb(inputs, "emission_color", 1);
    material.emissive.setRGB(emissive[0], emissive[1], emissive[2]);
    material.emissiveIntensity = readScalar(inputs, "emission_luminance", 0);
  }
  if (isPhysical(material)) {
    material.specularIntensity = readScalar(inputs, "specular_weight", 1);
    const specColor = readRgb(inputs, "specular_color", 1);
    material.specularColor.setRGB(specColor[0], specColor[1], specColor[2]);
    material.ior = readScalar(inputs, "specular_ior", 1.5);
    material.anisotropy = readScalar(
      inputs,
      "specular_roughness_anisotropy",
      0,
    );
    const coatIOR = readScalar(inputs, "coat_ior", 1.6);
    const fresnel = ((coatIOR - 1) / (coatIOR + 1)) ** 2;
    material.clearcoat = Math.min(
      1,
      Math.max(0, (readScalar(inputs, "coat_weight", 0) * fresnel) / 0.04),
    );
    material.clearcoatRoughness = readScalar(inputs, "coat_roughness", 0);
    material.sheen = readScalar(inputs, "fuzz_weight", 0);
    const fuzzColor = readRgb(inputs, "fuzz_color", 1);
    material.sheenColor.setRGB(fuzzColor[0], fuzzColor[1], fuzzColor[2]);
    material.sheenRoughness = readScalar(inputs, "fuzz_roughness", 0.5) ** 1.5;
    material.transmission = transmission;
    const tColor = readRgb(inputs, "transmission_color", 1);
    material.attenuationColor.setRGB(tColor[0], tColor[1], tColor[2]);
    const depth = readScalar(inputs, "transmission_depth", 0);
    material.attenuationDistance = depth || Infinity;
    material.thickness = transmission
      ? depth
        ? readScalar(inputs, "geometry_thin_walled", 0)
          ? 0
          : depth
        : 1
      : 0;
    const dispScale = readScalar(inputs, "transmission_dispersion_scale", 0);
    material.dispersion =
      transmission && dispScale
        ? (dispScale * 20) /
          readScalar(inputs, "transmission_dispersion_abbe_number", 20)
        : 0;
    material.iridescence = readScalar(inputs, "thin_film_weight", 0);
    material.iridescenceIOR = readScalar(inputs, "thin_film_ior", 1.4);
    const film = readScalar(inputs, "thin_film_thickness", 0.5) * 1000;
    material.native.iridescenceThicknessRange = [film, film];
  }
}

/** Applies MaterialX `gltf_pbr` parameters matching native `instantiateMaterialXSurface`. */
export function applyGltfPbrSurface(
  material: MeshPhysicalMaterial | MeshStandardMaterial | MeshBasicMaterial,
  inputs: MaterialXSurfaceInputs,
): void {
  const base = readRgb(inputs, "base_color", 1);
  material.color.setRGB(base[0], base[1], base[2]);
  const mode = Math.round(readScalar(inputs, "alpha_mode", 0));
  const alpha = mode === 0 ? 1 : readScalar(inputs, "alpha", 1);
  const transmission = readScalar(inputs, "transmission", 0);
  material.opacity = alpha;
  material.transparent = mode === 2 || transmission > 0;

  if (isStandard(material)) {
    material.alphaTest =
      mode === 1 ? readScalar(inputs, "alpha_cutoff", 0.5) : 0;
    material.metalness = readScalar(inputs, "metallic", 1);
    material.roughness = readScalar(inputs, "roughness", 1);
    const emissive = readRgb(inputs, "emissive", 0);
    material.emissive.setRGB(emissive[0], emissive[1], emissive[2]);
    material.emissiveIntensity = readScalar(inputs, "emissive_strength", 1);
  }
  if (isPhysical(material)) {
    material.specularIntensity = readScalar(inputs, "specular", 1);
    const specColor = readRgb(inputs, "specular_color", 1);
    material.specularColor.setRGB(specColor[0], specColor[1], specColor[2]);
    material.ior = readScalar(inputs, "ior", 1.5);
    material.transmission = transmission;
    material.thickness =
      readScalar(inputs, "thickness", 0) || (transmission ? 1 : 0);
    const atten = readRgb(inputs, "attenuation_color", 1);
    material.attenuationColor.setRGB(atten[0], atten[1], atten[2]);
    material.attenuationDistance =
      inputs.attenuation_distance !== undefined
        ? readScalar(inputs, "attenuation_distance", 1)
        : inputs.attenuation_color !== undefined
          ? 1
          : Infinity;
    material.dispersion = readScalar(inputs, "dispersion", 0);
    material.anisotropy = readScalar(inputs, "anisotropy_strength", 0);
    material.anisotropyRotation = readScalar(inputs, "anisotropy_rotation", 0);
    material.iridescence = readScalar(inputs, "iridescence", 0);
    material.iridescenceIOR = readScalar(inputs, "iridescence_ior", 1.3);
    const film = readScalar(inputs, "iridescence_thickness", 100);
    material.native.iridescenceThicknessRange = [film, film];
    material.clearcoat = readScalar(inputs, "clearcoat", 0);
    material.clearcoatRoughness = readScalar(inputs, "clearcoat_roughness", 0);
    const sheenColor = readRgb(inputs, "sheen_color", 0);
    material.sheenColor.setRGB(sheenColor[0], sheenColor[1], sheenColor[2]);
    material.sheen =
      sheenColor[0] > 0 || sheenColor[1] > 0 || sheenColor[2] > 0 ? 1 : 0;
    material.sheenRoughness = readScalar(inputs, "sheen_roughness", 0);
  }
}

/** Applies MaterialX `surface_unlit` parameters onto a basic/unlit material. */
export function applySurfaceUnlit(
  material: MeshPhysicalMaterial | MeshStandardMaterial | MeshBasicMaterial,
  inputs: MaterialXSurfaceInputs,
): void {
  const opacity = readScalar(inputs, "opacity", 1);
  const transmission = readScalar(inputs, "transmission", 0);
  const emission = readScalar(inputs, "emission", 1);
  const emissionColor = readRgb(inputs, "emission_color", 1);
  const tint = readRgb(inputs, "transmission_color", 1);
  material.color.setRGB(
    emissionColor[0] * emission,
    emissionColor[1] * emission,
    emissionColor[2] * emission,
  );
  const alpha =
    opacity * (1 - (transmission * (tint[0] + tint[1] + tint[2])) / 3);
  material.opacity = alpha;
  material.transparent = opacity !== 1 || transmission !== 0;
}

/** Records MaterialX `displacement` shader settings on the target material. */
export function applyDisplacement(
  material: MeshPhysicalMaterial | MeshStandardMaterial | MeshBasicMaterial,
  inputs: MaterialXSurfaceInputs,
): void {
  material.userData.materialXDisplacement = {
    displacement: inputs.displacement ?? 0,
    scale: readScalar(inputs, "scale", 1),
  };
}

/** Registry mapping MaterialX surface shader categories to mapper functions. */
export const surfaceMapperRegistry = new Map<string, MaterialXSurfaceMapper>([
  ["standard_surface", applyStandardSurface],
  ["open_pbr_surface", applyOpenPbrSurface],
  ["gltf_pbr", applyGltfPbrSurface],
  ["surface_unlit", applySurfaceUnlit],
]);

/** Object map of supported MaterialX surface category mappers. */
export const MaterialXSurfaceMappings: Readonly<
  Record<string, MaterialXSurfaceMapper>
> = Object.freeze({
  standard_surface: applyStandardSurface,
  open_pbr_surface: applyOpenPbrSurface,
  gltf_pbr: applyGltfPbrSurface,
  surface_unlit: applySurfaceUnlit,
});

/** Looks up the mapper function for a MaterialX surface shader category. */
export function getSurfaceMapper(
  category: string,
): MaterialXSurfaceMapper | undefined {
  return surfaceMapperRegistry.get(category);
}

/** Returns all MaterialX surface shader categories supported by the mapper registry. */
export function getSupportedSurfaceCategories(): string[] {
  return [...surfaceMapperRegistry.keys()];
}
