/**
 * WP-W4.2: the standard family's normal / occlusion / emissive maps — the
 * surface bind-group layout, the WGSL variants and their defaults.
 */

import { describe, expect, it } from "vitest";

import { createRecordingGpu } from "../../../tests/integration/helpers/recording-gpu.js";
import {
  SURFACE_EMISSIVE_BINDING,
  SURFACE_MR_BINDING,
  SURFACE_NORMAL_BINDING,
  SURFACE_OCCLUSION_BINDING,
  SURFACE_SAMPLER_BINDING,
  createSurfaceBindGroupLayout,
} from "../src/wgpu-bindings.js";
import {
  NO_SURFACE_MAPS,
  SURFACE_DEFAULT_TEXELS,
  standardShaderSource,
  surfaceBindingWgsl,
} from "../src/wgpu-standard.js";

const ALL = { normal: true, occlusion: true, emissive: true };

describe("surface bind-group layout", () => {
  it("declares the material detail textures and separate specular samplers", () => {
    const gpu = createRecordingGpu();
    createSurfaceBindGroupLayout(gpu.device as never);
    const desc = gpu.callsOf("device.createBindGroupLayout")[0]?.args[0] as {
      label: string;
      entries: { binding: number; texture?: unknown; sampler?: unknown }[];
    };
    expect(desc.label).toBe("fourJS:surface");
    expect(desc.entries.map((e) => e.binding).sort((a, b) => a - b)).toEqual([
      SURFACE_MR_BINDING,
      SURFACE_SAMPLER_BINDING,
      SURFACE_NORMAL_BINDING,
      SURFACE_OCCLUSION_BINDING,
      SURFACE_EMISSIVE_BINDING,
      5,
      6,
      7,
      8,
      9,
      10,
      11,
      12,
      13,
      14,
      15,
      16,
      17,
      18,
      19,
      20,
      21,
      22,
    ]);
    expect(desc.entries.filter((e) => e.sampler !== undefined)).toHaveLength(
      10,
    );
  });

  it("declares defaults: white identities, flat normal", () => {
    expect(SURFACE_DEFAULT_TEXELS.normal).toEqual([128, 128, 255, 255]);
    expect(SURFACE_DEFAULT_TEXELS.occlusion).toEqual([255, 255, 255, 255]);
    expect(SURFACE_DEFAULT_TEXELS.emissive).toEqual([255, 255, 255, 255]);
    expect(SURFACE_DEFAULT_TEXELS.metalRoughness).toEqual([255, 255, 255, 255]);
  });
});

