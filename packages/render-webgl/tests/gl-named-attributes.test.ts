import {
  setGeometryAttributeRates,
  setShaderAttributeReferences,
} from "@fourjs/render";
import { Float16BufferAttribute } from "@fourjs/geometry";
import { expect, it, vi } from "vitest";
import type { NodeRenderItem, ShaderCustomAttribute } from "@fourjs/render";
import { bindWebglBufferAttribute } from "../src/external-buffer-attribute.js";
import { GlNamedAttributes } from "../src/gl-named-attributes.js";
import { GL, type WebglContext } from "../src/gl-program.js";
import { drawGeometryRange, type GeometryRecord } from "../src/gl-geometry.js";
import { emitShaderGraphGlsl } from "../src/gl-node-program.js";

const fields: ShaderCustomAttribute[] = [
  { name: "colorData", type: "vec4", rate: "vertex" },
  { name: "offset", type: "vec3", rate: "instance" },
];
function setup() {
  const gl = {
    createVertexArray: vi.fn(() => ({})),
    createBuffer: vi.fn(() => ({})),
    bindVertexArray: vi.fn(),
    bindBuffer: vi.fn(),
    bufferData: vi.fn(),
    enableVertexAttribArray: vi.fn(),
    disableVertexAttribArray: vi.fn(),
    vertexAttribPointer: vi.fn(),
    vertexAttribDivisor: vi.fn(),
    drawArraysInstanced: vi.fn(),
    drawElementsInstanced: vi.fn(),
    deleteBuffer: vi.fn(),
    deleteVertexArray: vi.fn(),
  };
  const tint = {
    rate: "vertex",
    itemSize: 4,
    count: 3,
    normalized: true,
    version: 1,
    array: new Uint8Array(12) as ArrayBufferView,
  };
  const offset = {
    rate: "instance",
    itemSize: 3,
    count: 2,
    normalized: false,
    version: 0,
    array: new Float32Array(6),
  };
  const sources = new Map<string, typeof tint>([
    ["colorData", tint],
    ["offset", offset],
  ]);
  const item = {
    geometry: {
      vertexCount: 3,
      getAttribute: (name: string) => sources.get(name),
    },
    drawCount: 2,
    drawStart: 1,
  } as unknown as NodeRenderItem;
  const record = {
    positionBuffer: {},
    normalBuffer: null,
    uvBuffer: null,
    colorBuffer: {},
    indexBuffer: {},
    mode: 4,
    count: 3,
    indexType: GL.UNSIGNED_SHORT,
  } as unknown as GeometryRecord;
  const create = (inputs = fields) =>
    new GlNamedAttributes(gl as unknown as WebglContext, inputs);
  return { create, gl, item, record, tint, offset, sources };
}
it("emits typed attributes and forwards fragment inputs only", () => {
  const result = emitShaderGraphGlsl({
    domain: "surface",
    nodes: fields.map((f) => ({ kind: "customAttribute", ...f })),
    color: 0,
    positionOffset: 1,
  });
  expect(result.vertex).toContain(
    "layout(location = 4) in vec4 a_named_colorData",
  );
  expect(result.vertex).toContain("= a_named_offset;");
  expect(result.fragment).toContain("in vec4 v_named_colorData;");
  expect(result.fragment).not.toContain("v_named_offset");
});
it("uses native scalar types, strides, divisors and indexed byte offsets", () => {
  const { create, gl, item, record, tint, offset } = setup();
  const binding = create();
  expect(binding.draw(record, item)).toBe(2);
  expect(gl.drawElementsInstanced).toHaveBeenCalledWith(
    4,
    2,
    GL.UNSIGNED_SHORT,
    2,
    2,
  );
  expect(gl.vertexAttribPointer).toHaveBeenCalledWith(
    4,
    4,
    GL.UNSIGNED_BYTE,
    true,
    0,
    0,
  );
  expect(gl.vertexAttribDivisor).toHaveBeenCalledWith(5, 1);
  binding.draw(record, item);
  expect(gl.bufferData).toHaveBeenCalledTimes(2);
  for (const [array, type] of [
    [new Int8Array(12), 0x1400],
    [new Int16Array(12), 0x1402],
    [new Uint16Array(12), 0x1403],
    [new Int32Array(12), 0x1404],
    [new Uint32Array(12), 0x1405],
  ] as const) {
    tint.array = array;
    tint.version++;
    binding.draw({ ...record, indexType: GL.UNSIGNED_INT }, item);
    expect(gl.vertexAttribPointer).toHaveBeenCalledWith(4, 4, type, true, 0, 0);
  }
  offset.count = 0;
  expect(binding.draw(record, item)).toBe(0);
  binding.dispose();
  expect(gl.deleteBuffer).toHaveBeenCalledTimes(2);
  expect(gl.deleteVertexArray).toHaveBeenCalledTimes(1);
});
it("handles nonindexed draws, absent streams, incompatible metadata and allocation refusals", () => {
  const { create, gl, item, record, tint, sources } = setup();
  const binding = create([fields[0]]);
  gl.createVertexArray.mockReturnValueOnce(null as never);
  expect(binding.draw(record, item)).toBe(0);
  gl.createBuffer.mockReturnValueOnce(null as never);
  expect(binding.draw(record, item)).toBe(0);
  expect(
    binding.draw(
      { ...record, indexType: null },
      {
        ...item,
        drawStart: undefined,
        drawCount: undefined,
      },
    ),
  ).toBe(1);
  expect(gl.drawArraysInstanced).toHaveBeenCalledWith(4, 0, 3, 1);
  tint.count = 2;
  expect(binding.draw(record, item)).toBe(0);
  tint.count = 3;
  tint.itemSize = 3;
  expect(binding.draw(record, item)).toBe(0);
  tint.rate = "instance";
  expect(binding.draw(record, item)).toBe(0);
  sources.clear();
  expect(binding.draw(record, item)).toBe(0);
  create().dispose();
});

