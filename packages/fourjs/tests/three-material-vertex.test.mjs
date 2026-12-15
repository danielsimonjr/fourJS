import { expect, it } from "vitest";
import * as W from "three/webgpu";
import * as L from "three/tsl";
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

function builder(material) {
  const b = new W.WGSLNodeBuilder(new W.Mesh(new W.BoxGeometry(), material), {
    backend: {},
    debug: { diagnostics: {} },
    currentSamples: 4,
    hasFeature: (name) => name === "clip-distances",
    getMRT: () => null,
    getRenderTarget: () => null,
    lighting: { enabled: true },
  });
  b.camera = new W.PerspectiveCamera();
  return b;
}

function graph(build) {
  const g = new NodeMaterialBuilder();
  g.output.color = g.constant([1, 1, 1, 1]);
  build(g);
  return g.graph();
}

it("projects local vertices through model-view before projection, sharing the view-space input", () => {
  const ref = new W.NodeMaterial();
  const b = builder(ref);
  const view = ref.setupPositionView(b);
  const projected = ref.setupModelViewProjection(b);
  const vertex = ref.setupVertex(b);
  expect(vertex).toBe(L.modelViewProjection);
  expect(view.node.aNode).toBe(L.modelViewMatrix);
  expect(view.node.bNode).toBe(L.positionLocal);
  expect(projected.aNode).toBe(L.cameraProjectionMatrix);
  expect(projected.bNode).toBe(L.positionView);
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
  expect(viewNode.pattern).toBe(view.components);
  expect(clipNode.right).toBe(viewNode.source);
  expect(nodes[clipNode.left].name).toBe("projection");
  expect(nodes[nodes[viewNode.source].left].name).toBe("modelView");
  b.geometry.dispose();
  ref.dispose();
});

it("switches between hardware and fragment clipping at the eight-plane bound", () => {
  const ref = new W.NodeMaterial();
  const b = builder(ref);
  for (const count of [0, 1, 8, 9]) {
    const planes = Array.from(
      { length: count },
      (_, i) => new W.Vector4(0, 1, 0, i),
    );
    b.clippingContext = { unionPlanes: planes, intersectionPlanes: [] };
    b.addStack();
    ref.setupHardwareClipping(b);
    const hardware = b.removeStack().nodes[0]?.scope === "hardware";
    const native = graph((g) =>
      applyShaderClipping(g, g.attribute("position"), {
        mode: "hardware",
        union: planes.map((p) => p.toArray()),
      }),
    );
    expect(Boolean(native.clipDistances?.length)).toBe(hardware);
    expect(
      emitShaderGraphWgsl(native, undefined, false, true, true).code.includes(
        "@builtin(clip_distances)",
      ),
    ).toBe(b.hardwareClipping);
    expect(native.coverage !== undefined).toBe(count > 0 && !hardware);
  }
  for (const alpha of [true, false]) {
    ref.alphaToCoverage = alpha;
    b.addStack();
    const coverage = ref.setupClipping(b);
    const sideEffect = b.removeStack().nodes.length > 0;
    const native = graph((g) =>
      applyShaderClipping(g, g.attribute("position"), {
        mode: alpha ? "alpha" : "fragment",
        union: [[0, 1, 0, 1]],
      }),
    );
    expect(native.nodes.some((n) => n.op === "fwidth")).toBe(
      coverage?.scope === "alphaToCoverage",
    );
    expect(native.nodes.some((n) => n.op === ">=")).toBe(sideEffect);
  }
  b.geometry.dispose();
  ref.dispose();
});

it("matches the r187 perspective logarithmic depth expression", () => {
  const ref = new W.NodeMaterial();
  const b = builder(ref);
  b.renderer.logarithmicDepthBuffer = true;
  b.addStack();
  ref.setupDepth(b);
  const expected = b.removeStack().nodes.at(-1).valueNode;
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
  expect(expected.op).toBe("/");
  expect(result.op).toBe("divide");
  expect(native.nodes[result.left].op).toBe(expected.aNode.method);
  expect(native.nodes[result.right].op).toBe(expected.bNode.method);
  b.geometry.dispose();
  ref.dispose();
});

it("uses the material light map and its irradiance multiplier in the standard pipeline", () => {
  const ref = new W.MeshStandardNodeMaterial({
    lightMap: new W.Texture(),
    lightMapIntensity: 1.8,
  });
  const b = builder(ref);
  const node = ref.setupLightMap(b);
  const image = new Texture({ width: 1, height: 1 });
  const { material } = parseThreeMaterial(ref.toJSON(), {
    resolveTexture: (id) => (id === ref.lightMap.uuid ? image : undefined),
  });
  expect(node.constructor.name).toBe("IrradianceNode");
  expect(material.lightMap).toBe(image);
  expect(material.lightMapIntensity).toBe(ref.lightMapIntensity);
  for (const value of [ref.lightMap, b.geometry, ref, material, image])
    value.dispose();
});

