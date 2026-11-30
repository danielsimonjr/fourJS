import type { SpotLight } from "./light.js";

/** Sets the spot shadow camera’s cone multiplier and horizontal-to-vertical projection ratio. */
export function setSpotShadowProjection(
  light: SpotLight,
  focus = 1,
  aspect = 1,
): void {
  if (!(
    focus > 0 &&
    aspect > 0 &&
    Number.isFinite(focus) &&
    Number.isFinite(aspect)
  ))
    throw new RangeError(
      "Spot shadow focus and aspect must be finite and positive.",
    );
  light.shadowProjection = { focus, aspect };
}
