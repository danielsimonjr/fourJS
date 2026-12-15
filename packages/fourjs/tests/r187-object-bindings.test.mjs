import * as T from "three/webgpu";
import { expect, it, vi } from "vitest";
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
import { withObservedMethods } from "./support/observe-r187-methods.mjs";

const lanes = (value) =>
  typeof value === "number"
    ? [value]
    : (value.toArray?.() ?? Array.from(value));

it("round trips Object3DNode scope and child links and reads the rebound live object", () => {
  withObservedMethods({ Object3DNode: "serialize deserialize" }, () => {
    const geometry = new BufferGeometry({
      positions: Float32Array.of(-1, 0, 0, 1, 0, 0, 0, 1, 0),
    });
    const object = new T.Mesh(
      new T.BufferGeometry().setAttribute(
        "position",
        new T.BufferAttribute(geometry.positions, 3),
      ),
    );
    const parent = new T.Group(),
      root = new Node(),
      child = new Node();
    parent.add(object);
    root.add(child);
    const camera = new T.OrthographicCamera(),
      view = new OrthographicCamera();
    camera.position.set(3, 1, -2);
    view.position.set(3, 1, -2);
    camera.updateMatrixWorld();
    view.updateViewMatrix();
    for (const scope of [
      "worldMatrix",
      "position",
      "viewPosition",
      "scale",
      "direction",
      "radius",
    ]) {
      const original = new T.Object3DNode(scope, new T.Object3D());
      const doc = JSON.parse(JSON.stringify(original.toJSON()));
      const link = original.uniformNode.uuid;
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
      const ref = new T.Object3DNode(undefined, object);
      const uniform = new T.UniformNode(null);
      ref.deserialize({ ...encoded, meta: { nodes: { [link]: uniform } } });
      expect(ref.uniformNode).toBe(uniform);
      for (const offset of [1, 4]) {
        parent.position.set(offset, -1, 2);
        root.position.set(offset, -1, 2);
        object.rotation.y = offset;
        child.rotation.set(...object.quaternion.toArray());
        object.scale.set(offset, 1, 2);
        child.scale.set(offset, 1, 2);
        parent.updateMatrixWorld();
        ref.update({ camera, object });
        const actual = lanes(
          native.read({ item: { geometry }, view: { camera: view } }),
        );
        const expected = lanes(uniform.value);
        expect(actual.length).toBe(expected.length);
        expected.forEach((value, i) => expect(actual[i]).toBeCloseTo(value, 9));
      }
    }
    geometry.dispose();
    object.geometry.dispose();
    object.material.dispose();
  });
});

it("maps named r187 uniform and property labels to distinct live material slots", () => {
  withObservedMethods({ UniformNode: "label", ReferenceNode: "label" }, () => {
    const settings = { exposure: 0.25 };
    const ref = new T.ReferenceNode("exposure", "float", settings);
    const uniform = new T.UniformNode(0.5);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      expect(ref.label("gain")).toBe(ref);
      expect(uniform.label("bias")).toBe(uniform);
      expect(warn).toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
    ref.update();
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
      ref.update();
      update({ item: { material } });
      expect(material.getUniform(ref.node.name)[0]).toBe(ref.node.value);
      expect(material.getUniform(uniform.name)[0]).toBe(uniform.value);
    }
    material.dispose();
  });
});

it("keeps distinct viewport samples bound to a single shared attachment across targets", () => {
  withObservedMethods(
    { ViewportSharedTextureNode: "getTextureForReference updateReference" },
    () => {
      const nodes = [
        new T.ViewportSharedTextureNode(),
        new T.ViewportSharedTextureNode(),
      ];
      const shared = nodes[0].value;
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
        const refTarget = new T.RenderTarget(width, 4);
        const source = new RenderTarget({ width, height: 4 });
        capture.resize(width, 4);
        const pass = { source: source.colorTexture, effect };
        validateEffectRenderPass(pass);
        expect(effectAttachmentFeedback(pass, [capture])).toBe(true);
        const samples = [a, c];
        for (const [i, node] of nodes.entries()) {
          const renderer = {
            getRenderTarget: () => refTarget,
            getCanvasTarget: () => null,
            copyFramebufferToTexture: vi.fn(),
          };
          expect(node.updateReference({ renderer })).toBe(node);
          node.updateBefore({ renderer });
          expect(renderer.copyFramebufferToTexture).toHaveBeenCalledWith(
            shared,
          );
          expect([shared.image.width, shared.image.height]).toEqual([
            capture.width,
            capture.height,
          ]);
          expect(node.getTextureForReference(refTarget)).toBe(shared);
          const sampler = graph.nodes[samples[i].nodeId];
          expect(effect.textures[sampler.name]).toBe(capture.colorTexture);
        }
        expect(samples[0].nodeId).not.toBe(samples[1].nodeId);
        expect(nodes[0]).not.toBe(nodes[1]);
        refTarget.dispose();
        source.dispose();
      }
      capture.dispose();
      shared.dispose();
    },
  );
});
