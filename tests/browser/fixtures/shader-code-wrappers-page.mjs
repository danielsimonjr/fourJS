/**
 * `Fn` and `time` comparisons with recorded r187 rows on WebGL2 and WebGPU.
 *
 * `Fn` rows draw a function body's value against r187's `Fn` factory and the
 * values in `shader-code-wrappers-expected.mjs`. `time` rows render one frame
 * per measured step of an explicitly advanced clock and read the accumulated
 * seconds. r187 was driven through the same schedule: its `time` is
 * `frame.time`, not `performance.now`, so a wall-clock reading cannot satisfy it.
 */
import { planeGeometry } from "@fourjs/geometry";
import {
  NodeMaterialBuilder,
  SHADER_TIME_UNIFORM,
  ShaderFrameClock,
  shaderTslFn,
  shaderTime,
} from "@fourjs/materials";
import {
  Mesh,
  RenderTarget,
  setShaderDrawHooks,
  withShaderFrame,
} from "@fourjs/render";
import {
  registerNodeMaterialPipeline,
  WebglRenderer,
} from "@fourjs/render-webgl";
import {
  registerWebgpuNodeMaterialPipeline,
  WebgpuRenderer,
} from "@fourjs/render-webgpu";
import {
  createFullscreenViewport,
  OrthographicCamera,
  Scene,
  resolveWorldTransforms,
} from "@fourjs/scene";
import {
  FN_DEFAULT,
  FN_INPUTS,
  FN_KINDS,
  FN_LAYOUT_DEFAULT,
  TIME_STEPS,
  expectedFnRow,
  expectedFrozenTimeRow,
  expectedTimeRow,
  expectedTwoRendersTimeRow,
} from "./shader-code-wrappers-expected.mjs";

import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/shader-code-wrappers-page.json" with { type: "json" };

const r187 = recordedPage(recording);

/**
 * Clear colour, also of the recorded r187 rows. Every row writes lanes strictly inside
 * (0.15, 1.2) and every clear lane is at most 0.15, so a row that failed to
 * draw reads back as this constant on both renderers and the spec's off-clear
 * check fails instead of agreeing.
 */
const CLEAR = [0.05, 0.1, 0.15, 1];

/** One column per input case, so a row varies across its target. */
const COLUMNS = FN_INPUTS.length;

/**
 * The `Fn` rows. `native` builds the body with fourJS graph operations and reads
 * the column through one live uniform, as the recorded r187 rows did, so a row
 * cannot be folded to a constant at build time.
 */
const fnRows = [
  {
    kind: "Fn",
    native: (b, x) => shaderTslFn(b, ({ x }) => x.add(0.25))(x),
  },
  {
    kind: "Fn array parameters",
    native: (b, x) => shaderTslFn(b, ([x]) => x.multiply(2).subtract(0.25))(x),
  },
  {
    kind: "Fn layout object",
    native: (b, x) =>
      shaderTslFn(b, ({ x }) => x.multiply(3).add(0.125), {
        x: "float",
        return: "float",
      })(x),
  },
  {
    kind: "Fn layout string",
    native: (b, x) => shaderTslFn(b, ({ x }) => x.subtract(0.375), "float")(x),
  },
  {
    kind: "Fn default omitted",
    // The body's default only takes effect when the call omits the argument,
    // which is what makes this row differ from the next one.
    native: (b, live) => shaderTslFn(b, ({ x = live }) => x.add(0.25))(),
  },
  {
    kind: "Fn default supplied",
    native: (b, live) =>
      shaderTslFn(b, ({ x = live }) => x.add(0.25))(
        b.uniform("input", "float"),
      ),
  },
  {
    kind: "Fn named arguments",
    native: (b, x) =>
      shaderTslFn(b, ({ x }) => x.multiply(0.5).add(0.125))({ x }),
  },
  {
    kind: "Fn layout default omitted",
    // r187 completes a missing layout input with the body's destructuring
    // default, resolved once per function; fourJS leaves the name unset so the
    // body's default applies the same way.
    native: (b, _live) => {
      const layoutDefault = b.constant(FN_LAYOUT_DEFAULT);
      return shaderTslFn(b, ({ x = layoutDefault }) => x.add(0.25), {
        x: "float",
        return: "float",
      })();
    },
  },
  {
    kind: "Fn layout wrong input type",
    // r187 builds the call's input with the declared parameter type, so a
    // float argument into a vec2 parameter splats and the body still reads
    // lane 0; fourJS splats the float the same way before the layout type check.
    native: (b, x) =>
      shaderTslFn(b, ({ x: vector }) => vector.swizzle("x"), {
        x: "vec2",
        return: "float",
      })(x),
  },
  {
    kind: "Fn layout extra argument",
    // r187's function call binds only the declared inputs and never reads the
    // extra record key; fourJS ignores undeclared record keys the same way.
    native: (b, x) =>
      shaderTslFn(b, ({ x }) => x.add(0.5), { x: "float", return: "float" })({
        x,
        y: 3,
      }),
  },
];

/** Pads one `Fn` row with its input, so the row moves with the column too. */
function fnVec4(builder, value) {
  return builder.vec4(value, builder.uniform("input", "float"), 0.5, 0.25);
}

