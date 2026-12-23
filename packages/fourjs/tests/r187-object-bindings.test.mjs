import { expect, it } from "vitest";
import { BufferGeometry } from "@fourjs/geometry";
import { Node, OrthographicCamera } from "@fourjs/scene";
import {
  analyzeShaderGraph,
  NodeMaterial,
  ShaderGraphBuilder,
  ShaderReferenceNode,
  shaderViewportSharedTexture,
  SHADER_VIEWPORT_SHARED_SAMPLER,
} from "@fourjs/materials";
import {
  RenderTarget,
  createShaderPropertyUpdates,
  deserializeShaderObjectTransform,
  effectAttachmentFeedback,
  serializeShaderObjectTransform,
  validateEffectRenderPass,
} from "@fourjs/render";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

const lanes = (value) =>
  typeof value === "number"
    ? [value]
    : (value.toArray?.() ?? Array.from(value));

it("round trips Object3DNode scope and child links and reads the rebound live object", () => {
  const geometry = new BufferGeometry({
    positions: Float32Array.of(-1, 0, 0, 1, 0, 0, 0, 1, 0),
  });
  const root = new Node(),
    child = new Node();
  root.add(child);
  const view = new OrthographicCamera();
  view.position.set(3, 1, -2);
  view.updateViewMatrix();
  for (const scope of [
    "worldMatrix",
    "position",
    "viewPosition",
    "scale",
    "direction",
    "radius",
  ]) {
    // The Object3DNode document, and what the node reads from a mesh with the
    // same geometry and transforms after deserialize.
    const { doc, values } = reference(scope);
    const link = doc.inputNodes.uniformNode;
    const member = scope === "worldMatrix" ? "world" : scope;
    const encoded = serializeShaderObjectTransform(member, link);
    expect(encoded).toEqual({
      type: doc.type,
      scope: doc.scope,
      inputNodes: doc.inputNodes,
    });
    const native = deserializeShaderObjectTransform(doc, child);
    expect(native.member).toBe(member);
    expect(native.uniformNode).toBe(link);
    for (const [index, offset] of [1, 4].entries()) {
      root.position.set(offset, -1, 2);
      child.rotation.set(0, Math.sin(offset / 2), 0, Math.cos(offset / 2));
      child.scale.set(offset, 1, 2);
      const actual = lanes(
        native.read({ item: { geometry }, view: { camera: view } }),
      );
      const expected = values[index];
      expect(actual.length).toBe(expected.length);
      expected.forEach((value, i) => expect(actual[i]).toBeCloseTo(value, 9));
    }
  }
  geometry.dispose();
});

it("maps named r187 uniform and property labels to distinct live material slots", () => {
  const settings = { exposure: 0.25 };
  // r187 ReferenceNode.label and UniformNode.label also return the node and name
  // its uniform.
  const b = new ShaderGraphBuilder();
  const basis = b.uniform("bias", "float");
  const binding = new ShaderReferenceNode("exposure", "float", settings);
  expect(binding.label("gain")).toBe(binding);
  const gain = binding.bind(b);
  b.output.color = b.vec4(basis, gain.node, 0, 1);
  const material = new NodeMaterial(b.graph(), { uniforms: { bias: 0.5 } });
  const update = createShaderPropertyUpdates({
    uniforms: { [gain.name]: gain.read },
  });
  for (const value of [0.25, 1.75]) {
    settings.exposure = value;
    update({ item: { material } });
    expect(material.getUniform("gain")[0]).toBe(value);
    expect(material.getUniform("bias")[0]).toBe(0.5);
  }
  material.dispose();
});

it("keeps distinct viewport samples bound to a single shared attachment across targets", () => {
  const b = new ShaderGraphBuilder("screen");
  const a = shaderViewportSharedTexture(b);
  const c = shaderViewportSharedTexture(b, b.vec2(0.25, 0.5));
  b.output.color = a.add(c);
  const graph = b.graph();
  const { reflection } = analyzeShaderGraph(graph);
  expect(reflection.textures.map((t) => t.name)).toEqual([
    SHADER_VIEWPORT_SHARED_SAMPLER,
  ]);
  const capture = new RenderTarget({ width: 4, height: 4 });
  const effect = {
    kind: "graph",
    graph,
    textures: { [SHADER_VIEWPORT_SHARED_SAMPLER]: capture.colorTexture },
  };
  for (const width of [4, 8]) {
    const source = new RenderTarget({ width, height: 4 });
    capture.resize(width, 4);
    const pass = { source: source.colorTexture, effect };
    validateEffectRenderPass(pass);
    expect(effectAttachmentFeedback(pass, [capture])).toBe(true);
    // Two r187 ViewportSharedTextureNodes copy the frame into one texture that
    // takes the size of the current target.
    expect([capture.width, capture.height]).toEqual([width, 4]);
    for (const sample of [a, c]) {
      const sampler = graph.nodes[sample.nodeId];
      expect(effect.textures[sampler.name]).toBe(capture.colorTexture);
    }
    expect(a.nodeId).not.toBe(c.nodeId);
    source.dispose();
  }
  capture.dispose();
});
