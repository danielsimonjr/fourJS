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

it("matches the r187 named dynamic uniform block and disposes its buffer once", () => {
  // In r187 the group was renamed, had one uniform removed, and was copied and
  // cloned. Later edits to the originals did not reach the clone's block.
  const expected = {
    name: "FourNodeUniforms",
    usage: 35048,
    buffer: Float32Array.of(0.5, 0.25, 0.125, 1),
  };
  const gl = context();
  const program = {};
  const block = new GlNodeUniformBlock(gl, program, [
    { name: "tint", type: "vec4" },
  ]);
  try {
    block.set("tint", [0.5, 0.25, 0.125, 1]);
    block.upload();
    expect(gl.getUniformBlockIndex).toHaveBeenCalledWith(
      program,
      expected.name,
    );
    expect(gl.usage).toBe(expected.usage);
    expect(gl.buffer).toEqual(expected.buffer);
  } finally {
    block.dispose();
  }
  expect(gl.deleteBuffer).toHaveBeenCalledOnce();
});
