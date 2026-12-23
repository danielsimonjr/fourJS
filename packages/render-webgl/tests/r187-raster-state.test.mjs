import { Matrix4 } from "@fourjs/math";
import { materialFace } from "@fourjs/render";
import { expect, it } from "vitest";
import { applyGlFace } from "../src/gl-material-face.js";
import { GL, UnlitProgram } from "../src/gl-program.js";

function rasterContext() {
  let winding = GL.CCW,
    selected = GL.BACK,
    enabled = false;
  return {
    ...GL,
    getParameter: () => [0, 0, 8, 8],
    enable(cap) {
      if (cap === GL.CULL_FACE) enabled = true;
    },
    disable(cap) {
      if (cap === GL.CULL_FACE) enabled = false;
    },
    frontFace(face) {
      winding = face;
    },
    cullFace(face) {
      selected = face;
    },
    state: () => [winding, enabled ? selected : null],
  };
}

it("matches r187 cull and winding state across consecutive mirrored and ordinary draws", () => {
  const gl = rasterContext();
  let previous = 0;
  for (const scale of [1, -1, 1]) {
    const world = new Matrix4().makeScale(scale, 1, 1);
    // r187 sets this winding, and one culled face for each side.
    const winding = scale < 0 ? GL.CW : GL.CCW;
    for (const [side, cull] of [
      ["front", GL.BACK],
      ["back", GL.FRONT],
      ["double", null],
      ["back", GL.FRONT],
      ["front", GL.BACK],
    ]) {
      previous = applyGlFace(gl, previous, materialFace({ side }, world));
      expect(gl.state()).toEqual([winding, cull]);
    }
  }
});

function shaderContext() {
  return {
    ...GL,
    createProgram: () => ({}),
    createShader: (stage) => stage,
    sources: {},
    shaderSource(stage, source) {
      this.sources[stage] = source;
    },
    compileShader() {},
    attachShader() {},
    linkProgram() {},
    deleteShader() {},
    getShaderParameter: () => true,
    getProgramParameter: () => true,
    getUniformLocation: () => ({}),
  };
}

function outputContract({ sources }) {
  const fragment = sources[GL.FRAGMENT_SHADER];
  return {
    versions: [GL.VERTEX_SHADER, GL.FRAGMENT_SHADER].map(
      (stage) => sources[stage].split("\n")[0],
    ),
    outputs: fragment.match(/\bout\s+(?:highp\s+)?vec4\s+\w+;/g)?.length,
    legacyAlias: fragment.includes("#define gl_FragColor"),
  };
}

it("uses r187 GLSL3 stage versions and an explicit fragment output without the legacy alias", () => {
  const native = shaderContext();
  UnlitProgram.create(native);
  // WebGLProgram in r187, with GLSL3 and an explicit `out vec4 color`
  expect(outputContract(native)).toEqual({
    versions: ["#version 300 es", "#version 300 es"],
    outputs: 1,
    legacyAlias: false,
  });
});
