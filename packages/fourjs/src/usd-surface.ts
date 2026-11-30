import type { UsdAsset, UsdPrim, UsdValue } from "@fourjs/assets";
import type { StandardMaterialOptions } from "@fourjs/materials";
import { usdNumbers } from "./usd-geometry.js";

const aliases: Readonly<Record<string, string>> = {
  base_color: "diffuseColor",
  base_metalness: "metallic",
  specular_roughness: "roughness",
  emission_color: "emissiveColor",
  geometry_opacity: "opacity",
  specular_ior: "ior",
  coat_weight: "clearcoat",
  coat_roughness: "clearcoatRoughness",
  geometry_normal: "normal",
};
/** Resolves renderer-specific surface outputs and normalizes OpenPBR inputs to native material parameters. */
export function usdSurface(asset: UsdAsset, binding: string | undefined) {
  const material = binding ? asset.prims.get(binding) : undefined;
  let link: UsdValue | undefined;
  for (const key of [
    "outputs:surface.connect",
    "outputs:mtlx:surface.connect",
    "outputs:arnold:surface.connect",
  ]) {
    link = material?.properties.get(key)?.value;
    if (link !== undefined) break;
  }
  let shader: UsdPrim | undefined;
  const seen = new Set<string>();
  while (typeof link === "string") {
    if (seen.has(link)) throw new Error("Cyclic USD surface graph.");
    seen.add(link);
    const dot = link.indexOf(".");
    shader = asset.prims.get(link.slice(0, dot));
    if (shader?.typeName !== "NodeGraph") break;
    link = shader.properties.get(link.slice(dot + 1) + ".connect")?.value;
  }
  const options: StandardMaterialOptions = {};
  const id = shader?.properties.get("info:id")?.value;
  if (
    !shader ||
    typeof id !== "string" ||
    ![
      "arnold:openpbr_surface",
      "ND_open_pbr_surface_surfaceshader",
      "ND_openpbr_surface_surfaceshader",
    ].includes(id)
  )
    return { shader, options };
  const properties = new Map(shader.properties);
  for (const [from, to] of Object.entries(aliases))
    for (const suffix of ["", ".connect"]) {
      const p = properties.get("inputs:" + from + suffix);
      if (p) properties.set("inputs:" + to + suffix, p);
    }
  const input = (name: string) => properties.get("inputs:" + name)?.value;
  function n(name: string, fallback: number) {
    const v = input(name) ?? fallback;
    if (typeof v !== "number" || !Number.isFinite(v))
      throw new Error("Invalid USD OpenPBR factor.");
    return v;
  }
  const rgb = (name: string, fallback: number[]) =>
    usdNumbers(input(name) ?? fallback, 3) as [number, number, number];
  const film = n("thin_film_thickness", 0.4) * 1000,
    transmission = n("transmission_weight", 0),
    depth = n("transmission_depth", 0);
  options.transmission = transmission;
  options.thickness = depth;
  options.attenuationColor = rgb("transmission_color", [1, 1, 1]);
  options.attenuationDistance = depth || Infinity;
  options.iridescence = n("thin_film_weight", 0);
  options.iridescenceIOR = n("thin_film_ior", 1.5);
  options.iridescenceThicknessRange = [film, film];
  options.anisotropy = n("specular_roughness_anisotropy", 0);
  options.specularIntensity = n("specular_weight", 1);
  options.specularColor = rgb("specular_color", [1, 1, 1]);
  const sheen = n("fuzz_weight", 0);
  options.sheenColor = rgb("fuzz_color", [1, 1, 1]).map((v) => v * sheen) as [
    number,
    number,
    number,
  ];
  options.sheenRoughness = n("fuzz_roughness", 0.5);
  const emissive =
      input("emissiveColor.connect") === undefined
        ? rgb("emissiveColor", [1, 1, 1])
        : [1, 1, 1],
    luminance = n("emission_luminance", 0);
  options.emissive = emissive.map((v) => v * luminance) as [
    number,
    number,
    number,
  ];
  return { shader: { ...shader, properties }, options };
}
