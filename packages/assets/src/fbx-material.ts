import { linearMeshChannel } from "./mesh-loader-support.js";
import { modelError } from "./model-package.js";
/** A named FBX Lambert or Phong surface, with colors decoded into linear RGB. */
export interface FbxMaterial {
  readonly id: string;
  readonly name: string;
  readonly shading: string;
  readonly diffuse: readonly [red: number, green: number, blue: number];
  readonly emissive: readonly [red: number, green: number, blue: number];
  readonly emissiveIntensity: number;
  readonly specular: readonly [red: number, green: number, blue: number];
  readonly shininess: number;
  readonly opacity: number;
}
const colors = [
  "Diffuse",
  "DiffuseColor",
  "Emissive",
  "EmissiveColor",
  "Specular",
  "SpecularColor",
];
const numbers = [
  "EmissiveFactor",
  "Shininess",
  "Opacity",
  "TransparencyFactor",
];
/** Selects material channels before decoding binary property lists. */
export function isFbxMaterialProperty(key: string) {
  return colors.includes(key) || numbers.includes(key);
}
/** Decodes FBX surface colors, shininess and legacy transparency overrides. */
export function fbxMaterial(
  header: string[],
  shading: string,
  props: string[][],
): FbxMaterial {
  const entries = new Map(
    props
      .filter((p) => isFbxMaterialProperty(p[0]))
      .map((p) => [p[0], p.slice(4)]),
  );
  function values(key: string, size: number) {
    const raw = entries.get(key);
    if (!raw) return undefined;
    const v = raw.map(Number);
    if (
      v.length !== size ||
      v.some((n, i) => !raw[i] || !Number.isFinite(Math.fround(n)))
    )
      modelError("fbx", "Invalid FBX material property " + key + ".");
    return v;
  }
  function color(key: string, fallback: number): FbxMaterial["diffuse"] {
    const v = values(key, 3) ?? values(key + "Color", 3);
    if (!v) return [fallback, fallback, fallback];
    return [
      linearMeshChannel(v[0]),
      linearMeshChannel(v[1]),
      linearMeshChannel(v[2]),
    ];
  }
  const scalar = (key: string, fallback: number) =>
    values(key, 1)?.[0] ?? fallback;
  let opacity = 1 - scalar("TransparencyFactor", 0);
  if (opacity === 0 || opacity === 1) opacity = scalar("Opacity", 1);
  return {
    id: header[0],
    name: header[1].replace(/^Material::/, "").split("\0", 1)[0],
    shading: shading.toLowerCase(),
    diffuse: color("Diffuse", 1),
    emissive: color("Emissive", 0),
    specular: color("Specular", linearMeshChannel(17 / 255)),
    shininess: scalar("Shininess", 30),
    emissiveIntensity: scalar("EmissiveFactor", 1),
    opacity,
  };
}
