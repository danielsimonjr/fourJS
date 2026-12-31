import { describe, expect, it } from "vitest";
import { NodeMaterialBuilder } from "@fourjs/materials";
import { emitShaderGraphGlsl } from "@fourjs/render-webgl";
import { emitShaderGraphWgsl } from "@fourjs/render-webgpu";
import { PerspectiveCamera, Scene, Texture } from "../src/compat/three.js";
import { float, vec2, vec3, vec4 } from "../src/compat/tsl.js";
import StereoCompositePassNode from "../src/compat/addons/tsl/display/StereoCompositePassNode.js";
import StereoPassNode, {
  stereoPass,
} from "../src/compat/addons/tsl/display/StereoPassNode.js";
import AnaglyphPassNode, {
  AnaglyphAlgorithm,
  AnaglyphColorMode,
  anaglyphPass,
} from "../src/compat/addons/tsl/display/AnaglyphPassNode.js";
import ParallaxBarrierPassNode, {
  parallaxBarrierPass,
} from "../src/compat/addons/tsl/display/ParallaxBarrierPassNode.js";
import FSR1Node, { fsr1 } from "../src/compat/addons/tsl/display/FSR1Node.js";
import GTAONode, { ao } from "../src/compat/addons/tsl/display/GTAONode.js";
import GodraysNode, {
  godrays,
} from "../src/compat/addons/tsl/display/GodraysNode.js";
import LensflareNode, {
  lensflare,
} from "../src/compat/addons/tsl/display/LensflareNode.js";
import OITPassNode, {
  oitPass,
} from "../src/compat/addons/tsl/display/OITPassNode.js";
import RecurrentDenoiseNode, {
  recurrentDenoise,
} from "../src/compat/addons/tsl/display/RecurrentDenoiseNode.js";
import RetroPassNode, {
  retroPass,
} from "../src/compat/addons/tsl/display/RetroPassNode.js";
import SMAANode, { smaa } from "../src/compat/addons/tsl/display/SMAANode.js";
import SSAAPassNode, {
  ssaaPass,
} from "../src/compat/addons/tsl/display/SSAAPassNode.js";
import SSAONode, { ssao } from "../src/compat/addons/tsl/display/SSAONode.js";
import SSGINode, { ssgi } from "../src/compat/addons/tsl/display/SSGINode.js";
import SSRNode, { ssr } from "../src/compat/addons/tsl/display/SSRNode.js";
import SSSNode, { sss } from "../src/compat/addons/tsl/display/SSSNode.js";
import TAAUNode, { taau } from "../src/compat/addons/tsl/display/TAAUNode.js";
import TRAANode, { traa } from "../src/compat/addons/tsl/display/TRAANode.js";
import TemporalReprojectNode, {
  temporalReproject,
} from "../src/compat/addons/tsl/display/TemporalReprojectNode.js";
import TransitionNode, {
  transition,
} from "../src/compat/addons/tsl/display/TransitionNode.js";

function compileTsl(expr) {
  const builder = new NodeMaterialBuilder({
    name: "compat-tsl-display-remaining-test",
  });
  const value = expr.build(builder);
  const t = builder.typeOf(value);
  if (t === "float")
    builder.output.color = builder.vec4(value, value, value, 1);
  else if (t === "vec2") builder.output.color = builder.vec4(value, 0, 1);
  else if (t === "vec3") builder.output.color = builder.vec4(value, 1);
  else builder.output.color = value;
  const mat = builder.build();
  const glsl = emitShaderGraphGlsl(mat.graph).fragment;
  const wgsl = emitShaderGraphWgsl(mat.graph).code;
  expect(glsl).toContain("void main");
  expect(wgsl).toContain("@fragment");
  mat.dispose();
  return { glsl, wgsl };
}

