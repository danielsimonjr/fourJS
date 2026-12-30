// Coordinate recipes are constructed here, never supplied as callbacks by callers.
// Snapshot each operand once so a later assignment only affects later expressions.
import {
  depthSafeShaderUv,
  equirectShaderDirection,
  equirectShaderUv,
  interleavedGradientNoise as gradientNoise,
  vogelDiskSample as disk,
  rotateShaderPosition,
  rotateShaderUv,
  spherizeShaderUv,
  spriteSheetShaderUv,
  shaderChecker,
  shaderShapeCircle,
  shaderTriangleNoise3d,
  shaderFrontFacing,
  shaderTransformNormal,
  shaderParallaxCorrectNormal,
  shaderScreenPosition,
  shaderScreenPositionFromClip,
  shaderViewPosition,
  shaderIsBackgroundDepth,
  shaderOrthographicDepthToViewZ,
  shaderPerspectiveDepthToViewZ,
  shaderViewZToOrthographicDepth,
  shaderViewZToPerspectiveDepth,
  shaderViewZToReversedOrthographicDepth,
  shaderViewZToReversedPerspectiveDepth,
  shaderLogarithmicDepthToViewZ,
  shaderViewZToLogarithmicDepth,
  shaderViewportTexture,
  shaderViewportSharedTexture,
  shaderViewportDepthTexture,
  shaderViewportMipTexture,
  shaderViewportOpaqueMipTexture,
  materialXAntialiasedStep,
  materialXDirectionalRamp,
  materialXFourCornerRamp,
  materialXPlace2d,
  rotateMaterialXVector,
  materialXCell,
  materialXPerlin,
  materialXFractal,
  materialXWorley,
  materialXUnifiedNoise,
  type ShaderExpression,
  type ShaderGraphBuilder,
} from "@fourjs/materials";
import type { DepthRange, EulerOrder } from "@fourjs/math";
import {
  node,
  snapshot,
  uv,
  float,
  vec2,
  vec3,
  type TslInput,
  type TslNode,
} from "./tsl-core.js";

type Recipe = (
  b: ShaderGraphBuilder,
  ...args: ShaderExpression[]
) => ShaderExpression;

function apply(build: Recipe, ...args: TslInput[]): TslNode {
  const reads = args.map(snapshot);
  return node((b) => build(b, ...reads.map((read) => read(b))));
}

/** Rotate a 2D point in radians, or a 3D point by Euler angles. */
export function rotate(
  position: TslInput,
  rotation: TslInput,
  order: EulerOrder = "XYZ",
) {
  return apply(
    (b, p, r) => rotateShaderPosition(b, p, r, order),
    position,
    rotation,
  );
}
/** Rotate UVs around the given center in radians. */
export function rotateUV(
  coord: TslInput,
  rotation: TslInput,
  center: TslInput = vec2(0.5),
) {
  return apply(rotateShaderUv, coord, rotation, center);
}
/** Distort a UV radially around the center of the image or a supplied pivot. */
export function spherizeUV(
  coord: TslInput,
  strength: TslInput,
  center: TslInput = vec2(0.5),
) {
  return apply(
    (_, p, s, c) => spherizeShaderUv(p, s, c),
    coord,
    strength,
    center,
  );
}
/** Map a UV to a wrapped, top-row-first sprite-sheet frame. */
export function spritesheetUV(
  count: TslInput,
  coord: TslInput = uv(),
  frame: TslInput = 0,
) {
  return apply(spriteSheetShaderUv, count, coord, float(frame));
}
/** Two alternating square cells per UV unit. */
export function checker(coord: TslInput = uv()) {
  return apply(shaderChecker, coord);
}
/** Circle coverage. Supply the draw's multisampling settings for a filtered edge. */
export function shapeCircle(
  coord: TslInput = uv(),
  { alphaToCoverage = false, samples = 1 } = {},
) {
  return apply(
    (b, p) => shaderShapeCircle(b, p, { alphaToCoverage, samples }),
    coord,
  );
}
/** Scalar interleaved gradient noise from screen coordinates. */
export function interleavedGradientNoise(position: TslInput) {
  return apply((_, p) => gradientNoise(p), position);
}
/** Rotate a zero-based Vogel disk sequence by phi radians. */
export function vogelDiskSample(
  index: TslInput,
  count: TslInput,
  phi: TslInput,
) {
  return apply(disk, float(index), float(count), phi);
}
/** Four octaves of animated triangle noise in a volume. */
export function triNoise3D(
  position: TslInput,
  speed: TslInput,
  time: TslInput,
) {
  return apply(shaderTriangleNoise3d, position, speed, time);
}
/** Reconstruct the unit direction sampled by a panorama. */
export function equirectDirection(coord: TslInput = uv()) {
  return apply(equirectShaderDirection, coord);
}
/** Convert a direction to longitude and latitude on a panorama. */
export function equirectUV(direction: TslInput = positionWorldDirection) {
  return apply(equirectShaderUv, direction);
}

