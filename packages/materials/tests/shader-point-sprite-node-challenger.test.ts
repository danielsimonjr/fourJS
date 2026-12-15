import { expect, it } from "vitest";
import {
  NodeMaterialBuilder,
  shaderPointSpriteNodeClipPosition,
  shaderSpriteNodeClipPosition,
} from "../src/index.js";
import type { ShaderGraph, ShaderNode } from "../src/shader-graph.js";

/**
 * Adversarial companion to `shader-point-sprite-node.test.ts` (#1403a).
 *
 * The packet's own package test compares two graphs built through the same
 * builder helpers (`toEqual` on the structural IR). That is an identity proof,
 * not a numeric one: it passes when both sides share the same wrong constant,
 * when `scaleNode` lands on one axis only, and when `positionNode` is folded
 * into the clip-space offset instead of replacing the center. The rows below
 * evaluate the emitted graph at concrete numbers, so a wrong factor or a
 * swapped axis fails without a browser.
 *
 * The arithmetic is quoted from the pinned `three@0.187.0` sources:
 * `PointsNodeMaterial.setupVertexSprite` and
 * `SpriteNodeMaterial.setupPositionView`.
 */

type Matrix = readonly number[];

/** Column-major 4×4 product of a matrix and a `vec4`, as GLSL and WGSL do it. */
function apply(matrix: Matrix, vector: Matrix): number[] {
  if (matrix.length !== 16 || vector.length !== 4)
    throw new Error("apply expects a mat4 and a vec4");
  return [0, 1, 2, 3].map(
    (row) =>
      matrix[row] * vector[0] +
      matrix[4 + row] * vector[1] +
      matrix[8 + row] * vector[2] +
      matrix[12 + row] * vector[3],
  );
}

/** Broadcasts float/scalar arithmetic exactly as GLSL and WGSL do. */
function broadcast(
  a: Matrix,
  b: Matrix,
  op: (x: number, y: number) => number,
): number[] {
  const size = Math.max(a.length, b.length);
  return Array.from({ length: size }, (_, i) =>
    op(a[a.length === 1 ? 0 : i], b[b.length === 1 ? 0 : i]),
  );
}

interface Environment {
  readonly position: readonly [number, number, number];
  readonly uniform: (name: string) => number[];
  /** Column-major 4×4 scene matrices. */
  readonly matrix: (
    kind: "modelViewProjection" | "viewProjection" | "modelMatrix",
  ) => Matrix;
}

function evaluateNode(
  node: ShaderNode,
  values: number[][],
  environment: Environment,
): number[] {
  switch (node.kind) {
    case "constant":
      return [...node.value];
    case "uniform":
      return environment.uniform(node.name);
    case "attribute":
      return node.name === "position"
        ? [...environment.position]
        : [0, 0, 0, 0];
    case "modelViewProjection":
    case "viewProjection":
    case "modelMatrix":
      return [...environment.matrix(node.kind)];
    case "swizzle": {
      const index: Record<string, number> = { x: 0, y: 1, z: 2, w: 3 };
      const source = values[node.source];
      return Array.from(node.pattern, (letter) => source[index[letter]]);
    }
    case "compose": {
      const parts = node.parts.flatMap((id) => values[id]);
      if (node.type === "vec4") return [parts[0], parts[1], parts[2], parts[3]];
      if (node.type === "vec2") return [parts[0], parts[1]];
      return [parts[0], parts[1], parts[2]];
    }
    case "binary": {
      const left = values[node.left];
      const right = values[node.right];
      if (node.op === "multiply" && left.length === 16 && right.length === 4)
        return apply(left, right);
      if (node.op === "add") return broadcast(left, right, (x, y) => x + y);
      if (node.op === "subtract")
        return broadcast(left, right, (x, y) => x - y);
      if (node.op === "multiply")
        return broadcast(left, right, (x, y) => x * y);
      if (node.op === "divide") return broadcast(left, right, (x, y) => x / y);
      throw new Error(`unexpected binary ${node.op}`);
    }
    case "unary": {
      const source = values[node.source];
      switch (node.op) {
        case "length":
          return [Math.hypot(...source)];
        case "cos":
          return [Math.cos(source[0])];
        case "sin":
          return [Math.sin(source[0])];
        case "negate":
          return source.map((value) => -value);
        default:
          throw new Error(`unexpected unary ${node.op}`);
      }
    }
    default:
      throw new Error(`unexpected node ${node.kind}`);
  }
}

