/**
 * The independent CPU oracle for the volume sampling-graph comparison.
 *
 * A unit box holds a constant density field; the camera sits on the box's
 * entry-face plane looking down -Z, so the center ray spends exactly one world
 * unit inside the medium. Both engines march the camera-to-exit ray in
 * `steps` equal world-length steps and accumulate, back to front,
 *
 *   outgoing = outgoing * exp(-density * stepLength) + density * stepLength
 *
 * per channel, where the per-channel density is the sampled field value times
 * the scattering tint. r187 reaches the same recurrence through
 * `VolumetricLightingModel` with a point light of decay 0: its step light is
 * `0.01 * lightColor * scatteringNode`, so a white light of intensity 50
 * reproduces the native grey march and intensity 100 with a
 * `vec3(1, 0, 0) * 0.5` scattering graph reproduces the red one. This file
 * imports no renderer.
 */

/** Voxels per axis, matching the scalar-volume template's 16³ field. */
export const SIZE = 16;

/** Render target edge in pixels. Odd, so the center pixel sits on NDC (0, 0). */
export const TARGET = 9;

/** The center texel's pixel coordinates. */
export const CENTER_TEXEL = [4, 4];

/** An off-axis texel pair, symmetric about the center so a flipped readback row order cannot change the compared value. */
export const OFF_AXIS_TEXELS = [
  [2, 6],
  [6, 2],
];

/** Both cameras' vertical field of view in degrees. */
export const FIELD_OF_VIEW = 45;

/** The constant field density inside the unit box. */
export const DENSITY = 0.5;

/**
 * The marched configurations. `lightIntensity` and `scatteringNode` drive the
 * r187 `VolumeNodeMaterial`; `tint` and `density` drive the native pass. With
 * a decay-0 point light the r187 step light is `0.01 * intensity * tint *
 * density`, so each row's pair produces the same per-channel density.
 */
export const VOLUME_ROWS = [
  {
    id: "grey-steps-8",
    steps: 8,
    tint: [1, 1, 1],
    density: DENSITY,
    lightIntensity: 50,
    scatteringNode: null,
  },
  {
    id: "grey-steps-32",
    steps: 32,
    tint: [1, 1, 1],
    density: DENSITY,
    lightIntensity: 50,
    scatteringNode: null,
  },
  {
    id: "red-steps-8",
    steps: 8,
    tint: [1, 0, 0],
    density: DENSITY,
    lightIntensity: 100,
    scatteringNode: [1, 0, 0],
  },
  {
    id: "empty-steps-8",
    steps: 8,
    tint: [1, 0, 0],
    density: 0,
    lightIntensity: 0,
    scatteringNode: [1, 0, 0],
  },
];

/**
 * The world-space length of the pixel ray's segment inside the unit box. The
 * camera sits on the entry-face plane, so the ray enters at the camera and
 * exits one `1 / cos(angle)` unit later on the far face.
 */
export function texelRayLength(px, py) {
  const ndcX = ((px + 0.5) / TARGET) * 2 - 1;
  const ndcY = ((py + 0.5) / TARGET) * 2 - 1;
  const half = Math.tan((FIELD_OF_VIEW * Math.PI) / 180 / 2);
  return Math.hypot(1, ndcX * half, ndcY * half);
}

/** Beer–Lambert transmittance of the whole in-box segment. */
export function volumeTransmittance(density, rayLength) {
  return Math.exp(-density * rayLength);
}

/** The march, replayed step by step exactly as both engines accumulate it. */
export function volumeMarchExpected({ steps, tint, density, rayLength }) {
  const delta = rayLength / steps;
  const outgoing = [0, 0, 0];
  for (let j = 0; j < steps; j++)
    for (let channel = 0; channel < 3; channel++) {
      const d = tint[channel] * density;
      outgoing[channel] = outgoing[channel] * Math.exp(-d * delta) + d * delta;
    }
  return outgoing;
}

/** The geometric series the step recurrence sums, for cross-checking the loop. */
export function volumeMarchClosedForm({ steps, tint, density, rayLength }) {
  const delta = rayLength / steps;
  return tint.map((t) => {
    const d = t * density;
    if (d === 0) return 0;
    const falloff = Math.exp(-d * delta);
    return (d * delta * (1 - Math.pow(falloff, steps))) / (1 - falloff);
  });
}
