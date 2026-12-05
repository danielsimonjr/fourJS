/**
 * Independent expected values for `SubsurfaceScatteringShader` and `ToonShader`
 * (#1409e-7), the lit pair of the scene-input add-on packets.
 *
 * This file imports no renderer and no fourJS package. Its only import is the
 * shared #1409e-0 scene contract (`addon-scene-inputs-expected.mjs`): the
 * 32×32 box-and-sphere harness, its camera pose, its texel oracle and its
 * half-float write unit. Neither the scene nor the camera is rebuilt here.
 *
 * ## The drawn scene
 *
 * Both engines draw **only the harness sphere** — the `radius 0.4` sphere at
 * `(0.8, 0.4, 0.2)` the #1409e-0 harness built — into a fresh half-float
 * target cleared to the harness clear colour. The box is hidden: every
 * sampled texel is a sphere-interior texel of the same ray oracle (at least
 * one texel inside the disc's rasterized boundary, where the covering triangle
 * is unambiguous), plus one background pin. The destination is `rgba16float`
 * on fourJS and `THREE.HalfFloatType` on r187, so the lit linear values are
 * compared without an eight-bit round trip and r187's `colorspace_fragment`
 * include is the working-space identity it is for a render target.
 *
 * ## The fragment frame this file ports
 *
 * Both materials shade the sphere's **interpolated vertex normals**. On the
 * harness's 256×128 tessellation the two engines' sphere meshes share one
 * vertex set (fourJS's `(column, ring)` grid is r187's `(ix, iy)` grid at
 * `ix = W/2 − column`, `iy = H − ring`, positions equal to 1.7e-16) and one
 * triangulation (both split every quad along the same diagonal), so a
 * fragment's interpolated normal is engine-independent: it is the radial
 * direction of the point where the pixel-centre ray pierces the covering
 * triangle's plane. {@link sphereFrame} computes exactly that point — ray
 * versus the triangle plane of the r187 triangulation — and returns its radial
 * as the view-space normal plus the unit view-space direction toward the
 * camera (`normalize(vViewPosition)` in r187's terms). At the sampled texels
 * the plane point trails the analytic sphere hit by at most
 * {@link SPHERE_PLANE_ANALYTIC_NORMAL_MAX} in ‖·‖ on the normal (measured
 * worst on any sphere-kind texel: **3.165e-4** at `(25, 12)`). Swapping the
 * port to the harness analytic radial at the eight pins moves RGB by at most
 * {@link SPHERE_PLANE_ANALYTIC_FRAGMENT_MAX} — below {@link SUBSURFACE_MEASURED},
 * which is derived only from the engines' float32/half-float pipeline against
 * this plane-point frame, not from that normal gap. The plane-point oracle is
 * still mandatory: it is what the shared tessellation interpolates.
 *
 * ## `SubsurfaceScatteringShader` (`three/addons/shaders/SubsurfaceScatteringShader.js`)
 *
 * The module merges `ShaderLib.phong`'s uniforms with the seven thickness
 * uniforms and inserts one extra direct-light term beside the Phong one. The
 * port below is that shader for the drawn configuration: **one directional
 * light**, no maps, no ambient, no emissive —
 *
 * - `RE_Direct_BlinnPhong` (`lights_phong_pars_fragment`): `dotNL` saturate,
 *   `BRDF_Lambert` (`RECIPROCAL_PI * diffuseColor`), and `BRDF_BlinnPhong` —
 *   `F_Schlick`'s `exp2((−5.55473·dotVH − 6.98316)·dotVH)` fresnel with
 *   `f90 = 1`, `G_BlinnPhong_Implicit` = 0.25, and `D_BlinnPhong` =
 *   `RECIPROCAL_PI·(shininess·0.5 + 1)·pow(dotNH, shininess)`.
 * - `RE_Direct_Scattering` (the module's own function): `thickness` is
 *   `thicknessColor * texture2D(thicknessMap, uv).r`, the scattering half is
 *   `normalize(directLight.direction + geometryNormal * thicknessDistortion)`,
 *   the lobe is `pow(saturate(dot(geometryViewDir, −scatteringHalf)),
 *   thicknessPower) * thicknessScale`, and the term is
 *   `(scatteringDot + thicknessAmbient) * thickness * thicknessAttenuation *
 *   directLight.color`.
 * - The thickness map is a 1×1 texel of 1 (the packet's contract), so the map
 *   sample is the constant 1 on both engines and the interpolated `vUv` never
 *   reaches the port.
 *
 * The light sits below-behind the sphere (`LIGHT_VIEW`): the scattering lobe
 * is live at every sampled texel (`dot(viewDir, −scatteringHalf) ≈ 0.46…0.53`)
 * and `sphere-lit` also catches the Phong diffuse (`dotNL ≈ 0.05`), so the
 * merged shader's two paths are both live and the `thicknessPower` pair (2
 * and 4) moves every sampled texel.
 *
 * ## `ToonShader` — the two-band style only (`three/addons/shaders/ToonShader.js`)
 *
 * `ToonShader.js` exports four styles; this packet draws **`ToonShader2`**, the
 * two-band style, and no other. Its fragment needs only the interpolated
 * view-space normal and the authored uniforms — there is no `rand`, no texture
 * and no scene light:
 *
 * - `light = max(dot(normalize(vNormal), uDirLightPos), 0)` — `uDirLightPos`
 *   is used **un-normalized**, so its magnitude is part of the value.
 * - `camera = max(dot(normalize(vNormal), vec3(0, 0, 1)), 0.4)`.
 * - Band one multiplies the base colour by `uLineColor1` when
 *   `length(uAmbientLightColor + uDirLightColor * light) < 1`; band two
 *   multiplies by `uLineColor2` when the same length at `camera` is `< 0.5`.
 *
 * With the authored 0.32 light colour the band thresholds sit at light ≈ 1.80
 * and camera ≈ 0.897 — inside the disc's normal range — so both bands fire:
 * band two is on at the three sampled texels whose view normal tilts past
 * z ≈ 0.897, and the two `uDirLightPos` rows flip different texels through
 * band one.
 *
 * ## Readback order
 *
 * `bx`/`by` address a texel in the harness oracle's order: row 0 is the
 * **bottom** row, as in `addon-scene-inputs-expected.mjs` and every merged
 * film/blur/add-on oracle.
 */

