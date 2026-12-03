// Independent CPU oracle for the r187 lighting-node constructor rows. This file
// imports neither fourJS nor three: it owns the fixture's authored constants and
// evaluates r187's lighting-node semantics — `AnalyticLightNode` color times
// intensity, `PointLightNode` distance attenuation (`getDistanceAttenuation`,
// Frostbite equation 26), the material-lighting contributions of `AONode` and
// `IrradianceNode`, the model's direct and indirect terms, and the
// `LightsNode.setup` backdrop blend — per sampled pixel.

/**
 * The view covers the quad exactly: an orthographic [-1, 1] square, so a pixel
 * center maps linearly onto the quad. Lights sit on the camera's side (positive
 * z) of the z = 0 quad, so the direction toward each light keeps a positive
 * component along the quad's world normal (0, 0, 1).
 */
export const TARGET_SIZE = 8;
export const SAMPLE_PIXEL_Y = 4;
export const SAMPLE_PIXEL_XS = [0, 3, 4, 7];

/**
 * Light A: a bounded point light. `threeIntensity` is r187's intensity; the
 * fourJS mirror light uses `threeIntensity / pi`, because the engine packs
 * `color * intensity` in native diffuse units (three.js intensity over pi) and
 * the mirror multiplies the packed color by pi again.
 */
export const LIGHT_A = {
  position: [0.4, 0.2, 1.4],
  color: [0.9, 0.5, 0.3],
  threeIntensity: 2 * Math.PI,
  range: 5,
  decay: 2,
};

/** Light B: unbounded with a linear decay, so its falloff differs from A's. */
export const LIGHT_B = {
  position: [-0.5, -0.3, 1.0],
  color: [0.2, 0.6, 0.9],
  threeIntensity: 3 * Math.PI,
  range: 0,
  decay: 1,
};

/** The irradiance contribution `IrradianceNode` adds to the context. */
export const IRRADIANCE = [0.3, 0.2, 0.1];

/** The backdrop color, sweeping with the u coordinate. */
export const BACKDROP_LOW = [0.6, 0.1, 0.4];
export const BACKDROP_HIGH = [0.1, 0.5, 0.7];

/** r187's `getDistanceAttenuation`: inverse `max(d^decay, 0.01)` windowed by the squared smooth range cutoff. */
function distanceAttenuation(distance, cutoffDistance, decayExponent) {
  const falloff = 1 / Math.max(Math.pow(distance, decayExponent), 0.01);
  if (cutoffDistance > 0) {
    const window = Math.max(0, 1 - Math.pow(distance / cutoffDistance, 4));
    return falloff * window * window;
  }
  return falloff;
}

/** The quad's u coordinate at a pixel center. */
export function pixelU(pixelX) {
  return (pixelX + 0.5) / TARGET_SIZE;
}

/** The quad's world position at a pixel center. */
export function pixelWorld(pixelX) {
  const ndc = ((pixelX + 0.5) / TARGET_SIZE) * 2 - 1;
  return [ndc, 0, 0];
}

/** The fixture's probe model: Lambert direct against the quad's world normal, and an indirect term scaled by ambient occlusion. */
export function expectedLightingPixel(pixelX, row) {
  const world = pixelWorld(pixelX);
  const u = pixelU(pixelX);
  const directDiffuse = [0, 0, 0];
  for (const light of row.lights) {
    const delta = [
      light.position[0] - world[0],
      light.position[1] - world[1],
      light.position[2] - world[2],
    ];
    const distance = Math.hypot(...delta);
    const directionZ = delta[2] / distance;
    const attenuation = distanceAttenuation(distance, light.range, light.decay);
    for (let channel = 0; channel < 3; channel += 1) {
      directDiffuse[channel] +=
        light.color[channel] *
        light.threeIntensity *
        attenuation *
        Math.max(directionZ, 0);
    }
  }
  const indirectDiffuse = [0, 0, 0];
  if (row.materialLightings) {
    // The row's material lightings are one AONode (the ambient occlusion is
    // the viewport's u coordinate) and one IrradianceNode (a constant color).
    const occlusion = u;
    for (let channel = 0; channel < 3; channel += 1)
      indirectDiffuse[channel] = IRRADIANCE[channel] * occlusion;
  }
  const total = [0, 0, 0];
  for (let channel = 0; channel < 3; channel += 1)
    total[channel] = directDiffuse[channel] + indirectDiffuse[channel];
  if (row.backdrop) {
    const backdrop = [
      BACKDROP_LOW[0] + (BACKDROP_HIGH[0] - BACKDROP_LOW[0]) * u,
      BACKDROP_LOW[1] + (BACKDROP_HIGH[1] - BACKDROP_LOW[1]) * u,
      BACKDROP_LOW[2] + (BACKDROP_HIGH[2] - BACKDROP_LOW[2]) * u,
    ];
    const alpha = u;
    for (let channel = 0; channel < 3; channel += 1)
      total[channel] = total[channel] * (1 - alpha) + backdrop[channel] * alpha;
  }
  return [total[0], total[1], total[2], 1];
}
