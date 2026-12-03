/**
 * Three-way comparison for r187's three compute classes: fourJS's WGSL emitters
 * against the pinned r187 `three/tsl` classes and the CPU oracle in
 * `shader-compute-class-expected.mjs` (§1397a).
 *
 * fourJS's compute tier takes trusted WGSL rather than a graph, so the native
 * side here is assembled from the emitter's own text and dispatched through
 * `WebgpuRenderer.compute`: a wrong spelling is a module that fails to compile
 * and a readback of zeros. The words are `u32` in a storage buffer because 5, 9
 * and the successors 6, 10 would clip through a normalized colour target; every
 * buffer starts at zeros, so a dispatch that did nothing cannot match.
 *
 * The challenger rows widen the same three-way structure: the six `RMW` atomic
 * ops and the load/store pair with their *return values*, atomic addresses at
 * index 0 and the last index, a signed (`i32`) operand with a negative value,
 * an `operand` that wraps `u32` arithmetic, and a 64-lane barrier row whose
 * cross-lane read after write only lands with the emitted `workgroupBarrier()`
 * in place.
 */

import { supportsCompute } from "@fourjs/render";
import {
  ShaderAtomicFunctionNode,
  ShaderBarrierNode,
  ShaderComputeElement,
  ShaderWorkgroupInfoNode,
  WebgpuRenderer,
} from "@fourjs/render-webgpu";
import { WebglRenderer } from "@fourjs/render-webgl";
import * as T from "three/webgpu";
import {
  AtomicFunctionNode,
  BarrierNode,
  ComputeNode,
  Fn,
  If,
  StorageBufferAttribute,
  WorkgroupInfoNode,
  int,
  invocationLocalIndex,
  storage,
  uint,
} from "three/tsl";
import {
  ATOMIC_OPS,
  COMPUTE_VALUES,
  atomicEdgeWords,
  atomicOpExpected,
  atomicOverflowWords,
  atomicSignedWords,
  barrierLanesExpected,
  expectedWords,
} from "./shader-compute-class-expected.mjs";

const STORAGE_HEADER = `@group(0) @binding(0) var<storage, read_write> words: array<u32>;`;

const ATOMIC_WORDS_HEADER = `@group(0) @binding(0) var<storage, read_write> words: array<atomic<u32>>;`;
const ATOMIC_I32_HEADER = `@group(0) @binding(0) var<storage, read_write> words: array<atomic<i32>>;`;
const OUT_HEADER = `@group(0) @binding(1) var<storage, read_write> out: array<u32>;`;

/** A kernel whose whole body is one emitted atomic call. */
function atomicKernel(value) {
  const call = new ShaderAtomicFunctionNode(
    "atomicAdd",
    new ShaderComputeElement("words", 1, "u32"),
    value,
  );
  return `@group(0) @binding(0) var<storage, read_write> words: array<atomic<u32>>;
@compute @workgroup_size(1) fn computeMain() {
  ${call.toStack()}
}`;
}

/** A kernel whose order comes from one emitted `storageBarrier()`. */
function barrierKernel(value) {
  const before = new ShaderComputeElement("words", 1, "u32");
  const after = new ShaderComputeElement("words", 0, "u32");
  return `${STORAGE_HEADER}
@compute @workgroup_size(2) fn computeMain(@builtin(local_invocation_index) lane: u32) {
  if (lane == 0u) { ${before.wgsl} = ${String(value)}u; }
  ${new ShaderBarrierNode("storage").toStack()}
  if (lane == 1u) { ${after.wgsl} = ${before.wgsl}; words[2u] = ${before.wgsl} + 1u; }
}`;
}

/** A kernel that hands a value between lanes through one workgroup buffer. */
function workgroupKernel(value, shared) {
  return `${STORAGE_HEADER}
${shared.declaration()}
@compute @workgroup_size(2) fn computeMain(@builtin(local_invocation_index) lane: u32) {
  if (lane == 0u) {
    ${shared.element("lane").wgsl} = ${String(value)}u;
    words[0u] = ${String(value)}u;
  }
  ${new ShaderBarrierNode("workgroup").toStack()}
  if (lane == 1u) {
    words[1u] = ${shared.element(0).wgsl};
    words[2u] = ${shared.element(0).wgsl} + 1u;
  }
}`;
}

/**
 * One atomic-op row's kernel: the emitted call's *return value* flows into
 * `out[0u]`, so the pre-op value is read back beside the mutated word. For
 * `atomicStore` — which returns nothing — the row pairs the emitted store
 * with an emitted `atomicLoad` of the same word.
 */