import {
  ASPECT,
  CLEAR,
  EYE,
  FAR,
  FIELD_OF_VIEW,
  NEAR,
  SIZE,
  SPHERE_CENTER,
  SPHERE_RADIUS,
  SPHERE_SEGMENTS,
  TARGET,
  UP,
  halfFloatUnit,
  sceneTexel,
} from "./addon-scene-inputs-expected.mjs";

export {
  CLEAR,
  EYE,
  FAR,
  FIELD_OF_VIEW,
  NEAR,
  SIZE,
  halfFloatUnit,
  sceneTexel,
};

// ---------------------------------------------------------------------------
// The camera basis, rebuilt from the harness's published pose inputs
// ---------------------------------------------------------------------------

const normalize = (v) => {
  const length = Math.hypot(v[0], v[1], v[2]);
  return [v[0] / length, v[1] / length, v[2] / length];
};
const subtract = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

/** Backward axis: from target towards the eye; the camera looks down −Z. */
const Z_AXIS = normalize(subtract(EYE, TARGET));
/** Right axis. */
const X_AXIS = normalize(cross(UP, Z_AXIS));
/** Up axis: completes the right-handed basis. */
const Y_AXIS = cross(Z_AXIS, X_AXIS);

/**
 * A world **direction** in view space — the same triple the harness's
 * `toView` produces for a point at `EYE + v`, without the point round trip.
 */
function directionToView(v) {
  return [dot(v, X_AXIS), dot(v, Y_AXIS), dot(v, Z_AXIS)];
}

/** A view-space direction in world space — the basis applied as columns. */
function directionToWorld(v) {
  return [
    X_AXIS[0] * v[0] + Y_AXIS[0] * v[1] + Z_AXIS[0] * v[2],
    X_AXIS[1] * v[0] + Y_AXIS[1] * v[1] + Z_AXIS[1] * v[2],
    X_AXIS[2] * v[0] + Y_AXIS[2] * v[1] + Z_AXIS[2] * v[2],
  ];
}

