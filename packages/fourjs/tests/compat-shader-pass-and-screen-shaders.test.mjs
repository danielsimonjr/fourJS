import { describe, expect, it, vi } from "vitest";
import { FourError } from "@fourjs/core";
import { analyzeShaderGraph } from "@fourjs/materials";
import {
  RenderTarget as NativeRenderTarget,
  Texture as NativeTexture,
  createDepthVisualizationEffect,
  createGaussianKernel,
  validateEffectRenderPass,
} from "@fourjs/render";
import {
  Color,
  DataTexture,
  Vector2,
  Vector3,
  WebGLRenderTarget,
} from "../src/compat/three.js";
import { ShaderPass } from "../src/compat/addons/postprocessing/ShaderPass.js";
import { ACESFilmicToneMappingShader } from "../src/compat/addons/shaders/ACESFilmicToneMappingShader.js";
import { BasicShader } from "../src/compat/addons/shaders/BasicShader.js";
import { BleachBypassShader } from "../src/compat/addons/shaders/BleachBypassShader.js";
import { BlendShader } from "../src/compat/addons/shaders/BlendShader.js";
import { BrightnessContrastShader } from "../src/compat/addons/shaders/BrightnessContrastShader.js";
import { ColorCorrectionShader } from "../src/compat/addons/shaders/ColorCorrectionShader.js";
import { ColorifyShader } from "../src/compat/addons/shaders/ColorifyShader.js";
import { ConvolutionShader } from "../src/compat/addons/shaders/ConvolutionShader.js";
import { CopyShader } from "../src/compat/addons/shaders/CopyShader.js";
import { DOFMipMapShader } from "../src/compat/addons/shaders/DOFMipMapShader.js";
import { ExposureShader } from "../src/compat/addons/shaders/ExposureShader.js";
import { FXAAShader } from "../src/compat/addons/shaders/FXAAShader.js";
import { FocusShader } from "../src/compat/addons/shaders/FocusShader.js";
import { FreiChenShader } from "../src/compat/addons/shaders/FreiChenShader.js";
import { GammaCorrectionShader } from "../src/compat/addons/shaders/GammaCorrectionShader.js";
import { HorizontalBlurShader } from "../src/compat/addons/shaders/HorizontalBlurShader.js";
import { HorizontalTiltShiftShader } from "../src/compat/addons/shaders/HorizontalTiltShiftShader.js";
import { HueSaturationShader } from "../src/compat/addons/shaders/HueSaturationShader.js";
import { KaleidoShader } from "../src/compat/addons/shaders/KaleidoShader.js";
import { LuminosityHighPassShader } from "../src/compat/addons/shaders/LuminosityHighPassShader.js";
import { LuminosityShader } from "../src/compat/addons/shaders/LuminosityShader.js";
import { MirrorShader } from "../src/compat/addons/shaders/MirrorShader.js";
import { NormalMapShader } from "../src/compat/addons/shaders/NormalMapShader.js";
import { OutputShader } from "../src/compat/addons/shaders/OutputShader.js";
import { RGBShiftShader } from "../src/compat/addons/shaders/RGBShiftShader.js";
import { SepiaShader } from "../src/compat/addons/shaders/SepiaShader.js";
import { SobelOperatorShader } from "../src/compat/addons/shaders/SobelOperatorShader.js";
import { TechnicolorShader } from "../src/compat/addons/shaders/TechnicolorShader.js";
import { TriangleBlurShader } from "../src/compat/addons/shaders/TriangleBlurShader.js";
import { UnpackDepthRGBAShader } from "../src/compat/addons/shaders/UnpackDepthRGBAShader.js";
import { VerticalBlurShader } from "../src/compat/addons/shaders/VerticalBlurShader.js";
import { VerticalTiltShiftShader } from "../src/compat/addons/shaders/VerticalTiltShiftShader.js";
import { VignetteShader } from "../src/compat/addons/shaders/VignetteShader.js";

function makeTestTexture() {
  return new NativeTexture({
    width: 4,
    height: 4,
    data: new Uint8Array(4 * 4 * 4),
  });
}

