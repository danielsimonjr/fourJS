import { expect, it } from "vitest";
import { Texture } from "@fourjs/render";
import { Scene } from "@fourjs/scene";
import { instantiateScene, serializeScene } from "@fourjs/serialization";
import { buildGlyphAtlas, createSdfGlyphAtlas } from "@fourjs/text";
import {
  registerSceneNodeTypes,
  resourceCatalog,
  SdfTextMaterial,
  Text,
} from "../src/index.js";

it("round-trips a distance label with shared atlas material and ordinary Text layout", () => {
  const metrics = buildGlyphAtlas();
  const atlas = createSdfGlyphAtlas(
    metrics,
    new Float32Array(metrics.width * metrics.height),
    4,
  );
  const texture = new Texture({ ...atlas, filter: "linear" });
  const material = new SdfTextMaterial(texture, { color: [0.5, 1, 0, 0.75] });
  const label = new Text(atlas, material, {
    text: "A ?\nZ",
    size: 2,
    align: "center",
  });
  const scene = new Scene();
  scene.add(label);
  const io = registerSceneNodeTypes({
    atlas,
    materials: resourceCatalog([["ink", material]]),
  });
  const copy = instantiateScene(
    serializeScene(scene, io.components, io.write),
    io.components,
    io.read,
  ).children[0];
  expect(copy).toBeInstanceOf(Text);
  expect(copy.layout).toEqual(label.layout);
  expect(copy.material).toBe(material);
  expect(material.map).toBe(texture);
  expect(material.transparent).toBe(true);
  expect(material.depthWrite).toBe(false);
  expect(material.blendMode).toBe("source-over");
  material.setTexture("glyphAtlas", null);
  expect(() => new Text(atlas, material)).toThrow(/samples the glyph atlas/);
});

it("builds a median-of-three combine for multi-channel atlases", () => {
  const metrics = buildGlyphAtlas();
  const atlas = createSdfGlyphAtlas(
    metrics,
    new Float32Array(metrics.width * metrics.height),
    4,
  );
  const texture = new Texture({ ...atlas, filter: "linear" });
  const binaryOps = (material) =>
    material.graph.nodes
      .filter((node) => node.kind === "binary")
      .map((node) => node.op);

  const single = new SdfTextMaterial(texture);
  expect(single.channels).toBe("alpha");
  expect(binaryOps(single).filter((op) => op === "min")).toHaveLength(0);

  const multi = new SdfTextMaterial(texture, { channels: "rgb" });
  expect(multi.channels).toBe("rgb");
  // The median combine is max(min(r, g), min(max(r, g), b)) — two mins and
  // two maxes beside the coverage chain's single fwidth-guard max.
  const ops = binaryOps(multi);
  expect(ops.filter((op) => op === "min")).toHaveLength(2);
  expect(ops.filter((op) => op === "max")).toHaveLength(3);
});

it("refuses a channels value outside the union rather than falling back to alpha", () => {
  const metrics = buildGlyphAtlas();
  const atlas = createSdfGlyphAtlas(
    metrics,
    new Float32Array(metrics.width * metrics.height),
    4,
  );
  const texture = new Texture({ ...atlas, filter: "linear" });
  // Same refusal shape as `requireAlign` on `Text`: RangeError, no error
  // code, and the message lists the allowed values then the received one.
  for (const bad of ["xyz", "RGB", ""]) {
    const message = `SdfTextMaterial channels must be one of "alpha", "rgb"; got ${JSON.stringify(bad)} (§85).`;
    expect(
      () => new SdfTextMaterial(texture, { channels: bad }),
      `channels ${JSON.stringify(bad)}`,
    ).toThrow(RangeError);
    expect(
      () => new SdfTextMaterial(texture, { channels: bad }),
      `channels ${JSON.stringify(bad)} message`,
    ).toThrow(message);
    try {
      new SdfTextMaterial(texture, { channels: bad });
      expect.fail(`expected RangeError for ${JSON.stringify(bad)}`);
    } catch (error) {
      expect(error).toBeInstanceOf(RangeError);
      expect(error).not.toHaveProperty("code");
      expect(error.message).toBe(message);
    }
  }
  const rgb = new SdfTextMaterial(texture, { channels: "rgb" });
  expect(rgb.channels).toBe("rgb");
  const alpha = new SdfTextMaterial(texture);
  expect(alpha.channels).toBe("alpha");
});

/**
 * Evaluates a frozen `SdfTextMaterial` graph on the CPU with GLSL float-broadcast
 * semantics, for the node kinds that graph emits. `derivative` is the value
 * every `fwidth` node returns, so the coverage ramp is deterministic without a
 * GPU. Mirrors `evaluateGraph` in `packages/render/tests/shape-paint.test.ts`.
 */