/** The world-space direction a texel-centre ray travels. */
function texelRay(bx, by) {
  const ndcX = (2 * (bx + 0.5)) / SIZE - 1;
  const ndcY = (2 * (by + 0.5)) / SIZE - 1;
  const view = [
    ndcX * Math.tan(FIELD_OF_VIEW / 2) * ASPECT,
    ndcY * Math.tan(FIELD_OF_VIEW / 2),
    -1,
  ];
  return directionToWorld(view);
}

/**
 * The harness sphere's surface point under one texel-centre ray (the
 * harness oracle's own quadratic, at {@link SPHERE_CENTER} and
 * {@link SPHERE_RADIUS}), or `null` when the ray misses.
 */
function sphereHit(direction) {
  const offset = subtract(EYE, SPHERE_CENTER);
  const a = dot(direction, direction);
  const b = 2 * dot(offset, direction);
  const c = dot(offset, offset) - SPHERE_RADIUS * SPHERE_RADIUS;
  const discriminant = b * b - 4 * a * c;
  if (discriminant < 0) return null;
  const t = (-b - Math.sqrt(discriminant)) / (2 * a);
  if (t < 0) return null;
  return EYE.map((value, axis) => value + direction[axis] * t);
}

// ---------------------------------------------------------------------------
// The tessellation plane point
// ---------------------------------------------------------------------------

/** The tessellation both engines are asked for, from the harness contract. */
const WIDTH_SEGMENTS = SPHERE_SEGMENTS.widthSegments;
const HEIGHT_SEGMENTS = SPHERE_SEGMENTS.heightSegments;

/** One r187-grid vertex's world position: the local sphere vertex at the mesh's centre. */
function sphereVertex(ix, iy) {
  const theta = (Math.PI * iy) / HEIGHT_SEGMENTS;
  const phi = (2 * Math.PI * ix) / WIDTH_SEGMENTS;
  return [
    SPHERE_CENTER[0] - SPHERE_RADIUS * Math.cos(phi) * Math.sin(theta),
    SPHERE_CENTER[1] + SPHERE_RADIUS * Math.cos(theta),
    SPHERE_CENTER[2] + SPHERE_RADIUS * Math.sin(phi) * Math.sin(theta),
  ];
}

/** Wraps an azimuthal grid index into `0…W−1`. */
const wrapIndex = (ix) =>
  ((ix % WIDTH_SEGMENTS) + WIDTH_SEGMENTS) % WIDTH_SEGMENTS;

/**
 * The point where the texel-centre ray pierces the plane of the tessellation
 * triangle that covers the fragment. The engines' meshes share one vertex set
 * and one triangulation, so the covering triangle is engine-independent; near
 * the disc more than one front-facing triangle can cover a pixel (their planes
 * graze past each other), and the visible one is the **depth minimum** — the
 * smallest ray parameter among the covering candidates — which is the rule the
 * rasterizer's depth test applies. The search walks the 3×3 neighbourhood of
 * the sphere-hit cell so a plane point that slides across a quad border is
 * still found. Returns `null` when the ray misses the sphere.
 */
