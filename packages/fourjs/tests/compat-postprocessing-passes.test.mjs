import { expect, it, vi } from "vitest";
import {
  liveRenderTargetCount,
  renderTargetMemoryBytes,
  validateEffectRenderPass,
} from "@fourjs/render";
import * as F from "../src/compat/three.js";
import { threeAliases } from "../src/compat/aliases.js";
import { LUTCubeLoader } from "../src/compat/addons/loaders/LUTCubeLoader.js";
import { EffectComposer } from "../src/compat/addons/postprocessing/EffectComposer.js";
import { FilmPass } from "../src/compat/addons/postprocessing/FilmPass.js";
import { SMAAPass } from "../src/compat/addons/postprocessing/SMAAPass.js";
import { GlitchPass } from "../src/compat/addons/postprocessing/GlitchPass.js";
import { LUTPass } from "../src/compat/addons/postprocessing/LUTPass.js";
import { HalftonePass } from "../src/compat/addons/postprocessing/HalftonePass.js";
import { BokehPass } from "../src/compat/addons/postprocessing/BokehPass.js";
import { OutlinePass } from "../src/compat/addons/postprocessing/OutlinePass.js";
import { RenderPixelatedPass } from "../src/compat/addons/postprocessing/RenderPixelatedPass.js";
import { SSAARenderPass } from "../src/compat/addons/postprocessing/SSAARenderPass.js";
import { TAARenderPass } from "../src/compat/addons/postprocessing/TAARenderPass.js";
import { SSAOPass } from "../src/compat/addons/postprocessing/SSAOPass.js";
import { GTAOPass } from "../src/compat/addons/postprocessing/GTAOPass.js";
import { SAOPass } from "../src/compat/addons/postprocessing/SAOPass.js";
import { SSRPass } from "../src/compat/addons/postprocessing/SSRPass.js";
import { RenderTransitionPass } from "../src/compat/addons/postprocessing/RenderTransitionPass.js";
import { CubeTexturePass } from "../src/compat/addons/postprocessing/CubeTexturePass.js";
import {
  MaskPass,
  ClearMaskPass,
} from "../src/compat/addons/postprocessing/MaskPass.js";

const memory = () => [liveRenderTargetCount(), renderTargetMemoryBytes()];
const rgba = (w = 8, h = 6) => new F.WebGLRenderTarget(w, h);
const rgbaDepth = (w = 8, h = 6) =>
  new F.WebGLRenderTarget(w, h, {
    depthBuffer: true,
    depthTexture: new F.DepthTexture(w, h),
  });

function makeDevice(width = 8, height = 6) {
  let target = null;
  let alpha = 0.25;
  const color = new F.Color(0x112233);
  const draws = [];
  const sceneDraws = [];
  const renderer = {
    capabilities: {
      floatRenderTargets: true,
      maxTextureSize: 8192,
      maxSamples: 4,
    },
    native: {
      disposed: false,
      initialized: true,
      capabilities: {
        backend: "webgl",
        floatRenderTargets: true,
        maxTextureSize: 8192,
      },
      render: vi.fn((scene, viewports, _extra, dest) => {
        sceneDraws.push({ scene, viewports, dest });
      }),
      renderEffect: vi.fn((pass) => {
        validateEffectRenderPass(pass);
        draws.push(pass);
      }),
    },
    autoClear: false,
    outputColorSpace: F.SRGBColorSpace,
    toneMapping: F.NoToneMapping,
    toneMappingExposure: 1,
    getSize: (out) => out.set(width, height),
    getPixelRatio: () => 1,
    getRenderTarget: () => target,
    setRenderTarget: (next) => {
      target = next;
    },
    getActiveCubeFace: () => 0,
    getActiveMipmapLevel: () => 0,
    getClearAlpha: () => alpha,
    setClearAlpha: (v) => {
      alpha = v;
    },
    getClearColor: (out) => out.copy(color),
    setClearColor: (v, a) => {
      color.set(v);
      alpha = a;
    },
    render: vi.fn((scene, camera) => {
      sceneDraws.push({ scene, camera, target });
    }),
  };
  return { renderer, draws, sceneDraws };
}

function makeScene() {
  const scene = new F.Scene();
  const mesh = new F.Mesh(
    new F.BoxGeometry(1, 1, 1),
    new F.MeshStandardMaterial({ color: 0x44aa88 }),
  );
  scene.add(mesh);
  const camera = new F.PerspectiveCamera(50, 8 / 6, 0.1, 100);
  camera.position.z = 5;
  camera.updateMatrixWorld();
  camera.updateProjectionMatrix();
  return { scene, mesh, camera };
}

