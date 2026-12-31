import { describe, expect, it } from "vitest";
import { threeAliases } from "../src/compat/aliases.js";
import { AfterimageShader } from "../src/compat/addons/shaders/AfterimageShader.js";
import { BokehShader } from "../src/compat/addons/shaders/BokehShader.js";
import { DigitalGlitch } from "../src/compat/addons/shaders/DigitalGlitch.js";
import { DotScreenShader } from "../src/compat/addons/shaders/DotScreenShader.js";
import { FilmShader } from "../src/compat/addons/shaders/FilmShader.js";
import { HalftoneShader } from "../src/compat/addons/shaders/HalftoneShader.js";
import { SAOShader } from "../src/compat/addons/shaders/SAOShader.js";
import { VelocityShader } from "../src/compat/addons/shaders/VelocityShader.js";

describe("compat post-processing and velocity shader descriptors", () => {
  it("registers all 8 shader addon aliases cleanly", () => {
    const aliases = threeAliases();
    const expected = [
      "three/addons/shaders/AfterimageShader.js",
      "three/addons/shaders/BokehShader.js",
      "three/addons/shaders/DigitalGlitch.js",
      "three/addons/shaders/DotScreenShader.js",
      "three/addons/shaders/FilmShader.js",
      "three/addons/shaders/HalftoneShader.js",
      "three/addons/shaders/SAOShader.js",
      "three/addons/shaders/VelocityShader.js",
    ];
    for (const route of expected) {
      expect(aliases[route]).toBeDefined();
    }
  });

  it("exposes structured RFC 0012 Afterimage, Bokeh, DigitalGlitch, DotScreen, and Film descriptors", () => {
    expect(AfterimageShader.name).toBe("AfterimageShader");
    expect(AfterimageShader.rfc0012ClosedIR).toBe(true);
    expect(AfterimageShader.uniforms.damp.value).toBeCloseTo(0.96, 6);
    expect(AfterimageShader.uniforms.tOld.value).toBeNull();
    expect(AfterimageShader.uniforms.tNew.value).toBeNull();

    expect(BokehShader.name).toBe("BokehShader");
    expect(BokehShader.rfc0012ClosedIR).toBe(true);
    expect(BokehShader.defines.DEPTH_PACKING).toBe(1);
    expect(BokehShader.defines.PERSPECTIVE_CAMERA).toBe(1);
    expect(BokehShader.uniforms.focus.value).toBe(1.0);
    expect(BokehShader.uniforms.aspect.value).toBe(1.0);
    expect(BokehShader.uniforms.aperture.value).toBeCloseTo(0.025, 6);
    expect(BokehShader.uniforms.maxblur.value).toBeCloseTo(0.01, 6);
    expect(BokehShader.uniforms.nearClip.value).toBe(1.0);
    expect(BokehShader.uniforms.farClip.value).toBe(1000.0);

    expect(DigitalGlitch.name).toBe("DigitalGlitch");
    expect(DigitalGlitch.rfc0012ClosedIR).toBe(true);
    expect(DigitalGlitch.uniforms.tDiffuse.value).toBeNull();
    expect(DigitalGlitch.uniforms.tDisp.value).toBeNull();
    expect(DigitalGlitch.uniforms.byp.value).toBe(0);
    expect(DigitalGlitch.uniforms.amount.value).toBeCloseTo(0.08, 6);
    expect(DigitalGlitch.uniforms.distortion_x.value).toBeCloseTo(0.5, 6);
    expect(DigitalGlitch.uniforms.distortion_y.value).toBeCloseTo(0.6, 6);
    expect(DigitalGlitch.uniforms.col_s.value).toBeCloseTo(0.05, 6);

    expect(DotScreenShader.name).toBe("DotScreenShader");
    expect(DotScreenShader.rfc0012ClosedIR).toBe(true);
    expect(DotScreenShader.uniforms.tSize.value.x).toBe(256);
    expect(DotScreenShader.uniforms.tSize.value.y).toBe(256);
    expect(DotScreenShader.uniforms.center.value.x).toBe(0.5);
    expect(DotScreenShader.uniforms.center.value.y).toBe(0.5);
    expect(DotScreenShader.uniforms.angle.value).toBeCloseTo(1.57, 6);
    expect(DotScreenShader.uniforms.scale.value).toBe(1.0);

    expect(FilmShader.name).toBe("FilmShader");
    expect(FilmShader.rfc0012ClosedIR).toBe(true);
    expect(FilmShader.uniforms.time.value).toBe(0.0);
    expect(FilmShader.uniforms.intensity.value).toBeCloseTo(0.5, 6);
    expect(FilmShader.uniforms.grayscale.value).toBe(false);
  });

  it("exposes structured RFC 0012 Halftone, SAO, and Velocity descriptors", () => {
    expect(HalftoneShader.name).toBe("HalftoneShader");
    expect(HalftoneShader.rfc0012ClosedIR).toBe(true);
    expect(HalftoneShader.uniforms.shape.value).toBe(1);
    expect(HalftoneShader.uniforms.radius.value).toBe(4);
    expect(HalftoneShader.uniforms.rotateR.value).toBeCloseTo(Math.PI / 12, 6);
    expect(HalftoneShader.uniforms.rotateG.value).toBeCloseTo(
      (Math.PI / 12) * 2,
      6,
    );
    expect(HalftoneShader.uniforms.rotateB.value).toBeCloseTo(
      (Math.PI / 12) * 3,
      6,
    );
    expect(HalftoneShader.uniforms.blendingMode.value).toBe(1);
    expect(HalftoneShader.uniforms.greyscale.value).toBe(false);
    expect(HalftoneShader.uniforms.disable.value).toBe(false);

    expect(SAOShader.name).toBe("SAOShader");
    expect(SAOShader.rfc0012ClosedIR).toBe(true);
    expect(SAOShader.defines.NUM_SAMPLES).toBe(7);
    expect(SAOShader.defines.NUM_RINGS).toBe(4);
    expect(SAOShader.defines.DEPTH_PACKING).toBe(1);
    expect(SAOShader.defines.PERSPECTIVE_CAMERA).toBe(1);
    expect(SAOShader.uniforms.size.value.x).toBe(512);
    expect(SAOShader.uniforms.size.value.y).toBe(512);
    expect(SAOShader.uniforms.cameraNear.value).toBe(1);
    expect(SAOShader.uniforms.cameraFar.value).toBe(100);
    expect(
      SAOShader.uniforms.cameraProjectionMatrix.value.elements.length,
    ).toBe(16);
    expect(
      SAOShader.uniforms.cameraInverseProjectionMatrix.value.elements.length,
    ).toBe(16);
    expect(SAOShader.uniforms.kernelRadius.value).toBe(100.0);

    expect(VelocityShader.name).toBe("VelocityShader");
    expect(VelocityShader.rfc0012ClosedIR).toBe(true);
    expect(VelocityShader.defines.DEPTH_PACKING).toBe(0);
    expect(VelocityShader.defines.PERSPECTIVE_CAMERA).toBe(1);
    expect(VelocityShader.uniforms.tDepth.value).toBeNull();
    expect(VelocityShader.uniforms.cameraNear.value).toBe(1);
    expect(VelocityShader.uniforms.cameraFar.value).toBe(100);
    expect(
      VelocityShader.uniforms.clipToWorldMatrix.value.elements.length,
    ).toBe(16);
    expect(
      VelocityShader.uniforms.previousWorldToClipMatrix.value.elements.length,
    ).toBe(16);
    expect(VelocityShader.uniforms.velocityFactor.value).toBe(1);
  });
});
