import { it, expect } from "vitest";
import { createRecordingGl } from "../../../tests/integration/helpers/recording-gl.js";
import { createStereoUnlitProgram } from "../src/gl-program.js";
import { scalarVolumeGlsl } from "../src/scalar-volume-shader.js";
import { FXAA_R187_GLSL } from "../src/fxaa-r187.glsl.js";
const compact = (s) => s.replaceAll(/\s+/g, "");
it("uses the r187 GLSL fixed array and scalar declarations for FXAA search", () => {
  // The declarations are r187's generateConstStatement output, and the values
  // are the FXAA settings.
  for (const [declaration, value] of [
    ["const float FXAA_EDGE_STEPS[6]", "float[6](1.0,1.5,2.0,2.0,2.0,4.0)"],
    ["const float FXAA_EDGE_GUESS", "8.0"],
    ["const vec3 FXAA_LUMA", "vec3(0.3,0.59,0.11)"],
  ]) {
    // GLSL permits the extent on the type or the variable.
    expect(compact(FXAA_R187_GLSL)).toContain(
      compact(declaration) + "=" + value + ";",
    );
  }
});

it("writes the r187 unqualified GLSL color and depth outputs for scalar volume compositing", () => {
  // GLSLNodeBuilder in r187 has no output struct prefix and writes depth to
  // gl_FragDepth.
  expect(scalarVolumeGlsl).toContain("out vec4 result;");
  expect(scalarVolumeGlsl).toContain("result=march(uv,depth);");
  expect(compact(scalarVolumeGlsl)).toContain(
    "gl_FragDepth=p[8].x<0.0?1.0-depth:depth;",
  );
});

it("requests both r187 OVR shader stages and selects the eye matrix only in the vertex stage", () => {
  // The extension line and the vertex layout qualifier of r187 multiview shaders
  const extension = "#extension GL_OVR_multiview2 : require";
  const recorder = createRecordingGl();
  const { program } = createStereoUnlitProgram(recorder.gl);
  try {
    const [vertex, fragment] = recorder
      .callsOf("shaderSource")
      .map((c) => c.args[1]);
    expect(vertex).toContain("#version 300 es\n" + extension);
    expect(fragment).toContain("#version 300 es\n" + extension);
    expect(compact(vertex)).toContain("layout(num_views=2)in;");
    expect(vertex).toContain(
      "gl_ViewID_OVR == 0u ? viewProjection : rightViewProjection",
    );
    expect(fragment).not.toContain("gl_ViewID_OVR");
  } finally {
    program.dispose();
  }
});
