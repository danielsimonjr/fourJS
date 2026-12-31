import { describe, expect, it } from "vitest";
import { NodeMaterialBuilder } from "@fourjs/materials";
import { emitShaderGraphGlsl } from "@fourjs/render-webgl";
import { emitShaderGraphWgsl } from "@fourjs/render-webgpu";
import {
  BoxGeometry,
  DirectionalLight,
  Mesh,
  MeshBasicMaterial,
  Vector3,
} from "../src/compat/three.js";
import { float, vec2, vec3 } from "../src/compat/tsl.js";
import { bayer16, bayerDither } from "../src/compat/addons/tsl/math/Bayer.js";
import {
  curlNoise,
  permute,
  snoise,
  snoiseVec3,
} from "../src/compat/addons/tsl/math/curlNoise.js";
import {
  hash2d,
  hash3d,
  voronoi2d,
  voronoi3d,
} from "../src/compat/addons/tsl/math/voronoiNoise.js";
import { getGroundProjectedNormal } from "../src/compat/addons/tsl/utils/GroundedSkybox.js";
import { bindAnalyticNoise } from "../src/compat/addons/tsl/utils/RNoise.js";
import { RaymarchingBox } from "../src/compat/addons/tsl/utils/Raymarching.js";
import { softParticles } from "../src/compat/addons/tsl/utils/SoftParticles.js";
import {
  D_GTR,
  ENV_RAY_LENGTH,
  ENV_RAY_LENGTH_THRESHOLD,
  F_Schlick,
  GeometryTerm,
  SmithG,
  equirectDirPdf,
  equirectUvToDir,
  getSpecularDominantFactor,
  ggxReflectionSample,
  misPowerHeuristic,
} from "../src/compat/addons/tsl/utils/SpecularHelpers.js";
import {
  clipAABB,
  computeHaltonOffsets,
  flickerReduction,
  sampleCurrentDepth,
  samplePreviousDepth,
} from "../src/compat/addons/tsl/utils/TAAUtils.js";
import { TileShadowNode } from "../src/compat/addons/tsl/shadows/TileShadowNode.js";
import { TileShadowNodeHelper } from "../src/compat/addons/tsl/shadows/TileShadowNodeHelper.js";
import { WebGLNodesHandler } from "../src/compat/addons/tsl/WebGLNodesHandler.js";

function assertCompiles(exprBuilder) {
  const builder = new NodeMaterialBuilder();
  const expr = exprBuilder(builder);
  const type = builder.typeOf(expr);
  if (type === "float")
    builder.output.color = builder.vec4(expr, expr, expr, 1);
  else if (type === "vec2") builder.output.color = builder.vec4(expr, 0, 1);
  else if (type === "vec3") builder.output.color = builder.vec4(expr, 1);
  else builder.output.color = expr;
  const mat = builder.build();
  const wgsl = emitShaderGraphWgsl(mat.graph).code;
  const glsl = emitShaderGraphGlsl(mat.graph).fragment;
  expect(wgsl).toContain("@fragment");
  expect(glsl).toContain("void main");
  mat.dispose();
}

describe("three/addons/tsl/math/*", () => {
  it("compiles Bayer, curlNoise, and voronoiNoise expressions to WGSL and GLSL", () => {
    assertCompiles((b) => bayer16(vec2(3, 2)).build(b));
    assertCompiles((b) => bayerDither(float(0.5), vec2(1, 3), 16).build(b));
    assertCompiles((b) => permute(vec3(1, 2, 3)).build(b));
    assertCompiles((b) => snoise(vec3(0.4, 0.7, 1.1)).build(b));
    assertCompiles((b) => snoiseVec3(vec3(0.4, 0.7, 1.1)).build(b));
    assertCompiles((b) => curlNoise(vec3(0.2, 0.3, 0.4)).build(b));
    assertCompiles((b) => hash2d(vec2(2.5, 4.1)).build(b));
    assertCompiles((b) => hash3d(vec3(1.2, 2.3, 3.4)).build(b));
    assertCompiles((b) => voronoi2d(vec2(1.5, 2.5)).build(b));
    assertCompiles((b) => voronoi3d(vec3(1.5, 2.5, 0.5)).build(b));
  });
});