function opKernel(op, value) {
  const element = new ShaderComputeElement("words", 1, "u32");
  if (op === "atomicStore") {
    const store = new ShaderAtomicFunctionNode("atomicStore", element, value);
    const load = new ShaderAtomicFunctionNode("atomicLoad", element);
    return `${ATOMIC_WORDS_HEADER}
${OUT_HEADER}
@compute @workgroup_size(1) fn computeMain() {
  ${store.toStack()}
  out[0u] = ${load.wgsl};
}`;
  }
  const call = new ShaderAtomicFunctionNode(op, element, value);
  return `${ATOMIC_WORDS_HEADER}
${OUT_HEADER}
@compute @workgroup_size(1) fn computeMain() {
  out[0u] = ${call.wgsl};
}`;
}

/** One edge row's kernel: the emitted `atomicAdd` targets index `0` or `2`. */
function atomicEdgeKernel(index, value) {
  const call = new ShaderAtomicFunctionNode(
    "atomicAdd",
    new ShaderComputeElement("words", index, "u32"),
    value,
  );
  return `${ATOMIC_WORDS_HEADER}
@compute @workgroup_size(1) fn computeMain() {
  ${call.toStack()}
}`;
}

/** The signed row's kernel: an emitted `atomicAdd` with a negative `i32` operand. */
function signedKernel(value) {
  const call = new ShaderAtomicFunctionNode(
    "atomicAdd",
    new ShaderComputeElement("words", 1, "i32"),
    value,
  );
  return `${ATOMIC_I32_HEADER}
@compute @workgroup_size(1) fn computeMain() {
  ${call.toStack()}
}`;
}

/** The overflow row's kernel: an emitted `atomicAdd` of `4294967295u`, which wraps. */
function overflowKernel(value) {
  const call = new ShaderAtomicFunctionNode(
    "atomicAdd",
    new ShaderComputeElement("words", 1, "u32"),
    value,
  );
  return `${ATOMIC_WORDS_HEADER}
@compute @workgroup_size(1) fn computeMain() {
  ${call.toStack()}
}`;
}

/**
 * The 64-lane barrier row's kernel: every lane writes its own workgroup slot,
 * the emitted `workgroupBarrier()` orders the workgroup, then every lane reads
 * the slot of a lane that dispatch order puts *after* it (`63u - lane`) and
 * accumulates it into its own storage slot. The declaration, both element
 * addresses and the barrier are the emitter's own text.
 */
function barrierLanesKernel(value, lanes, tiles) {
  return `${STORAGE_HEADER}
${tiles.declaration()}
@compute @workgroup_size(${String(lanes)}) fn computeMain(@builtin(local_invocation_index) lane: u32) {
  ${tiles.element("lane").wgsl} = ${String(value)}u + lane;
  ${new ShaderBarrierNode("workgroup").toStack()}
  let prev = ${String(lanes - 1)}u - lane;
  words[lane] = words[lane] + ${tiles.element("prev").wgsl};
}`;
}

/** Builds the r187 node for one row, run through `ComputeNode` exactly as the class documents. */
function referenceNode(name, value, attribute) {
  if (name === "AtomicFunctionNode") {
    const cells = storage(attribute, "uint", 3).toAtomic();
    const fn = Fn(() => {
      new AtomicFunctionNode(
        AtomicFunctionNode.ATOMIC_ADD,
        cells.element(uint(1)),
        uint(value),
      ).toStack();
    })();
    const node = new ComputeNode(fn, [1, 1, 1]);
    node.count = 1;
    return node;
  }
  if (name === "BarrierNode") {
    const words = storage(attribute, "uint", 3);
    const fn = Fn(() => {
      If(invocationLocalIndex.equal(uint(0)), () => {
        words.element(uint(1)).assign(uint(value));
      });
      new BarrierNode("storage").toStack();
      If(invocationLocalIndex.equal(uint(1)), () => {
        words.element(uint(0)).assign(words.element(uint(1)));
        words.element(uint(2)).assign(words.element(uint(1)).add(uint(1)));
      });
    })();
    const node = new ComputeNode(fn, [2, 1, 1]);
    node.count = 2;
    return node;
  }
  const words = storage(attribute, "uint", 3);
  const shared = new WorkgroupInfoNode("Workgroup", "uint", 1);
  const fn = Fn(() => {
    If(invocationLocalIndex.equal(uint(0)), () => {
      shared.element(uint(0)).assign(uint(value));
      words.element(uint(0)).assign(uint(value));
    });
    new BarrierNode("workgroup").toStack();
    If(invocationLocalIndex.equal(uint(1)), () => {
      words.element(uint(1)).assign(shared.element(uint(0)));
      words.element(uint(2)).assign(shared.element(uint(0)).add(uint(1)));
    });
  })();
  const node = new ComputeNode(fn, [2, 1, 1]);
  node.count = 2;
  return node;
}

