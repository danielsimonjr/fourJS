import { DEFAULT_RASTER_MAXIMUM_BYTES } from "./raster-limits.js";
import type { CustomRenderPass } from "./render-graph.js";
import type { Texture } from "./texture.js";

/** Packed linear straight RGBA8 and co-registered window depths (0 near, 1 far). */
export interface DepthImage {
  readonly width: number;
  readonly height: number;
  readonly color: Uint8Array;
  readonly depth: Float32Array;
}

function validate(image: DepthImage, reference: DepthImage): void {
  const { width, height, color, depth } = image;
  if (
    !Number.isSafeInteger(width) ||
    width < 1 ||
    !Number.isSafeInteger(height) ||
    height < 1 ||
    width !== reference.width ||
    height !== reference.height ||
    width * height * 4 > DEFAULT_RASTER_MAXIMUM_BYTES ||
    !(color instanceof Uint8Array) ||
    color.length !== width * height * 4 ||
    !(depth instanceof Float32Array) ||
    depth.length !== width * height
  )
    throw new RangeError(
      "Expected matching, bounded RGBA8 and Float32 depth images",
    );
  for (const z of depth) {
    if (!(z >= 0 && z <= 1))
      throw new RangeError("Window depth must be in [0, 1]");
  }
}

/**
 * §66 CPU weighted blended order-independent transparency for a custom graph pass.
 * Supply one sample per pixel per translucent layer, with zero alpha for holes.
 * Results are approximate. Accumulation uses linear RGB and the product of
 * uncovered fractions, then composites over the background using straight alpha.
 * Inputs are borrowed and may be refreshed before each graph execution.
 */
export function weightedTransparencyPass(
  background: DepthImage,
  layers: readonly DepthImage[],
  output: Texture,
): CustomRenderPass {
  return {
    kind: "custom",
    execute() {
      validate(background, background);
      for (const layer of layers) validate(layer, background);
      const { width, height, color, depth } = background;
      const data = new Uint8Array(color);
      for (let i = 0; i < depth.length; i++) {
        const p = i * 4;
        let r = 0,
          g = 0,
          b = 0,
          sum = 0,
          revealage = 1;
        for (const layer of layers) {
          const z = layer.depth[i];
          const alpha = layer.color[p + 3] / 255;
          if (z > depth[i] || alpha === 0) continue;
          // Positive even at the far plane. Nearer samples receive more weight.
          const weight = alpha * (0.01 + (1 - z) ** 3);
          r += layer.color[p] * weight;
          g += layer.color[p + 1] * weight;
          b += layer.color[p + 2] * weight;
          sum += weight;
          revealage *= 1 - alpha;
        }
        if (!sum) continue;
        const backgroundAlpha = (revealage * color[p + 3]) / 255;
        const coverage = 1 - revealage;
        const alpha = coverage + backgroundAlpha;
        data[p] = Math.round(
          ((r * coverage) / sum + color[p] * backgroundAlpha) / alpha,
        );
        data[p + 1] = Math.round(
          ((g * coverage) / sum + color[p + 1] * backgroundAlpha) / alpha,
        );
        data[p + 2] = Math.round(
          ((b * coverage) / sum + color[p + 2] * backgroundAlpha) / alpha,
        );
        data[p + 3] = Math.round(alpha * 255);
      }
      output.source = { width, height, data, colorSpace: "linear" };
    },
  };
}

/** Uniform projected light segment for an orthographic camera and directional light. */
export interface ContactShadowOptions {
  /** Displacement toward the light in image columns, rows and window depth. */
  readonly lightSegment: readonly [number, number, number];
  /** Largest accepted separation behind the sampled surface in window depth. */
  readonly thickness: number;
  /** Minimum separation to avoid self-shadow. Defaults to zero. */
  readonly bias?: number;
  /** Fraction of RGB removed on contact in [0, 1]. Defaults to one. */
  readonly strength?: number;
}

/**
 * §69 CPU contact-shadow extension for a custom graph pass. Samples the front
 * depth surface along a short projected ray. Background (depth one) and off-screen
 * geometry never cast. Does not change coverage or replace long-range shadow maps.
 */
export function contactShadowPass(
  scene: DepthImage,
  options: ContactShadowOptions,
  output: Texture,
): CustomRenderPass {
  return {
    kind: "custom",
    execute() {
      validate(scene, scene);
      const { width, height, color, depth } = scene;
      const {
        lightSegment: [dx, dy, dz],
        thickness,
        bias = 0,
        strength = 1,
      } = options;
      const steps = Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)));
      if (!(
        steps >= 1 &&
        steps <= 64 &&
        Math.abs(dz) <= 1 &&
        bias >= 0 &&
        bias < thickness &&
        thickness <= 1 &&
        strength >= 0 &&
        strength <= 1
      ))
        throw new RangeError(
          "Expected a projected ray of 1–64 steps, normalized depth, bias below thickness and strength in [0, 1]",
        );
      const data = new Uint8Array(color);
      for (let i = 0; i < depth.length; i++) {
        if (depth[i] === 1) continue;
        const x = i % width,
          y = Math.floor(i / width);
        for (let s = 1; s <= steps; s++) {
          const t = s / steps;
          const sx = x + Math.round(t * dx),
            sy = y + Math.round(t * dy);
          const z = depth[i] + t * dz;
          if (sx < 0 || sx >= width || sy < 0 || sy >= height || z < 0 || z > 1)
            break;
          const gap = z - depth[sy * width + sx];
          if (gap <= bias || gap > thickness) continue;
          for (let c = 0; c < 3; c++)
            data[i * 4 + c] = Math.round(color[i * 4 + c] * (1 - strength));
          break;
        }
      }
      output.source = { width, height, data, colorSpace: "linear" };
    },
  };
}
