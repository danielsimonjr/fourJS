import { it, expect } from "vitest";
import { GLSLNodeBuilder } from "three/webgpu";
import { createRecordingGl } from "../../../tests/integration/helpers/recording-gl.js";
import { createStereoUnlitProgram } from "../src/gl-program.js";
import { scalarVolumeGlsl } from "../src/scalar-volume-shader.js";
import { FXAA_R187_GLSL } from "../src/fxaa-r187.glsl.js";
const compact = (s) => s.replaceAll(/\s+/g, "");
it("uses the r187 GLSL fixed array and scalar declarations for FXAA search", () => {
  const builder = new GLSLNodeBuilder(null, {});
  for (const [type, name, count, value] of [
    ["float", "FXAA_EDGE_STEPS", 6, "float[6](1.0,1.5,2.0,2.0,2.0,4.0)"],
    ["float", "FXAA_EDGE_GUESS", null, "8.0"],
    ["vec3", "FXAA_LUMA", null, "vec3(0.3,0.59,0.11)"],
  ]) {
    // GLSL permits the extent on the type or the variable.
    const declaration = builder
      .generateConstStatement(type, name, count)
      .replace(/(\[\s*\d+\s*\])\s+(\w+)/, " $2$1");
    expect(compact(FXAA_R187_GLSL)).toContain(
      compact(declaration) + "=" + value + ";",
    );
  }
});

it("writes the r187 unqualified GLSL color and depth outputs for scalar volume compositing", () => {
  const builder = new GLSLNodeBuilder(null, {});
  builder.setShaderStage("fragment");
  const prefix = builder.getOutputStructName();
  expect(prefix).toBe("");
  expect(scalarVolumeGlsl).toContain("out vec4 result;");
  expect(scalarVolumeGlsl).toContain(prefix + "result=march(uv,depth);");
  expect(compact(scalarVolumeGlsl)).toContain(
    builder.getFragDepth() + "=p[8].x<0.0?1.0-depth:depth;",
  );
});

it("requests both r187 OVR shader stages and selects the eye matrix only in the vertex stage", () => {
  const builder = new GLSLNodeBuilder(
    {},
    { backend: { extensions: new Map() } },
  );
  builder.enableMultiview();
  const recorder = createRecordingGl();
  const { program } = createStereoUnlitProgram(recorder.gl);
  try {
    const [vertex, fragment] = recorder
      .callsOf("shaderSource")
      .map((c) => c.args[1]);
    expect(vertex).toContain(
      "#version 300 es\n" + builder.getExtensions("vertex"),
    );
    expect(fragment).toContain(
      "#version 300 es\n" + builder.getExtensions("fragment"),
    );
    expect(compact(vertex)).toContain(
      compact(builder.builtins.vertex[0]) + ";",
    );
    expect(vertex).toContain(
      "gl_ViewID_OVR == 0u ? viewProjection : rightViewProjection",
    );
    expect(fragment).not.toContain("gl_ViewID_OVR");
  } finally {
    program.dispose();
  }
});