/** The r187 node for one atomic-op row: the call's value lands in `out[0]`. */
function referenceOpNode(op, value, wordsAttribute, outAttribute) {
  const cells = storage(wordsAttribute, "uint", 3).toAtomic();
  const out = storage(outAttribute, "uint", 1);
  const fn = Fn(() => {
    if (op === "atomicStore") {
      new AtomicFunctionNode(
        AtomicFunctionNode.ATOMIC_STORE,
        cells.element(uint(1)),
        uint(value),
      ).toStack();
      out.element(uint(0)).assign(
        new AtomicFunctionNode(
          AtomicFunctionNode.ATOMIC_LOAD,
          cells.element(uint(1)),
          // r187's constructor does not default valueNode; its TSL wrapper
          // passes null explicitly for a load.
          null,
        ),
      );
      return;
    }
    out
      .element(uint(0))
      .assign(
        new AtomicFunctionNode(
          AtomicFunctionNode["ATOMIC_" + op.slice(6).toUpperCase()],
          cells.element(uint(1)),
          uint(value),
        ),
      );
  })();
  const node = new ComputeNode(fn, [1, 1, 1]);
  node.count = 1;
  return node;
}

/** The r187 node for one edge row: `atomicAdd` at index 0 or the last index. */
function referenceEdgeNode(index, value, attribute) {
  const cells = storage(attribute, "uint", 3).toAtomic();
  const fn = Fn(() => {
    new AtomicFunctionNode(
      AtomicFunctionNode.ATOMIC_ADD,
      cells.element(uint(index)),
      uint(value),
    ).toStack();
  })();
  const node = new ComputeNode(fn, [1, 1, 1]);
  node.count = 1;
  return node;
}

/** The r187 node for the signed row: `atomicAdd` with a negative `i32` operand. */
function referenceSignedNode(value, attribute) {
  const cells = storage(attribute, "int", 3).toAtomic();
  const fn = Fn(() => {
    new AtomicFunctionNode(
      AtomicFunctionNode.ATOMIC_ADD,
      cells.element(uint(1)),
      int(value),
    ).toStack();
  })();
  const node = new ComputeNode(fn, [1, 1, 1]);
  node.count = 1;
  return node;
}

/** The r187 node for the 64-lane barrier row, mirrored statement for statement. */
function referenceBarrierLanesNode(value, lanes, attribute) {
  const words = storage(attribute, "uint", lanes);
  const tiles = new WorkgroupInfoNode("Workgroup", "uint", lanes);
  const fn = Fn(() => {
    tiles
      .element(invocationLocalIndex)
      .assign(uint(value).add(invocationLocalIndex));
    new BarrierNode("workgroup").toStack();
    words
      .element(invocationLocalIndex)
      .addAssign(tiles.element(uint(lanes - 1).sub(invocationLocalIndex)));
  })();
  const node = new ComputeNode(fn, [lanes, 1, 1]);
  node.count = lanes;
  return node;
}

/**
 * Runs every row on the WebGPU project: the fourJS emitter's kernel and the
 * r187 class's node, both against the CPU oracle. Each row runs at two
 * operands so it cannot agree by being constant.
 */