/** The destination pixel center in physical pixels, top left at the origin. */
export const screenCoordinate = /* @__PURE__ */ node((b) =>
  b.screenCoordinate(),
);
/** Physical extent of the full destination. */
export const screenSize = /* @__PURE__ */ node((b) => b.screenSize());
/** Renderer pixel ratio of the destination. */
export const screenDPR = /* @__PURE__ */ node((b) => b.screenDPR());
/** Full-destination UV measured from top left. */
export const screenUV = /* @__PURE__ */ node((b) => b.screenUV());
/** Active rectangle as physical x, y, width, height. */
export const viewport = /* @__PURE__ */ node((b) => b.viewport());
/** Physical width and height of the active rectangle. */
export const viewportSize = /* @__PURE__ */ node((b) => b.viewportSize());
/** Fragment center relative to the top-left corner of the active rectangle. */
export const viewportCoordinate = /* @__PURE__ */ node((b) =>
  b.viewportCoordinate(),
);
/** Normalized position within the active rectangle. */
export const viewportUV = /* @__PURE__ */ node((b) => b.viewportUV());

function attachment(sample: typeof shaderViewportTexture) {
  return (coord: TslInput = screenUV, level?: TslInput | null) => {
    const read = snapshot(coord),
      lod = level == null ? undefined : snapshot(level);
    return node((b) => sample(b, read(b), lod?.(b)));
  };
}
/** Sample the screen pass's supplied viewportColor texture. */
export const viewportTexture = /* @__PURE__ */ attachment(
  shaderViewportTexture,
);
/** Sample the screen pass's supplied viewportShared texture. */
export const viewportSharedTexture = /* @__PURE__ */ attachment(
  shaderViewportSharedTexture,
);
/** Read a sourceDepth texture. The screen effect must enable sourceDepth. */
export const viewportDepthTexture = /* @__PURE__ */ attachment(
  shaderViewportDepthTexture,
);
/** Sample an existing mip chain on viewportColor. */
export const viewportMipTexture = /* @__PURE__ */ attachment(
  shaderViewportMipTexture,
);
/** Sample viewportColor captured after the opaque pass at its implicit LOD. */
export function viewportOpaqueMipTexture(coord: TslInput = screenUV) {
  return apply(shaderViewportOpaqueMipTexture, coord);
}
/** Reject offsets across a foreground depth discontinuity using the screen pass's sourceDepth. */
export function viewportSafeUV(
  coord: TslInput = screenUV,
  surfaceDepth: TslInput = viewportDepthTexture().x,
  reversedDepth = false,
) {
  return apply(
    (b, origin, offset, z) =>
      depthSafeShaderUv(b, {
        screenUv: origin,
        refractedUv: offset,
        surfaceDepth: z,
        reversedDepth,
        sampleDepth: (p) => shaderViewportDepthTexture(b, p).swizzle("x"),
      }),
    screenUV,
    coord,
    surfaceDepth,
  );
}