function planePoint(bx, by) {
  const direction = texelRay(bx, by);
  const spherePoint = sphereHit(direction);
  if (spherePoint === null) return null;
  const radial = normalize(subtract(spherePoint, SPHERE_CENTER));
  const theta = Math.acos(Math.min(1, Math.max(-1, radial[1])));
  let phi = Math.atan2(radial[2], -radial[0]);
  if (phi < 0) phi += 2 * Math.PI;
  const ix =
    Math.floor((phi / (2 * Math.PI)) * WIDTH_SEGMENTS) % WIDTH_SEGMENTS;
  const iy = Math.min(
    HEIGHT_SEGMENTS - 1,
    Math.floor((theta / Math.PI) * HEIGHT_SEGMENTS),
  );
  let winner = null;
  for (let dx = -1; dx <= 1; dx++)
    for (let dy = -1; dy <= 1; dy++) {
      const cellX = wrapIndex(ix + dx);
      const cellY = Math.min(HEIGHT_SEGMENTS - 1, Math.max(0, iy + dy));
      if (cellY !== iy + dy) continue;
      const p00 = sphereVertex(cellX, cellY);
      const p10 = sphereVertex(wrapIndex(cellX + 1), cellY);
      const p01 = sphereVertex(cellX, cellY + 1);
      const p11 = sphereVertex(wrapIndex(cellX + 1), cellY + 1);
      // r187's per-quad split: (a, b, d) = (p11, p10, p01) and (b, c, d) =
      // (p10, p00, p01); fourJS's gridIndices builds the same two triangles.
      for (const triangle of [
        [p11, p10, p01],
        [p10, p00, p01],
      ]) {
        const planeNormal = cross(
          subtract(triangle[1], triangle[0]),
          subtract(triangle[2], triangle[0]),
        );
        const denominator = dot(direction, planeNormal);
        if (Math.abs(denominator) < 1e-14) continue;
        const t = dot(subtract(triangle[0], EYE), planeNormal) / denominator;
        if (winner !== null && t >= winner.t) continue;
        const point = EYE.map((value, axis) => value + direction[axis] * t);
        const edge1 = subtract(triangle[1], triangle[0]);
        const edge2 = subtract(triangle[2], triangle[0]);
        const delta = subtract(point, triangle[0]);
        const d11 = dot(edge1, edge1);
        const d12 = dot(edge1, edge2);
        const d22 = dot(edge2, edge2);
        const d31 = dot(delta, edge1);
        const d32 = dot(delta, edge2);
        const determinant = d11 * d22 - d12 * d12;
        const u = (d31 * d22 - d32 * d12) / determinant;
        const v = (d32 * d11 - d31 * d12) / determinant;
        if ([1 - u - v, u, v].every((weight) => weight >= -1e-9))
          winner = { point, t };
      }
    }
  return winner;
}

/**
 * One texel's lit-shading frame: the interpolated radial **view-space** normal
 * at the tessellation plane point and the unit view-space direction toward the
 * camera (`normalize(vViewPosition)` in r187's terms). `null` when the texel
 * centre ray misses the sphere.
 */
export function sphereFrame(bx, by) {
  const hit = planePoint(bx, by);
  if (hit === null) return null;
  const radial = normalize(subtract(hit.point, SPHERE_CENTER));
  const viewPoint = subtract(hit.point, EYE);
  const viewDir = normalize([
    -dot(viewPoint, X_AXIS),
    -dot(viewPoint, Y_AXIS),
    -dot(viewPoint, Z_AXIS),
  ]);
  return {
    normal: normalize(directionToView(radial)),
    viewDir,
  };
}

// ---------------------------------------------------------------------------
// The light and the authored uniforms
// ---------------------------------------------------------------------------

/** The directional light's direction **toward the light**, view space. */
export const LIGHT_VIEW = Object.freeze(normalize([0.1, -0.75, -0.45]));

/** The same light direction in world space — what both engines aim. */
export const LIGHT_WORLD = Object.freeze(directionToWorld(LIGHT_VIEW));

/** Where the pages place the light node: anywhere on the ray the aim point sees it from. */
export const LIGHT_POSITION = Object.freeze(
  LIGHT_WORLD.map((value) => 5 * value),
);

/** The authored `thicknessColor`, linear RGB — the module's white default replaced. */
const THICKNESS_COLOR = [0.9, 0.5, 0.35];

/** The authored Phong albedo, linear RGB. */
const DIFFUSE = [0.55, 0.32, 0.28];

/** The authored Phong specular, linear RGB. */
const SPECULAR = [0.25, 0.22, 0.18];

/** The authored Blinn-Phong exponent. */
const SHININESS = 12;

/** The one directional light's linear colour and intensity, both engines. */
const LIGHT_COLOR = [1, 1, 1];
const LIGHT_INTENSITY = 1;

/**
 * The subsurface configuration every row draws: the module's thickness
 * defaults (`thicknessDistortion` 0.1, `thicknessAttenuation` 0.1,
 * `thicknessScale` 10) beside authored `thicknessAmbient`, Phong uniforms,
 * a 1×1 thickness map of 1, and the one white directional light.
 */
export const SUBSURFACE_UNIFORMS = Object.freeze({
  diffuse: Object.freeze([...DIFFUSE]),
  specular: Object.freeze([...SPECULAR]),
  shininess: SHININESS,
  thicknessMapValue: 1,
  thicknessColor: Object.freeze([...THICKNESS_COLOR]),
  thicknessDistortion: 0.1,
  thicknessAmbient: 0.12,
  thicknessAttenuation: 0.1,
  thicknessScale: 10,
  lightColor: Object.freeze([...LIGHT_COLOR]),
  lightIntensity: LIGHT_INTENSITY,
});