it("uploads binary16 words directly and expands normalized half-floats once per revision", () => {
  const { create, gl, item, record, sources } = setup(),
    binding = create([fields[0]]);
  for (const normalized of [false, true]) {
    const attribute = new Float16BufferAttribute(
      new Uint16Array(12).fill(0x7800),
      4,
      normalized,
    );
    sources.set("colorData", attribute);
    binding.draw(record, item);
    expect(gl.vertexAttribPointer).toHaveBeenLastCalledWith(
      4,
      4,
      normalized ? GL.FLOAT : GL.HALF_FLOAT,
      false,
      0,
      0,
    );
    expect(gl.bufferData).toHaveBeenLastCalledWith(
      GL.ARRAY_BUFFER,
      normalized ? attribute.toFloat32() : attribute.array,
      GL.STATIC_DRAW,
    );
  }
  binding.dispose();
});

it("keeps the authored tangent stream alongside named inputs on the isolated VAO", () => {
  const { gl, item, record } = setup();
  const b = new GlNamedAttributes(gl as unknown as WebglContext, fields, true);
  for (const tangentBuffer of [null, {}]) {
    expect(b.draw({ ...record, tangentBuffer }, item)).toBe(2);
    if (tangentBuffer)
      expect(gl.vertexAttribPointer).toHaveBeenCalledWith(
        15,
        4,
        GL.FLOAT,
        false,
        0,
        0,
      );
    else expect(gl.enableVertexAttribArray).not.toHaveBeenCalledWith(15);
  }
  b.dispose();
});