const IDENTITY_CUBE_LUT = [
  "LUT_3D_SIZE 2",
  "0 0 0",
  "1 0 0",
  "0 1 0",
  "1 1 0",
  "0 0 1",
  "1 0 1",
  "0 1 1",
  "1 1 1",
].join("\n");

it("resolves all 16 new postprocessing routes through the alias map with exact r187 exports", async () => {
  const routes = threeAliases("fourJS");
  const expected = {
    SMAAPass: ["SMAAPass"],
    GlitchPass: ["GlitchPass"],
    LUTPass: ["LUTPass"],
    HalftonePass: ["HalftonePass"],
    BokehPass: ["BokehPass"],
    OutlinePass: ["OutlinePass"],
    RenderPixelatedPass: ["RenderPixelatedPass"],
    SSAARenderPass: ["SSAARenderPass"],
    TAARenderPass: ["TAARenderPass"],
    SSAOPass: ["SSAOPass"],
    GTAOPass: ["GTAOPass"],
    SAOPass: ["SAOPass"],
    SSRPass: ["SSRPass"],
    RenderTransitionPass: ["RenderTransitionPass"],
    CubeTexturePass: ["CubeTexturePass"],
    MaskPass: ["ClearMaskPass", "MaskPass"],
  };
  for (const [name, exportsList] of Object.entries(expected)) {
    const subpath = `addons/postprocessing/${name}.js`;
    const target = routes[`three/${subpath}`];
    expect(target).toBe(`fourJS/compat/${subpath}`);
    expect(routes[`three/${subpath.slice(0, -3)}`]).toBeUndefined();
    const mod = await import(/* @vite-ignore */ target);
    expect(Object.keys(mod).sort()).toEqual(exportsList);
  }
}, 30000);

it("SMAAPass executes native 3-stage edge/weight/blend passes and frees owned targets", () => {
  const before = memory();
  const { renderer, draws } = makeDevice();
  const read = rgba();
  const write = rgba();
  const pass = new SMAAPass(8, 6);
  pass.render(renderer, write, read);
  expect(draws).toHaveLength(3);
  expect(draws[0].source).toBe(read.native.colorTexture);
  expect(draws[2].target).toBe(write.native);
  pass.renderToScreen = true;
  pass.render(renderer, write, read);
  expect(draws.at(-1).target).toBeNull();
  pass.dispose();
  read.dispose();
  write.dispose();
  expect(memory()).toEqual(before);
});

it("GlitchPass delegates to native GlitchPass and honors goWild and disposal", () => {
  const { renderer, draws } = makeDevice();
  const read = rgba();
  const write = rgba();
  const pass = new GlitchPass(32);
  pass.goWild = true;
  pass.render(renderer, write, read);
  expect(draws).toHaveLength(1);
  expect(draws[0].effect.kind).toBe("graph");
  expect(draws[0].target).toBe(write.native);
  pass.dispose();
  expect(() => pass.render(renderer, write, read)).toThrow(/disposed/);
  read.dispose();
  write.dispose();
});

it("LUTPass grades with Data3DTexture (u8 and f32) and 2D strip DataTexture, falling back to copy when unset", () => {
  const { renderer, draws } = makeDevice();
  const read = rgba();
  const write = rgba();
  const pass = new LUTPass();
  pass.render(renderer, write, read);
  expect(draws[0].effect.kind).toBe("copy");

  const cubeU8 = new LUTCubeLoader().parse(IDENTITY_CUBE_LUT);
  pass.lut = cubeU8.texture3D;
  pass.intensity = 0.75;
  pass.render(renderer, write, read);
  expect(draws[1].effect.kind).toBe("graph");
  expect(draws[1].effect.uniforms.strength).toBe(0.75);

  const cubeF32 = new LUTCubeLoader()
    .setType(F.FloatType)
    .parse(IDENTITY_CUBE_LUT);
  pass.lut = cubeF32.texture3D;
  pass.intensity = 1;
  pass.render(renderer, write, read);
  expect(draws[2].effect.kind).toBe("graph");

  const strip = new F.DataTexture(new Uint8Array(4 * 2 * 4), 4, 2);
  pass.lut = strip;
  pass.render(renderer, write, read);
  expect(draws[3].effect.kind).toBe("graph");

  expect(() => {
    pass.intensity = 1.5;
  }).toThrow();

  pass.dispose();
  cubeU8.texture3D.dispose();
  cubeF32.texture3D.dispose();
  strip.dispose();
  read.dispose();
  write.dispose();
});

