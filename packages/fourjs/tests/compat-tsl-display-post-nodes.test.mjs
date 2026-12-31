import { describe, expect, it } from "vitest";
import { NodeMaterialBuilder } from "@fourjs/materials";
import { emitShaderGraphGlsl } from "@fourjs/render-webgl";
import { emitShaderGraphWgsl } from "@fourjs/render-webgpu";
import {
  BoxGeometry,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  Scene,
} from "../src/compat/three.js";
import { float, vec2, vec3, vec4 } from "../src/compat/tsl.js";
import AfterImageNode, {
  afterImage,
} from "../src/compat/addons/tsl/display/AfterImageNode.js";
import BilateralBlurNode, {
  bilateralBlur,
} from "../src/compat/addons/tsl/display/BilateralBlurNode.js";
import BloomNode, {
  bloom,
} from "../src/compat/addons/tsl/display/BloomNode.js";
import ChromaticAberrationNode, {
  chromaticAberration,
} from "../src/compat/addons/tsl/display/ChromaticAberrationNode.js";
import DenoiseNode, {
  denoise,
} from "../src/compat/addons/tsl/display/DenoiseNode.js";
import DepthOfFieldNode, {
  dof,
} from "../src/compat/addons/tsl/display/DepthOfFieldNode.js";
import DotScreenNode, {
  dotScreen,
} from "../src/compat/addons/tsl/display/DotScreenNode.js";
import FilmNode, { film } from "../src/compat/addons/tsl/display/FilmNode.js";
import FXAANode, { fxaa } from "../src/compat/addons/tsl/display/FXAANode.js";
import GaussianBlurNode, {
  gaussianBlur,
  premultipliedGaussianBlur,
} from "../src/compat/addons/tsl/display/GaussianBlurNode.js";
import Lut3DNode, {
  lut3D,
} from "../src/compat/addons/tsl/display/Lut3DNode.js";
import OutlineNode, {
  outline,
} from "../src/compat/addons/tsl/display/OutlineNode.js";
import PixelationPassNode, {
  pixelationPass,
} from "../src/compat/addons/tsl/display/PixelationPassNode.js";
import RGBShiftNode, {
  rgbShift,
} from "../src/compat/addons/tsl/display/RGBShiftNode.js";
import SharpenNode, {
  sharpen,
} from "../src/compat/addons/tsl/display/SharpenNode.js";
import SobelOperatorNode, {
  sobel,
} from "../src/compat/addons/tsl/display/SobelOperatorNode.js";

