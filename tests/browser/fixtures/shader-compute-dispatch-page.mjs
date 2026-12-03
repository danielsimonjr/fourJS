/**
 * Three-way comparison for r187's three compute-dispatch classes: fourJS's
 * dispatch emitters against the pinned r187 `three/tsl` classes and the CPU
 * oracle in `shader-compute-dispatch-expected.mjs` (§1397b).
 *
 * fourJS's compute tier takes trusted WGSL, so the native side composes each
 * kernel out of the emitters' own text — the `@builtin(...)` parameter, the
 * component reads, the `@compute @workgroup_size(...)` header and the dispatch
 * grid the `ComputeNode` counterpart derives — and dispatches it through
 * `WebgpuRenderer.compute`. A wrong spelling is a module that fails to compile
 * and a readback of zeros; every buffer starts at zeros, so a dispatch that
 * did nothing cannot match. The words are `u32` in integer storage buffers
 * because builtin components and subgroup sums would clip through a
 * normalized colour target.
 *
 * The `SubgroupFunctionNode` rows dispatch only when both devices report the
 * `subgroups` feature; the method-string host check always runs.
 */
import { supportsCompute } from "@fourjs/render";
import {
  ShaderComputeBuiltinNode,
  ShaderComputeNode,
  ShaderSubgroupFunctionNode,
  WebgpuRenderer,
} from "@fourjs/render-webgpu";
import { WebglRenderer } from "@fourjs/render-webgl";
import * as T from "three/webgpu";
import {
  ComputeBuiltinNode,
  ComputeNode,
  Fn,
  StorageBufferAttribute,
  SubgroupFunctionNode,
  instanceIndex,
  invocationLocalIndex,
  select,
  storage,
  uint,
} from "three/tsl";
import {
  BUILTIN_GRIDS,
  BUILTIN_SHAPES,
  COMPUTE_NODE_COUNTS,
  NON_DIVIDING_COUNTS,
  SUBGROUP_VALUES,
  builtinGridExtents,
  builtinGridWords,
  builtinLocalIdWords,
  computeNodeLocalIdWords,
  countBoundedWords,
  subgroupSum,
} from "./shader-compute-dispatch-expected.mjs";

const OUT_HEADER = `@group(0) @binding(0) var<storage, read_write> out: array<u32>;`;
const WORDS_HEADER = `@group(0) @binding(0) var<storage, read_write> words: array<u32>;`;

/** Entry-point parameters for a native compute kernel, including count-guard builtins. */
function computeMainParameters(compute, ...parameters) {
  const merged = [...parameters];
  for (const parameter of compute.countGuardBuiltinParameters()) {
    if (!merged.includes(parameter)) merged.push(parameter);
  }
  return merged;
}

/** The native kernel body, including r187's numeric-count early return when set. */
function computeMainBody(compute) {
  return compute.flowStatements();
}

/** The lane a workgroup-shaped builtin row writes at: the linearized local id. */
function laneExpression(builtin, shape) {
  const [sx, sy = 1] = shape;
  const parts = [builtin.component("x")];
  if (sy !== 1) parts.push(`${builtin.component("y")} * ${String(sx)}u`);
  if (shape[2] !== undefined && shape[2] !== 1)
    parts.push(`${builtin.component("z")} * ${String(sx * sy)}u`);
  return parts.join(" + ");
}

/**
 * One `ComputeBuiltinNode` row's kernel, composed from the emitted parameter
 * and component text. The workgroup is dispatched whole, so the local
 * linearization is the output index.
 */
function builtinShader(shape, count) {
  const builtin = new ShaderComputeBuiltinNode("localId", "uvec3");
  const compute = new ShaderComputeNode(
    [
      `let lane = ${laneExpression(builtin, shape)};`,
      `out[lane * 3u] = ${builtin.component("x")};`,
      `out[lane * 3u + 1u] = ${builtin.component("y")};`,
      `out[lane * 3u + 2u] = ${builtin.component("z")};`,
    ].join("\n  "),
    shape,
  );
  compute.count = count;
  return {
    shader: `${OUT_HEADER}
${compute.workgroupSizeDirective()} fn computeMain(${computeMainParameters(compute, builtin.parameter()).join(", ")}) {
  ${computeMainBody(compute)}
}`,
    workgroups: compute.workgroups(),
    builtin,
    compute,
  };
}