function evaluate(graph: ShaderGraph, environment: Environment): number[] {
  const values: number[][] = [];
  for (const node of graph.nodes)
    values.push(evaluateNode(node, values, environment));
  return values[graph.clipPosition!];
}

/** Column-major 4×4: a per-axis scale then a translation. */
function affine({ sx = 1, sy = 1, tx = 0, ty = 0 } = {}): Matrix {
  return [sx, 0, 0, 0, 0, sy, 0, 0, 0, 0, 1, 0, tx, ty, 0, 1];
}

/** Column-major mat4 product (column vectors). */
function multiply(a: Matrix, b: Matrix): Matrix {
  const out = new Array<number>(16).fill(0);
  for (let col = 0; col < 4; col++)
    for (let row = 0; row < 4; row++)
      out[col * 4 + row] =
        a[row] * b[col * 4] +
        a[4 + row] * b[col * 4 + 1] +
        a[8 + row] * b[col * 4 + 2] +
        a[12 + row] * b[col * 4 + 3];
  return out;
}

const IDENTITY = affine();

const matrices = (model: Matrix, viewProjection: Matrix = IDENTITY) => ({
  modelViewProjection: multiply(viewProjection, model),
  viewProjection,
  modelMatrix: model,
});

/** A projective matrix whose w is not 1, so a dropped `.w` compensation shows. */
const PERSPECTIVE = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, -0.5, 0, 0, 0, 4];

/** Clip position of the point helper at a concrete point center and corner. */
function pointClip(
  center: readonly [number, number, number],
  overrides: Parameters<typeof shaderPointSpriteNodeClipPosition>[4],
  {
    corner = [0.5, 0.5],
    viewport = [64, 32],
    matrix = IDENTITY,
  }: {
    corner?: readonly [number, number];
    viewport?: readonly [number, number];
    matrix?: Matrix;
  } = {},
): number[] {
  const b = new NodeMaterialBuilder();
  const uniform = b.uniform("center", "vec3");
  const size = b.uniform("viewport", "vec4").swizzle("zw");
  b.output.clipPosition = shaderPointSpriteNodeClipPosition(
    b,
    uniform,
    b.uniform("pixelSize", "float"),
    size,
    overrides,
  );
  b.output.color = b.vec4(1, 1, 1, 1);
  return evaluate(b.graph(), {
    position: [corner[0], corner[1], 0],
    uniform: (name) => {
      if (name === "center") return [...center];
      if (name === "pixelSize") return [8];
      // viewport is (x, y, width, height); the helper reads `.zw`.
      return [0, 0, viewport[0], viewport[1]];
    },
    matrix: (kind) => {
      if (kind === "modelViewProjection") return matrix;
      return IDENTITY;
    },
  });
}

/** Clip position of the sprite helper at a concrete point center and corner. */
function spriteClip(
  center: readonly [number, number, number],
  overrides: Parameters<typeof shaderSpriteNodeClipPosition>[2],
  {
    corner = [0.5, 0.5],
    matrix = IDENTITY,
    projection = IDENTITY,
  }: {
    corner?: readonly [number, number];
    matrix?: Matrix;
    projection?: Matrix;
  } = {},
): number[] {
  const b = new NodeMaterialBuilder();
  const uniform = b.uniform("center", "vec3");
  b.output.clipPosition = shaderSpriteNodeClipPosition(b, uniform, overrides);
  b.output.color = b.vec4(1, 1, 1, 1);
  return evaluate(b.graph(), {
    position: [corner[0], corner[1], 0],
    uniform: () => [...center],
    matrix: (kind) => {
      const table = matrices(matrix, projection);
      return table[kind];
    },
  });
}

