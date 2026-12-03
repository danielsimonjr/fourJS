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
  invocationLocalIndex,
  storage,
  uint,
} from "three/tsl";
import {
  COMPUTE_VALUES,
  expectedWords,
} from "./shader-compute-class-expected.mjs";

const STORAGE_HEADER = `@group(0) @binding(0) var<storage, read_write> words: array<u32>;`;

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
    return rows;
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