window.shaderComputeClassProbe = async () => {
  const native = new WebgpuRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const reference = new T.WebGPURenderer({
    canvas: document.createElement("canvas"),
  });
  await reference.init();
  const rows = [];
  const ops = [];
  const edges = [];
  const signed = [];
  const overflow = [];
  let barrier = null;
  const BARRIER_LANES = 64;
  const BARRIER_REPEATS = 8;
  try {
    for (const name of [
      "AtomicFunctionNode",
      "BarrierNode",
      "WorkgroupInfoNode",
    ]) {
      for (const value of COMPUTE_VALUES) {
        const initial = new Uint32Array(
          name === "AtomicFunctionNode" ? [1, 2, 3] : [0, 0, 0],
        );
        const buffer = native.createComputeBuffer({ data: initial });
        const shared = new ShaderWorkgroupInfoNode("Workgroup", "uint", 1);
        shared.setName("lanes");
        const shader =
          name === "AtomicFunctionNode"
            ? atomicKernel(value)
            : name === "BarrierNode"
              ? barrierKernel(value)
              : workgroupKernel(value, shared);
        native.compute({
          shader,
          workgroups: [1, 1, 1],
          bindings: [buffer],
        });
        const actual = Array.from(
          new Uint32Array(await native.readComputeBuffer(buffer)),
        );

        const attribute = new StorageBufferAttribute(
          new Uint32Array(initial),
          1,
        );
        const node = referenceNode(name, value, attribute);
        reference.compute(node);
        const readback = await reference.getArrayBufferAsync(attribute);

        rows.push({
          name,
          value,
          shader,
          actual,
          reference: Array.from(new Uint32Array(readback)),
          expected: expectedWords(name, value),
        });
        node.dispose();
        buffer.dispose();
      }
    }

    for (const { op, method, initial, operand } of ATOMIC_OPS) {
      const wordsInit = new Uint32Array([0, initial, 0]);
      const words = native.createComputeBuffer({ data: wordsInit });
      const outBuffer = native.createComputeBuffer({ size: 4 });
      const shader = opKernel(op, operand);
      native.compute({
        shader,
        workgroups: [1, 1, 1],
        bindings: [words, outBuffer],
      });
      const actualWords = Array.from(
        new Uint32Array(await native.readComputeBuffer(words)),
      );
      const actualOut = Array.from(
        new Uint32Array(await native.readComputeBuffer(outBuffer)),
      );

      const wordsAttribute = new StorageBufferAttribute(wordsInit, 1);
      const outAttribute = new StorageBufferAttribute(new Uint32Array(1), 1);
      const node = referenceOpNode(op, operand, wordsAttribute, outAttribute);
      reference.compute(node);
      const referenceWords = Array.from(
        new Uint32Array(await reference.getArrayBufferAsync(wordsAttribute)),
      );
      const referenceOut = Array.from(
        new Uint32Array(await reference.getArrayBufferAsync(outAttribute)),
      );

      const expected = atomicOpExpected(op, initial, operand);
      ops.push({
        op,
        method,
        shader,
        words: actualWords,
        out: actualOut,
        reference: referenceWords,
        referenceOut,
        expected: expected.words,
        expectedOut: expected.out,
      });
      node.dispose();
      words.dispose();
      outBuffer.dispose();
    }

    for (const index of [0, 2]) {
      const initial = new Uint32Array([1, 2, 3]);
      const buffer = native.createComputeBuffer({ data: initial });
      const shader = atomicEdgeKernel(index, 5);
      native.compute({ shader, workgroups: [1, 1, 1], bindings: [buffer] });
      const actual = Array.from(
        new Uint32Array(await native.readComputeBuffer(buffer)),
      );
      const attribute = new StorageBufferAttribute(new Uint32Array(initial), 1);
      const node = referenceEdgeNode(index, 5, attribute);
      reference.compute(node);
      const read = await reference.getArrayBufferAsync(attribute);
      edges.push({
        index,
        shader,
        actual,
        reference: Array.from(new Uint32Array(read)),
        expected: atomicEdgeWords(index, 5),
      });
      node.dispose();
      buffer.dispose();
    }

    {
      const initial = new Int32Array([1, -7, 3]);
      const buffer = native.createComputeBuffer({ data: initial });
      const shader = signedKernel(-5);
      native.compute({ shader, workgroups: [1, 1, 1], bindings: [buffer] });
      const actual = Array.from(
        new Int32Array(await native.readComputeBuffer(buffer)),
      );
      const attribute = new StorageBufferAttribute(new Int32Array(initial), 1);
      const node = referenceSignedNode(-5, attribute);
      reference.compute(node);
      const read = await reference.getArrayBufferAsync(attribute);
      signed.push({
        shader,
        actual,
        reference: Array.from(new Int32Array(read)),
        expected: atomicSignedWords(-5),
      });
      node.dispose();
      buffer.dispose();
    }

    {
      const initial = new Uint32Array([1, 2, 3]);
      const buffer = native.createComputeBuffer({ data: initial });
      const shader = overflowKernel(4294967295);
      native.compute({ shader, workgroups: [1, 1, 1], bindings: [buffer] });
      const actual = Array.from(
        new Uint32Array(await native.readComputeBuffer(buffer)),
      );
      const attribute = new StorageBufferAttribute(new Uint32Array(initial), 1);
      const cells = storage(attribute, "uint", 3).toAtomic();
      const fn = Fn(() => {
        new AtomicFunctionNode(
          AtomicFunctionNode.ATOMIC_ADD,
          cells.element(uint(1)),
          uint(4294967295),
        ).toStack();
      })();
      const node = new ComputeNode(fn, [1, 1, 1]);
      node.count = 1;
      reference.compute(node);
      const read = await reference.getArrayBufferAsync(attribute);
      overflow.push({
        shader,
        actual,
        reference: Array.from(new Uint32Array(read)),
        expected: atomicOverflowWords(4294967295),
      });
      node.dispose();
      buffer.dispose();
    }

    {
      const buffer = native.createComputeBuffer({
        data: new Uint32Array(BARRIER_LANES),
      });
      const tiles = new ShaderWorkgroupInfoNode(
        "Workgroup",
        "uint",
        BARRIER_LANES,
      );
      tiles.setName("tiles");
      const shader = barrierLanesKernel(5, BARRIER_LANES, tiles);
      for (let repeat = 0; repeat < BARRIER_REPEATS; repeat += 1)
        native.compute({ shader, workgroups: [1, 1, 1], bindings: [buffer] });
      const actual = Array.from(
        new Uint32Array(await native.readComputeBuffer(buffer)),
      );

      const attribute = new StorageBufferAttribute(
        new Uint32Array(BARRIER_LANES),
        1,
      );
      const node = referenceBarrierLanesNode(5, BARRIER_LANES, attribute);
      for (let repeat = 0; repeat < BARRIER_REPEATS; repeat += 1)
        reference.compute(node);
      const read = await reference.getArrayBufferAsync(attribute);

      barrier = {
        lanes: BARRIER_LANES,
        repeats: BARRIER_REPEATS,
        shader,
        actual,
        reference: Array.from(new Uint32Array(read)),
        expected: barrierLanesExpected(5, BARRIER_LANES, BARRIER_REPEATS),
      };
      node.dispose();
      buffer.dispose();
    }

    return { rows, ops, edges, signed, overflow, barrier };
  } finally {
    native.dispose();
    await reference.dispose();
  }
};

