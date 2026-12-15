import { expect, it } from "vitest";
import * as T from "three";
import { WebGLLights } from "three/src/renderers/webgl/WebGLLights.js";
import { WebGLPrograms } from "three/src/renderers/webgl/WebGLPrograms.js";
import { Texture } from "@fourjs/render";
import { createRecordingGl } from "../../../tests/integration/helpers/recording-gl.js";
import { parseThreeMaterial } from "../src/three-material.js";

// Capture r187's generated variant before compilation. The corresponding
// browser fixtures compare the output pixels on WebGL and WebGPU.
function fragmentSource(material) {
  const { gl, callsOf } = createRecordingGl();
  const renderer = {
    getContext: () => gl,
    getRenderTarget: () => null,
    outputColorSpace: T.LinearSRGBColorSpace,
    toneMapping: T.NoToneMapping,
    shadowMap: { enabled: false },
    state: { buffers: { depth: { getReversed: () => false } } },
  };
  const programs = WebGLPrograms(
    renderer,
    { get: (texture) => texture },
    { has: () => false },
    { precision: "highp" },
    { releaseStatesOfProgram() {} },
    { numPlanes: 0, numIntersection: 0 },
  );
  const geometry = new T.BufferGeometry();
  const params = programs.getParameters(
    material,
    WebGLLights().state,
    [],
    new T.Scene(),
    { geometry },
    [],
  );
  const program = programs.acquireProgram(
    params,
    programs.getProgramCacheKey(params),
  );
  const fragment = callsOf("shaderSource")[1].args[1];
  programs.releaseProgram(program);
  programs.dispose();
  geometry.dispose();
  return fragment;
}

function compare(source, check) {
  const texture = source.envMap ?? source.normalMap;
  const doc = source.toJSON();
  const loader = new T.MaterialLoader();
  if (texture) loader.setTextures({ [texture.uuid]: texture });
  const reference = loader.parse(doc);
  const nativeTexture = texture
    ? new Texture({
        width: 1,
        height: 1,
        dimension: texture.isCubeTexture ? "cube" : "2d",
        data: new Uint8Array(texture.isCubeTexture ? 24 : 4),
      })
    : undefined;
  const { material } = parseThreeMaterial(doc, {
    resolveTexture: (id) => (id === texture?.uuid ? nativeTexture : undefined),
  });
  try {
    check(material, reference, fragmentSource(reference));
  } finally {
    material.dispose();
    reference.dispose();
    source.dispose();
    texture?.dispose();
    nativeTexture?.dispose();
  }
}

it.each([
  T.BasicDepthPacking,
  T.RGDepthPacking,
  T.RGBDepthPacking,
  T.RGBADepthPacking,
])(
  "restores depth packing %i with the r187 shader's output channels and opacity",
  (depthPacking) => {
    compare(
      new T.MeshDepthMaterial({ depthPacking, opacity: 0.61 }),
      (native, ref, glsl) => {
        expect(ref.depthPacking).toBe(depthPacking);
        expect(glsl).toContain("#define DEPTH_PACKING " + ref.depthPacking);
        const branch = glsl
          .split("DEPTH_PACKING == " + ref.depthPacking)
          .at(-1)
          .split("#")[0];
        const { nodes, color } = native.graph;
        const rgba = nodes[color].parts.map((id) => nodes[id]);
        if (ref.depthPacking === T.BasicDepthPacking) {
          expect(branch).toContain("1.0 - fragCoordZ");
          expect(native.opacity).toBeCloseTo(ref.opacity);
          for (const channel of rgba.slice(0, 3)) {
            expect(channel.op).toBe("subtract");
            expect(nodes[channel.left].value).toEqual([1]);
            expect(nodes[channel.right].kind).toBe("fragmentDepth");
          }
        } else {
          const packed = branch.match(/packDepthTo(RGBA|RGB|RG)\s*\(/)[1]
            .length;
          expect(native.opacity).toBe(1);
          expect(rgba.map((channel) => channel.kind !== "constant")).toEqual([
            true,
            true,
            packed >= 3,
            packed === 4,
          ]);
          if (packed < 4) expect(rgba[3].value).toEqual([1]);
          if (packed < 3) expect(rgba[2].value).toEqual([0]);
        }
      },
    );
  },
);

it.each([T.MultiplyOperation, T.MixOperation, T.AddOperation])(
  "matches r187 environment operation %i in Lambert and Phong graphs",
  (combine) => {
    for (const Type of [T.MeshLambertMaterial, T.MeshPhongMaterial]) {
      compare(
        new Type({ combine, envMap: new T.CubeTexture(), reflectivity: 0.63 }),
        (native, ref, glsl) => {
          expect(ref.combine).toBe(combine);
          const { nodes, color } = native.graph;
          const result = nodes[nodes[color].parts[0]];
          const operation = glsl.match(
            /#define ENVMAP_BLENDING_(MULTIPLY|MIX|ADD)/,
          )[1];
          const multiply = operation === "MULTIPLY";
          const add = operation === "ADD";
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
          expect(native.getUniform("reflectivity")[0]).toBeCloseTo(
            ref.reflectivity,
          );
        },
      );
    }
  },
);

it.each([T.TangentSpaceNormalMap, T.ObjectSpaceNormalMap])(
  "matches r187 normal map space %i and tangent scale use",
  (normalMapType) => {
    const normalMap = new T.DataTexture(
      Uint8Array.of(109, 144, 245, 255),
      1,
      1,
    );
    compare(
      new T.MeshNormalMaterial({
        normalMap,
        normalMapType,
        normalScale: new T.Vector2(0.25, -0.5),
      }),
      (native, ref, glsl) => {
        expect(ref.normalMapType).toBe(normalMapType);
        expect(native.getTexture("normalMap")).toBeDefined();
        const tangent = glsl.includes("#define USE_NORMALMAP_TANGENTSPACE");
        expect(glsl.includes("#define USE_NORMALMAP_OBJECTSPACE")).toBe(
          !tangent,
        );
        expect(native.reflection.attributes.includes("normal")).toBe(tangent);
        expect(
          native.reflection.uniforms.some((u) => u.name === "normalScale"),
        ).toBe(tangent);
        if (tangent)
          expect([...native.getUniform("normalScale")]).toEqual(
            ref.normalScale.toArray(),
          );
      },
    );
  },
);
