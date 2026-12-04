import { expect, it } from "vitest";
import { PerspectiveCamera } from "@fourjs/scene";
import { Texture } from "../dist/texture.js";
import { RenderTarget } from "../dist/render-target.js";
import { createHemisphereAmbientOcclusionPass } from "../dist/hemisphere-ambient-occlusion.js";
import { evaluateScreenGraph } from "./support/evaluate-screen-graph.mjs";
import {
  SSAO_KERNEL,
  SSAO_NOISE_BYTES,
  ROWS,
  ssaoExpected,
} from "../../../tests/browser/fixtures/addon-scene-ssao-expected.mjs";
import {
  SIZE,
  sceneTexel,
} from "../../../tests/browser/fixtures/addon-scene-inputs-expected.mjs";

const depthImage = new Float64Array(SIZE * SIZE);
const normalImage = new Float64Array(SIZE * SIZE * 3);
for (let by = 0; by < SIZE; by++)
  for (let bx = 0; bx < SIZE; bx++) {
    const texel = sceneTexel(bx, by);
    depthImage[by * SIZE + bx] = texel.depth;
    normalImage.set(texel.normal, (by * SIZE + bx) * 3);
  }

const clampTexel = (value) => Math.min(Math.max(value, 0), SIZE - 1);

function sampleTexture(name, uv) {
  const u = uv[0];
  const v = uv[1];
  if (name === "sourceDepth") {
    const px = clampTexel(Math.floor(u * SIZE));
    const py = clampTexel(Math.floor(v * SIZE));
    const depth = depthImage[py * SIZE + px];
    return [depth, 0, 0, 1];
  }
  if (name === "normals") {
    const bx = clampTexel(Math.floor(u * SIZE));
    const by = clampTexel(Math.floor(v * SIZE));
    const o = (by * SIZE + bx) * 3;
    return [normalImage[o], normalImage[o + 1], normalImage[o + 2], 1];
  }
  if (name === "noise") {
    const px = Math.floor(u * 4);
    const py = Math.floor(v * 4);
    const index = (((py % 4) + 4) % 4) * 4 + (((px % 4) + 4) % 4);
    const scalar = SSAO_NOISE_BYTES[index] / 255;
    return [scalar, scalar, scalar, 1];
  }
  throw new Error(`unexpected texture ${name}`);
}

function uniformsFromPass(effect, source) {
  const names = [
    "radius",
    "thresholds",
    "reversed",
    "nearFar",
    "inverse",
    "projection",
    "noiseScale",
    "clear",
  ];
  const uniforms = {
    clear: source.reversedDepthBuffer ? 0 : 1,
  };
  for (const name of names) {
    const value = effect.uniforms?.[name];
    if (value !== undefined) uniforms[name] = value;
  }
  return uniforms;
}

function colorAt(pass, bx, by, source) {
  if (pass.effect.kind !== "graph") throw new Error("expected graph");
  return evaluateScreenGraph(pass.effect.graph, {
    uv: [(bx + 0.5) / SIZE, (by + 0.5) / SIZE],
    uniforms: uniformsFromPass(pass.effect, source),
    sample: sampleTexture,
  });
}

it("scales the occlusion loop with the kernel length", () => {
  const camera = new PerspectiveCamera({ near: 0.1, far: 20 });
  const source = new RenderTarget({
    width: SIZE,
    height: SIZE,
    depthTexture: true,
  });
  const target = new RenderTarget({ width: SIZE, height: SIZE });
  const normals = new Texture({
    width: SIZE,
    height: SIZE,
    data: new Uint8Array(SIZE * SIZE * 4),
  });
  const noise = new Texture({
    width: 4,
    height: 4,
    data: Uint8Array.from({ length: 64 }, (_, i) => SSAO_NOISE_BYTES[i % 16]),
    filter: "nearest",
    wrap: "repeat",
  });
  const countSteps = (kernel) => {
    const pass = createHemisphereAmbientOcclusionPass({
      source,
      camera,
      target,
      kernel,
      normals,
      noise,
    });
    return pass.effect.graph.nodes.filter(
      (n) => n.kind === "binary" && n.op === "step",
    ).length;
  };
  expect(countSteps([[0, 0, 1]])).toBe(3);
  expect(countSteps(SSAO_KERNEL)).toBe(2 * SSAO_KERNEL.length + 1);
  source.dispose();
  target.dispose();
  normals.dispose();
  noise.dispose();
});

it("evaluates the graph body against the renderer-free SSAO oracle", () => {
  const row = ROWS.find((entry) => entry.id === "ssao-radius-small");
  if (row === undefined) throw new Error("missing ssao-radius-small");
  // box-top: the schedule's kernelRadius pair changes the occlusion count
  // here, so doubling the graph's radius multiply fails this test.
  const bx = 16;
  const by = 15;
  const oracle = ssaoExpected(bx, by, row.settings);
  if (oracle === null) throw new Error("oracle discarded gate texel");

  const camera = new PerspectiveCamera({ near: 0.1, far: 20 });
  const source = new RenderTarget({
    width: SIZE,
    height: SIZE,
    depthTexture: true,
  });
  const target = new RenderTarget({ width: SIZE, height: SIZE });
  const normals = new Texture({
    width: SIZE,
    height: SIZE,
    data: new Uint8Array(SIZE * SIZE * 4),
  });
  const noise = new Texture({
    width: 4,
    height: 4,
    data: Uint8Array.from({ length: 64 }, (_, i) => SSAO_NOISE_BYTES[i % 16]),
    filter: "nearest",
    wrap: "repeat",
  });
  const pass = createHemisphereAmbientOcclusionPass({
    source,
    camera,
    target,
    kernel: SSAO_KERNEL,
    normals,
    noise,
    kernelRadius: row.settings.kernelRadius,
    minDistance: row.settings.minDistance,
    maxDistance: row.settings.maxDistance,
  });
  const color = colorAt(pass, bx, by, source);
  for (let channel = 0; channel < 3; channel++)
    expect(color[channel]).toBeCloseTo(oracle[channel], 5);
  source.dispose();
  target.dispose();
  normals.dispose();
  noise.dispose();
});