describe("standardShaderSource surface variants", () => {
  it("is unchanged when no detail map is requested", () => {
    const base = standardShaderSource(true, true, false, true);
    expect(standardShaderSource(true, true, false, true, NO_SURFACE_MAPS)).toBe(
      base,
    );
    expect(base).not.toContain("normalTexture");
    expect(base).not.toContain("occlusion");
    expect(base).not.toContain("surfaceSampler");
  });

  it("declares only the requested bindings", () => {
    expect(surfaceBindingWgsl(2, { ...NO_SURFACE_MAPS, normal: true }, false))
      .toBe(`@group(2) @binding(1) var surfaceSampler : sampler;
@group(2) @binding(2) var normalTexture : texture_2d<f32>;`);
    const all = surfaceBindingWgsl(3, ALL, true);
    for (const name of [
      "mrTexture",
      "normalTexture",
      "occlusionTexture",
      "emissiveTexture",
    ]) {
      expect(all).toContain(name);
    }
    expect(
      surfaceBindingWgsl(2, { ...NO_SURFACE_MAPS, emissive: true }, false),
    ).not.toContain("occlusionTexture");
  });

  it("places the surface group at 3 with albedo and 2 without", () => {
    expect(standardShaderSource(true, true, false, false, ALL)).toContain(
      "@group(3) @binding(2) var normalTexture",
    );
    expect(standardShaderSource(true, false, false, false, ALL)).toContain(
      "@group(2) @binding(2) var normalTexture",
    );
    // With mr, the widened group replaces (not duplicates) the 2-entry mr decl.
    const mr = standardShaderSource(true, true, false, true, ALL);
    expect(mr.match(/var mrTexture/g)).toHaveLength(1);
    expect(mr).toContain("textureSample(mrTexture, surfaceSampler, input.uv)");
    expect(
      standardShaderSource(true, true, false, true, {
        ...NO_SURFACE_MAPS,
        emissive: true,
      }),
    ).toContain("surfaceSampler");
  });

  it.each([
    {
      secondaryUv: false,
      normal: false,
      sampler: "mrSampler",
      coord: "input.uv",
    },
    {
      secondaryUv: true,
      normal: true,
      sampler: "surfaceSampler",
      coord: "select(input.uv,input.uv1,draw.uvRows[13].w==1.0)",
    },
  ])(
    "generates the independent metalness read for $sampler using its own UV selection",
    ({ secondaryUv, normal, sampler, coord }) => {
      const source = standardShaderSource(true, false, false, true, {
        ...NO_SURFACE_MAPS,
        uvTransform: true,
        secondaryUv,
        normal,
      });
      expect(source).toContain("let coord = " + coord + ";");
      expect(source).toContain(
        "textureSample(mrTexture, " + sampler + ", adjusted).b",
      );
      expect(source).toContain("if (split != 2u) { roughness *= mr.g; }");
      expect(source).toContain("if (split == 0u) { metalness *= mr.b; }");
    },
  );

  it("applies GL's normal map math", () => {
    const src = standardShaderSource(true, false, false, false, {
      ...NO_SURFACE_MAPS,
      normal: true,
    });
    expect(src).toContain("fn mappedNormal");
    expect(src).toContain("textureSampleGrad(normalTexture");
    expect(src).toContain("frame.xyz*(sampledNormal.x*scale.x)");
    expect(src).toContain(
      "cross(n,frame.xyz)*frame.w*select(1.0,-1.0,flipY)*(sampledNormal.y*scale.y)",
    );
    expect(src).toContain("vec2f(1.0+draw.surface.z,1.0+draw.surface.z)");
    const independent = standardShaderSource(true, false, false, false, {
      ...NO_SURFACE_MAPS,
      normal: true,
      uvTransform: true,
    });
    expect(independent).toContain("vec2f(1.0+draw.surface.z,draw.uvRows[3].w)");
    expect(src).toContain("1e-20");
    expect(src).toContain("dpdx(input.worldPosition)");
    expect(src).toContain("let n = nHemi;");
    expect(src).toContain(
      "hemisphereAmbient(normalLength, nHemi,input.worldPosition)",
    );
    expect(src).not.toContain("occlusionTexture");
  });

  it("applies occlusion to the ambient term and emissive last", () => {
    const occ = standardShaderSource(true, false, false, false, {
      ...NO_SURFACE_MAPS,
      occlusion: true,
    });
    expect(occ).toContain("1.0 + draw.surface.w");
    expect(occ).toContain("* diffuseColor * occlusion;");
    expect(occ).not.toContain("mappedNormal");
    const emi = standardShaderSource(false, false, false, false, {
      ...NO_SURFACE_MAPS,
      emissive: true,
    });
    expect(emi).toContain(
      "draw.emissive.xyz * textureSample(emissiveTexture, surfaceSampler, input.uv).rgb",
    );
  });
});

it("keeps analytic wood separate from regular sampled albedo in compiled modules", async () => {
  const { LiveWoodMaterial } = await import("@fourjs/render");
  const material = new LiveWoodMaterial();
  const wood = standardShaderSource(true, true, false, false, {
    ...NO_SURFACE_MAPS,
    wood: true,
  });
  expect(wood).toContain("fn woodAlbedo");
  expect(wood).toContain("woodAlbedo(input.hashPosition");
  const regular = standardShaderSource(true, true);
  expect(regular).not.toContain("fn woodAlbedo");
  expect(regular).toContain("textureSample(mapTexture");
  material.dispose();
});
