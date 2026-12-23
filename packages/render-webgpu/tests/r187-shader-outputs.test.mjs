import { it, expect } from "vitest";
import { scalarVolumeWgsl } from "../src/scalar-volume-shader.js";
import { FXAA_R187_WGSL } from "../src/fxaa-r187.wgsl.js";
import { emitShaderGraphWgsl } from "../src/wgpu-node-program.js";
const compact = (s) =>
  s.replaceAll(/\s+/g, "").replaceAll("vec4<f32>", "vec4f");
it("uses r187 WGSL constant declarations and array layout for FXAA search", () => {
  // generateConstStatement and generateArrayDeclaration in r187
  const steps = "array< f32, 6 >";
  const name = "const FXAA_EDGE_STEPS";
  expect(compact(FXAA_R187_WGSL)).toContain(
    compact(name + ":" + steps + "=" + steps + "(1.0,1.5,2.0,2.0,2.0,4.0);"),
  );
  expect(compact(FXAA_R187_WGSL)).toContain(
    compact("const FXAA_EDGE_GUESS") + ":f32=8.0;",
  );
});

it("writes r187 fragment-depth type and binding in volume compositing", () => {
  // The frag_depth builtin that r187 registers in its output struct
  expect(compact(scalarVolumeWgsl)).toContain("@builtin(frag_depth)depth:f32");
  expect(compact(scalarVolumeWgsl)).toContain(
    "returnVolumeFragment(color,select(depth,1.0-depth,p[8].x<0.0));",
  );
});

it("matches r187 struct member locations and order for typed multi-output graphs", () => {
  const { code } = emitShaderGraphWgsl({
    domain: "screen",
    nodes: [
      { kind: "constant", type: "vec4", value: [1, 0, 0, 1] },
      { kind: "constant", type: "vec4", value: [0, 1, 0, 1] },
    ],
    color: 0,
    attachments: { tag: 1 },
  });
  // getStructMembers in r187 for two vec4 outputs
  expect(compact(code)).toContain(
    "structFragmentOutputs{@location(0)color0:vec4f,@location(1)color1:vec4f,}",
  );
  expect(compact(code)).toContain("returnFragmentOutputs(n0,n1);");
  expect(code).toContain("output.position =");
});
