import type { MaterialXImage, MaterialXSurface } from "@fourjs/assets";
import {
  createMaterialXUnlitGraph,
  sampledMaterialXFactors,
  type MaterialXImageResolver,
} from "./materialx-sampled.js";
import {
  StandardMaterial,
  type NodeMaterial,
  type StandardMaterialOptions,
  type TextureUvTransform,
} from "@fourjs/materials";

/** Builds a native standard material for constant-valued MaterialX inputs. */
export function instantiateMaterialXSurface(
  surface: MaterialXSurface,
  resolveImage?: undefined,
): StandardMaterial;
/** Resolves authored images for standard material maps and per-fragment unlit arithmetic. */
export function instantiateMaterialXSurface(
  surface: MaterialXSurface,
  resolveImage?: MaterialXImageResolver,
): StandardMaterial | NodeMaterial;
export function instantiateMaterialXSurface(
  surface: MaterialXSurface,
  resolveImage?: MaterialXImageResolver,
): StandardMaterial | NodeMaterial {
  const sampled =
    surface.category === "surface_unlit"
      ? undefined
      : sampledMaterialXFactors(surface);
  const graph = Array.from(surface.expressions ?? []).some(
    ([name, expression]) =>
      (!surface.images?.has(name) && !sampled?.factors.has(name)) ||
      (surface.category === "surface_unlit" &&
        (name !== "emission_color" ||
          (expression.kind === "image" && expression.decodeSrgb))),
  );
  if (graph) {
    if (surface.category !== "surface_unlit")
      throw new RangeError(
        "Unsupported sampled MaterialX arithmetic on a physical surface; use green-channel roughness and blue-channel metalness, or an unlit surface.",
      );
    if (!resolveImage)
      throw new RangeError(
        "Pass an image resolver for sampled MaterialX arithmetic. For procedural inputs, use createMaterialXUnlitGraph(surface).",
      );
    return createMaterialXUnlitGraph(surface, resolveImage);
  }
  const imageSlots = {
    base_color: "map",
    emission_color: "emissiveMap",
    emissive: "emissiveMap",
    specular_color: "specularColorMap",
    normal: "normalMap",
    geometry_normal: "normalMap",
    coat_normal: "clearcoatNormalMap",
    geometry_coat_normal: "clearcoatNormalMap",
    clearcoat_normal: "clearcoatNormalMap",
    occlusion: "occlusionMap",
  } as const;
  const textures: StandardMaterialOptions = {};
  const transforms: Record<string, TextureUvTransform> = {};
  if (sampled) {
    const bindFactor = (
      image: MaterialXImage,
      slot: "roughnessMap" | "metalnessMap" | "metalRoughnessMap",
    ) => {
      const texture = resolveImage?.(image, slot);
      if (!texture)
        throw new RangeError("Missing MaterialX image " + image.url + ".");
      if (texture.dimension !== undefined && texture.dimension !== "2d")
        throw new RangeError("MaterialX images require a 2D texture.");
      textures[slot] = texture;
      transforms[slot === "roughnessMap" ? "metalRoughnessMap" : slot] = {
        texCoord: image.texCoord,
      };
    };
    const r = sampled.roughness?.image,
      m = sampled.metalness?.image;
    if (r && r === m) bindFactor(r, "metalRoughnessMap");
    else {
      if (r) bindFactor(r, "roughnessMap");
      if (m) bindFactor(m, "metalnessMap");
    }
  }
  for (const [name, image] of surface.images ?? []) {
    if (!Object.hasOwn(imageSlots, name))
      throw new RangeError("Unsupported MaterialX texture input " + name + ".");
    const slot =
      surface.category === "surface_unlit" && name === "emission_color"
        ? "map"
        : imageSlots[name as keyof typeof imageSlots];
    textures[slot] = resolveImage?.(image, slot) ?? null;
    transforms[slot] = { texCoord: image.texCoord };
  }
  textures.textureTransforms = transforms;
  const input = (name: string, fallback: readonly number[]) => {
    const values = surface.inputs.get(name) ?? fallback;
    if (
      values.length !== fallback.length ||
      values.some((v) => !Number.isFinite(v))
    )
      throw new RangeError("Invalid MaterialX " + name + " components.");
    return values;
  };
  const scalar = (name: string, fallback: number) =>
    sampled?.factors.get(name) ?? input(name, [fallback])[0];
  const rgb = (name: string, fallback: number): [number, number, number] => {
    const [r, g, b] = input(name, [fallback, fallback, fallback]);
    return [r, g, b];
  };
  const scale = (
    color: [number, number, number],
    weight: number,
  ): [number, number, number] => [
    color[0] * weight,
    color[1] * weight,
    color[2] * weight,
  ];
  if (surface.category === "surface_unlit") {
    const opacity = scalar("opacity", 1),
      transmission = scalar("transmission", 0);
    const emission = scale(
      rgb("emission_color", 1),
      scalar("emission", 1) * opacity,
    );
    const tint = rgb("transmission_color", 1);
    const alpha =
      opacity * (1 - (transmission * (tint[0] + tint[1] + tint[2])) / 3);
    return new StandardMaterial({
      ...textures,
      unlit: true,
      baseColor: [...emission, alpha],
      transparent: opacity !== 1 || transmission !== 0,
      blendMode: "premultiplied",
    });
  }
  if (surface.category === "gltf_pbr") {
    const base = rgb("base_color", 1),
      mode = Math.round(scalar("alpha_mode", 0));
    const alpha = mode === 0 ? 1 : scalar("alpha", 1),
      transmission = scalar("transmission", 0);
    const film = scalar("iridescence_thickness", 100);
    return new StandardMaterial({
      ...textures,
      baseColor: [...base, alpha],
      transparent: mode === 2 || transmission > 0,
      alphaCutoff: mode === 1 ? scalar("alpha_cutoff", 0.5) : null,
      metalness: scalar("metallic", 1),
      roughness: scalar("roughness", 1),
      specularIntensity: scalar("specular", 1),
      specularColor: rgb("specular_color", 1),
      ior: scalar("ior", 1.5),
      emissive: scale(rgb("emissive", 0), scalar("emissive_strength", 1)),
      transmission,
      thickness: scalar("thickness", 0) || (transmission ? 1 : 0),
      attenuationColor: rgb("attenuation_color", 1),
      attenuationDistance: surface.inputs.has("attenuation_distance")
        ? scalar("attenuation_distance", 1)
        : surface.inputs.has("attenuation_color")
          ? 1
          : Infinity,
      dispersion: scalar("dispersion", 0),
      anisotropy: scalar("anisotropy_strength", 0),
      anisotropyRotation: scalar("anisotropy_rotation", 0),
      iridescence: scalar("iridescence", 0),
      iridescenceIOR: scalar("iridescence_ior", 1.3),
      iridescenceThicknessRange: [film, film],
      clearcoat: scalar("clearcoat", 0),
      clearcoatRoughness: scalar("clearcoat_roughness", 0),
      sheenColor: rgb("sheen_color", 0),
      sheenRoughness: scalar("sheen_roughness", 0),
    });
  }
  if (surface.category === "open_pbr_surface") {
    const base = scale(rgb("base_color", 0.8), scalar("base_weight", 1));
    const opacity = scalar("geometry_opacity", 1),
      transmission = scalar("transmission_weight", 0),
      depth = scalar("transmission_depth", 0);
    const coatIOR = scalar("coat_ior", 1.6),
      fresnel = ((coatIOR - 1) / (coatIOR + 1)) ** 2;
    const film = scalar("thin_film_thickness", 0.5) * 1000;
    const dispersion = scalar("transmission_dispersion_scale", 0);
    return new StandardMaterial({
      ...textures,
      baseColor: [...base, 1],
      opacity,
      transparent: opacity < 1 || transmission > 0,
      roughness: scalar("specular_roughness", 0.3),
      metalness: scalar("base_metalness", 0),
      specularIntensity: scalar("specular_weight", 1),
      specularColor: rgb("specular_color", 1),
      ior: scalar("specular_ior", 1.5),
      anisotropy: scalar("specular_roughness_anisotropy", 0),
      clearcoat: Math.min(
        1,
        Math.max(0, (scalar("coat_weight", 0) * fresnel) / 0.04),
      ),
      clearcoatRoughness: scalar("coat_roughness", 0),
      sheenColor: scale(rgb("fuzz_color", 1), scalar("fuzz_weight", 0)),
      sheenRoughness: scalar("fuzz_roughness", 0.5) ** 1.5,
      transmission,
      attenuationColor: rgb("transmission_color", 1),
      attenuationDistance: depth || Infinity,
      thickness: transmission
        ? depth
          ? scalar("geometry_thin_walled", 0)
            ? 0
            : depth
          : 1
        : 0,
      dispersion:
        transmission && dispersion
          ? (dispersion * 20) /
            scalar("transmission_dispersion_abbe_number", 20)
          : 0,
      iridescence: scalar("thin_film_weight", 0),
      iridescenceIOR: scalar("thin_film_ior", 1.4),
      iridescenceThicknessRange: [film, film],
      emissive: scale(
        rgb("emission_color", 1),
        scalar("emission_luminance", 0),
      ),
    });
  }
  const base = scale(rgb("base_color", 0.8), scalar("base", 1)),
    coat = scalar("coat", 0),
    coatColor = rgb("coat_color", 1);
  const transmission = scalar("transmission", 0),
    transmissionColor = rgb("transmission_color", 1);
  for (let i = 0; i < 3; i++)
    base[i] =
      (1 - transmission) * base[i] * (coat ? coatColor[i] : 1) +
      transmission * transmissionColor[i];
  const opacity = rgb("opacity", 1)[0],
    film = scalar("thin_film_thickness", 0);
  return new StandardMaterial({
    ...textures,
    baseColor: [...base, 1],
    opacity,
    transparent: opacity < 1 || transmission > 0,
    metalness: scalar("metalness", 0),
    roughness: scalar("specular_roughness", 0.2),
    ior: scalar("specular_IOR", 1.5),
    specularIntensity: scalar("specular", 1),
    specularColor: rgb("specular_color", 1),
    anisotropy: scalar("specular_anisotropy", 0),
    anisotropyRotation: scalar("specular_rotation", 0),
    emissive: scale(rgb("emission_color", 1), scalar("emission", 0)),
    sheenColor: scale(rgb("sheen_color", 1), scalar("sheen", 0)),
    sheenRoughness: scalar("sheen_roughness", 0.3),
    clearcoat: coat,
    clearcoatRoughness: scalar("coat_roughness", 0.1),
    transmission,
    thickness: transmission ? scalar("transmission_depth", 0) || 1 : 0,
    attenuationColor: transmissionColor,
    iridescence: film > 0 ? 1 : 0,
    iridescenceIOR: Math.min(2.333, Math.max(1, scalar("thin_film_IOR", 1.5))),
    iridescenceThicknessRange: [film, film],
  });
}
