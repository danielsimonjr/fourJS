import { expect, it } from "vitest";
import {
  BufferAttribute,
  BufferGeometry,
  wideLineGeometry,
} from "@fourjs/geometry";
import { Matrix4 } from "@fourjs/math";
import {
  NodeMaterialBuilder,
  applyShaderClipping,
  shaderMeshPositions,
  shaderPointSpriteNodeClipPosition,
  shaderSpriteNodeClipPosition,
  shaderViewZToLogarithmicDepth,
} from "@fourjs/materials";
import { Texture } from "@fourjs/render";
import { emitShaderGraphWgsl } from "@fourjs/render-webgpu";
import { emitShaderGraphGlsl } from "@fourjs/render-webgl";
import { parseThreeMaterial } from "../src/three-material.js";
import { threeLineDashes } from "../src/three-line-dashes.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

/** Values read from the nodes that r187 node materials set up in a WGSLNodeBuilder. */
const reference = recorded(import.meta.url);

function graph(build) {
  const g = new NodeMaterialBuilder();
  g.output.color = g.constant([1, 1, 1, 1]);
  build(g);
  return g.graph();
}

it("projects local vertices through model-view before projection, sharing the view-space input", () => {
  // r187 takes these components of modelViewMatrix * positionLocal as the view
  // position, and multiplies cameraProjectionMatrix by that view position.
  const components = reference("view position components");
  const g = new NodeMaterialBuilder();
  const positions = shaderMeshPositions(g, {
    modelView: g.uniform("modelView", "mat4"),
    projection: g.uniform("projection", "mat4"),
    orthographic: 0,
  });
  g.output.color = g.vec4(positions.view, 1);
  const { nodes } = g.graph();
  const viewNode = nodes[nodes[positions.view.nodeId].source];
  const clipNode = nodes[nodes[positions.clip.nodeId].source];
  expect(viewNode.pattern).toBe(components);
  expect(clipNode.right).toBe(viewNode.source);
  expect(nodes[clipNode.left].name).toBe("projection");
  expect(nodes[nodes[viewNode.source].left].name).toBe("modelView");
});

it("switches between hardware and fragment clipping at the eight-plane bound", () => {
  for (const count of [0, 1, 8, 9]) {
    const planes = Array.from({ length: count }, (_, i) => [0, 1, 0, i]);
    const { hardware, distances } = reference(`${count} planes`);
    const native = graph((g) =>
      applyShaderClipping(g, g.attribute("position"), {
        mode: "hardware",
        union: planes,
      }),
    );
    expect(Boolean(native.clipDistances?.length)).toBe(hardware);
    expect(
      emitShaderGraphWgsl(native, undefined, false, true, true).code.includes(
        "@builtin(clip_distances)",
      ),
    ).toBe(distances);
    expect(native.coverage !== undefined).toBe(count > 0 && !hardware);
  }
  for (const alpha of [true, false]) {
    const { coverage, discard } = reference(`alpha clipping ${alpha}`);
    const native = graph((g) =>
      applyShaderClipping(g, g.attribute("position"), {
        mode: alpha ? "alpha" : "fragment",
        union: [[0, 1, 0, 1]],
      }),
    );
    expect(native.nodes.some((n) => n.op === "fwidth")).toBe(coverage);
    expect(native.nodes.some((n) => n.op === ">=")).toBe(discard);
  }
});

it("matches the r187 perspective logarithmic depth expression", () => {
  // The methods of the numerator and the denominator in r187 setupDepth.
  const [numerator, denominator] = reference("logarithmic depth");
  const native = graph((g) => {
    const z = shaderViewZToLogarithmicDepth(
      g,
      g.uniform("viewZ", "float"),
      0.1,
      100,
    );
    g.output.color = g.vec4(z, 0, 0, 1);
  });
  const result = native.nodes[native.nodes[native.color].parts[0]];
  expect(result.op).toBe("divide");
  expect(native.nodes[result.left].op).toBe(numerator);
  expect(native.nodes[result.right].op).toBe(denominator);
});

