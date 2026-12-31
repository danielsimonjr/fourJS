import { expect, it } from "vitest";
import {
  ShaderGraphBuilder,
  shaderConvertNode,
  liveMaterialCount,
} from "@fourjs/materials";
import { ggxDfgLutBytes, liveTextureCount } from "@fourjs/render";
import { emitShaderGraphGlsl } from "@fourjs/render-webgl";
import { emitShaderGraphWgsl } from "@fourjs/render-webgpu";
import * as T from "../src/compat/tsl.js";
import { MeshBasicNodeMaterial } from "../src/compat/webgpu.js";
import { evaluateScreenGraph } from "../../render/tests/support/evaluate-screen-graph.mjs";

const tint = T.vec3(0.5, 0.25, 0.125);
const unit = T.vec3(0, 0, 1);
const light = {
  lightDirection: unit,
  normalView: unit,
  viewDirection: unit,
  roughness: 0.5,
};
const ggx = { ...light, f0: tint, f90: 1 };
const axis = { alphaT: 0.4, alphaB: 0.5 };
const visibility = { dotNL: 0.8, dotNV: 0.6 };
const lookup = { roughness: 0.3, dotNV: 0.5 };
const environment = { ...lookup, specularColor: tint, specularF90: 1 };
const counts = () => [liveMaterialCount(), liveTextureCount()];

function emit(value, kind = "surface") {
  const builder = new ShaderGraphBuilder(kind);
  builder.output.color = shaderConvertNode(
    builder,
    value.build(builder),
    "vec4",
  );
  const graph = builder.graph();
  expect(emitShaderGraphGlsl(graph).fragment).toBeTruthy();
  expect(emitShaderGraphWgsl(graph).code).toBeTruthy();
  return graph;
}

it("builds diffuse, direct specular, grazing and sheen lobes for both renderers", () => {
  for (const response of [
    T.BRDF_Lambert({ diffuseColor: tint }),
    T.D_GGX({ alpha: 0.5, dotNH: 0.75 }),
    T.D_GGX_Anisotropic({ ...axis, dotNH: 0.75, dotTH: 0.25, dotBH: 0.3 }),
    T.F_Schlick({ f0: tint, f90: 1, dotVH: 0.5 }),
    T.Schlick_to_F0({ f: tint, f90: 1, dotVH: 0.5 }),
    T.V_GGX_SmithCorrelated({ alpha: 0.5, ...visibility }),
    T.V_GGX_SmithCorrelated_Anisotropic({
      ...axis,
      ...visibility,
      dotTV: 0.2,
      dotBV: 0.1,
      dotTL: 0.2,
      dotBL: 0.5,
    }),
    T.EON_DirectionalAlbedo({ ...lookup, diffuseColor: tint }),
    T.BRDF_EON({ ...light, diffuseColor: tint }),
    T.BRDF_GGX({ lightDirection: unit, roughness: 0.1, f0: tint, f90: 1 }),
    T.BRDF_GGX({
      ...ggx,
      USE_ANISOTROPY: true,
      anisotropy: {
        alphaT: 0.4,
        tangent: T.vec3(1, 0, 0),
        bitangent: T.vec3(0, 1, 0),
      },
    }),
    T.BRDF_Sheen({ ...light, sheen: tint, sheenRoughness: 0.4 }),
    T.getGeometryRoughness(),
    T.getRoughness({ roughness: 0.1 }),
    T.DFGLUT(lookup),
    T.EnvironmentBRDF(environment),
  ])
    emit(response);
  expect(() => T.BRDF_GGX({ ...ggx, USE_IRIDESCENCE: true })).toThrow(
    /Schlick/,
  );
  expect(() => T.BRDF_GGX({ ...ggx, USE_ANISOTROPY: true })).toThrow(/tangent/);
});

it("snapshots the operands, measures Lambert reflectance and enforces the minimum roughness on unlit geometry", () => {
  const record = {
    diffuseColor: tint,
    get unused() {
      throw new Error("unrelated");
    },
  };
  const diffuse = T.BRDF_Lambert(record);
  record.diffuseColor = unit;
  const sample = (n) => evaluateScreenGraph(emit(n, "screen"), [0, 0], {});
  const rgb = sample(diffuse);
  [0.5, 0.25, 0.125].forEach((v, i) =>
    expect(rgb[i]).toBeCloseTo(v / Math.PI, 6),
  );
  expect(sample(T.getGeometryRoughness({ hasNormals: false }))[0]).toBe(0);
  expect(
    sample(T.getRoughness({ hasNormals: false, roughness: 0 }))[0],
  ).toBeCloseTo(0.045, 6);
  expect(sample(T.getRoughness({ hasNormals: false, roughness: 1.1 }))[0]).toBe(
    1,
  );
  expect(() => T.BRDF_Lambert({ diffuseColor: { build() {} } })).toThrow();
});

it("evaluates nine harmonic coefficients in both the packed and ordinary array layouts", () => {
  const rows = Array.from({ length: 9 }, (_, i) => T.vec3(i / 9, 0, 0));
  emit(T.getShIrradianceAt([unit, rows]));
  emit(T.getShIrradianceAt([unit, T.array(rows)]));
  expect(() => T.getShIrradianceAt([unit, rows.slice(1)])).toThrow(/nine/);
});

it("owns one half-float lookup per using material and releases it on replacement, failure and disposal", () => {
  const before = counts();
  const material = new MeshBasicNodeMaterial({
    colorNode: T.EnvironmentBRDF(environment),
  });
  const first = material.native;
  const table = first.getTexture("fourDfgLut");
  expect(table.format).toBe("rgba16float");
  expect(table.source.data).toEqual(ggxDfgLutBytes());
  const copy = material.clone();
  expect(copy.native.getTexture("fourDfgLut")).not.toBe(table);
  material.colorNode = T.DFGLUT(lookup);
  expect(() => material.native).toThrow(/vec/);
  expect(table.disposed).toBe(false);
  material.colorNode = T.vec3(T.DFGLUT(lookup), 0);
  expect(material.native.getTexture("fourDfgLut")).toBe(table);
  expect(first.disposed).toBe(true);
  material.colorNode = tint;
  expect(material.native.reflection.textures).toHaveLength(0);
  expect(table.disposed).toBe(true);
  material.dispose();
  copy.dispose();
  expect(counts()).toEqual(before);
});