/** Toon band-one's `uLineColor1`, linear RGB — the module's 0x808080 default converted. */
const LINE_COLOR_1 = [0.2158605, 0.2158605, 0.2158605];

/** Toon band-two's `uLineColor2`, linear RGB — authored green ink. */
const LINE_COLOR_2 = [0.1, 0.4, 0.1];

/** The toon base colour, linear RGB. */
const TOON_BASE = [0.42, 0.64, 0.8];

/** The authored `uDirLightColor`, linear RGB — used un-normalized in both bands. */
const TOON_LIGHT_COLOR = 0.32;

/** The authored `uAmbientLightColor`, linear RGB — the module's 0x050505 default converted. */
const TOON_AMBIENT = 0.001517635;

/** The toon configuration every row draws; only `uDirLightPos` moves. */
export const TOON_UNIFORMS = Object.freeze({
  baseColor: Object.freeze([...TOON_BASE]),
  lightColor: TOON_LIGHT_COLOR,
  ambientColor: TOON_AMBIENT,
  lineColor1: Object.freeze([...LINE_COLOR_1]),
  lineColor2: Object.freeze([...LINE_COLOR_2]),
});

// ---------------------------------------------------------------------------
// The subsurface port
// ---------------------------------------------------------------------------

/** GLSL `saturate`. */
const saturate = (value) => Math.min(1, Math.max(0, value));

/**
 * The port's intermediate terms at one frame — the Phong `dotNL` and the
 * scattering lobe's `saturate(dot(viewDir, −scatteringHalf))` input before the
 * power. The check pins the row schedule's claims on these: every sphere texel
 * sees a live scattering lobe and the right-most sampled texel sees the Phong
 * diffuse.
 */
export function subsurfaceTerms(frame, u) {
  const n = frame.normal;
  const l = u.lightDirection;
  const scatteringHalf = normalize([
    l[0] + n[0] * u.thicknessDistortion,
    l[1] + n[1] * u.thicknessDistortion,
    l[2] + n[2] * u.thicknessDistortion,
  ]);
  return {
    dotNL: saturate(dot(n, l)),
    scatteringInput: saturate(
      dot(frame.viewDir, [
        -scatteringHalf[0],
        -scatteringHalf[1],
        -scatteringHalf[2],
      ]),
    ),
  };
}

/**
 * `lights_phong_pars_fragment`'s `RE_Direct_BlinnPhong` plus the module's
 * `RE_Direct_Scattering`, for one directional light and a 1×1 thickness map
 * of 1, as CPU arithmetic. `frame` is {@link sphereFrame}'s output; `u` is
 * {@link SUBSURFACE_UNIFORMS} with one `thicknessPower` and the light
 * direction. Returns the linear RGBA the fragment writes (`alpha` is the
 * material's 1).
 */
export function subsurfaceExpected(frame, u) {
  const n = frame.normal;
  const v = frame.viewDir;
  const l = u.lightDirection;
  const lightColor = u.lightColor.map((c) => c * u.lightIntensity);
  const dotNL = saturate(dot(n, l));
  const irradiance = lightColor.map((c) => dotNL * c);
  // BRDF_Lambert: RECIPROCAL_PI * diffuseColor.
  const lambert = u.diffuse.map((c) => c / Math.PI);
  const diffuse = irradiance.map((c, i) => c * lambert[i]);
  // BRDF_BlinnPhong: F * (G * D), G = 0.25, D = RECIPROCAL_PI*(shininess*0.5+1)*pow(dotNH, shininess).
  const halfDir = normalize([l[0] + v[0], l[1] + v[1], l[2] + v[2]]);
  const dotNH = saturate(dot(n, halfDir));
  const dotVH = saturate(dot(v, halfDir));
  const fresnel = 2 ** ((-5.55473 * dotVH - 6.98316) * dotVH);
  const F = u.specular.map((f0) => f0 * (1 - fresnel) + fresnel);
  const D = ((u.shininess * 0.5 + 1) / Math.PI) * Math.pow(dotNH, u.shininess);
  const specular = irradiance.map((c, i) => c * (F[i] * 0.25 * D));
  // RE_Direct_Scattering with a 1x1 thickness map of 1.
  const scatteringHalf = normalize([
    l[0] + n[0] * u.thicknessDistortion,
    l[1] + n[1] * u.thicknessDistortion,
    l[2] + n[2] * u.thicknessDistortion,
  ]);
  const scatteringDot =
    Math.pow(
      saturate(
        dot(v, [-scatteringHalf[0], -scatteringHalf[1], -scatteringHalf[2]]),
      ),
      u.thicknessPower,
    ) * u.thicknessScale;
  const thickness = u.thicknessColor.map(
    (t) => (scatteringDot + u.thicknessAmbient) * t * u.thicknessMapValue,
  );
  const scattering = thickness.map((t) => t * u.thicknessAttenuation);
  const out = [0, 0, 0];
  for (let channel = 0; channel < 3; channel++)
    out[channel] =
      diffuse[channel] +
      specular[channel] +
      scattering[channel] * lightColor[channel];
  return [out[0], out[1], out[2], 1];
}