it("rotates a point corner before sizing and adds it to the projected replacement center", () => {
  const ref = new W.PointsNodeMaterial({ size: 8, sizeAttenuation: false });
  ref.rotationNode = L.float(0.45);
  ref.positionNode = L.vec3(1, 2, 3);
  const b = builder(ref);
  const view = ref.setupPositionView(b);
  const vertex = ref.setupVertex(b);
  const sprite = ref.setupVertexSprite(b);
  expect(vertex.aNode).toBe(sprite.aNode);
  expect(vertex.aNode).toBe(L.modelViewProjection);
  const offset = vertex.bNode.nodes[0];
  const rotation = offset.aNode.aNode.aNode;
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
  const center = nodes[nodes[clip.left].right];
  expect(nodes[center.parts[0]].value).toEqual(
    view.node.bNode.node.value.toArray(),
  );
  const corner = nodes[nodes[clip.right].parts[0]];
  expect(nodes[corner.right].pattern).toBe(offset.bNode.components);
  const sine = nodes.find((n) => n.op === "sin");
  expect(nodes[sine.source].value[0]).toBe(rotation.rotationNode.node.value);
  expect(
    nodes.some((n) => n.pattern === rotation.positionNode.components),
  ).toBe(true);
  b.geometry.dispose();
  ref.dispose();
});

it("scales the offset about a sprite anchor, retaining center depth", () => {
  const ref = new W.SpriteNodeMaterial({ sizeAttenuation: false });
  ref.rotationNode = L.float(0.72);
  const b = builder(ref);
  b.object.center = new W.Vector2(0.25, 0.75);
  const view = ref.setupPositionView(b);
  const rotated = view.nodes[0].bNode;
  const alignment = rotated.positionNode.aNode;
  const product = rotated.positionNode.bNode;
  const native = graph((g) => {
    g.output.clipPosition = shaderSpriteNodeClipPosition(g, [0, 0, -2], {
      center: [0.25, 0.75],
      sizeAttenuation: false,
      rotationNode: 0.72,
      projectionMatrix: g.uniform("projection", "mat4"),
    });
  });
  expect(view.nodes[1].components).toBe("zw");
  expect(
    native.nodes.some(
      (n) =>
        n.kind === "constant" &&
        n.value.length === 2 &&
        n.value[0] === b.object[alignment.bNode.aNode.property].x,
    ),
  ).toBe(true);
  expect(native.nodes.some((n) => n.pattern === "w")).toBe(
    product.bNode.method === "negate",
  );
  expect(emitShaderGraphGlsl(native).vertex).toContain("projection");
  b.geometry.dispose();
  ref.dispose();
});

it("splits scaled dashes at the emitted gap threshold", () => {
  const ref = new W.LineDashedNodeMaterial({
    dashSize: 2,
    gapSize: 1,
    scale: 2,
  });
  const b = builder(ref);
  b.addStack();
  ref.setupVariants(b);
  const nodes = b.removeStack().nodes;
  const { lineDash, material } = parseThreeMaterial(ref.toJSON());
  const lengths = nodes
    .filter((n) => n.targetNode)
    .map((n) => ref[n.sourceNode.scope]);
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
  expect(nodes.at(-1).condNode.op).toBe(">");
  const width = lengths[0] / ref.scale,
    period = (lengths[0] + lengths[1]) / ref.scale;
  expect(Array.from(strokes.positions).filter((_, i) => i % 3 === 0)).toEqual([
    0,
    width,
    period,
    period + width,
  ]);
  for (const value of [ref, b.geometry, source, strokes, material])
    value.dispose();
});

it("expands wide lines into local positions with a butt cap for dashed lines", () => {
  for (const dashed of [false, true]) {
    const ref = new W.Line2NodeMaterial({ dashed, linewidth: 8 });
    const b = builder(ref);
    b.addStack();
    const local = ref.setupPosition(b);
    const position = b
      .removeStack()
      .nodes.find((n) => n.targetNode === local).sourceNode;
    expect(position.op).toBe("/");
    expect(position.bNode.components).toBe("w");
    b.addStack();
    ref.setupDiffuseColor(b);
    const opacity = b
      .removeStack()
      .nodes.at(-1)
      .sourceNode.bNode.setupOutput(b);
    const cutCaps = opacity.nodes.some((n) => n.condNode?.op === "||");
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
    expect(Math.max(...x)).toBeCloseTo(
      0.5 + (cutCaps ? 0 : ref.linewidth / 64),
    );
    for (const item of [ref, b.geometry, stroke]) item.dispose();
  }
});