/** One `ComputeNode` row: the header, grid and body all come from the class. */
function computeNodeShader(count, scale, offset) {
  const localId = new ShaderComputeBuiltinNode("localId", "uvec3");
  const globalId = new ShaderComputeBuiltinNode("globalId", "uvec3");
  const expression =
    scale === 1
      ? localId.component("x")
      : `${localId.component("x")} * ${String(scale)}u + ${String(offset)}u`;
  const compute = new ShaderComputeNode(
    `out[instanceIndex] = ${expression};`,
    [8, 1, 1],
  );
  compute.count = count;
  return {
    shader: `${OUT_HEADER}
${compute.workgroupSizeDirective()} fn computeMain(${computeMainParameters(compute, globalId.parameter(), localId.parameter()).join(", ")}) {
  ${computeMainBody(compute)}
}`,
    workgroups: compute.workgroups(),
    compute,
  };
}

/** One subgroup row's kernel: the emitted `subgroupAdd( v )` call reduces. */
function subgroupShader(a, b) {
  const call = new ShaderSubgroupFunctionNode("subgroupAdd", "v");
  return `${call.directive}
${WORDS_HEADER}
@compute @workgroup_size(2) fn computeMain(@builtin(local_invocation_index) lane: u32) {
  let v = select(${String(a)}u, ${String(b)}u, lane == 1u);
  words[lane] = ${call.wgsl()};
}`;
}

/** Builds the r187 node for one `ComputeBuiltinNode` row, through the class. */
function referenceBuiltinNode(shape, count, attribute) {
  const out = storage(attribute, "uint", count * 3);
  const localId = new ComputeBuiltinNode("localId", "uvec3");
  const fn = Fn(() => {
    out.element(instanceIndex.mul(uint(3))).assign(localId.x);
    out.element(instanceIndex.mul(uint(3)).add(uint(1))).assign(localId.y);
    out.element(instanceIndex.mul(uint(3)).add(uint(2))).assign(localId.z);
  })();
  const node = new ComputeNode(fn, shape);
  node.count = count;
  return { node, localId };
}

/**
 * One multi-workgroup builtin row's kernel: the word index is the `x`-fastest
 * global linear position, and the value is the named builtin's `x` component.
 * The four builtins produce four different word series over the same grid —
 * a single-workgroup dispatch cannot tell them apart; this one can.
 *
 * The index builtin is the row's own node when the row *is* `globalId` — a
 * second `@builtin(global_invocation_id)` parameter would repeat the name and
 * the module would not compile.
 */
function builtinGridShader(builtinName, shape, grid) {
  const builtin = new ShaderComputeBuiltinNode(builtinName, "uvec3");
  const index = builtinName === "globalId" ? builtin : globalIdNode();
  const [rowStride, planeStride] = builtinGridExtents(shape, grid);
  const g = (axis) => index.component(axis);
  const position = () => {
    let expression = g("x");
    if ((shape[1] ?? 1) > 1 || (grid[1] ?? 1) > 1)
      expression += ` + ${g("y")} * ${String(rowStride)}u`;
    if ((shape[2] ?? 1) > 1 || (grid[2] ?? 1) > 1)
      expression += ` + ${g("z")} * ${String(planeStride)}u`;
    return expression;
  };
  const compute = new ShaderComputeNode(
    `out[${position()}] = ${builtin.component("x")};`,
    shape,
  );
  compute.dispatchSize = grid;
  const params =
    index === builtin
      ? [builtin.parameter()]
      : [index.parameter(), builtin.parameter()];
  return {
    shader: `${OUT_HEADER}
${compute.workgroupSizeDirective()} fn computeMain(${computeMainParameters(compute, ...params).join(", ")}) {
  ${computeMainBody(compute)}
}`,
    workgroups: compute.workgroups(),
    builtin,
    compute,
  };
}