describe("compat tsl/display/* remaining 21 routes", () => {
  it("exercises StereoCompositePassNode, StereoPassNode, AnaglyphPassNode, and ParallaxBarrierPassNode", () => {
    const scene = new Scene();
    const camera = new PerspectiveCamera(50, 16 / 9, 0.1, 100);
    camera.position.set(0, 1, 5);
    camera.updateMatrixWorld();

    const base = new StereoCompositePassNode(scene, camera);
    expect(StereoCompositePassNode.type).toBe("StereoCompositePassNode");
    base.setSize(640, 360);
    expect(base.width).toBe(640);
    expect(base.height).toBe(360);
    base.updateStereoCamera(camera);
    base.updateBefore();
    compileTsl(base.setup());
    base.dispose();

    const stereo = stereoPass(scene, camera);
    expect(stereo).toBeInstanceOf(StereoPassNode);
    expect(StereoPassNode.type).toBe("StereoPassNode");
    stereo.updateBefore();
    compileTsl(stereo.setup());
    stereo.dispose();

    expect(AnaglyphAlgorithm.DUBOIS).toBeDefined();
    expect(AnaglyphAlgorithm.TRUE).toBeDefined();
    expect(AnaglyphColorMode.RED_CYAN).toBeDefined();
    expect(AnaglyphColorMode.MAGENTA_GREEN).toBeDefined();
    expect(AnaglyphColorMode.AMBER_BLUE).toBeDefined();

    const anaglyph = anaglyphPass(scene, camera);
    expect(anaglyph).toBeInstanceOf(AnaglyphPassNode);
    expect(AnaglyphPassNode.type).toBe("AnaglyphPassNode");
    anaglyph.setSize(800, 600);
    anaglyph.algorithm = AnaglyphAlgorithm.HALF_COLOR;
    anaglyph.colorMode = AnaglyphColorMode.AMBER_BLUE;
    expect(anaglyph.algorithm).toBe(AnaglyphAlgorithm.HALF_COLOR);
    expect(anaglyph.colorMode).toBe(AnaglyphColorMode.AMBER_BLUE);
    anaglyph.updateStereoCamera(camera);
    compileTsl(anaglyph.setup());
    anaglyph.algorithm = AnaglyphAlgorithm.GREY;
    anaglyph.colorMode = AnaglyphColorMode.MAGENTA_GREEN;
    compileTsl(anaglyph.setup());
    anaglyph.algorithm = AnaglyphAlgorithm.TRUE;
    anaglyph.colorMode = AnaglyphColorMode.RED_CYAN;
    compileTsl(anaglyph.setup());
    anaglyph.dispose();

    const parallax = parallaxBarrierPass(scene, camera);
    expect(parallax).toBeInstanceOf(ParallaxBarrierPassNode);
    expect(ParallaxBarrierPassNode.type).toBe("ParallaxBarrierPassNode");
    parallax.setSize(1280, 720);
    parallax.updateBefore();
    compileTsl(parallax.setup());
    parallax.dispose();
  });

  it("exercises FSR1Node, SMAANode, SSAAPassNode, OITPassNode, RetroPassNode, and TransitionNode", () => {
    const scene = new Scene();
    const camera = new PerspectiveCamera(50, 1, 0.1, 100);
    const colorA = vec4(0.8, 0.5, 0.3, 1.0);
    const colorB = vec4(0.2, 0.6, 0.9, 1.0);

    const fsr = fsr1(colorA, 0.35);
    expect(fsr).toBeInstanceOf(FSR1Node);
    expect(FSR1Node.type).toBe("FSR1Node");
    fsr.setSize(1920, 1080);
    fsr.updateBefore();
    compileTsl(fsr.getTextureNode());
    fsr.dispose();

    const smaaNode = smaa(colorA);
    expect(smaaNode).toBeInstanceOf(SMAANode);
    expect(SMAANode.type).toBe("SMAANode");
    smaaNode.setSize(1280, 720);
    smaaNode.updateBefore();
    expect(smaaNode.nativePass).toBeDefined();
    compileTsl(smaaNode.getTextureNode());
    smaaNode.dispose();

    const ssaa = ssaaPass(scene, camera);
    expect(ssaa).toBeInstanceOf(SSAAPassNode);
    expect(SSAAPassNode.type).toBe("SSAAPassNode");
    ssaa.sampleLevel = 3;
    ssaa.updateBefore();
    compileTsl(ssaa.setup());
    ssaa.dispose();

    const oit = oitPass(scene, camera);
    expect(oit).toBeInstanceOf(OITPassNode);
    expect(OITPassNode.type).toBe("OITPassNode");
    oit.setSize(640, 480);
    oit.updateBefore();
    compileTsl(oit.setup());
    oit.dispose();

    const retro = retroPass(scene, camera, {
      resolutionScale: 0.25,
      colorDepth: 16,
      ditherStrength: 0.5,
    });
    expect(retro).toBeInstanceOf(RetroPassNode);
    retro.updateBefore();
    compileTsl(retro.setup());
    retro.dispose();

    const trans = transition(
      colorA,
      colorB,
      float(0.45),
      vec4(0.5, 0.5, 0.5, 1),
      0.2,
      0.15,
      1,
    );
    expect(trans).toBeInstanceOf(TransitionNode);
    expect(TransitionNode.type).toBe("TransitionNode");
    compileTsl(trans.setup());
    const transDefault = transition(colorA, colorB, 0.5);
    compileTsl(transDefault.setup());
  });

  it("exercises GTAONode, SSAONode, SSGINode, SSRNode, SSSNode, GodraysNode, and LensflareNode", () => {
    const camera = new PerspectiveCamera(50, 1.5, 0.1, 100);
    const color = vec4(0.7, 0.6, 0.5, 1.0);
    const depth = float(0.45);
    const normal = vec3(0, 1, 0);
    const metalness = float(0.3);
    const roughness = float(0.4);

    const gtao = ao(depth, normal, camera);
    expect(gtao).toBeInstanceOf(GTAONode);
    expect(GTAONode.type).toBe("GTAONode");
    gtao.setSize(640, 480);
    gtao.updateBefore();
    compileTsl(gtao.getTextureNode());
    gtao.dispose();

    const ssaoNode = ssao(depth, normal, camera);
    expect(ssaoNode).toBeInstanceOf(SSAONode);
    expect(SSAONode.type).toBe("SSAONode");
    ssaoNode.setSize(640, 480);
    ssaoNode.updateBefore();
    compileTsl(ssaoNode.getTextureNode());
    ssaoNode.dispose();

    const ssgiNode = ssgi(color, depth, normal, camera);
    expect(ssgiNode).toBeInstanceOf(SSGINode);
    expect(SSGINode.type).toBe("SSGINode");
    ssgiNode.setSize(640, 480);
    ssgiNode.updateBefore();
    compileTsl(ssgiNode.getAONode());
    compileTsl(ssgiNode.getGINode());
    compileTsl(ssgiNode.setup());
    ssgiNode.dispose();

    const ssrNode = ssr(color, depth, normal, metalness, roughness, camera);
    expect(ssrNode).toBeInstanceOf(SSRNode);
    expect(SSRNode.type).toBe("SSRNode");
    ssrNode.binaryRefine = true;
    ssrNode.blurQuality = 2;
    ssrNode.envMapIntensity = 0.85;
    ssrNode.reflectNonMetals = true;
    ssrNode.screenEdgeFadeBlack = true;
    ssrNode.stepExponent = 1.5;
    expect(ssrNode.binaryRefine).toBe(true);
    expect(ssrNode.blurQuality).toBe(2);
    expect(ssrNode.envMapIntensity).toBe(0.85);
    expect(ssrNode.reflectNonMetals).toBe(true);
    expect(ssrNode.screenEdgeFadeBlack).toBe(true);
    expect(ssrNode.stepExponent).toBe(1.5);
    const envTex = new Texture();
    ssrNode.setEnvMap(envTex);
    ssrNode.setHistory(color);
    ssrNode.setSize(1024, 512);
    expect(ssrNode.getRenderTarget().width).toBe(1024);
    expect(ssrNode.getRenderTarget().height).toBe(512);
    ssrNode.updateBefore();
    compileTsl(ssrNode.getTextureNode());
    ssrNode.dispose();

    const sssNode = sss(depth, normal, camera);
    expect(sssNode).toBeInstanceOf(SSSNode);
    expect(SSSNode.type).toBe("SSSNode");
    sssNode.setSize(800, 600);
    sssNode.updateBefore();
    compileTsl(sssNode.getTextureNode());
    sssNode.dispose();

    const rays = godrays(depth, camera, vec3(10, 20, 10));
    expect(rays).toBeInstanceOf(GodraysNode);
    expect(GodraysNode.type).toBe("GodraysNode");
    rays.setSize(800, 600);
    rays.updateBefore();
    compileTsl(rays.getTextureNode());
    rays.dispose();

    const flare = lensflare(color, {
      ghostThreshold: 0.75,
      ghostAttenuationFactor: 20,
      ghostSpacing: 0.25,
    });
    expect(flare).toBeInstanceOf(LensflareNode);
    expect(LensflareNode.type).toBe("LensflareNode");
    flare.setSize(800, 600);
    flare.updateBefore();
    compileTsl(flare.getTextureNode());
    flare.dispose();
  });

  it("exercises RecurrentDenoiseNode, TAAUNode, TRAANode, and TemporalReprojectNode", () => {
    const camera = new PerspectiveCamera(50, 16 / 9, 0.1, 100);
    const color = vec4(0.6, 0.7, 0.8, 1.0);
    const depth = float(0.5);
    const normal = vec3(0, 0, 1);
    const velocity = vec2(0.01, -0.01);

    const denoiseNode = recurrentDenoise(
      color,
      depth,
      normal,
      velocity,
      camera,
    );
    expect(denoiseNode).toBeInstanceOf(RecurrentDenoiseNode);
    expect(RecurrentDenoiseNode.type).toBe("RecurrentDenoiseNode");
    denoiseNode.setSize(640, 360);
    expect(denoiseNode.getRenderTarget().width).toBe(640);
    denoiseNode.updateBefore();
    compileTsl(denoiseNode.getTextureNode());
    denoiseNode.dispose();

    const taauNode = taau(color, depth, velocity, camera);
    expect(taauNode).toBeInstanceOf(TAAUNode);
    expect(TAAUNode.type).toBe("TAAUNode");
    taauNode.setSize(1280, 720);
    taauNode.setViewOffset(1280, 720);
    expect(camera.view?.enabled).toBe(true);
    taauNode.updateBefore();
    compileTsl(taauNode.getTextureNode());
    taauNode.clearViewOffset();
    expect(camera.view?.enabled).toBe(false);
    taauNode.dispose();

    const traaNode = traa(color, depth, velocity, camera);
    expect(traaNode).toBeInstanceOf(TRAANode);
    expect(TRAANode.type).toBe("TRAANode");
    traaNode.setSize(1280, 720);
    traaNode.setViewOffset(1280, 720);
    expect(camera.view?.enabled).toBe(true);
    traaNode.updateBefore();
    compileTsl(traaNode.getTextureNode());
    traaNode.clearViewOffset();
    expect(camera.view?.enabled).toBe(false);
    traaNode.dispose();

    const reproject = temporalReproject(color, depth, velocity, camera);
    expect(reproject).toBeInstanceOf(TemporalReprojectNode);
    expect(TemporalReprojectNode.type).toBe("TemporalReprojectNode");
    reproject.setSize(960, 540);
    reproject.setHistoryTexture(new Texture());
    reproject.setViewOffset(960, 540);
    expect(camera.view?.enabled).toBe(true);
    reproject.updateBefore();
    compileTsl(reproject.getTextureNode());
    reproject.clearViewOffset();
    expect(camera.view?.enabled).toBe(false);
    reproject.dispose();
  });
});