it("point scaleNode multiplies both axes of the quad offset, not one", () => {
  // r187: offset = positionGeometry.xy * pointSize * 2 / viewport * clip.w.
  // At pixelSize 8 and viewport (64, 32) a 0.5,0.5 corner gives 0.125 in x
  // and 0.25 in y.
  const base = pointClip([0, 0, 0], {});
  expect(base[2]).toBe(0);
  expect(base[0]).toBeCloseTo(0.125, 12);
  expect(base[1]).toBeCloseTo(0.25, 12);
  const doubled = pointClip([0, 0, 0], { scaleNode: 2 });
  expect(doubled[0]).toBeCloseTo(0.25, 12);
  expect(doubled[1]).toBeCloseTo(0.5, 12);
  // A `vec2(scale, 1)` mutation leaves y at 0.25 and fails here.
  expect(doubled[1] / base[1]).toBeCloseTo(doubled[0] / base[0], 12);
});

it("point positionNode replaces the center instead of offsetting the quad", () => {
  const moved = pointClip([0, 0, 0], { positionNode: [0.5, 0.25, 0] });
  const direct = pointClip([0.5, 0.25, 0], {});
  expect(moved).toEqual(direct);
  expect(moved[0]).toBeCloseTo(0.5 + 0.125, 12);
  expect(moved[1]).toBeCloseTo(0.25 + 0.25, 12);
});

it("point clip offset uses the overridden center's w, as r187's mvp does", () => {
  // r187 builds `mvp` from `positionNode` through `modelViewProjection`, so a
  // replacement center changes `mvp.w` and therefore the offset. A helper that
  // adds the override after the projection keeps w at the original center's
  // and fails the second row below.
  const corner: readonly [number, number] = [0.5, 0.5];
  const plain = pointClip([0, 0, 0], {}, { corner, matrix: PERSPECTIVE });
  const moved = pointClip(
    [0, 0, 0],
    { positionNode: [0.5, 0.5, 0] },
    { corner, matrix: PERSPECTIVE },
  );
  // Both centers project to w = 4 - 0.5·z = 4, so the x offsets agree; the
  // centers differ by 0.5, which is what must show through.
  expect(moved[0] - plain[0]).toBeCloseTo(0.5, 12);
  expect(moved[3]).toBeCloseTo(plain[3], 12);
});

it("point scaleNode composes multiplicatively with the point size", () => {
  // r187: pointSize = sizeNode * screenDPR, then pointSize *= vec2(scaleNode).
  // A scaleNode of 2*2 must quadruple the offset, not double it.
  const b = new NodeMaterialBuilder();
  const center = b.uniform("center", "vec3");
  const size = b.uniform("viewport", "vec4").swizzle("zw");
  const four = b.expression(2).multiply(b.expression(2));
  b.output.clipPosition = shaderPointSpriteNodeClipPosition(
    b,
    center,
    8,
    size,
    { scaleNode: four },
  );
  b.output.color = b.vec4(1, 1, 1, 1);
  const clip = evaluate(b.graph(), {
    position: [0.5, 0.5, 0],
    uniform: (name) => (name === "center" ? [0, 0, 0] : [0, 0, 64, 32]),
    matrix: () => IDENTITY,
  });
  // 0.5 · 8 · 2 · 4 / 64 = 0.5, and 0.5 · 8 · 2 · 4 / 32 = 1.
  expect(clip[0]).toBeCloseTo(0.5, 12);
  expect(clip[1]).toBeCloseTo(1, 12);
});

it("sprite scaleNode multiplies the corner on both axes", () => {
  const base = spriteClip([1, 0.5, 0], {});
  expect(base[0]).toBeCloseTo(1.5, 12);
  expect(base[1]).toBeCloseTo(1, 12);
  const doubled = spriteClip([1, 0.5, 0], { scaleNode: 2 });
  expect(doubled[0]).toBeCloseTo(2, 12);
  expect(doubled[1]).toBeCloseTo(0.5 + 2 * 0.5, 12);
  // r187 `scale = scale.mul(vec2(scaleNode))` scales x and y alike; a
  // `vec2(scale, 1)` mutation keeps y at 1 and fails the second assertion.
  expect(doubled[1] - 0.5).toBeCloseTo(2 * (base[1] - 0.5), 12);
});