/** The `globalId` node an index expression reads (one per call). */
function globalIdNode() {
  return new ShaderComputeBuiltinNode("globalId", "uvec3");
}

/** Builds the r187 node for one multi-workgroup builtin row. */
function referenceBuiltinGridNode(builtinName, shape, grid, attribute, words) {
  const out = storage(attribute, "uint", words);
  const builtin = new ComputeBuiltinNode(builtinName, "uvec3");
  const [rowStride, planeStride] = builtinGridExtents(shape, grid);
  const referenceGlobal = new ComputeBuiltinNode("globalId", "uvec3");
  const fn = Fn(() => {
    let position = referenceGlobal.x;
    if ((shape[1] ?? 1) > 1 || (grid[1] ?? 1) > 1)
      position = position.add(referenceGlobal.y.mul(uint(rowStride)));
    if ((shape[2] ?? 1) > 1 || (grid[2] ?? 1) > 1)
      position = position.add(referenceGlobal.z.mul(uint(planeStride)));
    out.element(position).assign(builtin.x);
  })();
  const node = new ComputeNode(fn, shape);
  node.dispatchSize = grid;
  return { node, builtin };
}

/** Builds the r187 node for one `ComputeNode` row: `.count` set as `compute()` does. */
function referenceComputeNode(count, scale, offset, attribute) {
  const out = storage(attribute, "uint", count);
  const localId = new ComputeBuiltinNode("localId", "uvec3");
  const fn = Fn(() => {
    const expression =
      scale === 1 ? localId.x : localId.x.mul(uint(2)).add(uint(1));
    out.element(instanceIndex).assign(expression);
  })();
  const node = new ComputeNode(fn, [8, 1, 1]);
  node.count = count;
  return { node, localId };
}

/** Builds the r187 node for one subgroup row, through the class directly. */
function referenceSubgroupNode(a, b, attribute) {
  const words = storage(attribute, "uint", 2);
  const fn = Fn(() => {
    const v = select(
      invocationLocalIndex.equal(uint(1)),
      uint(a),
      uint(b),
    ).toVar();
    words
      .element(invocationLocalIndex)
      .assign(new SubgroupFunctionNode(SubgroupFunctionNode.SUBGROUP_ADD, v));
  })();
  const node = new ComputeNode(fn, [2, 1, 1]);
  // An explicit dispatch size, the array half of `compute()`'s contract: a
  // numeric count inserts a bounds-check early return, and WGSL refuses a
  // subgroup reduction under possibly non-uniform control flow.
  node.dispatchSize = [1, 1, 1];
  return node;
}

/**
 * Runs every row on the WebGPU project: the fourJS emitters' kernel and the
 * r187 class's node, both against the CPU oracle.
 */