async function runFnRows(native, geometry, target, reference) {
  const scene = new Scene();
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    bottom: -1,
    top: 1,
    near: 0.1,
    far: 10,
  });
  camera.position.z = 2;
  scene.add(camera);
  const rows = [];
  for (const [index, row] of fnRows.entries()) {
    const actual = [];
    const expected = [];
    let nativeError = null;
    for (const [column, input] of FN_INPUTS.entries()) {
      const builder = new NodeMaterialBuilder();
      const live = builder.uniform("live", "float");
      const nativeInput = builder.uniform("input", "float");
      nativeError = null;
      let value;
      try {
        value =
          row.kind === "Fn default omitted" ||
          row.kind === "Fn default supplied" ||
          row.kind === "Fn layout default omitted"
            ? row.native(builder, live)
            : row.native(builder, nativeInput);
      } catch (error) {
        // A call the fourJS binder refuses must still leave a well-defined
        // readback; the check asserts the captured error and the value
        // mismatch separately, so a refused call cannot pass silently.
        nativeError = error instanceof Error ? error.message : String(error);
        value = builder.constant(0);
      }
      builder.output.color =
        row.kind === "Fn default omitted" ||
        row.kind === "Fn layout default omitted"
          ? // The omitted call took no input, so the row's second lane is the
            // live column value itself; the body never reads it.
            builder.vec4(value, nativeInput, 0.5, 0.25)
          : fnVec4(builder, value);
      const material = builder.build();
      // Only the rows whose body reads the live default declare `live`; a
      // uniform the graph does not reach cannot be written (§85), so every
      // value is applied by name through the graph's own reflection.
      for (const uniform of material.reflection.uniforms)
        material.setUniform(
          uniform.name,
          uniform.name === "live" ? FN_DEFAULT : input,
        );
      const mesh = new Mesh(geometry, material);
      scene.add(mesh);
      resolveWorldTransforms(scene);
      try {
        native.render(
          scene,
          [createFullscreenViewport(camera)],
          undefined,
          target,
        );
        const pixels = new Float32Array(await native.readPixels(target));
        actual.push(Array.from(pixels.slice(column * 4, column * 4 + 4)));
        expected.push(expectedFnRow(row.kind, input));
      } finally {
        material.dispose();
        scene.remove(mesh);
      }
    }
    rows.push({
      kind: "Fn",
      name: row.kind,
      actual,
      reference: reference[index],
      expected,
      error: nativeError,
    });
  }
  return rows;
}

/**
 * `time` rows: one render per measured frame.
 *
 * The fourJS `ShaderFrameClock` takes an injected `now` that advances by the
 * same step per frame as the clock of the recorded r187 frames.
 */
async function runTimeRows(native, geometry, target, reference) {
  const scene = new Scene();
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    bottom: -1,
    top: 1,
    near: 0.1,
    far: 10,
  });
  camera.position.z = 2;
  scene.add(camera);
  const builder = new NodeMaterialBuilder();
  builder.output.color = builder.vec4(shaderTime(builder), 0.5, 0.25, 1);
  const material = builder.build();
  const mesh = new Mesh(geometry, material);
  scene.add(mesh);
  resolveWorldTransforms(scene);

  let scriptedMs = 0;
  let step = TIME_STEPS[0];
  const clock = new ShaderFrameClock(() => {
    scriptedMs += step * 1000;
    return scriptedMs;
  });
  let ticked = null;
  setShaderDrawHooks(material, {
    frame: (context) => {
      // One draw hook per render call, whatever the draw count.
      if (ticked === context.frameNumber) return;
      ticked = context.frameNumber;
      clock.update();
      material.setUniform(SHADER_TIME_UNIFORM, clock.time);
    },
  });

  const view = { ...createFullscreenViewport(camera), clearColor: CLEAR };
  const rows = [];
  const read = async (kind) => {
    const pixels = new Float32Array(await native.readPixels(target));
    return {
      kind: "time",
      name: kind,
      actual: [Array.from(pixels.slice(0, 4))],
      reference: [reference[rows.length]],
    };
  };
  try {
    for (const [frame, frameStep] of TIME_STEPS.entries()) {
      step = frameStep;
      native.render(scene, [view], undefined, target);
      const row = await read(`time frame ${String(frame)}`);
      row.expected = [expectedTimeRow(frame)];
      rows.push(row);
    }
    // The clock does not advance and must repeat the last measured value, so a
    // row read from wall-clock time instead of the explicit schedule fails. The
    // clock step is zero, as r187's node frame was not ticked.
    step = 0;
    native.render(scene, [view], undefined, target);
    const frozen = await read("time frozen");
    frozen.expected = [expectedFrozenTimeRow()];
    rows.push(frozen);
    // One animation frame rendered twice: r187's node frame advances once per
    // animation tick, so a second render call must leave `time` at one step
    // past the schedule. A wiring that advances the clock once per render call
    // gains two steps and fails this row.
    step = TIME_STEPS[0];
    withShaderFrame(native, () => {
      native.render(scene, [view], undefined, target);
      native.render(scene, [view], undefined, target);
    });
    const doubled = await read("time two renders");
    doubled.expected = [expectedTwoRendersTimeRow()];
    rows.push(doubled);
  } finally {
    setShaderDrawHooks(material, null);
    material.dispose();
    scene.remove(mesh);
  }
  return rows;
}

window.shaderCodeWrappersProbe = async (gpu) => {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const reference = r187(gpu ? "webgpu" : "webgl");
  const geometry = planeGeometry({ width: 2, height: 2 });
  const target = new RenderTarget({
    width: COLUMNS,
    height: 1,
    format: "rgba16float",
  });
  const rows = [];
  try {
    await native.initialize({ canvas: document.createElement("canvas") });
    // Clock rows are measured first but reported last, as in the r187 run.
    const timeRows = await runTimeRows(
      native,
      geometry,
      target,
      reference.time,
    );
    rows.push(...(await runFnRows(native, geometry, target, reference.fn)));
    rows.push(...timeRows);
    return { rows, clear: CLEAR, kinds: FN_KINDS };
  } finally {
    geometry.dispose();
    target.dispose();
    native.dispose();
  }
};
document.body.dataset.shaderCodeWrappers = "ready";