/**
 * The WebGL 2 answer for each class, recorded rather than assumed.
 *
 * fourJS's WebGL 2 backend declares `computeShaders: false` and omits
 * `compute` entirely (§82's presence-is-the-capability rule), so a dispatch
 * call is a `TypeError` naming the absent member. r187's WebGL fallback is
 * *not* uniform: `WorkgroupInfoNode` needs the WGSL builder's
 * `getScopedArray`, so it throws; a barrier is commented out; an atomic call is
 * emitted as GLSL that does not compile, which three reports through
 * `console.error` and then leaves the buffer untouched. The ledger states each
 * of those separately, because only one of the three is a rejection.
 */
window.shaderComputeClassWebglProbe = async () => {
  const native = new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const reference = new T.WebGPURenderer({ forceWebGL: true });
  await reference.init();
  const errors = [];
  const realError = console.error;
  console.error = (...args) => {
    errors.push(args.map(String).join(" "));
    realError(...args);
  };
  const outcome = async (name, value) => {
    const attribute = new StorageBufferAttribute(new Uint32Array(3), 1);
    try {
      const node = referenceNode(name, value, attribute);
      reference.compute(node);
      node.dispose();
      return {
        threw: false,
        message: "",
        words: Array.from(
          new Uint32Array(await reference.getArrayBufferAsync(attribute)),
        ),
      };
    } catch (error) {
      return {
        threw: true,
        message: String(error && "message" in error ? error.message : error),
        words: [],
      };
    }
  };
  const report = { capability: native.capabilities.computeShaders ?? null };
  report.supportsCompute = supportsCompute(native);
  report.hasCompute = "compute" in native;
  try {
    native.compute({ shader: "", workgroups: [1, 1, 1], bindings: [] });
    report.fourJS = { threw: false, message: "" };
  } catch (error) {
    report.fourJS = {
      threw: true,
      message: String(error && "message" in error ? error.message : error),
    };
  }
  report.workgroup = await outcome("WorkgroupInfoNode", COMPUTE_VALUES[0]);
  report.atomic = await outcome("AtomicFunctionNode", COMPUTE_VALUES[0]);
  report.barrier = await outcome("BarrierNode", COMPUTE_VALUES[0]);
  console.error = realError;
  report.errors = errors;
  native.dispose();
  await reference.dispose();
  return report;
};
document.body.dataset.shaderComputeClass = "ready";
