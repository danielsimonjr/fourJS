/**
 * Three-way comparison for r187's three compute-dispatch classes: fourJS's
 * dispatch emitters against the words recorded from the r187 `three/tsl`
 * classes and the CPU oracle in `shader-compute-dispatch-expected.mjs` (§1397b).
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
 * The `SubgroupFunctionNode` rows dispatch only when the device reports the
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

import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/shader-compute-dispatch-page.json" with { type: "json" };
const recorded = recordedPage(recording);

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

/**
 * Runs every row on the WebGPU project: the fourJS emitters' kernel, beside
 * the recorded r187 words and the CPU oracle.
 */
window.shaderComputeDispatchProbe = async () => {
  const native = new WebgpuRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const builtins = [];
  const computeNodes = [];
  const r187 = recorded.inOrder("webgpu");
  const subgroups = {
    native: native.hasDeviceFeature("subgroups"),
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

      const upstream = r187("local id");

      builtins.push({
        shape,
        count,
        builtinName: upstream.name,
        nativeBuiltinName: builtin.builtinName,
        shader,
        parameter: builtin.parameter(),
        nativeWorkgroups: workgroups,
        nativeWorkgroupSize: Array.from(compute.workgroupSize),
        referenceWorkgroupSize: upstream.workgroupSize,
        actual,
        reference: upstream.words,
        expected: builtinLocalIdWords(shape, count),
      });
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

      const upstream = r187("count");

      computeNodes.push({
        count,
        scale,
        offset,
        shader,
        directive: compute.workgroupSizeDirective(),
        nativeWorkgroups: workgroups,
        nativeWorkgroupSize: Array.from(compute.workgroupSize),
        referenceWorkgroupSize: upstream.workgroupSize,
        actual,
        reference: upstream.words,
        expected: computeNodeLocalIdWords(count, 8, scale, offset),
      });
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

        const upstream = r187("grid");

        builtins.push({
          row: "grid",
          shape,
          grid,
          count: expected.length,
          builtinName: upstream.name,
          nativeBuiltinName: builtin.builtinName,
          shader,
          parameter: builtin.parameter(),
          nativeWorkgroups: workgroups,
          nativeWorkgroupSize: Array.from(compute.workgroupSize),
          referenceWorkgroupSize: upstream.workgroupSize,
          actual,
          reference: upstream.words,
          expected,
        });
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

      const upstream = r187("bounded count");

      computeNodes.push({
        row: "count-bounded",
        count,
        scale,
        offset,
        shader,
        directive: compute.workgroupSizeDirective(),
        nativeWorkgroups: compute.workgroups(),
        nativeWorkgroupSize: Array.from(compute.workgroupSize),
        referenceWorkgroupSize: upstream.workgroupSize,
        actual,
        reference: upstream.words,
        expected,
      });
      buffer.dispose();
    }

    if (subgroups.native) {
      for (const [a, b] of SUBGROUP_VALUES) {
        const buffer = native.createComputeBuffer({ size: 2 * 4 });
        const shader = subgroupShader(a, b);
        native.compute({ shader, workgroups: [1, 1, 1], bindings: [buffer] });
        const actual = Array.from(
          new Uint32Array(await native.readComputeBuffer(buffer)),
        );
        const upstream = r187("subgroup");

        subgroups.rows.push({
          a,
          b,
          shader,
          method: new ShaderSubgroupFunctionNode("subgroupAdd", "v").method,
          actual,
          reference: upstream.words,
          expected: [subgroupSum(a, b), subgroupSum(a, b)],
        });
        buffer.dispose();
      }
    }

    return { builtins, computeNodes, subgroups };
  } finally {
    native.dispose();
  }
};

/**
 * The WebGL 2 answer: fourJS's WebGL 2 backend declares
 * `computeShaders: false` and omits `compute` entirely (§82's
 * presence-is-the-capability rule).
 *
 * three r187 has no result to compare with. Its WebGL fallback declares no
 * `local_invocation_id` and no subgroup functions, so these three classes emit
 * GLSL that does not compile, and the buffer stays untouched.
 */
window.shaderComputeDispatchWebglProbe = async () => {
  const native = new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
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
  native.dispose();
  return report;
};
document.body.dataset.shaderComputeDispatch = "ready";
