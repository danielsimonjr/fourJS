import { expect, it } from "vitest";
import { Texture } from "@fourjs/render";
import { parseThreeMaterial } from "../src/three-material.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

/**
 * Import a recorded r187 material. `glsl` holds what r187's generated fragment
 * shader variant does before compilation. The corresponding browser fixtures
 * compare the output pixels on WebGL and WebGPU.
 */
function compare(name, check) {
  const { document, map, glsl } = reference(name);
  const dimension = document.envMap ? "cube" : "2d";
  const texture = map
    ? new Texture({
        width: 1,
        height: 1,
        dimension,
        data: new Uint8Array(dimension === "cube" ? 24 : 4),
      })
    : undefined;
  const { material } = parseThreeMaterial(document, {
    resolveTexture: (id) => (id === map ? texture : undefined),
  });
  try {
    check(material, glsl);
  } finally {
    material.dispose();
    texture?.dispose();
  }
}

it.each([
  ["BasicDepthPacking", 0],
  ["RGDepthPacking", 2],
  ["RGBDepthPacking", 3],
  ["RGBADepthPacking", 4],
])(
  "restores %s with the r187 shader's %i packed output channels and opacity",
  (packing, channels) => {
    compare(packing, (native, glsl) => {
      const { nodes, color } = native.graph;
      const rgba = nodes[color].parts.map((id) => nodes[id]);
      expect(glsl.packed).toBe(channels);
      if (channels === 0) {
        // r187 writes vec4( vec3( 1.0 - fragCoordZ ), opacity ).
        expect(native.opacity).toBeCloseTo(0.61);
        for (const channel of rgba.slice(0, 3)) {
          expect(channel.op).toBe("subtract");
          expect(nodes[channel.left].value).toEqual([1]);
          expect(nodes[channel.right].kind).toBe("fragmentDepth");
        }
      } else {
        expect(native.opacity).toBe(1);
        expect(rgba.map((channel) => channel.kind !== "constant")).toEqual([
          true,
          true,
          glsl.packed >= 3,
          glsl.packed === 4,
        ]);
        if (glsl.packed < 4) expect(rgba[3].value).toEqual([1]);
        if (glsl.packed < 3) expect(rgba[2].value).toEqual([0]);
      }
    });
  },
);

it.each(["MultiplyOperation", "MixOperation", "AddOperation"])(
  "matches r187 environment %s in Lambert and Phong graphs",
  (combine) => {
    for (const type of ["MeshLambertMaterial", "MeshPhongMaterial"]) {
      compare(`${type} ${combine}`, (native, glsl) => {
        const { nodes, color } = native.graph;
        const result = nodes[nodes[color].parts[0]];
        const multiply = glsl.blending === "MULTIPLY";
        const add = glsl.blending === "ADD";
        if (add) expect(result.op).toBe("add");
        else expect(result.kind).toBe("mix");
        const branch = nodes[add ? result.right : result.b];
        if (multiply || add) expect(branch.op).toBe("multiply");
        if (multiply) expect(branch.left).toBe(result.a);
        const rgb = multiply
          ? nodes[branch.right]
          : add
            ? nodes[branch.left]
            : branch;
        expect(rgb.pattern).toBe("xyz");
        expect(nodes[rgb.source].name).toBe("environmentMap");
        const strength = nodes[add ? branch.right : result.t];
        expect(strength.op).toBe("multiply");
        expect(nodes[strength.left].name).toBe("reflectivity");
        expect(native.getUniform("reflectivity")[0]).toBeCloseTo(0.63);
      });
    }
  },
);

it.each(["TangentSpaceNormalMap", "ObjectSpaceNormalMap"])(
  "matches r187 %s and tangent scale use",
  (normalMapType) => {
    compare(normalMapType, (native, { tangent }) => {
      expect(native.getTexture("normalMap")).toBeDefined();
      expect(native.reflection.attributes.includes("normal")).toBe(tangent);
      expect(
        native.reflection.uniforms.some((u) => u.name === "normalScale"),
      ).toBe(tangent);
      if (tangent)
        expect([...native.getUniform("normalScale")]).toEqual([0.25, -0.5]);
    });
  },
);