window.shaderComputeDispatchProbe = async () => {
  const native = new WebgpuRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const reference = new T.WebGPURenderer({
    canvas: document.createElement("canvas"),
  });
  await reference.init();
  const builtins = [];
  const computeNodes = [];
  const subgroups = {
    native: native.hasDeviceFeature("subgroups"),
    reference: reference.hasFeature("subgroups"),
    rows: [],
  };
  try {
    for (const { shape, count } of BUILTIN_SHAPES) {
      const buffer = native.createComputeBuffer({ size: count * 3 * 4 });
      const { shader, workgroups, builtin, compute } = builtinShader(
        shape,
        count,
      );
      native.compute({ shader, workgroups, bindings: [buffer] });
      const actual = Array.from(
        new Uint32Array(await native.readComputeBuffer(buffer)),
      );

      const attribute = new StorageBufferAttribute(
        new Uint32Array(count * 3),
        1,
      );
      const { node, localId } = referenceBuiltinNode(shape, count, attribute);
      reference.compute(node);
      const read = await reference.getArrayBufferAsync(attribute);

      builtins.push({
        shape,
        count,
        builtinName: localId.getBuiltinName(),
        nativeBuiltinName: builtin.builtinName,
        shader,
        parameter: builtin.parameter(),
        nativeWorkgroups: workgroups,
        nativeWorkgroupSize: Array.from(compute.workgroupSize),
        referenceWorkgroupSize: Array.from(node.workgroupSize),
        actual,
        reference: Array.from(new Uint32Array(read)),
        expected: builtinLocalIdWords(shape, count),
      });
      node.dispose();
      buffer.dispose();
    }

    for (const { count, scale, offset } of COMPUTE_NODE_COUNTS) {
      const buffer = native.createComputeBuffer({ size: count * 4 });
      const { shader, workgroups, compute } = computeNodeShader(
        count,
        scale,
        offset,
      );
      native.compute({ shader, workgroups, bindings: [buffer] });
      const actual = Array.from(
        new Uint32Array(await native.readComputeBuffer(buffer)),
      );

      const attribute = new StorageBufferAttribute(new Uint32Array(count), 1);
      const { node } = referenceComputeNode(count, scale, offset, attribute);
      reference.compute(node);
      const read = await reference.getArrayBufferAsync(attribute);

      computeNodes.push({
        count,
        scale,
        offset,
        shader,
        directive: compute.workgroupSizeDirective(),
        nativeWorkgroups: workgroups,
        nativeWorkgroupSize: Array.from(compute.workgroupSize),
        referenceWorkgroupSize: Array.from(node.workgroupSize),
        actual,
        reference: Array.from(new Uint32Array(read)),
        expected: computeNodeLocalIdWords(count, 8, scale, offset),
      });
      node.dispose();
      buffer.dispose();
    }

    for (const { shape, grid } of BUILTIN_GRIDS) {
      for (const builtinName of [
        "localId",
        "globalId",
        "workgroupId",
        "numWorkgroups",
      ]) {
        const expected = builtinGridWords(builtinName, shape, grid);
        const buffer = native.createComputeBuffer({
          size: expected.length * 4,
        });
        const { shader, workgroups, builtin, compute } = builtinGridShader(
          builtinName,
          shape,
          grid,
        );
        native.compute({ shader, workgroups, bindings: [buffer] });
        const actual = Array.from(
          new Uint32Array(await native.readComputeBuffer(buffer)),
        );

        const attribute = new StorageBufferAttribute(
          new Uint32Array(expected.length),
          1,
        );
        const { node, builtin: referenceBuiltin } = referenceBuiltinGridNode(
          builtinName,
          shape,
          grid,
          attribute,
          expected.length,
        );
        reference.compute(node);
        const read = await reference.getArrayBufferAsync(attribute);

        builtins.push({
          row: "grid",
          shape,
          grid,
          count: expected.length,
          builtinName: referenceBuiltin.getBuiltinName(),
          nativeBuiltinName: builtin.builtinName,
          shader,
          parameter: builtin.parameter(),
          nativeWorkgroups: workgroups,
          nativeWorkgroupSize: Array.from(compute.workgroupSize),
          referenceWorkgroupSize: Array.from(node.workgroupSize),
          actual,
          reference: Array.from(new Uint32Array(read)),
          expected,
        });
        node.dispose();
        buffer.dispose();
      }
    }

    for (const { count, workgroupX, scale, offset } of NON_DIVIDING_COUNTS) {
      const expected = countBoundedWords(count, workgroupX, scale, offset);
      const buffer = native.createComputeBuffer({ size: expected.length * 4 });
      const gid = new ShaderComputeBuiltinNode("globalId", "uvec3");
      const compute = new ShaderComputeNode(
        `out[instanceIndex] = instanceIndex * ${String(scale)}u + ${String(offset)}u;`,
        [workgroupX, 1, 1],
      );
      compute.count = count;
      const shader = `${OUT_HEADER}
${compute.workgroupSizeDirective()} fn computeMain(${computeMainParameters(compute, gid.parameter()).join(", ")}) {
  ${computeMainBody(compute)}
}`;
      native.compute({
        shader,
        workgroups: compute.workgroups(),
        bindings: [buffer],
      });
      const actual = Array.from(
        new Uint32Array(await native.readComputeBuffer(buffer)),
      );

      const attribute = new StorageBufferAttribute(
        new Uint32Array(expected.length),
        1,
      );
      const out = storage(attribute, "uint", expected.length);
      const referenceGid = new ComputeBuiltinNode("globalId", "uvec3");
      const fn = Fn(() => {
        out
          .element(instanceIndex)
          .assign(referenceGid.x.mul(uint(scale)).add(uint(offset)));
      })();
      const node = new ComputeNode(fn, [workgroupX, 1, 1]);
      node.count = count;
      reference.compute(node);
      const read = await reference.getArrayBufferAsync(attribute);

      computeNodes.push({
        row: "count-bounded",
        count,
        scale,
        offset,
        shader,
        directive: compute.workgroupSizeDirective(),
        nativeWorkgroups: compute.workgroups(),
        nativeWorkgroupSize: Array.from(compute.workgroupSize),
        referenceWorkgroupSize: Array.from(node.workgroupSize),
        actual,
        reference: Array.from(new Uint32Array(read)),
        expected,
      });
      node.dispose();
      buffer.dispose();
    }

    if (subgroups.native && subgroups.reference) {
      for (const [a, b] of SUBGROUP_VALUES) {
        const buffer = native.createComputeBuffer({ size: 2 * 4 });
        const shader = subgroupShader(a, b);
        native.compute({ shader, workgroups: [1, 1, 1], bindings: [buffer] });
        const actual = Array.from(
          new Uint32Array(await native.readComputeBuffer(buffer)),
        );
        const attribute = new StorageBufferAttribute(new Uint32Array(2), 1);
        const node = referenceSubgroupNode(a, b, attribute);
        reference.backend.device.pushErrorScope("validation");
        reference.compute(node);
        const validation = await reference.backend.device.popErrorScope();
        const read = await reference.getArrayBufferAsync(attribute);

        subgroups.rows.push({
          a,
          b,
          shader,
          method: new ShaderSubgroupFunctionNode("subgroupAdd", "v").method,
          error: validation ? validation.message || "validation error" : null,
          actual,
          reference: Array.from(new Uint32Array(read)),
          expected: [subgroupSum(a, b), subgroupSum(a, b)],
        });
        node.dispose();
        buffer.dispose();
      }
    }

    return { builtins, computeNodes, subgroups };
  } finally {
    native.dispose();
    await reference.dispose();
  }
};

