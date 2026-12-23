import { expect, it } from "vitest";
import {
  NodeMaterialBuilder,
  shaderBrdfGgx,
  shaderBrdfLambert,
  shaderGetRoughness,
  shaderDFGLUT,
  shaderNormalMap,
  shaderTextureBicubicLevel,
  shaderLtcUv,
  shaderPcfShadowFilter,
  shaderPointShadowFilter,
  shaderBumpMap,
} from "@fourjs/materials";
import { emitShaderGraphGlsl } from "@fourjs/render-webgl";
import { emitShaderGraphWgsl } from "@fourjs/render-webgpu";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

function nativeGraph() {
  const b = new NodeMaterialBuilder(),
    uv = b.uv();
  const diffuse = b.sampler("albedo", uv).swizzle("xyz");
  const normal = shaderNormalMap(b, b.sampler("normal", uv));
  const roughness = shaderGetRoughness(b, {
    roughness: b.sampler("roughness", uv).swizzle("y"),
    normalViewGeometry: b.attribute("normal"),
  });
  const metalness = b.sampler("metalness", uv).swizzle("z");
  const emissive = b.sampler("emissive", uv).swizzle("xyz");
  const direction = b.uniform("view", "vec3");
  const spec = shaderBrdfGgx(b, {
    normalView: normal,
    lightDirection: b.uniform("light", "vec3"),
    f0: b.constant([0.04, 0.04, 0.04]).mix(diffuse, metalness),
    f90: 1,
    roughness,
    viewDirection: direction,
  });
  const ambient = shaderDFGLUT(b, {
    roughness,
    dotNV: normal.dot(direction).saturate(),
  });
  const shaded = shaderBrdfLambert(b, {
    diffuseColor: diffuse.multiply(metalness.oneMinus()),
  })
    .add(spec)
    .add(emissive)
    .add(ambient.swizzle("xxx"));
  b.output.color = b.vec4(shaded, 1);

  return b.graph();
}

function comparedChannels(channels, native) {
  for (const [key, channel] of Object.entries(channels)) {
    const [, ours] = native.match(
      new RegExp("(n[0-9]+)[^=\\n]* = texture(?:Sample)?\\([st]_" + key + ","),
    );
    expect(native).toContain("= " + ours + "." + channel + ";");
  }
}

it("checks standard material sampler channels, normal derivatives and GGX terms in GLSL and WGSL", () => {
  const graph = nativeGraph();
  for (const webgpu of [false, true]) {
    const native = webgpu
      ? emitShaderGraphWgsl(graph).code
      : emitShaderGraphGlsl(graph).fragment;
    // Five material maps and the DFG lookup. The native fixture models
    // one direct GGX term; it does not duplicate r187's full light loop.
    const sample = webgpu ? "textureSample(" : "texture(";
    const terms = [
      "0.045",
      "0.3183098861837907",
      "-5.55473",
      "6.98316",
      "exp2(",
      "cross(",
      "normalize(",
      ...(webgpu ? ["dpdx(", "dpdy("] : ["dFdx(", "dFdy("]),
    ];
    // `samples` counts the texture reads in the shader r187 builds for a
    // MeshStandardMaterial, and `channels` the map lanes it uses.
    const { channels, samples } = reference(
      webgpu ? "standard WGSL" : "standard GLSL",
    );
    expect(samples).toBe(6);
    expect(native.split(sample)).toHaveLength(samples + 1);
    comparedChannels(channels, native);
    for (const term of terms) expect(native).toContain(term);
  }
});

it("compares projected and point shadow PCF sample counts and disk rotation", () => {
  // Depth reads in the r187 fragment shader for a directional and a point light
  // with PCFShadowMap, and constants of its disk sampling.
  const tokens = ["2.399963229728653", "0.2"];
  const { planarTaps, pointTaps } = reference("PCF taps");
  const b = new NodeMaterialBuilder();
  const coord = b.uniform("coord", "vec3");
  const planarRead = shaderPcfShadowFilter(b, {
    depthTexture: "planar",
    shadowCoord: coord,
    radius: 1,
    mapSize: 512,
  });
  const pointRead = shaderPointShadowFilter(b, {
    depthTexture: "cube",
    bd3D: coord,
    distance: 10,
    radius: 1,
    mapSize: 512,
    near: 0.5,
    far: 500,
  });
  b.output.color = b.vec4(planarRead, pointRead, 0, 1);
  const { code } = emitShaderGraphWgsl(b.graph());
  expect(code.match(/textureSample\(t_planar,/g)).toHaveLength(planarTaps);
  expect(code.match(/textureSample\(t_cube,/g)).toHaveLength(pointTaps);
  for (const token of tokens) expect(code).toContain(token);
});

it("matches area-light LTC texel centres and the physical material transmission sampler", () => {
  // Terms and the number of explicit level reads in the r187 shader for a
  // transmissive MeshPhysicalMaterial lit by a rect area light.
  const terms = ["0.984375", "0.0078125", "sqrt("];
  const b = new NodeMaterialBuilder();
  const uv = shaderLtcUv(b, {
    N: b.attribute("normal"),
    V: b.uniform("view", "vec3"),
    roughness: 0.5,
  });
  const transmission = shaderTextureBicubicLevel(b, "transmission", 0.5);
  b.output.color = transmission.add(b.sampler("ltc", uv));
  const { code } = emitShaderGraphWgsl(b.graph());
  for (const term of terms) expect(code).toContain(term);
  expect(code.match(/textureSampleLevel\(/g)).toHaveLength(8);
});

it("compares bump derivatives, light map, AO, emission and cube environment reads", () => {
  for (const phong of [true, false]) {
    // Terms and the number of texture reads in the r187 shader for a
    // MeshPhongMaterial or MeshBasicMaterial with these maps.
    const terms = [
      "0.3183098861837907",
      ...(phong ? ["dpdx(", "dpdy(", "cross("] : ["texture_cube<f32>"]),
    ];
    const reads = phong ? 7 : 4;
    const b = new NodeMaterialBuilder();
    const uv = b.uv();
    const lambert = shaderBrdfLambert(b, {
      diffuseColor: b.sampler("lightMap", uv).swizzle("xyz"),
    });
    const ambient = lambert.multiply(b.sampler("aoMap", uv).swizzle("x"));
    const color = b.sampler("albedo", uv).swizzle("xyz").multiply(ambient);
    const extra = phong
      ? shaderBumpMap(b, (at) => b.sampler("bump", at).swizzle("x")).add(
          b.sampler("emission", uv).swizzle("xyz"),
        )
      : b.sampler("environment", b.attribute("normal"), "cube").swizzle("xyz");
    b.output.color = b.vec4(color.add(extra), 1);
    const { code } = emitShaderGraphWgsl(b.graph());
    for (const term of terms) expect(code).toContain(term);
    expect(code.match(/textureSample\(/g)).toHaveLength(reads);
  }
});