function evaluateColor(graph, filtered, derivative) {
  const values = [];
  const broadcast = (a, b, op) => {
    const size = Math.max(a.length, b.length);
    const out = [];
    for (let i = 0; i < size; i += 1) {
      out.push(op(a[a.length === 1 ? 0 : i], b[b.length === 1 ? 0 : i]));
    }
    return out;
  };
  for (const node of graph.nodes) {
    let value;
    switch (node.kind) {
      case "constant":
        value = [...node.value];
        break;
      case "attribute":
        value = [0, 0];
        break;
      case "texture":
        value = [...filtered];
        break;
      case "uniform":
        value = [1, 1, 1, 1];
        break;
      case "swizzle": {
        const index = { x: 0, y: 1, z: 2, w: 3 };
        value = Array.from(node.pattern).map(
          (letter) => values[node.source][index[letter]],
        );
        break;
      }
      case "unary":
        value = values[node.source].map(() => derivative);
        break;
      case "binary": {
        const op = {
          add: (a, b) => a + b,
          subtract: (a, b) => a - b,
          multiply: (a, b) => a * b,
          divide: (a, b) => a / b,
          min: Math.min,
          max: Math.max,
        }[node.op];
        value = broadcast(values[node.left], values[node.right], op);
        break;
      }
      case "ternary": {
        const [x, lo, hi] = node.inputs;
        value = broadcast(
          broadcast(values[x], values[lo], Math.max),
          values[hi],
          Math.min,
        );
        break;
      }
      case "compose":
        value = node.parts.flatMap((part) => values[part]);
        break;
      default:
        throw new Error("unhandled graph node kind " + node.kind);
    }
    values.push(value);
  }
  return values[graph.color];
}

/**
 * The six orderings of one skewed triple, so every channel takes every role.
 * The median is 0.55 and the mean is 0.5167, which keep the two decodes in the
 * unclamped part of the coverage ramp, while the min (0.1) and the max (0.9)
 * clamp to empty and full ink — so all six combines give different coverages.
 */
const CHANNEL_ORDERS = [
  [0.1, 0.55, 0.9],
  [0.1, 0.9, 0.55],
  [0.55, 0.1, 0.9],
  [0.55, 0.9, 0.1],
  [0.9, 0.1, 0.55],
  [0.9, 0.55, 0.1],
];

/** Coverage the "rgb" graph produces for one filtered atlas sample. */
function coverageFor(graph, channels) {
  // fwidth returns 0.2, so coverage = (median - 0.5)/0.2 + 0.5. The ink
  // uniform is opaque white, which leaves the output alpha equal to coverage.
  return evaluateColor(graph, [...channels, 1], 0.2)[3];
}

it("outputs the median of the filtered channels, not one channel and not the mean", () => {
  const metrics = buildGlyphAtlas();
  const atlas = createSdfGlyphAtlas(
    metrics,
    new Float32Array(metrics.width * metrics.height),
    4,
  );
  const texture = new Texture({ ...atlas, filter: "linear" });
  const material = new SdfTextMaterial(texture, { channels: "rgb" });
  const sorted = [0.1, 0.55, 0.9];
  // distance = 0.55 - 0.5 = 0.05, fwidth = 0.2, so coverage = 0.05/0.2 + 0.5.
  const expected = 0.75;

  // Each ordering puts a different channel in the middle, so across the table
  // every per-channel read is wrong on some row: `"rgb"` cannot be `r`, `g`,
  // `b`, `min`, `max`, or the mean.
  for (const channels of CHANNEL_ORDERS) {
    expect(
      coverageFor(material.graph, channels),
      `median of ${JSON.stringify(channels)}`,
    ).toBeCloseTo(expected, 12);
    expect(
      coverageFor(material.graph, channels),
      `mean of ${JSON.stringify(channels)} differs from its median`,
    ).not.toBeCloseTo(
      0.5 + ((channels[0] + channels[1] + channels[2]) / 3 - 0.5) / 0.2,
      6,
    );
  }

  // A same-shape wrong combine — the median's two mins and two maxes with the
  // operators swapped — decodes 0.9 here, and no byte-level or graph-shape
  // assertion in the suite distinguishes it.
  const invert = (node) =>
    node.kind === "binary" && node.op === "min"
      ? { ...node, op: "max" }
      : node.kind === "binary" && node.op === "max"
        ? { ...node, op: "min" }
        : node;
  const inverted = {
    ...material.graph,
    nodes: material.graph.nodes.map(invert),
  };
  expect(coverageFor(inverted, sorted)).not.toBeCloseTo(expected, 3);
});