/**
 * The WebGL 2 answer for each class, recorded rather than assumed.
 *
 * fourJS's WebGL 2 backend declares `computeShaders: false` and omits
 * `compute` entirely (§82's presence-is-the-capability rule). r187's WebGL
 * fallback dispatches through transform feedback, and its GLSL builder has no
 * `local_invocation_id` declaration and no subgroup functions, so the emitted
 * GLSL does not compile: three reports the shader error and leaves the buffer
 * untouched.
 */
window.shaderComputeDispatchWebglProbe = async () => {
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
  const outcome = async (build) => {
    const attribute = new StorageBufferAttribute(new Uint32Array(24), 1);
    try {
      const { node } = build(attribute);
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
  report.builtin = await outcome((attribute) =>
    referenceBuiltinNode([2, 2, 2], 8, attribute),
  );
  report.computeNode = await outcome((attribute) =>
    referenceComputeNode(8, 1, 0, attribute),
  );
  // The subgroup class on the WebGL 2 fallback: recorded per name, like the
  // other two. The fallback reports no subgroups feature, its GLSL builder
  // emits no subgroup intrinsic, and the buffer stays untouched — but the
  // method string still comes from the class, so the host half of the credit
  // holds on this engine too.
  const subgroupAttribute = new StorageBufferAttribute(new Uint32Array(2), 1);
  const subgroupErrorsBefore = errors.length;
  report.subgroup = await outcome((attribute) => ({
    node: referenceSubgroupNode(3, 4, attribute),
  }));
  report.subgroupMethod = new SubgroupFunctionNode(
    SubgroupFunctionNode.SUBGROUP_ADD,
    uint(1),
  ).method;
  report.subgroupErrors = errors.slice(subgroupErrorsBefore);
  report.refSubgroups = reference.hasFeature("subgroups");
  console.error = realError;
  report.errors = errors;
  native.dispose();
  await reference.dispose();
  return report;
};
document.body.dataset.shaderComputeDispatch = "ready";
