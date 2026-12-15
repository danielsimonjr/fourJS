import { it, expect } from "vitest";
import { WGSLNodeBuilder } from "three/webgpu";
import { scalarVolumeWgsl } from "../src/scalar-volume-shader.js";
import { FXAA_R187_WGSL } from "../src/fxaa-r187.wgsl.js";
import { emitShaderGraphWgsl } from "../src/wgpu-node-program.js";
const compact = (s) =>
  s.replaceAll(/\s+/g, "").replaceAll("vec4<f32>", "vec4f");
it("uses r187 WGSL constant declarations and array layout for FXAA search", () => {
  const builder = new WGSLNodeBuilder(null, {});
  const steps = builder.generateArrayDeclaration("float", 6);
  const name = builder.generateConstStatement("float", "FXAA_EDGE_STEPS");
  expect(compact(FXAA_R187_WGSL)).toContain(
    compact(name + ":" + steps + "=" + steps + "(1.0,1.5,2.0,2.0,2.0,4.0);"),
  );
  expect(compact(FXAA_R187_WGSL)).toContain(
    compact(builder.generateConstStatement("float", "FXAA_EDGE_GUESS")) +
      ":f32=8.0;",
  );
});

it("writes r187 fragment-depth type and binding in volume compositing", () => {
  const builder = new WGSLNodeBuilder(null, {});
  builder.setShaderStage("fragment");
  const output = builder.getFragDepth();
  const depth = builder.builtins.output.get("frag_depth");
  expect(output).toBe(builder.getOutputStructName() + "." + depth.property);
  expect(compact(scalarVolumeWgsl)).toContain(
    "@builtin(" + depth.name + ")" + depth.property + ":" + depth.type,
  );
  expect(compact(scalarVolumeWgsl)).toContain(
    "returnVolumeFragment(color,select(depth,1.0-depth,p[8].x<0.0));",
  );
});

it("matches r187 struct member locations and order for typed multi-output graphs", () => {
  const builder = new WGSLNodeBuilder(null, {});
  const { code } = emitShaderGraphWgsl({
    domain: "screen",
    nodes: [
      { kind: "constant", type: "vec4", value: [1, 0, 0, 1] },
      { kind: "constant", type: "vec4", value: [0, 1, 0, 1] },
    ],
    color: 0,
    attachments: { tag: 1 },
  });
  const members = builder.getStructMembers({
    output: true,
    members: [0, 1].map((index) => ({
      name: "color" + index,
      type: "vec4",
      index,
    })),
  });
  expect(compact(code)).toContain(
    "structFragmentOutputs{" + compact(members).replace(/,$/, "") + ",}",
  );
  expect(compact(code)).toContain("returnFragmentOutputs(n0,n1);");
  expect(code).toContain(builder.getOutputStructName() + ".position =");
});
