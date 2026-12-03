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

/**
 * The challenger rows' backdrop. It is one constant colour, so a row cannot be
 * satisfied by a backdrop that silently sweeps with the viewport when the test
 * means to hold it at a fixed alpha, and its three channels differ from each
 * other so a swapped channel shows.
 */
export const FLAT_BACKDROP = [0.15, 0.75, 0.35];

/**
 * Challenger light C: a decay-0 point light. r187's `getDistanceAttenuation`
 * raises the distance to the decay exponent, so exponent 0 makes the falloff
 * `1 / max(d^0, 0.01) = 1` everywhere — no inverse-square term at all. A port
 * that hard-codes exponent 2 renders a different pixel.
 */
export const LIGHT_C_DECAY0 = {
  position: [0.75, 0.45, 0.9],
  color: [0.35, 0.8, 0.55],
  threeIntensity: 1.25 * Math.PI,
  range: 0,
  decay: 0,
};

/**
 * Challenger light D: a light whose range (0.4) is far below its distance from
 * every sampled texel (~1.6), so `1 - (d/range)^4` clamps to zero and the light
 * contributes nothing. r187 still runs the light through the model, so a port
 * that skips or clamps the cutoff differently diverges.
 */
export const LIGHT_D_PAST_CUTOFF = {
  position: [-0.9, 0.55, 1.6],
  color: [0.8, 0.2, 0.65],
  threeIntensity: 5 * Math.PI,
  range: 0.4,
  decay: 2,
};

/**
 * The three-light array the order row renders. The colour channels deliberately
 * cross over (A is warm, C is green-heavy, D is magenta) so a port that reorders
 * the array still sums the same channels — the order row exists because r187's
 * `LightsNode.setup` iterates and applies, and any model whose terms do not
 * commute makes the array order observable.
 */
export const ORDER_LIGHTS = [LIGHT_A, LIGHT_C_DECAY0, LIGHT_B];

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

/**
 * The fixture's probe model: Lambert direct against the quad's world normal, and
 * an indirect term scaled by ambient occlusion.
 *
 * `row.materialLightings` selects the AO (`u`) and irradiance contributions.
 * `row.backdrop` selects the viewport-sweeping backdrop pair with `alpha = u`.
 * The challenger fields narrow that shape further:
 *
 * - `row.flatBackdrop` — a constant `FLAT_BACKDROP` instead of the sweep.
 * - `row.backdropAlpha` — an explicit constant alpha. `null` (with
 *   `flatBackdrop`) is the replace form; a number is the mix form, including
 *   the two ends `0` and `1`.
 * - `row.ao` — an explicit ambient occlusion term replacing the `u` sweep.
 * - `row.singleLight` — the r187 default-argument row: one light, evaluated
 *   for every sampled texel without any material lighting.
 */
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
    // The row's material lightings are one AONode and one IrradianceNode. The
    // default AO operand is the viewport's u coordinate, and both defaults have
    // to be modelled: r187's context starts at irradiance 0 and ambient
    // occlusion 1, so an AO-only row is purely zero and an irradiance-only row
    // passes its irradiance through untouched.
    const occlusion =
      row.hasAO === false ? 1 : row.ao === undefined ? u : row.ao;
    const irradiance = row.hasIrradiance === false ? [0, 0, 0] : IRRADIANCE;
    for (let channel = 0; channel < 3; channel += 1)
      indirectDiffuse[channel] = irradiance[channel] * occlusion;
  }
  const total = [0, 0, 0];
  for (let channel = 0; channel < 3; channel += 1)
    total[channel] = directDiffuse[channel] + indirectDiffuse[channel];
  if (row.backdrop || row.flatBackdrop) {
    const backdrop = row.flatBackdrop
      ? [...FLAT_BACKDROP]
      : [
          BACKDROP_LOW[0] + (BACKDROP_HIGH[0] - BACKDROP_LOW[0]) * u,
          BACKDROP_LOW[1] + (BACKDROP_HIGH[1] - BACKDROP_LOW[1]) * u,
          BACKDROP_LOW[2] + (BACKDROP_HIGH[2] - BACKDROP_LOW[2]) * u,
        ];
    if (row.backdropAlpha === null) {
      // `LightsNode.setup`: a backdrop without an alpha replaces total diffuse,
      // so the direct and indirect terms vanish entirely.
      for (let channel = 0; channel < 3; channel += 1)
        total[channel] = backdrop[channel];
    } else {
      const alpha = row.backdropAlpha ?? u;
      for (let channel = 0; channel < 3; channel += 1)
        total[channel] =
          total[channel] * (1 - alpha) + backdrop[channel] * alpha;
    }
  }
  return [total[0], total[1], total[2], 1];
}
