import { expect, it } from "vitest";
import {
  planeGeometry,
  StorageBufferAttribute,
  StorageInstancedBufferAttribute,
} from "@fourjs/geometry";
import { NodeMaterialBuilder, analyzeShaderGraph } from "@fourjs/materials";
import { bindShaderBufferAttribute } from "@fourjs/render";
import { emitShaderGraphGlsl } from "@fourjs/render-webgl";

// The r187 WebGL fallback reads a vec3 storage buffer as a vertex attribute
// with the same array, item size and rate, then passes it through a vec3
// varying. Native code binds the same storage words as a geometry stream and
// interpolates the attribute.
it.each([false, true])(
  "passes storage attributes through a GLSL varying (instanced=%s)",
  (instanced) => {
    const bytes = new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 1, 1, 0]);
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
      const bound = geometry.getAttribute("shade");
      expect(bound.array).toBe(bytes);
      expect(bound.itemSize).toBe(3);
      expect(bound.rate === "instance").toBe(instanced);
      expect(builder.typeOf(source)).toBe("vec3");
      expect(builder.typeOf(interpolated)).toBe("vec3");

      const graph = builder.graph();
      const analysis = analyzeShaderGraph(graph);
      expect(analysis.reflection.customAttributes).toEqual([
        { name: "shade", type: "vec3", rate: bound.rate },
      ]);
      expect(analysis.varyingSources).toEqual([source.nodeId]);
      const { vertex, fragment } = emitShaderGraphGlsl(graph);
      expect(vertex).toContain(`n${source.nodeId} = a_named_shade;`);
      expect(vertex).toContain(`v_value${source.nodeId} = n${source.nodeId};`);
      // r187 declares the same out/in vec3 pair for its varying.
      expect(vertex).toContain(`out vec3 v_value${source.nodeId};`);
      expect(fragment).toContain(`in vec3 v_value${source.nodeId};`);
    } finally {
      geometry.dispose();
    }
  },
);