// ---------------------------------------------------------------------------
// The toon port
// ---------------------------------------------------------------------------

/**
 * `ToonShader2`'s fragment for one texel, as CPU arithmetic: the two band
 * thresholds on `length(uAmbientLightColor + uDirLightColor * weight)` with
 * `weight` the saturated light dot and the clamped view-normal z, each band
 * multiplying the running colour by its line colour. Returns RGBA with
 * alpha 1; the render target's working-space output keeps the linear values.
 */
export function toonExpected(frame, u) {
  const n = frame.normal;
  // The module's max(dot, 0): clamped below at zero, un-clamped above —
  // uDirLightPos is used un-normalized, so the weight exceeds 1 freely.
  const light = Math.max(dot(n, u.dirLightPos), 0);
  const camera = Math.max(n[2], 0.4);
  let rgb = [...u.baseColor];
  const weighted = (weight) =>
    Math.hypot(
      u.ambientColor + u.lightColor * weight,
      u.ambientColor + u.lightColor * weight,
      u.ambientColor + u.lightColor * weight,
    );
  if (weighted(light) < 1) rgb = rgb.map((c, i) => c * u.lineColor1[i]);
  if (weighted(camera) < 0.5) rgb = rgb.map((c, i) => c * u.lineColor2[i]);
  return [rgb[0], rgb[1], rgb[2], 1];
}

// ---------------------------------------------------------------------------
// The sampled texels
// ---------------------------------------------------------------------------

/**
 * The texels every row samples: one background pin and eight sphere texels of
 * the harness ray oracle, each far enough inside the disc's rasterized
 * boundary that the covering triangle — and therefore the port's plane point
 * and the engines' interpolated normal — is unambiguous (measured on both
 * projects: the engines' interpolated normals equal the port's radial to the
 * packed readback's own quantum at every one of them, and the disc's boundary
 * band is excluded because there several front-facing triangles can cover one
 * pixel and the depth-minimum rule picks a grazing plane (normal gap up to
 * {@link SPHERE_PLANE_ANALYTIC_NORMAL_MAX}). At the eight interior pins the
 * fragment gap stays below {@link SPHERE_PLANE_ANALYTIC_FRAGMENT_MAX}, so the
 * mask trims ambiguous coverage rather than hiding a port mismatch.
 * `sphere-lit` is the sampled texel the light's diffuse reaches.
 */
export const LIT_TEXELS = Object.freeze([
  Object.freeze({ name: "background", bx: 0, by: 0 }),
  Object.freeze({ name: "sphere-gate", bx: 23, by: 14 }),
  Object.freeze({ name: "sphere-lit", bx: 22, by: 12 }),
  Object.freeze({ name: "sphere-right", bx: 24, by: 14 }),
  Object.freeze({ name: "sphere-left", bx: 22, by: 14 }),
  Object.freeze({ name: "sphere-below", bx: 23, by: 13 }),
  Object.freeze({ name: "sphere-above", bx: 23, by: 15 }),
  Object.freeze({ name: "sphere-upper-right", bx: 24, by: 16 }),
  Object.freeze({ name: "sphere-lower-left", bx: 22, by: 16 }),
]);

