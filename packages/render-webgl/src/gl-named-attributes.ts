import type { NodeRenderItem, ShaderCustomAttribute } from "@fourjs/render";
import type { GeometryRecord } from "./gl-geometry.js";
import {
  GL,
  type GlBuffer,
  type GlVertexArray,
  type WebglContext,
} from "./gl-program.js";
import type { InstanceGlContext } from "./gl-batch.js";

type Attribute = NonNullable<
  ReturnType<NodeRenderItem["geometry"]["getAttribute"]>
>;

/** Owns the node program's isolated vertex array and versioned vertex buffers. */
export class GlNamedAttributes {
  readonly #gl: WebglContext & InstanceGlContext;
  readonly #fields: readonly ShaderCustomAttribute[];
  #vao: GlVertexArray | null = null;
  readonly #streams: {
    buffer: GlBuffer;
    source?: Attribute;
    version?: number;
  }[] = [];

  constructor(gl: WebglContext, fields: readonly ShaderCustomAttribute[]) {
    this.#gl = gl as WebglContext & InstanceGlContext;
    this.#fields = fields;
  }

  /** Draws all complete instances in the geometry interval. */
  draw(record: GeometryRecord, item: NodeRenderItem): number {
    let instances = Infinity;
    const inputs: Attribute[] = [];
    for (const field of this.#fields) {
      const source = item.geometry.getAttribute(field.name);
      if (
        !source ||
        source.rate !== field.rate ||
        source.itemSize !==
          (field.type === "float" ? 1 : Number(field.type.slice(3)))
      )
        return 0;
      if (source.rate === "instance")
        instances = Math.min(instances, source.count);
      inputs.push(source);
    }
    if (instances === 0) return 0;
    if (instances === Infinity) instances = 1;
    const gl = this.#gl;
    this.#vao ??= gl.createVertexArray();
    if (!this.#vao) return 0;
    gl.bindVertexArray(this.#vao);
    const builtins = [
      record.positionBuffer,
      record.normalBuffer,
      record.uvBuffer,
      record.colorBuffer,
    ];
    for (const [slot, buffer] of builtins.entries()) {
      if (buffer) {
        gl.bindBuffer(GL.ARRAY_BUFFER, buffer);
        gl.enableVertexAttribArray(slot);
        gl.vertexAttribPointer(slot, [3, 3, 2, 4][slot], GL.FLOAT, false, 0, 0);
      } else gl.disableVertexAttribArray(slot);
    }
    for (const [index, source] of inputs.entries()) {
      let stream = this.#streams[index];
      if (!stream) {
        const buffer = gl.createBuffer();
        if (!buffer) return 0;
        stream = { buffer };
        this.#streams[index] = stream;
      }
      gl.bindBuffer(GL.ARRAY_BUFFER, stream.buffer);
      if (stream.source !== source || stream.version !== source.version) {
        gl.bufferData(GL.ARRAY_BUFFER, source.array, GL.STATIC_DRAW);
        stream.source = source;
        stream.version = source.version;
      }
      const array = source.array;
      const type =
        array instanceof Float32Array
          ? GL.FLOAT
          : array instanceof Int8Array
            ? 0x1400
            : array instanceof Uint8Array
              ? GL.UNSIGNED_BYTE
              : array instanceof Int16Array
                ? 0x1402
                : array instanceof Uint16Array
                  ? GL.UNSIGNED_SHORT
                  : array instanceof Int32Array
                    ? 0x1404
                    : GL.UNSIGNED_INT;
      const slot = index + 4;
      gl.enableVertexAttribArray(slot);
      gl.vertexAttribPointer(
        slot,
        source.itemSize,
        type,
        source.normalized,
        0,
        0,
      );
      gl.vertexAttribDivisor(slot, source.rate === "instance" ? 1 : 0);
    }
    gl.bindBuffer(GL.ELEMENT_ARRAY_BUFFER, record.indexBuffer);
    const start = item.drawStart ?? 0,
      count = item.drawCount ?? record.count;
    if (record.indexType === null)
      gl.drawArraysInstanced(record.mode, start, count, instances);
    else
      gl.drawElementsInstanced(
        record.mode,
        count,
        record.indexType,
        start * (record.indexType === GL.UNSIGNED_SHORT ? 2 : 4),
        instances,
      );
    return instances;
  }

  /** Releases the program's private geometry bindings. */
  dispose(): void {
    for (const { buffer } of this.#streams) this.#gl.deleteBuffer(buffer);
    if (this.#vao) this.#gl.deleteVertexArray(this.#vao);
  }
}