describe("ShaderPass and RFC 0012 typed screen-shader boundary", () => {
  it("refuses arbitrary GLSL shader source objects with UNTRUSTED_INPUT_REJECTED", () => {
    const rawGlsl = {
      uniforms: { tDiffuse: { value: null } },
      vertexShader: "void main() { gl_Position = vec4(0.0); }",
      fragmentShader: "void main() { gl_FragColor = vec4(1.0); }",
    };
    expect(() => new ShaderPass(rawGlsl)).toThrow(FourError);
    try {
      new ShaderPass(rawGlsl);
    } catch (err) {
      expect(err).toBeInstanceOf(FourError);
      expect(err.code).toBe("UNTRUSTED_INPUT_REJECTED");
      expect(err.context?.reason).toBe("glsl-program-source");
    }
    for (const untyped of [null, {}]) {
      let error;
      try {
        new ShaderPass(untyped);
      } catch (err) {
        error = err;
      }
      expect(error).toBeInstanceOf(FourError);
      expect(error.context?.reason).toBe("untyped-shader-descriptor");
    }
  });

  it("deep-clones uniforms per pass instance and renders via native EffectRenderPass", () => {
    const passA = new ShaderPass(ColorCorrectionShader);
    const passB = new ShaderPass(ColorCorrectionShader);

    passA.uniforms.powRGB.value.set(1.5, 1.2, 0.8);
    passA.uniforms.mulRGB.value.set(0.9, 1.0, 1.1);
    passA.uniforms.addRGB.value.set(0.1, 0.0, -0.1);

    // Mutating passA must not affect shared descriptor or passB
    expect(ColorCorrectionShader.uniforms.powRGB.value.x).toBe(2);
    expect(passB.uniforms.powRGB.value.x).toBe(2);

    const effect = passA.toNativeEffect();
    expect(effect.kind).toBe("graph");
    expect(effect.uniforms?.exponent).toEqual([1.5, 1.2, 0.8]);
    expect(effect.uniforms?.gain).toEqual([0.9, 1.0, 1.1]);
    expect(effect.uniforms?.offset).toEqual([0.1, 0.0, -0.1]);

    const readBuffer = new WebGLRenderTarget(16, 16);
    const writeBuffer = new WebGLRenderTarget(16, 16);
    const effectPass = passA.toEffectPass(
      readBuffer.texture,
      writeBuffer.native,
    );
    expect(() => validateEffectRenderPass(effectPass)).not.toThrow();

    const renderEffect = vi.fn();
    const clear = vi.fn();
    passA.clear = true;
    passA.render(
      { native: { renderEffect }, clear, setRenderTarget: vi.fn() },
      writeBuffer,
      readBuffer,
      0.016,
      false,
    );
    expect(passA.uniforms.tDiffuse.value).toBe(readBuffer.texture);
    expect(clear).toHaveBeenCalledTimes(1);
    expect(renderEffect).toHaveBeenCalledTimes(1);
    const submitted = renderEffect.mock.calls[0][0];
    expect(submitted.target).toBe(writeBuffer.native);

    // No-op when readBuffer has no native RenderTargetTexture
    passA.render({ native: { renderEffect } }, writeBuffer, {
      texture: { native: null },
    });
    expect(renderEffect).toHaveBeenCalledTimes(1);

    // Wrapped .native RenderTargetTexture resolves cleanly
    passA.render({ native: { renderEffect } }, writeBuffer, {
      texture: { native: readBuffer.texture },
    });
    expect(renderEffect).toHaveBeenCalledTimes(2);

    // renderToScreen omits target
    passA.renderToScreen = true;
    passA.render({ renderEffect }, writeBuffer, readBuffer);
    expect(renderEffect).toHaveBeenCalledTimes(3);
    expect(renderEffect.mock.calls[2][0].target).toBeUndefined();

    // Disabled or disposed pass is a no-op
    passA.enabled = false;
    passA.render({ native: { renderEffect } }, writeBuffer, readBuffer);
    expect(renderEffect).toHaveBeenCalledTimes(3);

    passA.enabled = true;
    passA.setSize(64, 32);
    passA.dispose();
    passA.material.dispose();
    passA.render({ native: { renderEffect } }, writeBuffer, readBuffer);
    expect(renderEffect).toHaveBeenCalledTimes(3);

    readBuffer.dispose();
    writeBuffer.dispose();
  });

  it("clears the requested target, not the bound one, before it draws", () => {
    const pass = new ShaderPass(VignetteShader);
    pass.clear = true;
    const readBuffer = new WebGLRenderTarget(8, 8);
    const bound = new WebGLRenderTarget(8, 8);
    const requested = new WebGLRenderTarget(8, 8);
    const log = [];
    let current = bound;
    const renderer = {
      getRenderTarget: () => current,
      setRenderTarget: (target) => {
        current = target;
      },
      clear: () => log.push(["clear", current]),
      renderEffect: ({ target }) => log.push(["draw", target]),
    };
    pass.render(renderer, requested, readBuffer);
    expect(log).toEqual([
      ["clear", requested],
      ["draw", requested.native],
    ]);
    expect(current).toBe(bound);

    // A null write buffer is the canvas.
    log.length = 0;
    pass.render(renderer, null, readBuffer);
    expect(log).toEqual([
      ["clear", null],
      ["draw", undefined],
    ]);
    expect(current).toBe(bound);

    // r187 does not clear when the pass draws to the screen.
    log.length = 0;
    pass.renderToScreen = true;
    pass.render(renderer, requested, readBuffer);
    expect(log).toEqual([["draw", undefined]]);
    pass.renderToScreen = false;

    // A rejected buffer changes nothing.
    log.length = 0;
    expect(() =>
      pass.render(renderer, { width: 8, height: 8 }, readBuffer),
    ).toThrow(TypeError);
    expect(log).toEqual([]);
    expect(current).toBe(bound);

    // Without a way to select the target, a clear could erase another surface.
    const clear = vi.fn();
    const renderEffect = vi.fn();
    pass.render({ clear, renderEffect }, requested, readBuffer);
    const native = new NativeRenderTarget({ width: 8, height: 8 });
    pass.render({ ...renderer, clear, renderEffect }, native, readBuffer);
    expect(clear).not.toHaveBeenCalled();
    expect(renderEffect).toHaveBeenCalledTimes(2);

    for (const target of [readBuffer, bound, requested, native])
      target.dispose();
  });

  it("draws to a native write target and refuses a buffer that has no target", () => {
    const pass = new ShaderPass(VignetteShader);
    const readBuffer = new WebGLRenderTarget(8, 8);
    const target = new NativeRenderTarget({ width: 8, height: 8 });
    const renderEffect = vi.fn();
    pass.render({ renderEffect }, target, readBuffer);
    expect(renderEffect.mock.calls[0][0].target).toBe(target);
    pass.render({ renderEffect }, null, readBuffer);
    expect(renderEffect.mock.calls[1][0].target).toBeUndefined();
    expect(() =>
      pass.render({ renderEffect }, { width: 8, height: 8 }, readBuffer),
    ).toThrow(TypeError);
    expect(renderEffect).toHaveBeenCalledTimes(2);
    readBuffer.dispose();
    target.dispose();
  });

  it("disposes the textures it cloned and leaves the other textures alone", () => {
    const shared = new DataTexture(new Uint8Array(4), 1, 1);
    const sharedDispose = vi.spyOn(shared, "dispose");
    BlendShader.uniforms.tDiffuse2.value = shared;
    let pass;
    try {
      pass = new ShaderPass(BlendShader, "tDiffuse1");
    } finally {
      BlendShader.uniforms.tDiffuse2.value = null;
    }
    const clone = pass.uniforms.tDiffuse2.value;
    expect(clone).not.toBe(shared);
    const cloneDispose = vi.spyOn(clone, "dispose");
    const replacement = new DataTexture(new Uint8Array(4), 1, 1);
    const replacementDispose = vi.spyOn(replacement, "dispose");
    pass.uniforms.tDiffuse2.value = replacement;
    pass.dispose();
    pass.dispose();
    expect(cloneDispose).toHaveBeenCalledTimes(1);
    expect(sharedDispose).not.toHaveBeenCalled();
    expect(replacementDispose).not.toHaveBeenCalled();
  });
});

