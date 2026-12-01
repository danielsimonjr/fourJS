import { encodeFloat16 } from "@fourjs/core";
import { ShaderGraphBuilder } from "@fourjs/materials";
import { Matrix4, Vector3 } from "@fourjs/math";
import { copyCameraProjection, type Camera } from "@fourjs/scene";
import type { GraphEffect } from "./effect-pass.js";
import { RenderTarget, type RenderTargetTexture } from "./render-target.js";
import type { Renderer } from "./renderer.js";
import { Texture } from "./texture.js";
import type { VoxelConeTracer } from "./voxel-irradiance.js";

/** Sampling controls for one screen-space voxel gather. */
export interface VoxelScreenOptions {
  /** Optional signed view-space normal attachment at scene resolution. */
  viewNormals?: RenderTarget;
  coneCount?: number;
  maxDistance?: number;
  aoDistance?: number;
  /** Aperture of each cone in degrees (default 40). */
  coneAngle?: number;
  /** Offset along the surface normal in voxels (default 1.5). */
  normalOffset?: number;
  giIntensity?: number;
  aoIntensity?: number;
  aoMinVisibility?: number;
  /** Inspect the first occupied voxel between the camera and each visible surface. */
  debug?: "radiance" | "opacity";
  debugLevel?: number;
  /** Changes cone rotation once per frame over a 64-frame cycle. */
  frame?: number;
}

/** Encodes the sampled depth as a 24-bit integer for portable RGBA8 readback. */
function captureDepth() {
  const b = new ShaderGraphBuilder("screen");
  const word = b.unary(
    "round",
    b.sampler("sourceDepth").swizzle("x").multiply(16777215),
  );
  b.output.color = b
    .vec4(
      word.divide(65536).floor(),
      word.divide(256).floor().mod(256),
      word.mod(256),
      255,
    )
    .divide(255);
  return b.graph();
}
let depthCapture: ReturnType<typeof captureDepth>;