function compileTsl(expr) {
  const builder = new NodeMaterialBuilder({ name: "compat-tsl-post-test" });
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

describe("compat tsl/display/* post-processing nodes", () => {
  it("compiles and exercises AfterImageNode, BilateralBlurNode, BloomNode, and GaussianBlurNode", () => {
    const color = vec4(0.8, 0.5, 0.3, 1.0);

    const after = afterImage(color, 0.92);
    expect(after).toBeInstanceOf(AfterImageNode);
    expect(AfterImageNode.type).toBe("AfterImageNode");
    after.setSize(640, 360);
    after.updateBefore();
    compileTsl(after.setup());
    compileTsl(after.getTextureNode());
    after.dispose();

    const bilateral = bilateralBlur(color, 0.1, 2);
    expect(bilateral).toBeInstanceOf(BilateralBlurNode);
    expect(BilateralBlurNode.type).toBe("BilateralBlurNode");
    bilateral.setSize(512, 512);
    bilateral.updateBefore();
    compileTsl(bilateral.setup());
    compileTsl(bilateral.getTextureNode());
    bilateral.dispose();

    const bloomNode = bloom(color, 1.2, 0.4, 0.75);
    expect(bloomNode).toBeInstanceOf(BloomNode);
    expect(BloomNode.type).toBe("BloomNode");
    bloomNode.setResolutionScale(0.5);
    expect(bloomNode.getResolutionScale()).toBe(0.5);
    bloomNode.setSize(800, 600);
    bloomNode.updateBefore();
    compileTsl(bloomNode.setup());
    compileTsl(bloomNode.getTextureNode());
    bloomNode.dispose();

    const gBlur = gaussianBlur(color, vec2(1, 1), 3);
    expect(gBlur).toBeInstanceOf(GaussianBlurNode);
    expect(GaussianBlurNode.type).toBe("GaussianBlurNode");
    expect(gBlur.resolution.x).toBeGreaterThan(0);
    gBlur.setSize(640, 480);
    gBlur.updateBefore();
    compileTsl(gBlur.setup());
    compileTsl(gBlur.getTextureNode());
    gBlur.dispose();

    const pBlur = premultipliedGaussianBlur(color, 2, 2);
    expect(pBlur).toBeInstanceOf(GaussianBlurNode);
    expect(pBlur.premultipliedAlpha).toBe(true);
    compileTsl(pBlur.setup());
    pBlur.dispose();
  });

  it("compiles ChromaticAberrationNode, DenoiseNode, DepthOfFieldNode, DotScreenNode, FilmNode, and FXAANode", () => {
    const color = vec4(0.6, 0.7, 0.8, 1.0);

    const ca = chromaticAberration(color, 1.2, vec2(0.5, 0.5), 1.5);
    expect(ca).toBeInstanceOf(ChromaticAberrationNode);
    expect(ChromaticAberrationNode.type).toBe("ChromaticAberrationNode");
    compileTsl(ca.setup());

    const dn = denoise(color, float(0.4), vec3(0, 1, 0));
    expect(dn).toBeInstanceOf(DenoiseNode);
    expect(DenoiseNode.type).toBe("DenoiseNode");
    dn.updateBefore();
    compileTsl(dn.setup());
    dn.dispose();

    const depthField = dof(color, float(10), 12, 35, 0.05);
    expect(depthField).toBeInstanceOf(DepthOfFieldNode);
    expect(DepthOfFieldNode.type).toBe("DepthOfFieldNode");
    depthField.setSize(640, 480);
    depthField.updateBefore();
    compileTsl(depthField.setup());
    compileTsl(depthField.getTextureNode());
    depthField.dispose();

    const dots = dotScreen(color, 1.57, 1.0);
    expect(dots).toBeInstanceOf(DotScreenNode);
    expect(DotScreenNode.type).toBe("DotScreenNode");
    compileTsl(dots.setup());

    const grain = film(color, 0.35);
    expect(grain).toBeInstanceOf(FilmNode);
    expect(FilmNode.type).toBe("FilmNode");
    compileTsl(grain.setup());

    const aa = fxaa(color);
    expect(aa).toBeInstanceOf(FXAANode);
    expect(FXAANode.type).toBe("FXAANode");
    aa.updateBefore();
    compileTsl(aa.setup());
  });

  it("compiles Lut3DNode, OutlineNode, PixelationPassNode, RGBShiftNode, SharpenNode, and SobelOperatorNode", () => {
    const color = vec4(0.5, 0.4, 0.6, 1.0);

    const lut = lut3D(color, null, 16, 0.85);
    expect(lut).toBeInstanceOf(Lut3DNode);
    expect(Lut3DNode.type).toBe("Lut3DNode");
    compileTsl(lut.setup());

    const scene = new Scene();
    const mesh = new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial());
    scene.add(mesh);
    const camera = new PerspectiveCamera(50, 1, 0.1, 50);

    const out = outline(scene, camera, {
      selectedObjects: [mesh],
      edgeGlow: 0.5,
      edgeThickness: 2,
    });
    expect(out).toBeInstanceOf(OutlineNode);
    expect(OutlineNode.type).toBe("OutlineNode");
    out.setSize(640, 480);
    out.updateBefore();
    compileTsl(out.setup());
    compileTsl(out.visibleEdge);
    compileTsl(out.hiddenEdge);
    compileTsl(out.getTextureNode());
    out.dispose();

    const pix = pixelationPass(scene, camera, { pixelSize: 6 });
    expect(pix).toBeInstanceOf(PixelationPassNode);
    expect(PixelationPassNode.type).toBe("PixelationPassNode");
    pix.setSize(640, 480);
    compileTsl(pix.setup());

    const shift = rgbShift(color, 0.005, 0.2);
    expect(shift).toBeInstanceOf(RGBShiftNode);
    expect(RGBShiftNode.type).toBe("RGBShiftNode");
    compileTsl(shift.setup());

    const sharp = sharpen(color, 0.6);
    expect(sharp).toBeInstanceOf(SharpenNode);
    expect(SharpenNode.type).toBe("SharpenNode");
    sharp.setSize(640, 480);
    sharp.updateBefore();
    compileTsl(sharp.setup());
    compileTsl(sharp.getTextureNode());
    sharp.dispose();

    const edge = sobel(color);
    expect(edge).toBeInstanceOf(SobelOperatorNode);
    expect(SobelOperatorNode.type).toBe("SobelOperatorNode");
    edge.updateBefore();
    compileTsl(edge.setup());
  });
});