it("binds caller-owned vertex and instance buffers and skips an expired handle", () => {
  const { create, gl, item, record } = setup();
  const live = new Set<object>();
  const vertex = {},
    instance = {};
  live.add(vertex);
  live.add(instance);
  let current: object | null = null;
  const context = Object.assign(gl, {
    ARRAY_BUFFER: GL.ARRAY_BUFFER,
    ARRAY_BUFFER_BINDING: 34964,
    BUFFER_SIZE: 34660,
    isBuffer: (value: object) => live.has(value),
    getParameter: () => current,
    getBufferParameter: () => 64,
  });
  gl.bindBuffer.mockImplementation((_target: number, buffer: object | null) => {
    current = buffer;
  });
  const release = bindWebglBufferAttribute(
    context,
    item.geometry,
    "colorData",
    {
      buffer: vertex,
      type: GL.UNSIGNED_BYTE,
      itemSize: 4,
      count: 3,
      normalized: true,
    },
  );
  bindWebglBufferAttribute(context, item.geometry, "offset", {
    buffer: instance,
    type: GL.FLOAT,
    itemSize: 3,
    count: 2,
    rate: "instance",
  });
  const binding = create();
  expect(binding.draw(record, item)).toBe(2);
  expect(gl.vertexAttribDivisor).toHaveBeenCalledWith(4, 0);
  expect(gl.vertexAttribDivisor).toHaveBeenCalledWith(5, 1);
  expect(gl.createBuffer).not.toHaveBeenCalled();
  live.delete(instance);
  expect(binding.draw(record, item)).toBe(0);
  binding.dispose();
  expect(gl.deleteBuffer).not.toHaveBeenCalled();
  release();
});

it("draws missing indexed colors as white and handles authored RGBA", () => {
  const { gl, create, record, item, sources, tint } = setup();
  const binding = create([
    { name: "color1", type: "vec4", rate: "vertex", vertexColor: true },
  ]);
  try {
    expect(binding.draw(record, item)).toBeGreaterThan(0);
    expect(gl.bufferData).toHaveBeenCalledWith(
      GL.ARRAY_BUFFER,
      new Float32Array(12).fill(1),
      GL.STATIC_DRAW,
    );
    sources.set("color1", tint);
    expect(binding.draw(record, item)).toBeGreaterThan(0);
  } finally {
    binding.dispose();
  }
});

it("looks up an explicit stream for the current draw and restores geometry after detaching it", () => {
  const { create, item, record, tint } = setup();
  const drawItem = { ...item, material: {} as NodeRenderItem["material"] };
  const binding = create([fields[0]]);
  try {
    setShaderAttributeReferences(drawItem.material, { colorData: () => null });
    expect(binding.draw(record, drawItem)).toBe(0);
    setShaderAttributeReferences(drawItem.material, {
      colorData: () => tint as never,
    });
    expect(binding.draw(record, drawItem)).toBe(1);
    setShaderAttributeReferences(drawItem.material, null);
    expect(binding.draw(record, drawItem)).toBe(1);
  } finally {
    setShaderAttributeReferences(drawItem.material, null);
    binding.dispose();
  }
});

it("infers only opted-in step rates and restores the vertex stream on the same program", () => {
  const { create, gl, item, record, tint } = setup();
  Object.assign(item, { material: {} });
  const bindings = create();
  tint.rate = "instance";
  expect(bindings.draw(record, item)).toBe(0);
  setGeometryAttributeRates(item.material, new Set(["colorData"]));
  expect(bindings.draw(record, item)).toBe(2);
  expect(gl.vertexAttribDivisor).toHaveBeenCalledWith(4, 1);
  tint.rate = "vertex";
  expect(bindings.draw(record, item)).toBe(2);
  expect(gl.vertexAttribDivisor).toHaveBeenCalledWith(4, 0);
  bindings.dispose();
});

it("submits count and byte offset on repeated fixed surfaces and pauses zero counts", () => {
  const { item, record, gl } = setup();
  const stats = { instances: 0, drawCalls: 0, triangles: 0 };
  const context = gl as unknown as WebglContext;
  const drawRange = { instanceCount: 3 };
  Object.assign(item.geometry, { drawRange });
  drawGeometryRange(context, record, item, stats);
  expect(gl.drawElementsInstanced).toHaveBeenCalledWith(
    4,
    2,
    GL.UNSIGNED_SHORT,
    2,
    3,
  );
  const flat = { ...record, indexType: null };
  drawGeometryRange(context, flat, item, stats);
  expect(gl.drawArraysInstanced).toHaveBeenCalledWith(4, 1, 2, 3);
  drawRange.instanceCount = 0;
  drawGeometryRange(context, flat, item, stats);
  expect(gl.drawArraysInstanced).toHaveBeenCalledTimes(1);
  expect(stats).toEqual({ instances: 6, drawCalls: 2, triangles: 0 });
});
