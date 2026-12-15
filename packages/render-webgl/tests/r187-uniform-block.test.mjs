import * as T from "three";
import { WebGLUniformsGroups } from "three/src/renderers/webgl/WebGLUniformsGroups.js";
import { it, expect, vi } from "vitest";
import { GlNodeUniformBlock } from "../src/gl-node-uniform-block.js";

// Record the block that would reach WebGL. The engines allocate and update
// buffers differently, so compare the resulting bytes rather than call counts.
function context() {
  return {
    UNIFORM_BUFFER: 0x8a11,
    createBuffer: () => ({}),
    getUniformBlockIndex: vi.fn(() => 2),
    bindBuffer() {},
    bindBufferBase() {},
    uniformBlockBinding() {},
    bufferData(target, data, usage) {
      this.buffer =
        typeof data === "number" ? new Float32Array(data / 4) : data.slice();
      this.usage = usage;
    },
    bufferSubData(target, offset, data) {
      this.buffer.set(data, offset / 4);
    },
    deleteBuffer: vi.fn(),
  };
}

it("compares the r187 named dynamic uniform block after removal, independent copies and disposal", () => {
  const source = new T.UniformsGroup();
  source.setName("FourNodeUniforms");
  source.setUsage(T.DynamicDrawUsage);
  const tint = new T.Uniform(new T.Vector4(0.5, 0.25, 0.125, 1));
  const temporary = new T.Uniform(2);
  source.add(temporary);
  source.add(tint.clone());
  source.remove(temporary);
  const copy = new T.UniformsGroup();
  copy.copy(source);
  const group = copy.clone();
  tint.value.x = 9;
  source.uniforms[0].value.y = 7;
  copy.uniforms[0].value.z = 4;
  const ref = context(),
    gl = context();
  const state = { updateUBOMapping: vi.fn() };
  const manager = WebGLUniformsGroups(ref, { render: { frame: 1 } }, {}, state);
  const program = {};
  manager.update(group, { program });
  const block = new GlNodeUniformBlock(gl, program, [
    { name: "tint", type: "vec4" },
  ]);
  try {
    block.set("tint", [0.5, 0.25, 0.125, 1]);
    block.upload();
    expect(gl.getUniformBlockIndex).toHaveBeenCalledWith(
      program,
      state.updateUBOMapping.mock.calls[0][0].name,
    );
    expect(gl.usage).toBe(ref.usage);
    expect(gl.buffer).toEqual(ref.buffer);
  } finally {
    source.dispose();
    copy.dispose();
    group.dispose();
    block.dispose();
  }
  expect(gl.deleteBuffer).toHaveBeenCalledOnce();
  expect(ref.deleteBuffer).toHaveBeenCalledOnce();
});