/** Reads scene depth, gathers voxel irradiance on the CPU and returns caller-owned linear RGB irradiance with ambient visibility in alpha. */
export async function gatherVoxelScreen(
  renderer: Pick<Renderer, "renderEffect" | "readPixels">,
  source: RenderTarget,
  camera: Camera,
  tracer: VoxelConeTracer,
  options: VoxelScreenOptions = {},
): Promise<Texture> {
  const { width, height, reversedDepthBuffer } = source;
  const {
    viewNormals,
    frame = 0,
    giIntensity = 1,
    aoIntensity = 1,
    aoMinVisibility = 0,
    aoDistance = 1,
  } = options;
  if (!renderer.renderEffect || !renderer.readPixels || !source.depthTexture)
    throw new Error(
      "Screen voxel gathering requires sampleable scene depth, fullscreen effects and readback.",
    );
  if (
    viewNormals &&
    (viewNormals.width !== width || viewNormals.height !== height)
  )
    throw new RangeError("View normal dimensions must match scene depth.");
  if (viewNormals?.format === "rgba8")
    throw new RangeError(
      "Signed view normals require a floating-point attachment.",
    );
  if (!Number.isSafeInteger(frame) || frame < 0)
    throw new RangeError("Frame must be a nonnegative integer.");
  if (
    !Number.isFinite(giIntensity) ||
    giIntensity < 0 ||
    !Number.isFinite(aoIntensity) ||
    aoIntensity < 0 ||
    !Number.isFinite(aoMinVisibility) ||
    aoMinVisibility < 0 ||
    aoMinVisibility > 1
  )
    throw new RangeError("Invalid irradiance intensity or ambient visibility.");
  const sample = tracer.gatherSampler({ ...options, aoDistance });
  const inverse = copyCameraProjection(
    camera,
    new Matrix4(),
    reversedDepthBuffer ? "reversed-zero-to-one" : "zero-to-one",
  ).invert();
  const world = camera.getViewWorldMatrix(new Matrix4());
  const debug =
    options.debug && tracer.debugSampler(options.debug, options.debugLevel);
  const cameraPosition = new Vector3().setFromMatrixPosition(world);
  const staging = new RenderTarget({
    width,
    height,
    format: "rgba8",
    depth: false,
  });
  let data: Uint8Array;
  try {
    renderer.renderEffect({
      kind: "effect",
      source: source.colorTexture,
      target: staging,
      effect: {
        kind: "graph",
        graph: (depthCapture ??= captureDepth()),
        sourceDepth: true,
      },
    });
    data = new Uint8Array(await renderer.readPixels(staging));
  } finally {
    staging.dispose();
  }
  const normals =
    !debug && viewNormals
      ? new Float32Array(await renderer.readPixels(viewNormals))
      : null;
  const words = new Uint16Array(width * height * 4);
  const center = new Vector3(),
    normal = new Vector3(),
    dx = new Vector3(),
    dy = new Vector3(),
    light = new Vector3();
  const depth = (x: number, y: number) => {
    const i = 4 * (x + width * y);
    return (data[i] * 65536 + data[i + 1] * 256 + data[i + 2]) / 16777215;
  };
  const position = (x: number, y: number, out: Vector3) =>
    out
      .set(
        (2 * (x + 0.5)) / width - 1,
        (2 * (y + 0.5)) / height - 1,
        depth(x, y),
      )
      .applyProjection(inverse);
  // Prefer the neighbor whose local depth slope extrapolates back to the center.
  const derivative = (
    x: number,
    y: number,
    horizontal: boolean,
    out: Vector3,
  ) => {
    const coord = horizontal ? x : y,
      size = horizontal ? width : height;
    if (size === 1) return out.set(horizontal ? 1 : 0, horizontal ? 0 : 1, 0);
    const z = (d: number) =>
      depth(horizontal ? x + d : x, horizontal ? y : y + d);
    const slopeError = (d: number) =>
      coord + 2 * d < 0 || coord + 2 * d >= size
        ? Infinity
        : Math.abs(2 * z(d) - z(2 * d) - z(0));
    const d =
      coord === size - 1 || (coord > 0 && slopeError(-1) < slopeError(1))
        ? -1
        : 1;
    return position(horizontal ? x + d : x, horizontal ? y : y + d, out)
      .sub(center)
      .multiplyScalar(d);
  };
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = 4 * (x + y * width);
      words[i + 3] = encodeFloat16(1);
      if (depth(x, y) === (reversedDepthBuffer ? 0 : 1)) continue;
      position(x, y, center);
      if (debug) {
        debug(cameraPosition, center.applyMatrix4(world), light);
      } else {
        if (normals) normal.set(normals[i], normals[i + 1], normals[i + 2]);
        else
          normal.crossVectors(
            derivative(x, y, true, dx),
            derivative(x, y, false, dy),
          );
        normal.transformDirection(world).normalize();
        if (!normal.lengthSq()) continue;
        center.applyMatrix4(world);
        const ao = sample(
          center,
          normal,
          frame % 64,
          light,
          x + 0.5,
          height - y - 0.5,
        );
        light.multiplyScalar(giIntensity);
        words[i + 3] = encodeFloat16(
          aoMinVisibility +
            (1 - aoMinVisibility) *
              Math.max(0, Math.min(1, 1 - ao)) ** aoIntensity,
        );
      }
      words[i] = encodeFloat16(light.x);
      words[i + 1] = encodeFloat16(light.y);
      words[i + 2] = encodeFloat16(light.z);
    }
  return new Texture({
    width,
    height,
    colorSpace: "linear",
    format: "rgba16float",
    data: new Uint8Array(words.buffer),
  });
}

/** Builds the linear diffuse composition shared by all voxel lighting buffers. */
function diffuseGraph() {
  const b = new ShaderGraphBuilder("screen");
  const source = b.sampler("source"),
    indirect = b.sampler("lighting");
  const diffuse = indirect
    .swizzle("xyz")
    .multiply(indirect.swizzle("w"))
    .multiply(b.sampler("albedo").swizzle("xyz"))
    .divide(Math.PI);
  b.output.color = b.vec4(
    source.swizzle("xyz").add(diffuse),
    source.swizzle("w"),
  );
  return b.graph();
}
let diffuseComposite: ReturnType<typeof diffuseGraph>;

/** Adds the Lambertian response to voxel irradiance to a direct-lit linear scene, preserving its alpha. */
export function voxelDiffuseEffect(
  lighting: Texture,
  albedo: Texture | RenderTargetTexture,
): GraphEffect {
  return {
    kind: "graph",
    graph: (diffuseComposite ??= diffuseGraph()),
    textures: { lighting, albedo },
  };
}