/** Read the front-face predicate as a numeric zero or one. */
export const frontFacing = /* @__PURE__ */ node(shaderFrontFacing);
/** Signed face orientation of a rasterized surface. */
export const faceDirection = /* @__PURE__ */ node((b) => b.faceDirection());
/** Normalized coordinates within a point primitive, measured from bottom left. */
export const pointUV = /* @__PURE__ */ node((b) => b.pointUV());
/** Rasterized fragment depth in the active projection convention. */
export const depth = /* @__PURE__ */ node((b) => b.fragmentDepth());
/** Position in the mesh's geometry stream. */
export const positionGeometry = /* @__PURE__ */ node((b) =>
  b.attribute("position"),
);
/** Current local position after an optional graph position offset. */
export const positionLocal = /* @__PURE__ */ node((b) => {
  const p = positionGeometry.build(b),
    offset = b.output.positionOffset;
  return offset ? p.add(offset) : p;
});
/** Local-to-world transform of the current mesh. */
export const modelWorldMatrix = /* @__PURE__ */ node((b) => b.modelMatrix());
/** Current world-space mesh position, interpolated over the triangle. */
export const positionWorld = /* @__PURE__ */ node((b) =>
  b.interpolate(
    modelWorldMatrix
      .build(b)
      .multiply(b.vec4(positionLocal.build(b), 1))
      .swizzle("xyz"),
  ),
);
/** Direction from the model origin to the current position in world space. */
export const positionWorldDirection = /* @__PURE__ */ node((b) =>
  b
    .interpolate(
      modelWorldMatrix
        .build(b)
        .multiply(b.vec4(positionLocal.build(b), 0))
        .swizzle("xyz")
        .normalize(),
    )
    .normalize(),
);
/** Active camera eye in world space. */
export const cameraPosition = /* @__PURE__ */ node((b) =>
  b.light("cameraPosition"),
);
/** Geometry normal in object coordinates. */
export const normalGeometry = /* @__PURE__ */ node((b) =>
  b.attribute("normal"),
);
/** Interpolated world-space normal transformed by the inverse transpose. */
export const normalWorldGeometry = /* @__PURE__ */ node((b) =>
  b
    .interpolate(
      shaderTransformNormal(
        b,
        normalGeometry.build(b),
        modelWorldMatrix.build(b),
      ),
    )
    .normalize(),
);
/** Direction reflected from the geometry surface in world space. */
export const reflectVector = /* @__PURE__ */ node((b) => b.cubeDirection());
/** Direction reflected from the geometry surface in view space. */
export const reflectView = /* @__PURE__ */ node((b) =>
  b.cubeDirection(undefined, "view"),
);
/** Project the surface normal onto a view-aligned capture sphere. */
export const matcapUV = /* @__PURE__ */ node((b) => {
  const rows = b.viewProjection().transpose();
  const axis = (v: number[]) => rows.multiply(v).swizzle("xyz");
  const w = axis([0, 0, 0, 1]);
  // Orthographic cameras have parallel view rays. Use a virtual eye one
  // unit along the view normal instead of the finite perspective eye.
  const parallel = axis([1, 0, 0, 0])
    .cross(axis([0, 1, 0, 0]))
    .normalize();
  const eye = w
    .dot(w)
    .compare(">", 1e-12)
    .choose(cameraPosition.build(b), positionWorld.build(b).add(parallel));
  return b.matcapUv(
    positionLocal.build(b),
    normalWorldGeometry.build(b),
    eye,
    true,
  );
});
/** Correct a world-space reflection ray for a local box environment. */
export function getParallaxCorrectNormal(
  normal: TslInput,
  cubeSize: TslInput,
  cubePos: TslInput,
) {
  return apply(
    shaderParallaxCorrectNormal,
    normal,
    cubeSize,
    cubePos,
    positionWorld,
  );
}

