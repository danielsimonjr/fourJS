import {
  shaderRangeFogFactor,
  shaderDensityFogFactor,
  shaderExponentialHeightFogFactor,
  shaderProjectionDepth,
  shaderViewportDepth,
} from "@fourjs/materials";
import type { Light, DirectionalLight, SpotLight } from "./lights.js";
import {
  cameraNear,
  cameraFar,
  cameraProjectionMatrix,
  objectPosition,
  objectViewPosition,
  positionView,
} from "./tsl-attributes.js";
import { targetValue } from "./tsl-attribute-bindings.js";
import { positionWorld } from "./tsl-uv.js";
import { node, snapshot, type TslInput } from "./tsl-core.js";

/** Smooth range fog evaluated at the current fragment's forward view depth. */
export function rangeFogFactor(near: TslInput, far: TslInput) {
  const a = snapshot(near),
    z = snapshot(far);
  return node((b) =>
    shaderRangeFogFactor(
      b,
      a(b),
      z(b),
      positionView.build(b).swizzle("z").negate(),
    ),
  );
}
/** Squared exponential fog at the current fragment's forward view depth. */
export function densityFogFactor(density: TslInput) {
  const factor = snapshot(density);
  return node((b) =>
    shaderDensityFogFactor(
      b,
      factor(b),
      positionView.build(b).swizzle("z").negate(),
    ),
  );
}
/** Exponential fog proportional to the distance below a Y-up world-space height. */
export function exponentialHeightFogFactor(
  density: TslInput,
  height: TslInput,
) {
  const factor = snapshot(density),
    surface = snapshot(height);
  return node((b) =>
    shaderExponentialHeightFogFactor(
      b,
      factor(b),
      surface(b),
      positionWorld.build(b).swizzle("y"),
      positionView.build(b).swizzle("z").negate(),
    ),
  );
}

/** Linearly normalized depth from the active view or a sampled depth in its projection. */
export function linearDepth(value?: TslInput | null) {
  const input = value == null ? undefined : snapshot(value);
  return node((b) => {
    const near = cameraNear.build(b),
      far = cameraFar.build(b);
    if (!input)
      return shaderViewportDepth(b, "linearDepth", {
        near,
        far,
        viewZ: positionView.build(b).swizzle("z"),
      });
    const inputDepth = input(b);
    const linear = shaderViewportDepth(b, "linearDepth", {
      near,
      far,
      inputDepth,
    });
    const eye = cameraProjectionMatrix
      .build(b)
      .multiply([0, 0, 0, 1])
      .swizzle("w");
    return eye.compare("==", 0).choose(linear, inputDepth);
  });
}
/** Convert logarithmic depth into perspective depth when the supplied depth uses logarithmic storage. */
export function projectionDepth(value: TslInput, logarithmicDepth = false) {
  const read = snapshot(value);
  return node((b) =>
    logarithmicDepth
      ? shaderProjectionDepth(
          b,
          read(b),
          cameraNear.build(b),
          cameraFar.build(b),
          true,
        )
      : read(b),
  );
}

/** World-space position of a specified scene emitter. */
export function lightPosition(light: Light) {
  return objectPosition(light);
}
/** Position of a specified emitter in the active view. */
export function lightViewPosition(light: Light) {
  return objectViewPosition(light);
}
type AimedLight = DirectionalLight | SpotLight;
/** Live world-space target of a spot or directional light. */
export function lightTargetPosition(light: AimedLight) {
  return targetValue(light, false);
}
/** Unit vector from the target toward its light in the active view. */
export function lightTargetDirection(light: AimedLight) {
  const from = objectViewPosition(light),
    to = targetValue(light, true);
  return node((b) => {
    const delta = from.build(b).subtract(to.build(b));
    return delta.divide(delta.length().max(1e-8));
  });
}

interface Falloff {
  cutoffDistance: TslInput;
  decayExponent: TslInput;
}
/** Inverse power falloff with a squared fourth-order range cutoff. */
export function getDistanceAttenuation(
  input: Falloff & { lightDistance: TslInput },
) {
  const length = snapshot(input.lightDistance),
    cutoff = snapshot(input.cutoffDistance),
    decay = snapshot(input.decayExponent);
  return node((b) => {
    const d = length(b),
      range = cutoff(b),
      power = decay(b);
    const distanceFactor = power
      .compare("==", 0)
      .choose(1, d.pow(power).max(0.01).reciprocal());
    const limited = range.compare(">", 0);
    const window = d
      .divide(limited.choose(range, 1))
      .fourthPower()
      .oneMinus()
      .saturate()
      .square();
    return distanceFactor.multiply(limited.choose(window, 1));
  });
}
/** Transform a surface-to-light vector and authored radiance into a point-light sample. */
export function directPointLight(
  input: Falloff & { color: TslInput; lightVector: TslInput },
) {
  const vector = node(snapshot(input.lightVector));
  const distance = vector.length();
  const strength = getDistanceAttenuation({
    lightDistance: distance,
    cutoffDistance: input.cutoffDistance,
    decayExponent: input.decayExponent,
  });
  return {
    lightDirection: vector.div(distance.max(1e-8)),
    lightColor: strength.mul(input.color),
  };
}
