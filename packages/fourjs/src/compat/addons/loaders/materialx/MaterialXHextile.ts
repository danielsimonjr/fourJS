import {
  add,
  clamp,
  cos,
  div,
  dot,
  float,
  floor,
  fract,
  greaterThan,
  select,
  max,
  mul,
  pow,
  sin,
  sub,
  vec2,
  vec3,
  type TslInput,
  type TslNode,
} from "../../../tsl.js";

/** Hexagonal lattice vertices, barycentric weights, and per-tile UVs. */
export interface MaterialXHextileResult {
  readonly w1: TslNode;
  readonly w2: TslNode;
  readonly w3: TslNode;
  readonly vertex1: TslNode;
  readonly vertex2: TslNode;
  readonly vertex3: TslNode;
  readonly uv1: TslNode;
  readonly uv2: TslNode;
  readonly uv3: TslNode;
}

function isNumberArray(value: unknown): value is readonly number[] {
  return Array.isArray(value);
}

function asVec2(value: TslInput | readonly number[]): TslNode {
  if (isNumberArray(value)) return vec2(value[0] ?? 0, value[1] ?? 0);
  if (typeof value === "number") return vec2(value, value);
  return vec2(value);
}

function hashVertex(vertex: TslNode): TslNode {
  const h1 = fract(mul(sin(dot(vertex, vec2(127.1, 311.7))), 43758.5453));
  const h2 = fract(mul(sin(dot(vertex, vec2(269.5, 183.3))), 43758.5453));
  return vec2(h1, h2);
}

function rotateUv(uv: TslNode, angle: TslNode): TslNode {
  const c = cos(angle);
  const s = sin(angle);
  return vec2(sub(mul(uv.x, c), mul(uv.y, s)), add(mul(uv.x, s), mul(uv.y, c)));
}

/**
 * Computes hexagonal lattice triangle vertices, barycentric weights, and per-tile
 * randomized UVs for MaterialX hex-tiling texture synthesis.
 */
export function mxHextileCoord(
  coord: TslInput | readonly number[],
  scale: TslInput = 1,
  rotation: TslInput = 0,
  offset: TslInput | readonly number[] = [0, 0],
): MaterialXHextileResult {
  const uv = add(mul(asVec2(coord), float(scale)), asVec2(offset));
  const scaled = mul(uv, 3.4641016151377544); // 2 * sqrt(3)
  const skewedX = add(
    mul(scaled.x, 0.5773502691896258),
    mul(scaled.y, -0.3333333333333333),
  );
  const skewedY = mul(scaled.y, 0.6666666666666666);
  const skewed = vec2(skewedX, skewedY);
  const baseId = floor(skewed);
  const f = fract(skewed);
  const sum = add(f.x, f.y);

  const upper = greaterThan(sum, 1);
  const v1 = add(baseId, select(upper, vec2(1, 1), vec2(0, 0)));
  const v2 = add(baseId, vec2(1, 0));
  const v3 = add(baseId, vec2(0, 1));

  const w1 = select(upper, sub(sum, 1), sub(1, sum));
  const w2 = select(upper, sub(1, f.y), f.x);
  const w3 = select(upper, sub(1, f.x), f.y);

  const angle = mul(float(rotation), Math.PI * 2);
  const h1 = hashVertex(v1);
  const h2 = hashVertex(v2);
  const h3 = hashVertex(v3);

  const uv1 = add(rotateUv(uv, mul(h1.x, angle)), h1);
  const uv2 = add(rotateUv(uv, mul(h2.x, angle)), h2);
  const uv3 = add(rotateUv(uv, mul(h3.x, angle)), h3);

  return {
    w1,
    w2,
    w3,
    vertex1: v1,
    vertex2: v2,
    vertex3: v3,
    uv1,
    uv2,
    uv3,
  };
}

/**
 * Applies contrast sharpening and L1 normalization to MaterialX hex-tiling weights.
 */
export function mxHextileComputeBlendWeights(
  weights: TslInput | readonly number[],
  contrast: TslInput = 0.5,
): TslNode {
  const w = isNumberArray(weights)
    ? vec3(weights[0] ?? 0, weights[1] ?? 0, weights[2] ?? 0)
    : vec3(weights);
  const exponent = add(float(1), mul(clamp(float(contrast), 0, 1), 7));
  const positive = max(w, vec3(0, 0, 0));
  const peak = max(max(positive.x, positive.y), positive.z);
  const relative = div(positive, select(greaterThan(peak, 0), peak, 1));
  const powered = pow(relative, vec3(exponent, exponent, exponent));
  const sum = add(add(powered.x, powered.y), powered.z);
  return div(powered, select(greaterThan(sum, 0), sum, 1));
}