describe("three/addons/tsl/utils/*", () => {
  it("compiles GroundedSkybox, RNoise, RaymarchingBox, SoftParticles, SpecularHelpers, and TAAUtils", () => {
    assertCompiles((b) =>
      getGroundProjectedNormal(vec3(0, -1, 1), 15, 100).build(b),
    );
    assertCompiles((b) => bindAnalyticNoise(vec3(1, 2, 3), 2).build(b));
    assertCompiles((b) =>
      RaymarchingBox(4, ({ positionRay }) =>
        positionRay.length().mul(0.25),
      ).build(b),
    );
    assertCompiles((b) => softParticles(float(0.8), float(0.5), 0.25).build(b));

    assertCompiles((b) =>
      ENV_RAY_LENGTH.sub(ENV_RAY_LENGTH_THRESHOLD).build(b),
    );
    assertCompiles((b) => D_GTR(float(0.7), float(0.3)).build(b));
    assertCompiles((b) =>
      F_Schlick(vec3(0.04, 0.04, 0.04), vec3(1, 1, 1), float(0.5)).build(b),
    );
    assertCompiles((b) => SmithG(float(0.6), float(0.4)).build(b));
    assertCompiles((b) =>
      GeometryTerm(float(0.7), float(0.6), float(0.4)).build(b),
    );
    assertCompiles((b) => equirectUvToDir(vec2(0.5, 0.5)).build(b));
    assertCompiles((b) => equirectDirPdf(vec3(0, 1, 0)).build(b));
    assertCompiles((b) =>
      getSpecularDominantFactor(float(0.5), float(0.35)).build(b),
    );
    assertCompiles((b) =>
      ggxReflectionSample(
        vec3(0, 1, 0),
        vec3(0, 0.707, 0.707),
        float(0.25),
        vec2(0.3, 0.6),
      ).build(b),
    );
    assertCompiles((b) => misPowerHeuristic(float(0.8), float(0.2)).build(b));

    const halton = computeHaltonOffsets(8);
    expect(halton).toHaveLength(8);
    expect(halton[0][0]).toBeCloseTo(0, 5);
    expect(halton[0][1]).toBeCloseTo(-1 / 6, 5);
    assertCompiles((b) =>
      clipAABB(
        vec3(0.9, 0.2, 0.5),
        vec3(0.1, 0.1, 0.1),
        vec3(0.8, 0.8, 0.8),
      ).build(b),
    );
    assertCompiles((b) =>
      flickerReduction(float(0.5), float(0.4), float(0.9)).build(b),
    );
    assertCompiles((b) => sampleCurrentDepth(float(0.6)).build(b));
    assertCompiles((b) => samplePreviousDepth(float(0.55)).build(b));
  });
});

describe("three/addons/tsl/shadows/* & WebGLNodesHandler", () => {
  it("manages tiled shadow sub-lights, helper meshes, and WebGLNodesHandler lifecycle", () => {
    const light = new DirectionalLight(0xffffff, 2);
    light.position.set(10, 20, 10);
    light.target.position.set(0, 0, 0);

    const tileShadow = new TileShadowNode(light, {
      tilesX: 2,
      tilesY: 2,
      resolution: 512,
    });
    tileShadow.init();
    expect(tileShadow.lights).toHaveLength(4);
    expect(tileShadow.shadowNodes).toHaveLength(4);
    tileShadow.syncLightTransformation();
    tileShadow.updateLightDirection(new Vector3(0, -1, 0));
    tileShadow.updateShadow();
    tileShadow.update();
    tileShadow.updateBefore();
    assertCompiles((b) => tileShadow.setup().build(b));

    const helper = new TileShadowNodeHelper(tileShadow);
    helper.init();
    expect(helper.children).toHaveLength(4);
    helper.update();
    helper.dispose();
    expect(helper.children).toHaveLength(0);

    tileShadow.disposeLightsAndNodes();
    expect(tileShadow.lights).toHaveLength(0);
    tileShadow.generateTiles();
    expect(tileShadow.lights).toHaveLength(4);
    tileShadow.dispose();
    expect(tileShadow.lights).toHaveLength(0);

    const handler = new WebGLNodesHandler();
    const renderer = { id: "fake-renderer" };
    const mesh = new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial());
    handler.setRenderer(renderer);
    handler.setObject(mesh);
    handler.renderStart();
    handler.updateGeometryAttributes(mesh.geometry);
    handler.updateLights([light]);
    handler.updateNodes(mesh);
    handler.updateShaderParameters({ uniforms: {} });
    handler.onUpdateProgram({ uniforms: {} });
    const built = handler.build();
    expect(built.object).toBe(mesh);
    expect(built.renderer).toBe(renderer);
    expect(handler.collectUniformsGroups()).toEqual([]);
    handler.renderEnd();
  });
});