describe("33 native-backed three/addons/shaders/* typed screen shader descriptors", () => {
  it("builds valid native color, photo, and tone-mapping effects", () => {
    const aces = new ShaderPass(ACESFilmicToneMappingShader);
    aces.uniforms.exposure.value = 1.75;
    expect(aces.toNativeEffect()).toEqual({
      kind: "output-transform",
      exposure: 1.75,
      toneMapping: "aces-filmic",
    });

    const output = new ShaderPass(OutputShader);
    output.uniforms.toneMappingExposure.value = 1.25;
    expect(output.toNativeEffect({ toneMapping: "reinhard" })).toEqual({
      kind: "output-transform",
      exposure: 1.25,
      toneMapping: "reinhard",
    });

    expect(new ShaderPass(GammaCorrectionShader).toNativeEffect()).toEqual({
      kind: "output-transform",
    });
    const basic = new ShaderPass(BasicShader).toNativeEffect();
    expect(basic.kind).toBe("graph");
    const { nodes, color } = basic.graph;
    expect(nodes[color].parts.map((id) => nodes[id].value[0])).toEqual([
      1, 0, 0, 0.5,
    ]);
    expect(analyzeShaderGraph(basic.graph).reflection.textures).toEqual([]);
    expect(new ShaderPass(FXAAShader).toNativeEffect()).toEqual({
      kind: "fxaa",
      variant: "r187",
    });

    const copy = new ShaderPass(CopyShader);
    expect(copy.toNativeEffect()).toEqual({ kind: "copy" });
    copy.uniforms.opacity.value = 0.4;
    expect(copy.toNativeEffect().kind).toBe("graph");
    expect(copy.toNativeEffect().uniforms?.opacity).toBe(0.4);

    const bleach = new ShaderPass(BleachBypassShader);
    bleach.uniforms.opacity.value = 0.6;
    expect(bleach.toNativeEffect().uniforms?.opacity).toBe(0.6);

    const bc = new ShaderPass(BrightnessContrastShader);
    bc.uniforms.brightness.value = 0.1;
    bc.uniforms.contrast.value = 0.25;
    const bcEff = bc.toNativeEffect();
    expect(bcEff.kind).toBe("graph");
    expect(bcEff.uniforms?.brightness).toBe(0.1);

    const colorify = new ShaderPass(ColorifyShader);
    colorify.uniforms.color.value = new Color(0.2, 0.5, 0.8);
    expect(colorify.toNativeEffect().uniforms?.tint).toEqual([0.2, 0.5, 0.8]);

    const exposure = new ShaderPass(ExposureShader);
    exposure.uniforms.exposure.value = 2.0;
    expect(exposure.toNativeEffect().uniforms?.numerator).toBe(2.0);

    const hs = new ShaderPass(HueSaturationShader);
    hs.uniforms.hue.value = 0.25;
    hs.uniforms.saturation.value = -0.5;
    expect(hs.toNativeEffect().kind).toBe("graph");

    const lum = new ShaderPass(LuminosityShader);
    expect(lum.toNativeEffect().kind).toBe("graph");

    const sepia = new ShaderPass(SepiaShader);
    sepia.uniforms.amount.value = 0.7;
    expect(sepia.toNativeEffect().uniforms?.amount).toBe(0.7);

    const tech = new ShaderPass(TechnicolorShader);
    expect(tech.toNativeEffect().kind).toBe("graph");
  });

  it("builds valid native composite, channel, symmetry, edge, and depth effects", () => {
    const blend = new ShaderPass(BlendShader, "tDiffuse1");
    expect(blend.toNativeEffect().kind).toBe("copy");
    const tex2 = makeTestTexture();
    blend.uniforms.tDiffuse2.value = tex2;
    blend.uniforms.mixRatio.value = 0.35;
    blend.uniforms.opacity.value = 0.9;
    const blendEff = blend.toNativeEffect();
    expect(blendEff.kind).toBe("graph");
    expect(blendEff.textures?.destination).toBe(tex2);
    expect(blendEff.uniforms?.progress).toBe(0.35);

    const rgbShift = new ShaderPass(RGBShiftShader);
    rgbShift.uniforms.amount.value = 0.01;
    rgbShift.uniforms.angle.value = Math.PI / 2;
    const shiftEff = rgbShift.toNativeEffect();
    expect(shiftEff.kind).toBe("graph");
    expect(shiftEff.uniforms?.offset[1]).toBeCloseTo(0.01, 6);

    const vignette = new ShaderPass(VignetteShader);
    vignette.uniforms.offset.value = 1.4;
    vignette.uniforms.darkness.value = 0.8;
    expect(vignette.toNativeEffect().uniforms).toEqual({
      offset: 1.4,
      darkness: 0.8,
    });

    const mirror = new ShaderPass(MirrorShader);
    for (const [side, expected] of [
      [0, [-1, 0]],
      [1, [1, 0]],
      [2, [0, 1]],
      [3, [0, -1]],
    ]) {
      mirror.uniforms.side.value = side;
      expect(mirror.toNativeEffect().uniforms?.direction).toEqual(expected);
    }

    const kaleido = new ShaderPass(KaleidoShader);
    kaleido.uniforms.sides.value = 8;
    kaleido.uniforms.angle.value = 0.5;
    expect(kaleido.toNativeEffect().uniforms?.angle).toBe(0.5);

    const sobel = new ShaderPass(SobelOperatorShader);
    sobel.uniforms.resolution.value = new Vector2(256, 128);
    expect(sobel.toNativeEffect().uniforms?.texel).toEqual([1 / 256, 1 / 128]);

    const frei = new ShaderPass(FreiChenShader);
    frei.uniforms.aspect.value = new Vector2(128, 64);
    expect(frei.toNativeEffect().uniforms?.texel).toEqual([1 / 128, 1 / 64]);

    const normalMap = new ShaderPass(NormalMapShader, "heightMap");
    normalMap.uniforms.resolution.value = new Vector2(64, 64);
    normalMap.uniforms.height.value = 0.1;
    expect(normalMap.toNativeEffect().uniforms).toEqual({
      texel: [1 / 64, 1 / 64],
      normalZ: 0.1,
    });

    const unpack = new ShaderPass(UnpackDepthRGBAShader);
    unpack.uniforms.opacity.value = 0.75;
    // The encodings have separate graphs, so this identity pins red depth.
    expect(unpack.toNativeEffect().graph).toBe(
      createDepthVisualizationEffect({ encoding: "red" }).graph,
    );
    expect(unpack.toNativeEffect().graph).not.toBe(
      createDepthVisualizationEffect({ encoding: "rgba" }).graph,
    );
    expect(unpack.toNativeEffect().uniforms).toEqual({
      reversed: 0,
      opacity: 0.75,
    });

    const dof = new ShaderPass(DOFMipMapShader, "tDepth");
    expect(() => dof.toNativeEffect()).toThrow(RangeError);
    dof.uniforms.tColor.value = tex2;
    dof.uniforms.focus.value = 0.5;
    dof.uniforms.maxblur.value = 2.0;
    const dofEff = dof.toNativeEffect();
    expect(dofEff.kind).toBe("graph");
    expect(dofEff.textures?.mipColor).toBe(tex2);
    expect(dofEff.uniforms).toEqual({ focus: 0.5, maxBlur: 2.0 });
  });

  /** Renders one pass and returns the submitted effect after native validation. */
  function submit(pass, readBuffer) {
    const renderEffect = vi.fn();
    pass.render({ renderEffect }, null, readBuffer);
    const submitted = renderEffect.mock.calls[0][0];
    expect(submitted.source).toBe(readBuffer.texture);
    expect(() => validateEffectRenderPass(submitted)).not.toThrow();
    return submitted.effect;
  }

  it("blends tDiffuse1 and tDiffuse2 whichever input the read buffer fills", () => {
    const readBuffer = new WebGLRenderTarget(4, 4);
    const first = makeTestTexture();
    const second = makeTestTexture();

    const intoFirst = new ShaderPass(BlendShader, "tDiffuse1");
    intoFirst.uniforms.tDiffuse2.value = second;
    intoFirst.uniforms.mixRatio.value = 0.25;
    const a = submit(intoFirst, readBuffer);
    expect(a.textures).toEqual({ destination: second });
    expect(a.uniforms).toEqual({ progress: 0.25, opacity: 1 });

    // mix(first, source, 0.25) equals mix(source, first, 0.75)
    const intoSecond = new ShaderPass(BlendShader, "tDiffuse2");
    intoSecond.uniforms.tDiffuse1.value = first;
    intoSecond.uniforms.mixRatio.value = 0.25;
    const b = submit(intoSecond, readBuffer);
    expect(b.textures.destination).toBe(first);
    expect(b.uniforms).toEqual({ progress: 0.75, opacity: 1 });

    const explicit = new ShaderPass(BlendShader);
    explicit.uniforms.tDiffuse1.value = first;
    explicit.uniforms.tDiffuse2.value = second;
    explicit.uniforms.mixRatio.value = 0.25;
    const c = submit(explicit, readBuffer);
    expect(c.textures.tDiffuse1).toBe(first);
    expect(c.textures.tDiffuse2).toBe(second);
    expect(c.uniforms).toEqual({ progress: 0.25, opacity: 1 });

    readBuffer.dispose();
  });

  it("reads DOFMipMapShader color and depth whichever input the read buffer fills", () => {
    const readBuffer = new WebGLRenderTarget(4, 4);
    const other = new WebGLRenderTarget(4, 4);
    const color = makeTestTexture();
    const depth = makeTestTexture();

    const intoColor = new ShaderPass(DOFMipMapShader, "tColor");
    expect(() => intoColor.toNativeEffect()).toThrow(/tDepth/);
    intoColor.uniforms.tDepth.value = depth;
    intoColor.uniforms.focus.value = 0.5;
    const a = submit(intoColor, readBuffer);
    expect(a.textures).toEqual({ tDepth: depth });
    expect(a.uniforms).toEqual({ focus: 0.5, maxBlur: 1 });

    const explicit = new ShaderPass(DOFMipMapShader);
    explicit.uniforms.tColor.value = color;
    expect(submit(explicit, readBuffer).textures).toEqual({ mipColor: color });
    explicit.uniforms.tDepth.value = depth;
    const b = submit(explicit, readBuffer);
    expect(b.textures.mipColor).toBe(color);
    expect(b.textures.tDepth).toBe(depth);

    const targetColor = new ShaderPass(DOFMipMapShader, "tDepth");
    targetColor.uniforms.tColor.value = other.texture;
    expect(submit(targetColor, readBuffer).textures.mipColor).toBe(
      other.texture,
    );

    readBuffer.dispose();
    other.dispose();
  });

  it("builds valid native blur, tilt-shift, convolution, focus, and high-pass effects", () => {
    const hBlur = new ShaderPass(HorizontalBlurShader);
    hBlur.uniforms.h.value = 1 / 256;
    expect(hBlur.toNativeEffect().uniforms?.increment).toEqual([1 / 256, 0]);

    const vBlur = new ShaderPass(VerticalBlurShader);
    vBlur.uniforms.v.value = 1 / 128;
    expect(vBlur.toNativeEffect().uniforms?.increment).toEqual([0, 1 / 128]);

    const hTilt = new ShaderPass(HorizontalTiltShiftShader);
    hTilt.uniforms.h.value = 1 / 256;
    hTilt.uniforms.r.value = 0.5;
    expect(hTilt.toNativeEffect().uniforms).toEqual({
      axisStep: [1 / 256, 0],
      focusRow: 0.5,
    });

    const vTilt = new ShaderPass(VerticalTiltShiftShader);
    vTilt.uniforms.v.value = 1 / 128;
    vTilt.uniforms.r.value = 0.6;
    expect(vTilt.toNativeEffect().uniforms).toEqual({
      axisStep: [0, 1 / 128],
      focusRow: 0.6,
    });

    const tri = new ShaderPass(TriangleBlurShader, "texture");
    tri.uniforms.delta.value = new Vector2(0.05, 0.02);
    expect(tri.toNativeEffect().uniforms?.delta).toEqual([0.05, 0.02]);

    const kernel = ConvolutionShader.buildKernel(2.0);
    expect(kernel).toEqual(createGaussianKernel(2.0));
    const conv = new ShaderPass(ConvolutionShader);
    // Default empty cKernel falls back cleanly
    expect(conv.toNativeEffect().kind).toBe("graph");
    conv.uniforms.cKernel.value = [0.25, 0.5, 0.25];
    conv.uniforms.uImageIncrement.value = new Vector2(0.01, 0);
    const convEff = conv.toNativeEffect();
    expect(convEff.uniforms?.increment).toEqual([0.01, 0]);
    expect(convEff.uniforms?.weight1).toBe(0.5);

    const focus = new ShaderPass(FocusShader);
    focus.uniforms.screenWidth.value = 800;
    focus.uniforms.screenHeight.value = 600;
    focus.uniforms.sampleDistance.value = 0.5;
    focus.uniforms.waveFactor.value = 0.002;
    expect(focus.toNativeEffect().uniforms).toEqual({
      texel: [1 / 800, 1 / 600],
      sampleDistance: 0.5,
      wave: 0.002,
    });

    const hp = new ShaderPass(LuminosityHighPassShader);
    hp.uniforms.luminosityThreshold.value = 0.8;
    hp.uniforms.smoothWidth.value = 0.2;
    hp.uniforms.defaultColor.value = new Color(0.1, 0.2, 0.3);
    hp.uniforms.defaultOpacity.value = 0.5;
    expect(hp.toNativeEffect().uniforms).toEqual({
      threshold: 0.8,
      width: 0.2,
      fallback: [0.1, 0.2, 0.3, 0.5],
    });
    hp.uniforms.smoothWidth.value = 0;
    expect(hp.toNativeEffect().uniforms).toEqual({
      threshold: 0.8,
      fallback: [0.1, 0.2, 0.3, 0.5],
    });

    // Validate one full pass with a native RenderTarget
    const rt = new NativeRenderTarget({ width: 8, height: 8, depth: false });
    const pass = new ShaderPass(VignetteShader);
    const validated = pass.toEffectPass(rt.colorTexture);
    expect(() => validateEffectRenderPass(validated)).not.toThrow();
    rt.dispose();

    // Exercise array/fallback uniform readers & wrapped native textures
    const arrPass = new ShaderPass(ColorCorrectionShader);
    arrPass.uniforms.powRGB.value = [1.1, 1.2, 1.3];
    arrPass.uniforms.mulRGB.value = null;
    expect(arrPass.toNativeEffect().uniforms?.exponent).toEqual([
      1.1, 1.2, 1.3,
    ]);
    expect(arrPass.toNativeEffect().uniforms?.gain).toEqual([1, 1, 1]);

    const arrVec2 = new ShaderPass(TriangleBlurShader, "texture");
    arrVec2.uniforms.delta.value = [0.2, 0.3];
    expect(arrVec2.toNativeEffect().uniforms?.delta).toEqual([0.2, 0.3]);
    arrVec2.uniforms.delta.value = null;
    expect(arrVec2.toNativeEffect().uniforms?.delta).toEqual([1, 1]);

    const blendWrapped = new ShaderPass(BlendShader, "tDiffuse1");
    blendWrapped.uniforms.tDiffuse2.value = { native: makeTestTexture() };
    expect(blendWrapped.toNativeEffect().kind).toBe("graph");
    blendWrapped.uniforms.tDiffuse2.value = rt.colorTexture;
    expect(blendWrapped.toNativeEffect().kind).toBe("graph");

    // Ensure Vector3 import is exercised
    expect(new Vector3(1, 2, 3).z).toBe(3);
  });
});
