import * as T from "three/webgpu";
import { instanceIndex, vertexIndex } from "three/tsl";
import { expect, it } from "vitest";
import {
  planeGeometry,
  StorageBufferAttribute,
  StorageInstancedBufferAttribute,
} from "@fourjs/geometry";
import { NodeMaterialBuilder, analyzeShaderGraph } from "@fourjs/materials";
import { bindShaderBufferAttribute } from "@fourjs/render";
import { emitShaderGraphGlsl } from "@fourjs/render-webgl";

// Compile r187's WebGL fallback offline. Native code explicitly binds the
// same storage words as a geometry stream and interpolates the attribute.
it.each([false, true])(
  "passes storage attributes through a GLSL varying (instanced=%s)",
  (instanced) => {
    const renderer = new T.WebGPURenderer({
      canvas: { width: 8, height: 8, style: {} },
      forceWebGL: true,
    });
    renderer.hasCompatibility = renderer.hasFeature = () => false;
    renderer._bindings = { getSharedBindGroup: (group) => group };
    const bytes = new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 1, 1, 0]);
    const storage = new T.StorageBufferNode(
      instanced
        ? new T.StorageInstancedBufferAttribute(bytes, 3)
        : new T.StorageBufferAttribute(bytes, 3),
    );
    const { attribute, varying } = storage.getAttributeData();
    const surface = new T.MeshBasicNodeMaterial();
    surface.colorNode = storage.element(
      instanced ? instanceIndex : vertexIndex,
    );
    const mesh = new T.Mesh(new T.PlaneGeometry(), surface);
    const reference = new T.GLSLNodeBuilder(mesh, renderer);
    reference.camera = new T.PerspectiveCamera();
    reference.scene = new T.Scene();
    reference.lightsNode = new T.LightsNode();
    reference.build();

    const geometry = planeGeometry();
    const stream = instanced
      ? new StorageInstancedBufferAttribute(bytes, 3)
      : new StorageBufferAttribute(bytes, 3);
    const builder = new NodeMaterialBuilder();
    const source = bindShaderBufferAttribute(
      builder,
      geometry,
      "shade",
      stream,
    );
    const interpolated = builder.interpolate(source);
    builder.output.color = builder.vec4(interpolated, 1);
    try {
      expect(reference.isAvailable("storageBuffer")).toBe(false);
      expect(storage.getAttributeData().attribute).toBe(attribute);
      expect(storage.getAttributeData().varying).toBe(varying);
      const input = reference
        .getAttributesArray()
        .find(({ node }) => node === attribute);
      const data = attribute.getObjectAttribute(mesh);
      const bound = geometry.getAttribute("shade");
      expect(bound.array).toBe(data.array);
      expect(bound.itemSize).toBe(data.itemSize);
      expect(bound.rate === "instance").toBe(
        Boolean(data.isInstancedBufferAttribute),
      );
      expect(builder.typeOf(source)).toBe(input.type);
      expect(builder.typeOf(interpolated)).toBe(varying.getNodeType(reference));

      const graph = builder.graph();
      const analysis = analyzeShaderGraph(graph);
      expect(analysis.reflection.customAttributes).toEqual([
        { name: "shade", type: input.type, rate: bound.rate },
      ]);
      expect(analysis.varyingSources).toEqual([source.nodeId]);
      const { vertex, fragment } = emitShaderGraphGlsl(graph);
      const { varyingName } = reference.transforms.find(
        ({ attributeNode }) => attributeNode === attribute,
      );
      expect(reference.vertexShader).toContain(
        `${varyingName} = ${input.name};`,
      );
      expect(vertex).toContain(`n${source.nodeId} = a_named_shade;`);
      expect(vertex).toContain(`v_value${source.nodeId} = n${source.nodeId};`);
      for (const [expected, actual, direction] of [
        [reference.vertexShader, vertex, "out"],
        [reference.fragmentShader, fragment, "in"],
      ]) {
        const prefix = direction + " " + input.type + " ";
        expect(expected).toContain(prefix + varyingName + ";");
        expect(actual).toContain(prefix + "v_value" + source.nodeId + ";");
      }
    } finally {
      geometry.dispose();
      surface.dispose();
      mesh.geometry.dispose();
    }
  },
);
