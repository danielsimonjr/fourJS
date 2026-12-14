/** Deterministic upload-call/payload measurement; no GPU timing claims. */
import assert from "node:assert/strict";
import { NodeMaterialBuilder } from "../packages/materials/dist/index.js";
import {
  GlNodeProgram,
  emitShaderGraphGlsl,
} from "../packages/render-webgl/dist/index.js";

import { hostRecord, writeResult } from "./harness.mjs";

const uniformCount = 16;
const draws = 1000;
function measure(block, changed = false) {
  const payload = new Map();
  const builder = new NodeMaterialBuilder();
  if (block) builder.useUniformBlock();
  let value = builder.uniform("u0", "float");
  for (let i = 1; i < uniformCount; i++)
    value = value.add(builder.uniform(`u${i}`, "float"));
  builder.output.color = builder.vec4(value, value, value, 1);
  const material = builder.build();
  let calls = 0;
  let bytes = 0;
  const gl = {
    createShader: () => ({}),
    shaderSource() {},
    compileShader() {},
    getShaderParameter: () => true,
    getShaderInfoLog: () => "",
    deleteShader() {},
    createProgram: () => ({}),
    attachShader() {},
    linkProgram() {},
    getProgramParameter: () => true,
    getProgramInfoLog: () => "",
    deleteProgram() {},
    getUniformLocation: (_program, name) => ({ name }),
    useProgram() {},
    uniform1i() {},
    uniform1f(location, value) {
      payload.set(location.name, value);
      calls++;
      bytes += 4;
    },
    getUniformBlockIndex: () => 0,
    uniformBlockBinding() {},
    bindBufferBase() {},
    createBuffer: () => ({}),
    bindBuffer() {},
    deleteBuffer() {},
    bufferData(_target, data) {
      calls++;
      bytes += data.byteLength;
      for (let i = 0; i < uniformCount; i++)
        payload.set("u_u" + i, data[i * 4]);
    },
  };
  /** @type {Partial<import("@fourjs/render-webgl").WebglContext>} */
  const context = gl;
  const program = GlNodeProgram.create(
    /** @type {import("@fourjs/render-webgl").WebglContext} */ (context),
    emitShaderGraphGlsl(material.graph),
  );
  program.use();
  for (let i = 0; i < uniformCount; i++) material.setUniform("u" + i, i + 1);
  program.setMaterial(material); // exclude allocation and first opacity upload
  calls = 0;
  bytes = 0;
  for (let draw = 0; draw < draws; draw++) {
    payload.clear();
    const offset = changed ? (draw + 1) * uniformCount : 0;
    if (changed)
      for (let i = 0; i < uniformCount; i++)
        material.setUniform("u" + i, i + 1 + offset);
    program.setMaterial(material);
    for (let i = 0; i < uniformCount; i++)
      assert.equal(payload.get("u_u" + i), i + 1 + offset);
    assert.equal(calls, (draw + 1) * (block ? 1 : uniformCount));
    assert.equal(bytes, (draw + 1) * uniformCount * (block ? 16 : 4));
  }
  program.dispose();
  material.dispose();
  return { uploadCalls: calls, payloadBytes: bytes };
}
const result = {
  benchmark: "shader-uniform-block",
  recordedAt: new Date().toISOString(),
  host: hostRecord(),
  uniformCount,
  draws,
  individual: measure(false),
  std140: measure(true),
  changed: { individual: measure(false, true), std140: measure(true, true) },
  scope: "instrumented WebGL calls; excludes driver overhead and GPU timing",
};
writeResult("shader-uniform-block", result);
console.log(JSON.stringify(result, null, 2));
