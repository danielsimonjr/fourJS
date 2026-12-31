import { describe, expect, it } from "vitest";
import { Vector2 } from "../src/compat/math.js";
import { threeAliases } from "../src/compat/aliases.js";
import { CSMShader } from "../src/compat/addons/csm/CSMShader.js";
import {
  ToonShader1,
  ToonShader2,
  ToonShaderDotted,
  ToonShaderHatching,
} from "../src/compat/addons/shaders/ToonShader.js";
import { SubsurfaceScatteringShader } from "../src/compat/addons/shaders/SubsurfaceScatteringShader.js";
import { VolumeRenderShader1 } from "../src/compat/addons/shaders/VolumeShader.js";
import { WaterRefractionShader } from "../src/compat/addons/shaders/WaterRefractionShader.js";
import {
  BokehDepthShader,
  BokehShader,
} from "../src/compat/addons/shaders/BokehShader2.js";
import {
  BlurShaderUtils,
  DepthLimitedBlurShader,
} from "../src/compat/addons/shaders/DepthLimitedBlurShader.js";
import {
  GTAOBlendShader,
  GTAODepthShader,
  GTAOShader,
  generateMagicSquareNoise,
} from "../src/compat/addons/shaders/GTAOShader.js";
import {
  PoissonDenoiseShader,
  generatePdSamplePointInitializer,
} from "../src/compat/addons/shaders/PoissonDenoiseShader.js";
import {
  SMAABlendShader,
  SMAAEdgesShader,
  SMAAWeightsShader,
} from "../src/compat/addons/shaders/SMAAShader.js";
import {
  SSAOBlurShader,
  SSAODepthShader,
  SSAOShader,
} from "../src/compat/addons/shaders/SSAOShader.js";
import {
  SSRBlurShader,
  SSRDepthShader,
  SSRShader,
} from "../src/compat/addons/shaders/SSRShader.js";