// ---------------------------------------------------------------------------
// The row schedules
// ---------------------------------------------------------------------------

/** The two `uDirLightPos` values, view space, used **un-normalized** by the module. */
export const TOON_LIGHT_POS_SOFT = Object.freeze([0.5, 0.15, 1.75]);
export const TOON_LIGHT_POS_STEEP = Object.freeze([8.5, 0.5, -0.5]);

/**
 * The two `SubsurfaceScatteringShader` rows: the packet's `thicknessPower`
 * pair, 2 and then 4, on the harness sphere with the shared configuration.
 */
export const SUBSURFACE_ROWS = Object.freeze([
  Object.freeze({
    id: "subsurface-power-2",
    module: "SubsurfaceScatteringShader",
    uniform: "thicknessPower",
    values: Object.freeze([2, 4]),
    settings: Object.freeze({ thicknessPower: 2 }),
    texels: LIT_TEXELS,
  }),
  Object.freeze({
    id: "subsurface-power-4",
    module: "SubsurfaceScatteringShader",
    uniform: "thicknessPower",
    values: Object.freeze([2, 4]),
    settings: Object.freeze({ thicknessPower: 4 }),
    texels: LIT_TEXELS,
  }),
]);

/**
 * The two `ToonShader` rows: the two-band style at the packet's two
 * `uDirLightPos` values. With the authored 0.32 light colour, band one flips
 * at `dot(normal, uDirLightPos) ≈ 1.80`: `toon-lightpos-soft` keeps band one
 * on at every sphere texel, and `toon-lightpos-steep` flips
 * `sphere-upper-right` off (dot ≈ 1.91 there, ≤ 1.33 everywhere else
 * sampled).
 */
export const TOON_ROWS = Object.freeze([
  Object.freeze({
    id: "toon-lightpos-soft",
    module: "ToonShader",
    uniform: "uDirLightPos",
    values: Object.freeze([TOON_LIGHT_POS_SOFT, TOON_LIGHT_POS_STEEP]),
    settings: Object.freeze({ dirLightPos: TOON_LIGHT_POS_SOFT }),
    texels: LIT_TEXELS,
  }),
  Object.freeze({
    id: "toon-lightpos-steep",
    module: "ToonShader",
    uniform: "uDirLightPos",
    values: Object.freeze([TOON_LIGHT_POS_SOFT, TOON_LIGHT_POS_STEEP]),
    settings: Object.freeze({ dirLightPos: TOON_LIGHT_POS_STEEP }),
    texels: LIT_TEXELS,
  }),
]);

/**
 * A row's port prediction at one texel: the subsurface rows read the shared
 * configuration plus the row's `thicknessPower`; the toon rows read the toon
 * configuration plus the row's `uDirLightPos`. `null` off the sphere (the
 * background pin).
 */
export function litExpected(row, bx, by) {
  const frame = sphereFrame(bx, by);
  if (frame === null) return null;
  if (row.module === "SubsurfaceScatteringShader")
    return subsurfaceExpected(frame, {
      ...SUBSURFACE_UNIFORMS,
      thicknessPower: row.settings.thicknessPower,
      lightDirection: LIGHT_VIEW,
    });
  return toonExpected(frame, {
    ...TOON_UNIFORMS,
    dirLightPos: row.settings.dirLightPos,
  });
}

// ---------------------------------------------------------------------------
// Measured plane-vs-analytic gates (renderer-free census on the harness)
// ---------------------------------------------------------------------------

/**
 * Worst ‖**n**_plane − **n**_analytic‖ over sphere-kind texels when
 * **n**_analytic is the harness packed radial (`2·rgb − 1`). Measured
 * **3.165e-4** at `(25, 12)` — not the ~0.023 mis-quote from an early draft.
 */
export const SPHERE_PLANE_ANALYTIC_NORMAL_MAX = 3.2e-4;

/**
 * Worst RGB channel delta at {@link LIT_TEXELS} sphere pins between
 * {@link subsurfaceExpected} with {@link sphereFrame} vs the analytic radial —
 * measured **1.00e-5** at `(23, 13)`. Below {@link SUBSURFACE_MEASURED}; the
 * tolerance constant is pipeline slack only (see its derivation there).
 */
