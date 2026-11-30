import type { Node } from "@fourjs/scene";

/** A tent filter over the first two shadow-depth moments. */
export interface VarianceShadowOptions {
  /** Filter support on either side of the receiver, in shadow texels (1–8). */
  radius?: number;
  /** Minimum normalized depth variance used by the one-sided Chebyshev bound. */
  minimumVariance?: number;
  /** Fraction of the visibility bound removed to suppress light bleeding, in [0, 1). */
  lightBleedReduction?: number;
}

const filters = new WeakMap<Node, Float32Array>();

/** Resolves an opted-in root's packed filter parameters during light collection. */
export let varianceShadowParams:
  ((root: Node) => Float32Array | undefined) | undefined;

/** Selects variance shadows for a render root. Passing null restores the default PCF filter. */
export function setVarianceShadows(
  root: Node,
  options: VarianceShadowOptions | null,
): void {
  if (!options) {
    filters.delete(root);
    return;
  }
  const radius = options.radius ?? 2;
  const minimum = options.minimumVariance ?? 0.00002;
  const bleed = options.lightBleedReduction ?? 0.2;
  if (
    !Number.isInteger(radius) ||
    radius < 1 ||
    radius > 8 ||
    !Number.isFinite(minimum) ||
    minimum < 0 ||
    minimum > 1 ||
    !Number.isFinite(bleed) ||
    bleed < 0 ||
    Math.fround(bleed) >= 1
  )
    throw new RangeError(
      "Invalid variance shadow filter radius, minimum variance, or light bleed reduction.",
    );
  varianceShadowParams ??= (node) => filters.get(node);
  filters.set(root, Float32Array.of(radius, minimum, bleed));
}
