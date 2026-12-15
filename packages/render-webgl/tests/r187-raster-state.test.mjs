import { Matrix4 } from "@fourjs/math";
import { materialFace } from "@fourjs/render";
import {
  CullFaceBack,
  CullFaceFront,
  CullFaceNone,
  GLSL3,
  LinearSRGBColorSpace,
  NoToneMapping,
} from "three";
import WebGLState from "three/src/renderers/webgl-fallback/utils/WebGLState.js";
import { WebGLProgram } from "three/src/renderers/webgl/WebGLProgram.js";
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
  const gl = rasterContext(),
    reference = rasterContext();
  const state = new WebGLState({ gl: reference });
  let previous = 0;
  for (const scale of [1, -1, 1]) {
    const world = new Matrix4().makeScale(scale, 1, 1);
    state.setFlipSided(scale < 0);
    for (const [side, cull] of [
      ["front", CullFaceBack],
      ["back", CullFaceFront],
      ["double", CullFaceNone],
      ["back", CullFaceFront],
      ["front", CullFaceBack],
    ]) {
      state.setCullFace(cull);
      previous = applyGlFace(gl, previous, materialFace({ side }, world));
      expect(gl.state()).toEqual(reference.state());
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
  const native = shaderContext(),
    reference = shaderContext();
  UnlitProgram.create(native);
  new WebGLProgram({ getContext: () => reference }, "explicit", {
    glslVersion: GLSL3,
    precision: "highp",
    outputColorSpace: LinearSRGBColorSpace,
    toneMapping: NoToneMapping,
    vertexShader: "void main() { gl_Position = vec4(position, 1.0); }",
    fragmentShader: "out vec4 color; void main() { color = vec4(1.0); }",
  });
  expect(outputContract(reference)).toEqual({
    versions: ["#version 300 es", "#version 300 es"],
    outputs: 1,
    legacyAlias: false,
  });
  expect(outputContract(native)).toEqual(outputContract(reference));
});
