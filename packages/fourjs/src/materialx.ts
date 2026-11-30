import type { MaterialXSurface } from "@fourjs/assets";
import { StandardMaterial } from "@fourjs/materials";

/** Builds a native physical material from constant-valued MaterialX standard_surface inputs. */
export function instantiateMaterialXSurface(
  surface: MaterialXSurface,
): StandardMaterial {
  const input = (name: string, fallback: readonly number[]) => {
    const values = surface.inputs.get(name) ?? fallback;
    if (
      values.length !== fallback.length ||
      values.some((v) => !Number.isFinite(v))
    )
      throw new RangeError("Invalid MaterialX " + name + " components.");
    return values;
  };
  const scalar = (name: string, fallback: number) => input(name, [fallback])[0];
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
