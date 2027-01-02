import { borrowedWebglField } from "./external-buffer-attribute.js";
import {
  resolveShaderVertexColor,
  resolveShaderAttributeReference,
  usesGeometryAttributeRate,
} from "@fourjs/render";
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

function scalarType(array: Attribute["array"]): number {
  if (array instanceof Float32Array) return GL.FLOAT;
  if (array instanceof Int8Array) return 0x1400;
  if (array instanceof Uint8Array) return GL.UNSIGNED_BYTE;
  if (array instanceof Int16Array) return 0x1402;
  if (array instanceof Uint16Array) return GL.UNSIGNED_SHORT;
  if (array instanceof Int32Array) return 0x1404;
  return GL.UNSIGNED_INT;
}

/** Owns the node program's isolated vertex array and versioned vertex buffers. */
export class GlNamedAttributes {
  readonly #gl: WebglContext & InstanceGlContext;
  readonly #fields: readonly ShaderCustomAttribute[];
  #vao: GlVertexArray | null = null;
  readonly #streams: {
    buffer: GlBuffer;
    source?: WeakRef<Attribute>;
    version?: number;
  }[] = [];

  readonly #tangentFrame: boolean;
  constructor(
    gl: WebglContext,
    fields: readonly ShaderCustomAttribute[],
    tangentFrame = false,
  ) {
    this.#tangentFrame = tangentFrame;
    this.#gl = gl as WebglContext & InstanceGlContext;
    this.#fields = fields;
  }

  /** Draws all complete instances in the geometry interval. */
  draw(record: GeometryRecord, item: NodeRenderItem): number {
    let instances = item.geometry.drawRange?.instanceCount ?? Infinity;
    const inputs: (
      Attribute | NonNullable<ReturnType<typeof borrowedWebglField>>
    )[] = [];
    for (const field of this.#fields) {
      const reference = resolveShaderAttributeReference(item, field.name);
      if (reference === null) return 0;
      const borrowed = reference
        ? undefined
        : borrowedWebglField(item.geometry, this.#gl, field.name);
      if (borrowed && !borrowed.context.isBuffer(borrowed.buffer)) return 0;
      const source =
        reference ??
        borrowed ??
        (field.vertexColor
          ? resolveShaderVertexColor(item.geometry, field.name)
          : item.geometry.getAttribute(field.name));
      if (
        !source ||
        (source.rate !== field.rate &&
          !(
            source.rate === "instance" &&
            usesGeometryAttributeRate(item.material, field.name)
          )) ||
        (source.rate === "vertex" &&
          source.count !== item.geometry.vertexCount) ||
        (source.itemSize !==
          (field.type === "float" ? 1 : Number(field.type.slice(3))) &&
          !(field.vertexColor && source.itemSize === 3))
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
        gl.vertexAttribPointer(
          slot,
          [3, 3, item.geometry.uvs1 ? 4 : 2, 4][slot],
          GL.FLOAT,
          false,
          0,
          0,
        );
      } else gl.disableVertexAttribArray(slot);
    }
    if (this.#tangentFrame && record.tangentBuffer) {
      gl.bindBuffer(GL.ARRAY_BUFFER, record.tangentBuffer);
      gl.enableVertexAttribArray(15);
      gl.vertexAttribPointer(15, 4, GL.FLOAT, false, 0, 0);
    }
    for (const [index, source] of inputs.entries()) {
      if ("buffer" in source) {
        const slot = index + 4;
        gl.bindBuffer(GL.ARRAY_BUFFER, source.buffer);
        gl.enableVertexAttribArray(slot);
        gl.vertexAttribPointer(
          slot,
          source.itemSize,
          source.type,
          source.normalized === true,
          0,
          0,
        );
        gl.vertexAttribDivisor(slot, source.rate === "instance" ? 1 : 0);
        continue;
      }
      let stream = this.#streams[index];
      if (!stream) {
        const buffer = gl.createBuffer();
        if (!buffer) return 0;
        stream = { buffer };
        this.#streams[index] = stream;
      }
      gl.bindBuffer(GL.ARRAY_BUFFER, stream.buffer);
      if (
        stream.source?.deref() !== source ||
        stream.version !== source.version
      ) {
        const ranges =
          stream.source?.deref() === source && stream.version !== undefined
            ? source.uploadRangesSince?.(stream.version)
            : undefined;
        const decoded = source.isFloat16BufferAttribute && source.normalized;
        const version = source.version;
        if (ranges) {
          for (const { start, count } of ranges) {
            if (decoded)
              gl.bufferSubData(
                GL.ARRAY_BUFFER,
                start * 4,
                source.toFloat32(start, count),
                0,
                count,
              );
            else
              gl.bufferSubData(
                GL.ARRAY_BUFFER,
                start * source.array.BYTES_PER_ELEMENT,
                source.array,
                start,
                count,
              );
          }
        } else
          gl.bufferData(
            GL.ARRAY_BUFFER,
            decoded ? source.toFloat32() : source.array,
            source.webglUsage ?? GL.STATIC_DRAW,
          );
        stream.source = new WeakRef(source);
        stream.version = version;
        source.onUpload?.();
      }
      const slot = index + 4;
      gl.enableVertexAttribArray(slot);
      gl.vertexAttribPointer(
        slot,
        source.itemSize,
        source.isFloat16BufferAttribute
          ? source.normalized
            ? GL.FLOAT
            : GL.HALF_FLOAT
          : scalarType(source.array),
        source.normalized && !source.isFloat16BufferAttribute,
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
    for (const stream of this.#streams)
      if (stream) this.#gl.deleteBuffer(stream.buffer);
    if (this.#vao) this.#gl.deleteVertexArray(this.#vao);
  }
}