export const SPHERE_PLANE_ANALYTIC_FRAGMENT_MAX = 1.1e-5;

// ---------------------------------------------------------------------------
// Tolerances
// ---------------------------------------------------------------------------

/** One half-float write unit at `value`, the `rgba16float` destination's quantum. */
export const halfUnit = (value) => halfFloatUnit(value);

/**
 * The measured worst gap between the engines' lit sphere values and this port
 * across both engines, both projects and the subsurface rows: **2.036e-4**
 * (`subsurface-power-2`, texel `sphere-below`, red, fourJS — r187 reads the
 * same bits). The port evaluates the exact tessellation plane point, so the
 * residual is the engines' own float32 pipeline: interpolated varyings,
 * `pow`/`exp2`/`rsqrt` rounding, and the half-float store. It does **not**
 * budget {@link SPHERE_PLANE_ANALYTIC_FRAGMENT_MAX} — that gap is smaller.
 * The constant is the measurement rounded up past its last digit; the
 * tolerance adds four half-float write units on top.
 */
export const SUBSURFACE_MEASURED = 2.1e-4;

/**
 * The toon rows' engine-vs-port gap is the **binary16 store error of the
 * authored base blue 0.8**, not a loose rounding of a measured leftover.
 *
 * First principles:
 * - Band weights decide a discrete multiply; they do not interpolate colour.
 *   Every sampled texel writes one of the palette values
 *   `base`, `base*line1`, `base*line2`, `base*line1*line2`.
 * - The largest palette channel is `TOON_BASE[2] = 0.8`. In binary16 that
 *   is the round-to-nearest-even encoding of `1.1001100110 × 2⁻¹` =
 *   `0.7998046875` (`(1 + 614/1024) × ½`). The residual is
 *   `Math.abs(0.8 − 0.7998046875)` — **1.953125e-4** plus the ~4.4e-17
 *   remainder of binary64 `0.8` itself — which is 0.4 ×
 *   {@link halfFloatUnit}(0.8) (`2⁻¹¹`). The gate uses that subtraction, not
 *   the 1.953125e-4 decimal, so a float64 `0.8` prediction still fits.
 * - GPU float32 vs this file's float64 for the band *threshold* cannot
 *   change the written colour unless a texel sits on the length-1 / length-0.5
 *   cut; the sampled pins do not. So the only unavoidable error is the
 *   half-float store of those constants.
 * - The previous 1.1e-4 gate was below that store residual, so it could not
 *   pass an honest `rgba16float` readback of 0.8. The previous 2.0e-4 gate
 *   rounded that residual up a digit; this constant is the derived
 *   residual itself (tightened, not widened).
 *
 * Measured on both engines / both projects: worst gap equals this residual
 * at `toon-lightpos-soft` / `sphere-right` / blue (fourJS bits match r187).
 */
export const TOON_MEASURED = Math.abs(0.8 - 0.7998046875);

/** The subsurface rows' per-channel bound: the measured term plus four half-float write units. */
export function subsurfaceTolerance(value) {
  return SUBSURFACE_MEASURED + 4 * halfFloatUnit(value);
}

/** The toon rows' per-channel bound: the measured term plus four half-float write units. */
export function toonTolerance(value) {
  return TOON_MEASURED + 4 * halfFloatUnit(value);
}

/**
 * The measured worst fourJS-vs-r187 gap at the lit texels: **zero** — the
 * engines read the same bits at every sampled texel on both projects. The
 * port evaluates the exact tessellation plane point, and both engines shade
 * the same interpolated radial field; fourJS's lighting graph reads the
 * interpolated normal without a fragment-stage renormalization and r187's
 * `normalize(vNormal)` renormalizes, but on this tessellation the
 * interpolated vector's length trails 1 by ~1.5e-4 — below the half-float
 * store's resolution — so the bound is one half-float write unit of the
 * value alone.
 */
export const LIT_ENGINE_MEASURED = 0;

/** The engine-to-engine bound at one value: the measured term plus one half-float write unit. */
export function litEngineTolerance(value) {
  return LIT_ENGINE_MEASURED + halfFloatUnit(value);
}

/** The clear colour every lit destination is cleared to before a row draws. */
export const ROW_CLEAR = CLEAR;
