import type { PointLight, RectAreaLight, SpotLight } from "./light.js";

/** Light types with an intensity-to-luminous-flux conversion.
 * @inline
 */
type PowerLight = PointLight | SpotLight | RectAreaLight;

function lumensPerIntensity(light: PowerLight): number {
  if ("width" in light) return Math.PI * light.width * light.height;
  // Native punctual intensity includes the Lambertian division by pi.
  return Math.PI * Math.PI * (light.lightType === "point" ? 4 : 1);
}

/** Returns luminous flux in lumens, accounting for the native intensity convention and emitter area. */
export function getLightPower(light: PowerLight): number {
  return light.intensity * lumensPerIntensity(light);
}

/** Sets luminous flux in lumens using the current emitter dimensions. */
export function setLightPower(light: PowerLight, lumens: number): void {
  const factor = lumensPerIntensity(light);
  if (!Number.isFinite(lumens) || lumens < 0 || !(factor > 0))
    throw new RangeError(
      "Light power requires nonnegative finite lumens and positive emitting area.",
    );
  light.intensity = lumens / factor;
}
