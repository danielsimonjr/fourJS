import {
  variableCases,
  threeVariableSample,
  nativeVariableSample,
} from "./shader-variable-cases.mjs";
import { integerOperatorCases } from "./integer-operator-cases.mjs";
import {
  bitAnd,
  bitNot,
  bitOr,
  bitXor,
  shiftLeft,
  shiftRight,
  hash,
} from "three/tsl";
const integerOps = {
  bitAnd,
  bitNot,
  bitOr,
  bitXor,
  shiftLeft,
  shiftRight,
  hash,
};
import { NodeMaterialBuilder } from "@fourjs/materials";
import { planeGeometry } from "@fourjs/geometry";
import { Mesh, RenderTarget } from "@fourjs/render";
import {
  WebglRenderer,
  registerNodeMaterialPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";
import {
  OrthographicCamera,
  Scene,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import * as Three from "three/webgpu";
import {
  float,
  uniform,
  bitcast,
  floatBitsToUint,
  floatBitsToInt,
  uintBitsToFloat,
  intBitsToFloat,
  uint,
  vec2,
  vec4,
  ivec4,
  uvec4,
  int,
  ivec2,
  ivec3,
  uvec2,
  uvec3,
  vec3,
  packHalf2x16,
  packSnorm2x16,
  packUnorm2x16,
  packSnorm4x8,
  packUnorm4x8,
  pack4xI8,
  pack4xU8,
  pack4xI8Clamp,
  pack4xU8Clamp,
  unpackHalf2x16,
  unpackSnorm2x16,
  unpackUnorm2x16,
  unpackSnorm4x8,
  unpackUnorm4x8,
  unpack4xI8,
  unpack4xU8,
  dot4I8Packed,
  dot4U8Packed,
  countOneBits,
  countLeadingZeros,
  countTrailingZeros,
} from "three/tsl";

const bitcastNodes = {
  floatBitsToUint,
  floatBitsToInt,
  uintBitsToFloat,
  intBitsToFloat,
};
const valueNodes = {
  float,
  uint,
  vec2,
  vec4,
  ivec4,
  uvec4,
  int,
  ivec2,
  ivec3,
  uvec2,
  uvec3,
  vec3,
};
const packedNodes = {
  packHalf2x16,
  packSnorm2x16,
  packUnorm2x16,
  packSnorm4x8,
  packUnorm4x8,
  pack4xI8,
  pack4xU8,
  pack4xI8Clamp,
  pack4xU8Clamp,
  unpackHalf2x16,
  unpackSnorm2x16,
  unpackUnorm2x16,
  unpackSnorm4x8,
  unpackUnorm4x8,
  unpack4xI8,
  unpack4xU8,
  dot4I8Packed,
  dot4U8Packed,
};
const countNodes = { countOneBits, countLeadingZeros, countTrailingZeros };

// Each RGBA8 channel carries one complete byte, least significant first.
// The independent CPU words also detect matching pack/unpack lane permutations.
const packs = [
  ["packHalf2x16", "vec2", [-2, 1.5], 0x3e00c000],
  ["packSnorm2x16", "vec2", [-2, 0.25], 0x20008001],
  ["packUnorm2x16", "vec2", [0.25, 2], 0xffff4000],
  ["packSnorm4x8", "vec4", [-2, -0.25, 0.5, 1], 0x7f40e081],
  ["packUnorm4x8", "vec4", [-1, 0.25, 0.75, 2], 0xffbf4000],
  ["pack4xI8", "ivec4", [-129, 255, -1, 128], 0x80ffff7f],
  ["pack4xU8", "uvec4", [256, 257, 127, 511], 0xff7f0100],
  ["pack4xI8Clamp", "ivec4", [-129, 255, -1, 128], 0x7fff7f80],
  ["pack4xU8Clamp", "uvec4", [256, 257, 127, 511], 0xff7fffff],
];
const unpackWords = [
  ["unpackHalf2x16", 0xba003800], // 0.5, -0.75
  ["unpackSnorm2x16", 0x7a129ba7],
  ["unpackUnorm2x16", 0xff128ca7],
  ["unpackSnorm4x8", 0x7af49ba7],
  ["unpackUnorm4x8", 0xfe749ba7],
  ["unpack4xI8", 0x80ff7e19],
  ["unpack4xU8", 0x80ff7e19],
];

function cases(a) {
  const bytes = (word) => a.float4(a.op("unpack4xU8", word));
  const out = packs.map(([name, type, v, expected]) => [
    name,
    bytes(a.op(name, a.value(type, v))),
    expected,
  ]);
  for (const [name, word] of unpackWords) {
    const lanes = a.op(name, a.value("uint", word));
    let rgba,
      expected = word;
    if (name === "unpack4xI8") {
      rgba = a.add(a.float4(lanes, true), 128);
      expected = (word ^ 0x80808080) >>> 0;
    } else if (name === "unpack4xU8") {
      rgba = a.float4(lanes);
    } else {
      rgba = bytes(a.op(name.slice(2), lanes));
    }
    out.push([name, rgba, expected]);
  }
  for (const signed of [false, true]) {
    const op = signed ? "dot4I8Packed" : "dot4U8Packed";
    const x = 0xf5ed73a7,
      y = 0x82f18709;
    const lane = (byte) => (signed && byte >= 128 ? byte - 256 : byte);
    const dot = [0, 8, 16, 24].reduce(
      (r, n) => r + lane((x >>> n) & 255) * lane((y >>> n) & 255),
      0,
    );
    // Offset the signed result into the positive range before splitting into bytes.
    const result = a.add(
      a.scalar(a.op(op, a.value("uint", x), a.value("uint", y)), signed),
      signed ? 65536 : 0,
    );
    out.push([
      op,
      a.vec4(...[1, 256, 65536].map((k) => a.byte(result, k)), 0),
      dot + (signed ? 65536 : 0),
    ]);
  }
  return out;
}
function bitcountCases(a) {
  const out = [];
  for (const [type, values] of [
    ["uint", [0x80000000]],
    ["int", [-1]],
    ["ivec2", [-2147483648, 0]],
    ["uvec2", [0xffffffff, 1]],
    ["ivec3", [-8, 0, 0x7fffffff]],
    ["uvec3", [0, 0xaaaaaaaa, 16]],
    ["ivec4", [-1, 0, -2, 0x40001000]],
    ["uvec4", [0xff000000, 7, 0, 0xf0f00000]],
  ]) {
    for (const name of [
      "countLeadingZeros",
      "countTrailingZeros",
      "countOneBits",
    ]) {
      const lanes = values.map((v) => {
        if (name === "countLeadingZeros") return Math.clz32(v);
        if (name === "countTrailingZeros")
          return v === 0 ? 32 : 31 - Math.clz32(v & -v);
        return (v >>> 0).toString(2).replaceAll("0", "").length;
      });
      const expected = lanes.reduce(
        (word, count, n) => word | (count << (n * 8)),
        0,
      );
      const input = a.value(type, values.length === 1 ? values[0] : values);
      const counted = a.count(name, input);
      const floats = a.floatLanes(type, counted);
      out.push([
        name + " " + type,
        a.vec4(floats, ...Array(4 - lanes.length).fill(0)),
        expected,
      ]);
    }
  }
  return out;
}

function bitcastCases(a) {
  const rows = [];
  const bytes = (word) => a.float4(a.op("unpack4xU8", word));
  for (const [op, type] of [
    ["floatBitsToInt", "int"],
    ["floatBitsToUint", "uint"],
  ]) {
    const bits = a.bits(op, a.runtimeWord(), type);
    const word = type === "uint" ? bits : a.bits("bitcast", bits, "uint");
    const input = type === "uint" ? -0.625 : -1.234375;
    rows.push([
      op,
      bytes(word),
      type === "uint" ? 0xbf200000 : 0xbf9e0000,
      input,
    ]);
  }
  const vectorWords = new Uint32Array([
    0x3f800031, 0xbf80007a, 0x4020008f, 0xc03800ac,
  ]);
  const values = a.value(
    "vec4",
    Array.from(new Float32Array(vectorWords.buffer)),
  );
  for (const [op, type, pack] of [
    ["floatBitsToInt", "ivec4", "pack4xI8"],
    ["floatBitsToUint", "uvec4", "pack4xU8"],
  ]) {
    const lanes = a.bits(op, values, type);
    rows.push([op + " vec4", bytes(a.op(pack, lanes)), 0xac8f7a31]);
  }
  // Exercise both signedness conversions with the sign bit and the low byte set.
  const high = a.value("uint", 0xfedcba97);
  const signed = a.bits("bitcast", high, "int");
  rows.push([
    "uint to int to uint",
    bytes(a.bits("bitcast", signed, "uint")),
    0xfedcba97,
  ]);
  for (const width of [1, 2, 3, 4]) {
    const values = [-31, 3, 94, -107].slice(0, width);
    const words = new Uint32Array(new Float32Array(values).buffer);
    const expected = values.reduce((w, v, i) => w | ((v + 128) << (8 * i)), 0);
    for (const unsigned of [true, false]) {
      const op = unsigned ? "uintBitsToFloat" : "intBitsToFloat";
      const type =
        width === 1
          ? unsigned
            ? "uint"
            : "int"
          : (unsigned ? "uvec" : "ivec") + width;
      const ints = unsigned ? words : new Int32Array(words.buffer);
      const input = a.value(type, width === 1 ? ints[0] : Array.from(ints));
      const vector = a.bits(op, input, width === 1 ? "float" : "vec" + width);
      rows.push([
        op + " " + type,
        a.vec4(a.add(vector, 128), ...Array(4 - width).fill(0)),
        expected,
      ]);
    }
  }
  return rows;
}

function componentCases(a) {
  const source = a.value("vec4", [11, 29, 67, 151]);
  const rows = [];
  for (const [i, component] of Three.vectorComponents.entries()) {
    const bytes = [11, 29, 67, 151];
    bytes[i] = 201;
    rows.push([
      component,
      a.replace(source, component, a.value("float", 201)),
      bytes.reduce((word, b, k) => word | (b << (k * 8)), 0),
    ]);
  }
  rows.push([
    "yz",
    a.replace(source, "yz", a.value("vec2", [43, 89])),
    0x97592b0b,
  ]);
  // Swap two separated lanes while reading both original values.
  rows.push(["wx", a.swapEnds(source), 0x0b431d97]);
  return rows;
}

window.packedWords = async (gpu, mode = "packed") => {
  const makeCases = {
    variables: (a) => variableCases(a.variableSample),
    packed: cases,
    components: componentCases,
    count: bitcountCases,
    bitcast: bitcastCases,
    operators: integerOperatorCases,
  }[mode];
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const ref = new Three.WebGPURenderer({
    canvas: document.createElement("canvas"),
    forceWebGL: !gpu,
  });
  const plane = planeGeometry({ width: 2, height: 2 }),
    rp = new Three.PlaneGeometry(2, 2);
  const rt = new RenderTarget({ width: 2, height: 2 }),
    tr = new Three.RenderTarget(2, 2);
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    top: 1,
    bottom: -1,
    near: 0.1,
    far: 10,
  });
  const rc = new Three.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  rc.position.z = camera.position.z = 2;
  const results = [];
  try {
    await native.initialize({ canvas: document.createElement("canvas") });
    await ref.init();
    native.resize(2, 2);
    const runtimeWord = uniform(0);
    const refCases = makeCases({
      variableSample: (op, type) => threeVariableSample(runtimeWord, op, type),
      replace: (source, pattern, value) =>
        source["set" + pattern.toUpperCase()](value),
      swapEnds: (source) => source.setW(source.x).setX(source.w),
      // Keep high-bit shifts out of WGSL constant-expression evaluation.
      word: (n) => uniform(n, "uint"),
      // Three's WGSL generator requires an explicit four-lane shift count.
      broadcastCount: (n) => uvec4(n),
      integerOp: (name, ...args) => integerOps[name](...args),
      scale: (x, n) => x.mul(n),
      runtimeWord: () => runtimeWord,
      bits: (op, x, target) =>
        op === "bitcast" ? bitcast(x, target) : bitcastNodes[op](x),
      count: (op, x) => countNodes[op](x),
      floatLanes: (type, value) =>
        (type.endsWith("int") ? float : valueNodes[type.slice(1)])(value),
      value: (t, v) => valueNodes[t](...(Array.isArray(v) ? v : [v])),
      op: (op, ...inputs) => packedNodes[op](...inputs),
      float4: (v) => vec4(v),
      add: (x, y) => x.add(y),
      scalar: (v) => float(v),
      byte: (x, k) => x.div(k).floor().mod(256),
      vec4,
    });
    const b = new NodeMaterialBuilder();
    const nativeCases = makeCases({
      variableSample: (op, type) =>
        nativeVariableSample(b, b.uniform("runtimeWord", "float"), op, type),
      replace: (source, pattern, value) =>
        source.withComponents(pattern, value),
      swapEnds: (source) => source.withComponents("wx", source.swizzle("xw")),
      word: (n) => b.integer("uint", n),
      broadcastCount: (n) => b.integer("uint", n),
      integerOp: (name, x, ...args) => x[name](...args),
      scale: (x, n) => x.multiply(n),
      runtimeWord: () => b.uniform("runtimeWord", "float"),
      bits: (_, x, type) => b.bitcast(x, type),
      count: (op, x) => x[op](),
      floatLanes: (type, value) => b.packed(type + "ToFloat", value),
      value: (t, v) =>
        t === "float" || t.startsWith("vec") ? b.constant(v) : b.integer(t, v),
      op: (op, ...inputs) => b.packed(op, ...inputs),
      float4: (v, signed) =>
        b.packed(signed ? "ivec4ToFloat" : "uvec4ToFloat", v),
      add: (x, y) => x.add(y),
      scalar: (x, signed) => b.packed(signed ? "intToFloat" : "uintToFloat", x),
      byte: (x, k) => x.divide(k).floor().mod(256),
      vec4: (...v) => (v.length === 1 ? v[0] : b.vec4(...v)),
    });
    for (const [
      i,
      [name, oracle, expected, uniformValue],
    ] of refCases.entries()) {
      const [, node] = nativeCases[i];
      b.output.color = node.divide(255);
      const material = b.build(),
        rm = new Three.MeshBasicNodeMaterial();
      try {
        if (uniformValue !== undefined) {
          runtimeWord.value = uniformValue;
          material.setUniform("runtimeWord", uniformValue);
        }
        rm.fragmentNode = oracle.div(255);
        const scene = new Scene(),
          rs = new Three.Scene();
        scene.add(new Mesh(plane, material), camera);
        rs.add(new Three.Mesh(rp, rm));
        resolveWorldTransforms(scene);
        native.render(scene, [createFullscreenViewport(camera)], undefined, rt);
        ref.setRenderTarget(tr);
        ref.render(rs, rc);
        const pixel = new Uint8Array(await native.readPixels(rt));
        const sample = await ref.readRenderTargetPixelsAsync(tr, 0, 0, 1, 1);
        results.push({
          name,
          expected: [0, 8, 16, 24].map((s) => (expected >>> s) & 255),
          actual: Array.from(pixel.subarray(0, 4)),
          reference: Array.from(sample).slice(0, 4),
        });
      } finally {
        material.dispose();
        rm.dispose();
      }
    }
    return results;
  } finally {
    native.dispose();
    await ref.dispose();
    plane.dispose();
    rp.dispose();
    rt.dispose();
    tr.dispose();
  }
};
document.body.dataset.packedShader = "ready";