/** Convert clip coordinates to top-left screen UV. */
export function getScreenPositionFromClip(clipPosition: TslInput) {
  return apply(shaderScreenPositionFromClip, clipPosition);
}
/** Project a view-space point through a supplied camera projection. */
export function getScreenPosition(
  viewPosition: TslInput,
  projectionMatrix: TslInput,
) {
  return apply(shaderScreenPosition, viewPosition, projectionMatrix);
}
/** Reconstruct view space. Supply the camera's depth range when using a non-WebGL projection. */
export function getViewPosition(
  coord: TslInput,
  value: TslInput,
  inverseProjection: TslInput,
  range: DepthRange = "negative-one-to-one",
) {
  return apply(
    (b, p, z, m) => shaderViewPosition(b, p, z, m, range),
    coord,
    value,
    inverseProjection,
  );
}
/** Test for the depth clear value, accounting for reversed depth. */
export function isBackgroundDepth(
  value: TslInput,
  range: DepthRange = "negative-one-to-one",
) {
  return apply((b, z) => shaderIsBackgroundDepth(b, z, range), value);
}

function projection(fn: Recipe) {
  return (value: TslInput, near: TslInput, far: TslInput) =>
    apply(fn, value, near, far);
}
/** Convert view Z to normalized orthographic depth. */
export const viewZToOrthographicDepth = /* @__PURE__ */ projection(
  shaderViewZToOrthographicDepth,
);
/** Convert view Z to normalized perspective depth. */
export const viewZToPerspectiveDepth = /* @__PURE__ */ projection(
  shaderViewZToPerspectiveDepth,
);
/** Convert view Z to reversed orthographic depth. */
export const viewZToReversedOrthographicDepth = /* @__PURE__ */ projection(
  shaderViewZToReversedOrthographicDepth,
);
/** Convert view Z to reversed perspective depth. */
export const viewZToReversedPerspectiveDepth = /* @__PURE__ */ projection(
  shaderViewZToReversedPerspectiveDepth,
);
/** Convert view Z to logarithmic depth. */
export const viewZToLogarithmicDepth = /* @__PURE__ */ projection(
  shaderViewZToLogarithmicDepth,
);
/** Recover view Z from a logarithmic depth. */
export const logarithmicDepthToViewZ = /* @__PURE__ */ projection(
  shaderLogarithmicDepthToViewZ,
);
/** Recover view Z from orthographic depth. */
export function orthographicDepthToViewZ(
  value: TslInput,
  near: TslInput,
  far: TslInput,
  reversed = false,
) {
  return apply(
    (b, d, n, f) => shaderOrthographicDepthToViewZ(b, d, n, f, reversed),
    value,
    near,
    far,
  );
}
/** Recover view Z from perspective depth. */
export function perspectiveDepthToViewZ(
  value: TslInput,
  near: TslInput,
  far: TslInput,
  reversed = false,
) {
  return apply(
    (b, d, n, f) => shaderPerspectiveDepthToViewZ(b, d, n, f, reversed),
    value,
    near,
    far,
  );
}