it("sprite positionNode replaces the center and keeps the corner's z at zero", () => {
  const moved = spriteClip([0, 0, 0], { positionNode: [0.25, 0.25, 0] });
  const direct = spriteClip([0.25, 0.25, 0], {});
  expect(moved).toEqual(direct);
  // r187 offsets the `vec2` corner and keeps `mvPosition.zw`, so z stays 0
  // and w stays 1.
  expect(moved[2]).toBe(0);
  expect(moved[3]).toBe(1);
});

/**
 * r187 `SpriteNodeMaterial.setupPositionView` places the sprite with
 * `modelViewMatrix.mul(vec3(positionNode || 0))` and scales its corner by
 * `vec2(modelWorldMatrix[0].xyz.length(), modelWorldMatrix[1].xyz.length())` —
 * the object's own `Object3D.position` and `Object3D.scale`.
 *
 * The packaged helper composes `viewProjection * (center + corner)`, and the
 * WebGL backend emits a graph `clipPosition` straight into `gl_Position`
 * (`gl-node-program.ts`, the `customClip` path), so the node's model matrix
 * never reaches a sprite. A sprite whose object is translated or scaled
 * therefore draws at the origin and at its 1× size, which no row in the
 * packet's fixture can see because every row holds the object at identity.
 *
 * This row asserts the model matrix reaches the helper, which is what r187
 * does; it fails until the helper projects through `modelViewProjection`.
 */
it("sprite rotationNode rotates the corner before the view offset", () => {
  const plain = spriteClip([0, 0, 0], {});
  const rotated = spriteClip([0, 0, 0], { rotationNode: Math.PI / 2 });
  expect(rotated[0]).toBeCloseTo(-0.5, 10);
  expect(rotated[1]).toBeCloseTo(0.5, 10);
  expect(rotated[0]).not.toBeCloseTo(plain[0], 6);
});

it("sprite corner scales with modelWorldMatrix column lengths", () => {
  const model = affine({ sx: 2, sy: 2 });
  const base = spriteClip([0, 0, 0], {}, { matrix: model });
  expect(base[0]).toBeCloseTo(1, 12);
  expect(base[1]).toBeCloseTo(1, 12);
});

it("sprite helper projects through the model matrix, as r187 does", () => {
  const b = new NodeMaterialBuilder();
  const center = b.uniform("center", "vec3");
  b.output.clipPosition = shaderSpriteNodeClipPosition(b, center, {
    scaleNode: 2,
  });
  b.output.color = b.vec4(1, 1, 1, 1);
  const kinds = b.graph().nodes.map((node) => node.kind);
  // Either `modelViewProjection` or an explicit `modelMatrix` product satisfies
  // r187; a graph that only has `viewProjection` silently drops the object's
  // translation and scale, and every row in the packet's fixture holds the
  // object at identity so nothing there can see it.
  expect(
    kinds.some(
      (kind) => kind === "modelViewProjection" || kind === "modelMatrix",
    ),
  ).toBe(true);
});

it("rotates a point corner before applying per-axis size", () => {
  const clip = pointClip(
    [0, 0, 0],
    { rotationNode: Math.PI / 2, scaleNode: [2, 1] },
    { corner: [0.5, 0.25] },
  );
  expect(clip[0]).toBeCloseTo(-0.125, 10);
  expect(clip[1]).toBeCloseTo(0.25, 10);
});

it("pivots the sprite at its normalized anchor and preserves screen size with attenuation disabled", () => {
  const options = {
    center: [0, 1],
    rotationNode: Math.PI / 2,
    sizeAttenuation: false,
  };
  const corner = spriteClip([0, 0, 0], options, { projection: PERSPECTIVE });
  expect(corner[0]).toBeCloseTo(0, 10);
  expect(corner[1] / corner[3]).toBeCloseTo(1, 10);
  const anchor = spriteClip([0, 0, 0], options, {
    projection: PERSPECTIVE,
    corner: [-0.5, 0.5],
  });
  expect(anchor[0]).toBeCloseTo(0, 10);
  expect(anchor[1]).toBeCloseTo(0, 10);
});