describe("compat CSM, surface/volume material, and multi-pass shader descriptors", () => {
  it("registers all 12 addon aliases cleanly", () => {
    const aliases = threeAliases();
    const expected = [
      "three/addons/csm/CSMShader.js",
      "three/addons/shaders/ToonShader.js",
      "three/addons/shaders/SubsurfaceScatteringShader.js",
      "three/addons/shaders/VolumeShader.js",
      "three/addons/shaders/WaterRefractionShader.js",
      "three/addons/shaders/BokehShader2.js",
      "three/addons/shaders/DepthLimitedBlurShader.js",
      "three/addons/shaders/GTAOShader.js",
      "three/addons/shaders/PoissonDenoiseShader.js",
      "three/addons/shaders/SMAAShader.js",
      "three/addons/shaders/SSAOShader.js",
      "three/addons/shaders/SSRShader.js",
    ];
    for (const route of expected) {
      expect(aliases[route]).toBeDefined();
    }
  });

  it("exposes structured RFC 0012 CSM, Toon, Subsurface, Volume, and WaterRefraction descriptors", () => {
    expect(CSMShader.name).toBe("CSMShader");
    expect(CSMShader.rfc0012ClosedIR).toBe(true);
    expect(CSMShader.uniforms.CSM_cascades.value).toEqual([]);
    expect(CSMShader.uniforms.cameraNear.value).toBe(0.1);
    expect(CSMShader.uniforms.shadowFar.value).toBe(1000);

    expect(ToonShader1.name).toBe("ToonShader1");
    expect(ToonShader1.uniforms.uBaseColor.value.r).toBeCloseTo(1, 5);
    expect(ToonShader2.name).toBe("ToonShader2");
    expect(ToonShader2.uniforms.uBaseColor.value.b).toBeGreaterThan(0.8);
    expect(ToonShaderHatching.name).toBe("ToonShaderHatching");
    expect(ToonShaderHatching.uniforms.uLineColor4.value.r).toBe(0);
    expect(ToonShaderDotted.name).toBe("ToonShaderDotted");
    expect(ToonShaderDotted.uniforms.uBaseColor.value.g).toBe(1);

    expect(SubsurfaceScatteringShader.name).toBe("SubsurfaceScatteringShader");
    expect(SubsurfaceScatteringShader.uniforms.thicknessPower.value).toBe(2.0);
    expect(SubsurfaceScatteringShader.uniforms.thicknessScale.value).toBe(16.0);

    expect(VolumeRenderShader1.name).toBe("VolumeRenderShader1");
    expect(VolumeRenderShader1.uniforms.u_size.value.x).toBe(1);
    expect(VolumeRenderShader1.uniforms.u_renderstyle.value).toBe(0);

    expect(WaterRefractionShader.name).toBe("WaterRefractionShader");
    expect(WaterRefractionShader.uniforms.time.value).toBe(0);
    expect(
      WaterRefractionShader.uniforms.textureMatrix.value.elements.length,
    ).toBe(16);
  });

  it("computes exact Gaussian BlurShaderUtils weights, offsets, and material configuration", () => {
    expect(DepthLimitedBlurShader.name).toBe("DepthLimitedBlurShader");
    expect(DepthLimitedBlurShader.defines.KERNEL_RADIUS).toBe(4);

    const weights = BlurShaderUtils.createSampleWeights(2, 1.5);
    expect(weights.length).toBe(5);
    expect(weights[0]).toBeCloseTo(weights[4], 6);
    expect(weights[1]).toBeCloseTo(weights[3], 6);
    expect(weights[2]).toBeGreaterThan(weights[1]);
    const weightSum = weights.reduce((acc, w) => acc + w, 0);
    expect(weightSum).toBeCloseTo(1, 6);

    const offsets = BlurShaderUtils.createSampleOffsets(2, new Vector2(0.5, 0));
    expect(offsets.length).toBe(5);
    expect(offsets[0].x).toBeCloseTo(-1, 6);
    expect(offsets[2].x).toBeCloseTo(0, 6);
    expect(offsets[4].x).toBeCloseTo(1, 6);

    const material = {
      defines: { KERNEL_RADIUS: 0 },
      uniforms: {
        sampleUvOffsets: { value: [] },
        sampleWeights: { value: [] },
      },
      needsUpdate: false,
    };
    BlurShaderUtils.configure(material, 3, 2, new Vector2(0, 0.25));
    expect(material.defines.KERNEL_RADIUS).toBe(3);
    expect(material.uniforms.sampleUvOffsets.value.length).toBe(7);
    expect(material.uniforms.sampleWeights.value.length).toBe(7);
    expect(material.needsUpdate).toBe(true);
  });

  it("generates deterministic Siamese magic-square noise for GTAO and Poisson disk samples for PoissonDenoise", () => {
    expect(GTAOShader.name).toBe("GTAOShader");
    expect(GTAODepthShader.name).toBe("GTAODepthShader");
    expect(GTAOBlendShader.name).toBe("GTAOBlendShader");
    expect(GTAOShader.uniforms.samples.value).toBe(16);

    const tex5 = generateMagicSquareNoise();
    expect(tex5.isDataTexture).toBe(true);
    expect(tex5.image.width).toBe(5);
    expect(tex5.image.height).toBe(5);
    expect(tex5.image.data.length).toBe(5 * 5 * 4);
    expect(tex5.version).toBeGreaterThan(0);

    // Even size rounds down to odd order >= 3, and small size clamps to 3
    const tex4 = generateMagicSquareNoise(4);
    expect(tex4.image.width).toBe(3);
    expect(tex4.image.height).toBe(3);
    expect(tex4.image.data.length).toBe(3 * 3 * 4);
    const tex2 = generateMagicSquareNoise(2);
    expect(tex2.image.width).toBe(3);

    // Poisson disk sample initializer
    expect(PoissonDenoiseShader.name).toBe("PoissonDenoiseShader");
    const samples = generatePdSamplePointInitializer(16, 4);
    expect(samples.length).toBe(16);
    for (const s of samples) {
      expect(Math.hypot(s.x, s.y)).toBeLessThanOrEqual(1.0001);
      expect(s.z).toBeGreaterThan(0);
    }
    const clamped = generatePdSamplePointInitializer(0, 0);
    expect(clamped.length).toBe(1);
  });

  it("exposes Bokeh2, SMAA, SSAO, and SSR multi-pass shader descriptors with r187 uniforms", () => {
    expect(BokehShader.name).toBe("BokehShader");
    expect(BokehShader.uniforms.focalDepth.value).toBe(1.0);
    expect(BokehShader.uniforms.fstop.value).toBe(2.8);
    expect(BokehDepthShader.name).toBe("BokehDepthShader");
    expect(BokehDepthShader.uniforms.mFar.value).toBe(1000.0);

    expect(SMAAEdgesShader.name).toBe("SMAAEdgesShader");
    expect(SMAAEdgesShader.defines.SMAA_THRESHOLD).toBe("0.1");
    expect(SMAAWeightsShader.name).toBe("SMAAWeightsShader");
    expect(SMAAWeightsShader.defines.SMAA_MAX_SEARCH_STEPS).toBe("8");
    expect(SMAABlendShader.name).toBe("SMAABlendShader");
    expect(SMAABlendShader.uniforms.tColor.value).toBeNull();

    expect(SSAOShader.name).toBe("SSAOShader");
    expect(SSAOShader.defines.PERSPECTIVE_CAMERA).toBe(1);
    expect(SSAODepthShader.name).toBe("SSAODepthShader");
    expect(SSAOBlurShader.name).toBe("SSAOBlurShader");

    expect(SSRShader.name).toBe("SSRShader");
    expect(SSRShader.uniforms.maxDistance.value).toBe(180);
    expect(SSRDepthShader.name).toBe("SSRDepthShader");
    expect(SSRBlurShader.name).toBe("SSRBlurShader");
  });
});
