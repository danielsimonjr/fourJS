import type { StandardMaterial } from "@fourjs/materials";
import { writeThreeColor } from "./three-color.js";

// A native standard surface stores the product of sheen color and strength.
// Retain the source scale and family, including on a neutral physical surface.
export const threePhysicalSheen = /* @__PURE__ */ new WeakMap<
  StandardMaterial,
  { strength: number; color: number }
>();

/** Emits current physical factors. Standard surfaces can acquire physical layers after import. */
export function writeThreePhysicalMaterial(m: StandardMaterial) {
  const original = threePhysicalSheen.get(m);
  const sheen = Math.max(original?.strength ?? 0, ...m.sheenColor);
  const [minimum, maximum] = m.iridescenceThicknessRange;
  if (
    original === undefined &&
    !(
      m.clearcoat ||
      m.clearcoatRoughness ||
      m.diffuseRoughness ||
      m.retroreflectivity ||
      m.anisotropy ||
      m.anisotropyRotation ||
      m.iridescence ||
      m.iridescenceIOR !== 1.3 ||
      minimum !== 100 ||
      maximum !== 400 ||
      m.ior !== 1.5 ||
      m.specularIntensity !== 1 ||
      m.specularColor.some((v) => v !== 1) ||
      m.transmission ||
      m.thickness ||
      m.attenuationDistance !== Infinity ||
      m.attenuationColor.some((v) => v !== 1) ||
      m.dispersion ||
      sheen ||
      m.sheenRoughness
    )
  )
    return;
  return {
    type: "MeshPhysicalMaterial",
    clearcoat: m.clearcoat,
    clearcoatRoughness: m.clearcoatRoughness,
    diffuseRoughness: m.diffuseRoughness,
    retroreflectivity: m.retroreflectivity,
    anisotropy: m.anisotropy,
    anisotropyRotation: m.anisotropyRotation,
    iridescence: m.iridescence,
    iridescenceIOR: m.iridescenceIOR,
    iridescenceThicknessMinimum: minimum,
    iridescenceThicknessMaximum: maximum,
    reflectivity: Math.min(1, Math.max(0, (2.5 * (m.ior - 1)) / (m.ior + 1))),
    specularIntensity: m.specularIntensity,
    specularColor: writeThreeColor(m.specularColor),
    transmission: m.transmission,
    thickness: m.thickness,
    // JSON would turn Infinity into null. Omitting the field keeps Three's default.
    ...(Number.isFinite(m.attenuationDistance) && {
      attenuationDistance: m.attenuationDistance,
    }),
    attenuationColor: writeThreeColor(m.attenuationColor),
    dispersion: m.dispersion,
    sheen,
    sheenColor: sheen
      ? writeThreeColor(m.sheenColor.map((v) => v / sheen))
      : (original?.color ?? 0),
    sheenRoughness: m.sheenRoughness,
  };
}