it("HalftonePass maps r187 numeric shape/blendingMode uniforms to native RGB halftone passes", () => {
  const before = memory();
  const { renderer, draws } = makeDevice();
  const read = rgba();
  const write = rgba();
  const pass = new HalftonePass(8, 6, {
    shape: 5,
    radius: 6,
    blendingMode: 2,
    greyscale: true,
  });
  pass.render(renderer, write, read);
  expect(draws).toHaveLength(3);
  expect(draws[2].target).toBe(write.native);
  expect(draws[2].effect.uniforms.greyscale).toBe(1);
  pass.uniforms.disable.value = true;
  pass.render(renderer, write, read);
  expect(draws.at(-1).effect.kind).toBe("copy");
  pass.dispose();
  read.dispose();
  write.dispose();
  expect(memory()).toEqual(before);
});

it("BokehPass runs optical bokeh using existing depth or lazy scene depth capture", () => {
  const before = memory();
  const { renderer, draws, sceneDraws } = makeDevice();
  const { scene, camera } = makeScene();
  const pass = new BokehPass(scene, camera, {
    focus: 2.5,
    aperture: 0.002,
    maxblur: 0.02,
  });
  expect(pass.uniforms.focus.value).toBe(2.5);

  const readNoDepth = rgba();
  const write = rgba();
  pass.render(renderer, write, readNoDepth);
  expect(sceneDraws.length).toBeGreaterThanOrEqual(1);
  expect(draws.at(-1).effect.kind).toBe("graph");
  expect(draws.at(-1).target).toBe(write.native);

  const readWithDepth = rgbaDepth();
  const beforeScenes = sceneDraws.length;
  pass.render(renderer, write, readWithDepth);
  expect(sceneDraws.length).toBe(beforeScenes);

  pass.dispose();
  readNoDepth.dispose();
  readWithDepth.dispose();
  write.dispose();
  scene.dispose();
  camera.dispose();
  expect(memory()).toEqual(before);
});

it("OutlinePass delegates to SelectiveOutlinePass for selected objects and copies when empty", () => {
  const before = memory();
  const { renderer, draws, sceneDraws } = makeDevice();
  const { scene, mesh, camera } = makeScene();
  const read = rgba();
  const write = rgba();
  const pass = new OutlinePass(new F.Vector2(8, 6), scene, camera, []);
  pass.render(renderer, write, read);
  expect(draws).toHaveLength(1);
  expect(draws[0].effect.kind).toBe("copy");

  pass.selectedObjects = [mesh];
  pass.visibleEdgeColor.setRGB(0, 1, 0);
  pass.edgeStrength = 4;
  pass.render(renderer, write, read);
  expect(sceneDraws.length).toBeGreaterThanOrEqual(2);
  expect(draws.at(-1).target).toBe(write.native);
  expect(draws.at(-1).effect.uniforms.strength).toBe(4);

  pass.dispose();
  read.dispose();
  write.dispose();
  scene.dispose();
  camera.dispose();
  expect(memory()).toEqual(before);
});

it("RenderPixelatedPass, SSAARenderPass, and TAARenderPass render via native passes cleanly", () => {
  const before = memory();
  const { renderer, draws, sceneDraws } = makeDevice();
  const { scene, camera } = makeScene();
  const read = rgba();
  const write = rgba();

  const pix = new RenderPixelatedPass(4, scene, camera, {
    depthEdgeStrength: 0.5,
    normalEdgeStrength: 0.25,
  });
  expect(pix.needsSwap).toBe(false);
  pix.setPixelSize(2);
  expect(pix.pixelSize).toBe(2);
  pix.render(renderer, write, read);
  expect(draws.at(-1).target).toBe(read.native);
  pix.renderToScreen = true;
  pix.render(renderer, write, read);
  expect(draws.at(-1).target).toBeNull();
  pix.dispose();

  const ssaa = new SSAARenderPass(scene, camera, 0x203040, 1);
  ssaa.sampleLevel = 1;
  ssaa.render(renderer, write, read);
  expect(sceneDraws.length).toBeGreaterThanOrEqual(2);
  ssaa.dispose();

  const taa = new TAARenderPass(scene, camera);
  expect(taa).toBeInstanceOf(SSAARenderPass);
  taa.accumulate = true;
  taa.sampleLevel = 0;
  taa.render(renderer, write, read);
  expect(taa.accumulateIndex).toBe(1);
  taa.render(renderer, write, read);
  expect(taa.accumulateIndex).toBe(2);
  taa.reset();
  expect(taa.accumulateIndex).toBe(0);
  taa.dispose();

  read.dispose();
  write.dispose();
  scene.dispose();
  camera.dispose();
  expect(memory()).toEqual(before);
});