/** MaterialX planar rotation in clockwise degrees. */
export function mx_rotate2d(input: TslInput, amount: TslInput = 0) {
  return apply(rotateMaterialXVector, vec2(input), amount);
}
/** MaterialX rotation about a normalized axis, in clockwise degrees. */
export function mx_rotate3d(
  input: TslInput,
  amount: TslInput = 0,
  axis: TslInput = vec3(0, 1, 0),
) {
  return apply(rotateMaterialXVector, vec3(input), amount, axis);
}
/** Anti-aliased threshold using screen-space derivatives. */
export function mx_aastep(threshold: TslInput, value: TslInput) {
  return apply(materialXAntialiasedStep, threshold, value);
}
function ramp(axis: "x" | "y") {
  return (low: TslInput, high: TslInput, coord: TslInput = uv()) =>
    apply(
      (b, a, z, p) => materialXDirectionalRamp(b, axis, a, z, p),
      low,
      high,
      coord,
    );
}
function split(axis: "x" | "y") {
  return (
    low: TslInput,
    high: TslInput,
    center: TslInput,
    coord: TslInput = uv(),
  ) =>
    apply(
      (b, a, z, p, c) => materialXDirectionalRamp(b, axis, a, z, p, c),
      low,
      high,
      coord,
      center,
    );
}
/** Clamped left-to-right ramp. */
export const mx_ramplr = /* @__PURE__ */ ramp("x");
/** Clamped bottom-to-top ramp. */
export const mx_ramptb = /* @__PURE__ */ ramp("y");
/** Filtered left-to-right split. */
export const mx_splitlr = /* @__PURE__ */ split("x");
/** Filtered bottom-to-top split. */
export const mx_splittb = /* @__PURE__ */ split("y");
/** Clamped bilinear ramp with top corners first. */
export function mx_ramp4(
  tl: TslInput,
  tr: TslInput,
  bl: TslInput,
  br: TslInput,
  coord: TslInput = uv(),
) {
  return apply(materialXFourCornerRamp, tl, tr, bl, br, coord);
}
/** Apply a scale, then an offset to UV coordinates. */
export function mx_transform_uv(
  scale: TslInput = 1,
  offset: TslInput = 0,
  coord: TslInput = uv(),
) {
  return apply((_, p, s, d) => p.multiply(s).add(d), coord, scale, offset);
}
/** Place a MaterialX texture around a pivot, using order 0 for SRT or 1 for TRS. */
export function mx_place2d(
  coord: TslInput = uv(),
  pivot: TslInput = vec2(),
  scale: TslInput = vec2(1),
  angle: TslInput = 0,
  offset: TslInput = vec2(),
  order: TslInput = 0,
) {
  return apply(
    (b, p, c, s, r, d, o) =>
      materialXPlace2d(b, p, {
        pivot: c,
        scale: s,
        rotate: r,
        offset: d,
        operationOrder: typeof order === "number" ? order : o,
      }),
    coord,
    pivot,
    scale,
    angle,
    offset,
    float(order),
  );
}

function perlin(channels: 1 | 3 | 4) {
  return (
    coord: TslInput = uv(),
    amplitude: TslInput = 1,
    pivot: TslInput = 0,
  ) =>
    apply(
      (b, p, a, c) =>
        materialXPerlin(b, p, { channels, amplitude: a, pivot: c }),
      coord,
      amplitude,
      pivot,
    );
}
/** Scalar MaterialX gradient noise in two or three dimensions. */
export const mx_noise_float = /* @__PURE__ */ perlin(1);
/** Three-channel MaterialX gradient noise. */
export const mx_noise_vec3 = /* @__PURE__ */ perlin(3);
/** Four-channel MaterialX gradient noise. */
export const mx_noise_vec4 = /* @__PURE__ */ perlin(4);
/** Scalar MaterialX lattice cell noise. */
export function mx_cell_noise_float(coord: TslInput = uv()) {
  return apply((b, p) => materialXCell(b, p), coord);
}
/** Three independently hashed channels for the enclosing lattice cell. */
export function mx_cell_noise_vec3(coord: TslInput = uv()) {
  return apply((b, p) => materialXCell(b, p, 3), coord);
}
function fractal(channels: 1 | 2 | 3 | 4, planar = false) {
  return (
    coord: TslInput = uv(),
    octaves: TslInput = 3,
    lacunarity: TslInput = 2,
    diminish: TslInput = 0.5,
    amplitude: TslInput = 1,
  ) =>
    apply(
      (b, p, o, l, d, a) =>
        materialXFractal(b, p, {
          channels,
          octaves: o,
          lacunarity: l,
          diminish: d,
          amplitude: a,
        }),
      planar ? vec2(coord) : vec3(coord),
      float(octaves),
      lacunarity,
      diminish,
      amplitude,
    );
}
/** Scalar planar fractal noise. */
export const mx_fractal_noise_float_2d = /* @__PURE__ */ fractal(1, true);
/** Scalar volumetric fractal noise. */
export const mx_fractal_noise_float = /* @__PURE__ */ fractal(1);
/** Two-channel volumetric fractal noise. */
export const mx_fractal_noise_vec2 = /* @__PURE__ */ fractal(2);
/** Three-channel volumetric fractal noise. */
export const mx_fractal_noise_vec3 = /* @__PURE__ */ fractal(3);
/** Four-channel volumetric fractal noise. */
export const mx_fractal_noise_vec4 = /* @__PURE__ */ fractal(4);