it("uses the material light map and its irradiance multiplier in the standard pipeline", () => {
  const { document, map, intensity } = reference("light map");
  const image = new Texture({ width: 1, height: 1 });
  const { material } = parseThreeMaterial(document, {
    resolveTexture: (id) => (id === map ? image : undefined),
  });
  expect(material.lightMap).toBe(image);
  expect(material.lightMapIntensity).toBe(intensity);
  material.dispose();
  image.dispose();
});

it("rotates a point corner before sizing and adds it to the projected replacement center", () => {
  // r187 adds an offset to modelViewProjection. The offset takes `offset`
  // components of `corner`, a corner rotated by `angle`.
  const { center, angle, offset, corner } = reference("point sprite");
  const native = graph((g) => {
    g.output.clipPosition = shaderPointSpriteNodeClipPosition(
      g,
      [0, 0, 0],
      8,
      [320, 240],
      { positionNode: [1, 2, 3], rotationNode: 0.45 },
    );
  });
  const { nodes } = native;
  const clip = nodes[native.clipPosition];
  const local = nodes[nodes[clip.left].right];
  expect(nodes[local.parts[0]].value).toEqual(center);
  const sized = nodes[nodes[clip.right].parts[0]];
  expect(nodes[sized.right].pattern).toBe(offset);
  const sine = nodes.find((n) => n.op === "sin");
  expect(nodes[sine.source].value[0]).toBe(angle);
  expect(nodes.some((n) => n.pattern === corner)).toBe(true);
});

it("scales the offset about a sprite anchor, retaining center depth", () => {
  // r187 subtracts the sprite's center from the corner, scales the result by
  // depth, and keeps zw of the center. `negated` is the sign of that depth.
  const { anchor, negated } = reference("sprite");
  const native = graph((g) => {
    g.output.clipPosition = shaderSpriteNodeClipPosition(g, [0, 0, -2], {
      center: [0.25, 0.75],
      sizeAttenuation: false,
      rotationNode: 0.72,
      projectionMatrix: g.uniform("projection", "mat4"),
    });
  });
  expect(
    native.nodes.some(
      (n) =>
        n.kind === "constant" && n.value.length === 2 && n.value[0] === anchor,
    ),
  ).toBe(true);
  expect(native.nodes.some((n) => n.pattern === "w")).toBe(negated);
  expect(emitShaderGraphGlsl(native).vertex).toContain("projection");
});

it("splits scaled dashes at the emitted gap threshold", () => {
  // `lengths` are the dash and gap sizes that r187 setupVariants assigns before
  // it discards positions with a ">" comparison.
  const { document, lengths, scale } = reference("dashes");
  const { lineDash, material } = parseThreeMaterial(document);
  expect(lineDash.slice(0, 2)).toEqual(lengths);
  const source = new BufferGeometry({
    positions: Float32Array.of(0, 0, 0, 3, 0, 0),
    mode: "lines",
  });
  source.setAttribute(
    "lineDistance",
    new BufferAttribute(Float32Array.of(0, 3), 1),
  );
  const strokes = threeLineDashes(source, [0, 1], lineDash);
  const width = lengths[0] / scale,
    period = (lengths[0] + lengths[1]) / scale;
  expect(Array.from(strokes.positions).filter((_, i) => i % 3 === 0)).toEqual([
    0,
    width,
    period,
    period + width,
  ]);
  for (const value of [source, strokes, material]) value.dispose();
});

it("expands wide lines into local positions with a butt cap for dashed lines", () => {
  for (const dashed of [false, true]) {
    // Whether the r187 fragment stage discards both caps of the segment.
    const cutCaps = reference(`wide line, dashed ${dashed}`);
    const stroke = wideLineGeometry(
      [
        { x: -0.5, y: 0, z: 0 },
        { x: 0.5, y: 0, z: 0 },
      ],
      {
        clipFromLocal: new Matrix4(),
        viewportWidth: 64,
        viewportHeight: 64,
        width: 8,
        pathUvs: dashed,
      },
    );
    const x = Array.from(stroke.positions).filter((_, i) => i % 3 === 0);
    expect(Math.max(...x)).toBeCloseTo(0.5 + (cutCaps ? 0 : 8 / 64));
    stroke.dispose();
  }
});
