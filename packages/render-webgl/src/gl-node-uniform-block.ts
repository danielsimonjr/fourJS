import { FourError } from "@fourjs/core";
import type { ShaderUniformReflection } from "@fourjs/render";
import type { GlBuffer, GlProgramHandle, WebglContext } from "./gl-program.js";

const UNIFORM_BUFFER = 0x8a11;
const DYNAMIC_DRAW = 0x88e8;
/** Reserved node-material block binding; unrelated fixed programs use no UBOs. */
const BLOCK_BINDING = 0;

interface UniformBlockSlot {
  readonly name: string;
  readonly offset: number;
  /** Scalar lane count: 1, 2, 3, 4, 16, or -9 for mat3. */
  readonly count: number;
}

function slotCount(type: ShaderUniformReflection["type"]): number {
  switch (type) {
    case "float":
      return 1;
    case "vec2":
      return 2;
    case "vec3":
      return 3;
    case "vec4":
    case "mat2":
      return 4;
    case "mat3":
      return -9;
    default:
      return 16;
  }
}

function writeSlot(
  data: Float32Array,
  offset: number,
  count: number,
  value: ArrayLike<number>,
): void {
  if (count === 1) {
    data[offset] = value[0];
  } else if (count === 4) {
    data[offset] = value[0];
    data[offset + 1] = value[1];
    data[offset + 2] = value[2];
    data[offset + 3] = value[3];
  } else if (count === 3) {
    data[offset] = value[0];
    data[offset + 1] = value[1];
    data[offset + 2] = value[2];
  } else if (count === 2) {
    data[offset] = value[0];
    data[offset + 1] = value[1];
  } else if (count === -9) {
    data[offset] = value[0];
    data[offset + 1] = value[1];
    data[offset + 2] = value[2];
    data[offset + 4] = value[3];
    data[offset + 5] = value[4];
    data[offset + 6] = value[5];
    data[offset + 8] = value[6];
    data[offset + 9] = value[7];
    data[offset + 10] = value[8];
    data[offset + 15] = 1;
  } else {
    data[offset] = value[0];
    data[offset + 1] = value[1];
    data[offset + 2] = value[2];
    data[offset + 3] = value[3];
    data[offset + 4] = value[4];
    data[offset + 5] = value[5];
    data[offset + 6] = value[6];
    data[offset + 7] = value[7];
    data[offset + 8] = value[8];
    data[offset + 9] = value[9];
    data[offset + 10] = value[10];
    data[offset + 11] = value[11];
    data[offset + 12] = value[12];
    data[offset + 13] = value[13];
    data[offset + 14] = value[14];
    data[offset + 15] = value[15];
  }
}

/**
 * Opt-in std140 transport. Scalars and vectors occupy one vec4 lane; matrices
 * occupy four, matching the WebGPU node transport and avoiding vec3 packing
 * ambiguities. A material draw uploads the entire block once.
 */
export class GlNodeUniformBlock {
  readonly byteLength: number;
  readonly #gl: WebglContext;
  readonly #buffer: GlBuffer;
  readonly #data: Float32Array;
  readonly #slots = new Map<string, UniformBlockSlot>();
  readonly #slotList: readonly UniformBlockSlot[];

  constructor(
    gl: WebglContext,
    program: GlProgramHandle,
    uniforms: readonly ShaderUniformReflection[],
  ) {
    if (
      gl.getUniformBlockIndex === undefined ||
      gl.uniformBlockBinding === undefined ||
      gl.bindBufferBase === undefined
    ) {
      throw new FourError(
        "SHADER_COMPILATION_FAILED",
        "Node std140 transport requires WebGL 2 uniform-block entry points.",
      );
    }
    const block = gl.getUniformBlockIndex(program, "FourNodeUniforms");
    if (block === 0xffffffff) {
      throw new FourError(
        "SHADER_COMPILATION_FAILED",
        "Node std140 uniform block is missing from the linked program.",
      );
    }
    let floats = 0;
    const list: UniformBlockSlot[] = [];
    for (let i = 0; i < uniforms.length; i += 1) {
      const uniform = uniforms[i];
      const slot: UniformBlockSlot = {
        name: uniform.name,
        offset: floats,
        count: slotCount(uniform.type),
      };
      this.#slots.set(uniform.name, slot);
      list.push(slot);
      floats += uniform.type === "mat3" || uniform.type === "mat4" ? 16 : 4;
    }
    this.#slotList = list;
    this.#data = new Float32Array(floats);
    this.byteLength = this.#data.byteLength;
    const buffer = gl.createBuffer();
    if (buffer === null)
      throw new FourError(
        "SHADER_COMPILATION_FAILED",
        "Failed to allocate node std140 uniform buffer.",
      );
    this.#gl = gl;
    this.#buffer = buffer;
    try {
      gl.uniformBlockBinding(program, block, BLOCK_BINDING);
      this.upload();
    } catch (error: unknown) {
      gl.deleteBuffer(buffer);
      throw error;
    }
  }

  /** Writes a logical value to its padded lane; unknown names are ignored. */
  set(name: string, value: ArrayLike<number>): boolean {
    const slot = this.#slots.get(name);
    if (slot === undefined) return false;
    writeSlot(this.#data, slot.offset, slot.count, value);
    return true;
  }

  /** Writes all uniforms from a material in reflection order without Map lookups, then uploads. */
  uploadFrom(getUniform: (name: string) => ArrayLike<number>): void {
    const slots = this.#slotList;
    const data = this.#data;
    for (let i = 0, len = slots.length; i < len; i += 1) {
      const slot = slots[i];
      writeSlot(data, slot.offset, slot.count, getUniform(slot.name));
    }
    this.upload();
  }

  /** Writes all uniforms directly from a material object (avoids closure allocation). */
  uploadMaterial(material: {
    getUniform(name: string): ArrayLike<number>;
  }): void {
    const slots = this.#slotList;
    const data = this.#data;
    for (let i = 0, len = slots.length; i < len; i += 1) {
      const slot = slots[i];
      writeSlot(data, slot.offset, slot.count, material.getUniform(slot.name));
    }
    this.upload();
  }

  /** Bind explicitly on every use: another node program may own binding 0. */
  bind(): void {
    this.#gl.bindBufferBase!(UNIFORM_BUFFER, BLOCK_BINDING, this.#buffer);
  }

  upload(): void {
    this.#gl.bindBuffer(UNIFORM_BUFFER, this.#buffer);
    this.#gl.bufferData(UNIFORM_BUFFER, this.#data, DYNAMIC_DRAW);
    this.bind();
  }

  dispose(): void {
    this.#gl.deleteBuffer(this.#buffer);
  }
}