function worley(
  channels: 1 | 2 | 3,
  coord: TslInput,
  jitter: TslInput,
  style: TslInput,
  metric: TslInput,
) {
  return apply(
    (b, p, j, s, m) =>
      materialXWorley(b, p, { channels, jitter: j, style: s, metric: m }),
    coord,
    jitter,
    float(style),
    float(metric),
  );
}
/** Distance or hash of the nearest planar cell. */
export function mx_worley_noise_float_2d(
  coord: TslInput = uv(),
  jitter: TslInput = 1,
  style: TslInput = 0,
) {
  return worley(1, vec2(coord), jitter, style, 0);
}
/** Distance or hash of the nearest volume cell, padding planar inputs with zero. */
export function mx_worley_noise_float_3d(
  coord: TslInput = uv(),
  jitter: TslInput = 1,
  style: TslInput = 0,
) {
  return worley(1, vec3(coord), jitter, style, 0);
}
/** The scalar r187 entry point uses a three-dimensional lattice. */
export const mx_worley_noise_float = mx_worley_noise_float_3d;
/** Squared distances to the two nearest cells. */
export function mx_worley_noise_vec2(
  coord: TslInput = uv(),
  jitter: TslInput = 1,
) {
  return worley(2, coord, jitter, 0, 1);
}
/** Three nearest cell distances with a selectable metric. */
export function mx_worley_noise_vec3(
  coord: TslInput = uv(),
  jitter: TslInput = 1,
  metric: TslInput = 1,
) {
  return worley(3, coord, jitter, 0, metric);
}
/** Three nearest distances or nearest-cell RGB with a selectable metric. */
export function mx_worley_noise_vec3_style(
  coord: TslInput = uv(),
  jitter: TslInput = 1,
  style: TslInput = 0,
  metric: TslInput = 0,
) {
  return worley(3, coord, jitter, style, metric);
}

function unified(planar: boolean) {
  return (
    noiseType: TslInput,
    coord: TslInput = uv(),
    frequency: TslInput = 1,
    offset: TslInput = 0,
    jitter: TslInput = 1,
    minimum: TslInput = 0,
    maximum: TslInput = 1,
    clampOutput: TslInput = false,
    octaves: TslInput = 1,
    lacunarity: TslInput = 2,
    diminish: TslInput = 0.5,
    style: TslInput = 0,
  ) =>
    apply(
      (b, mode, p, f, d, j, lo, hi, clamp, n, l, a, s) =>
        materialXUnifiedNoise(
          b,
          noiseType === 0 ||
            noiseType === 1 ||
            noiseType === 2 ||
            noiseType === 3
            ? noiseType
            : mode,
          p,
          {
            frequency: f,
            offset: d,
            jitter: j,
            minimum: lo,
            maximum: hi,
            clampOutput: typeof clampOutput === "boolean" ? clampOutput : clamp,
            octaves: n,
            lacunarity: l,
            diminish: a,
            style: s,
          },
        ),
      float(noiseType),
      planar ? vec2(coord) : vec3(coord),
      frequency,
      offset,
      jitter,
      minimum,
      maximum,
      float(clampOutput),
      float(octaves),
      lacunarity,
      diminish,
      float(style),
    );
}
/** Select, transform and remap a two-dimensional MaterialX noise field. */
export const mx_unifiednoise2d = /* @__PURE__ */ unified(true);
/** Select, transform and remap a three-dimensional MaterialX noise field. */
export const mx_unifiednoise3d = /* @__PURE__ */ unified(false);