it("SSAOPass, GTAOPass, SAOPass, and SSRPass invoke their native depth-backed render passes", () => {
  const before = memory();
  const { renderer, draws } = makeDevice();
  const { scene, camera } = makeScene();
  const read = rgbaDepth();
  const write = rgba();

  const ssao = new SSAOPass(scene, camera, 8, 6);
  expect(SSAOPass.OUTPUT.Default).toBe(0);
  ssao.render(renderer, write, read);
  expect(draws.at(-1).effect.kind).toBe("graph");
  ssao.dispose();

  const gtao = new GTAOPass(scene, camera, 8, 6);
  expect(GTAOPass.OUTPUT.Denoise).toBe(5);
  gtao.updateGtaoMaterial({ radius: 0.5, samples: 8 });
  gtao.updatePdMaterial({ radius: 4, samples: 4 });
  gtao.render(renderer, write, read);
  expect(draws.at(-1).target).toBe(write.native);
  gtao.output = GTAOPass.OUTPUT.Off;
  gtao.render(renderer, write, read);
  expect(draws.at(-1).effect.kind).toBe("copy");
  gtao.dispose();

  const sao = new SAOPass(scene, camera);
  expect(SAOPass.OUTPUT.SAO).toBe(1);
  sao.params.saoBlurRadius = 2;
  sao.render(renderer, write, read);
  expect(draws.at(-1).target).toBe(write.native);
  sao.dispose();

  const ssr = new SSRPass({
    renderer,
    scene,
    camera,
    width: 8,
    height: 6,
    selects: null,
  });
  expect(SSRPass.OUTPUT.SSR).toBe(1);
  ssr.opacity = 0.6;
  ssr.render(renderer, write, read);
  expect(draws.at(-1).effect.kind).toBe("graph");
  expect(draws.at(-1).target).toBe(write.native);
  ssr.dispose();

  read.dispose();
  write.dispose();
  scene.dispose();
  camera.dispose();
  expect(memory()).toEqual(before);
});

it("RenderTransitionPass and CubeTexturePass render and clean up cleanly", () => {
  const before = memory();
  const { renderer, draws, sceneDraws } = makeDevice();
  const a = makeScene();
  const b = makeScene();
  const read = rgba();
  const write = rgba();

  const transition = new RenderTransitionPass(
    a.scene,
    a.camera,
    b.scene,
    b.camera,
  );
  transition.setTransition(0.5);
  const mask = new F.DataTexture(new Uint8Array(4 * 4), 2, 2);
  transition.setTexture(mask);
  transition.setTextureThreshold(0.2);
  transition.render(renderer, write, read);
  expect(sceneDraws.length).toBeGreaterThanOrEqual(2);
  expect(draws.at(-1).effect.kind).toBe("graph");
  expect(draws.at(-1).target).toBe(read.native);
  transition.dispose();

  const cube = new F.CubeTexture();
  const cubePass = new CubeTexturePass(a.camera, cube, 0.8);
  cubePass.render(renderer, write, read);
  expect(sceneDraws.length).toBeGreaterThanOrEqual(3);
  cubePass.dispose();

  mask.dispose();
  cube.dispose();
  read.dispose();
  write.dispose();
  a.scene.dispose();
  a.camera.dispose();
  b.scene.dispose();
  b.camera.dispose();
  expect(memory()).toEqual(before);
});

it("MaskPass and ClearMaskPass scope EffectComposer passes via native coverage masking", () => {
  const before = memory();
  const { renderer, draws, sceneDraws } = makeDevice();
  const { scene, camera } = makeScene();
  const composer = new EffectComposer(renderer);
  const maskPass = new MaskPass(scene, camera);
  const filmPass = new FilmPass(0.5, false);
  const clearMask = new ClearMaskPass();
  composer.addPass(maskPass);
  composer.addPass(filmPass);
  composer.addPass(clearMask);
  composer.render(0.016);
  expect(sceneDraws.length).toBeGreaterThanOrEqual(1);
  // FilmPass runs, then coverage mask composites read + filtered -> scratch -> writeBuffer
  expect(draws.length).toBeGreaterThanOrEqual(3);
  expect(
    draws.some(
      (d) =>
        d.effect.kind === "graph" &&
        d.effect.textures &&
        "coverage" in d.effect.textures,
    ),
  ).toBe(true);
  composer.dispose();
  maskPass.dispose();
  filmPass.dispose();
  clearMask.dispose();
  scene.dispose();
  camera.dispose();
  expect(memory()).toEqual(before);
});
