/**
 * r187 `Fn` and `time` comparisons on WebGL2 and WebGPU.
 *
 * `Fn` rows draw a function body's value against the r187 `Fn` factory and the
 * values in `shader-code-wrappers-expected.mjs`. `time` rows render one frame
 * per measured step of an explicitly advanced clock on both engines and read
 * the accumulated seconds, because r187's `time` is `frame.time` — not
 * `performance.now` — so a wall-clock reading cannot satisfy the schedule.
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
import * as T from "three/webgpu";
import { Fn, float, time, uniform, vec4 } from "three/tsl";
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

/**
 * Clear colour for both sides. Every row writes lanes strictly inside
 * (0.15, 1.2) and every clear lane is at most 0.15, so a row that failed to
 * draw reads back as this constant on both renderers and the spec's off-clear
 * check fails instead of agreeing.
 */
const CLEAR = [0.05, 0.1, 0.15, 1];

/** One column per input case, so a row varies across its target. */
const COLUMNS = FN_INPUTS.length;

/**
 * The `Fn` rows. `native` builds the same body with fourJS graph operations and
 * `reference` with r187 method chaining; both read the column through one live
 * uniform, so a row cannot be folded to a constant at build time.
 */
const fnRows = [
  {
    kind: "Fn",
    native: (b, x) => shaderTslFn(b, ({ x }) => x.add(0.25))(x),
    reference: (x) => Fn(({ x }) => x.add(0.25))(x),
  },
  {
    kind: "Fn array parameters",
    native: (b, x) => shaderTslFn(b, ([x]) => x.multiply(2).subtract(0.25))(x),
    reference: (x) => Fn(([x]) => x.mul(2).sub(0.25))(x),
  },
  {
    kind: "Fn layout object",
    native: (b, x) =>
      shaderTslFn(b, ({ x }) => x.multiply(3).add(0.125), {
        x: "float",
        return: "float",
      })(x),
    reference: (x) =>
      Fn(({ x }) => x.mul(3).add(0.125), { x: "float", return: "float" })(x),
  },
  {
    kind: "Fn layout string",
    native: (b, x) => shaderTslFn(b, ({ x }) => x.subtract(0.375), "float")(x),
    reference: (x) => Fn(({ x }) => x.sub(0.375), "float")(x),
  },
  {
    kind: "Fn default omitted",
    // The body's default only takes effect when the call omits the argument,
    // which is what makes this row differ from the next one.
    native: (b, live) => shaderTslFn(b, ({ x = live }) => x.add(0.25))(),
    reference: (live, _input) => Fn(({ x = live }) => x.add(0.25))(),
  },
  {
    kind: "Fn default supplied",
    native: (b, live) =>
      shaderTslFn(b, ({ x = live }) => x.add(0.25))(
        b.uniform("input", "float"),
      ),
    reference: (live, input) => Fn(({ x = live }) => x.add(0.25))(input),
  },
  {
    kind: "Fn named arguments",
    native: (b, x) =>
      shaderTslFn(b, ({ x }) => x.multiply(0.5).add(0.125))({ x }),
    reference: (x) => Fn(({ x }) => x.mul(0.5).add(0.125))({ x }),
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
    reference: (_live, _input) =>
      Fn(({ x = float(FN_LAYOUT_DEFAULT) }) => x.add(0.25), {
        x: "float",
        return: "float",
      })(),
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
    reference: (x) =>
      Fn(({ x: vector }) => vector.x, { x: "vec2", return: "float" })(x),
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
    reference: (x) =>
      Fn(({ x }) => x.add(0.5), { x: "float", return: "float" })({ x, y: 3 }),
  },
];

/** Pads one `Fn` row with its input, so the row moves with the column too. */
function fnVec4(builder, value) {
  return builder.vec4(value, builder.uniform("input", "float"), 0.5, 0.25);
}

async function runFnRows(native, ref, geometry, target, rt) {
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
  const rs = new T.Scene();
  const rc = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  rc.position.z = 2;
  const rg = new T.PlaneGeometry(2, 2);
  const rows = [];
  try {
    for (const row of fnRows) {
      const actual = [];
      const referenceValues = [];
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
        const refLive = uniform(FN_DEFAULT);
        const refInput = uniform(input);
        const refMat = new T.MeshBasicNodeMaterial({ depthTest: false });
        refMat.fragmentNode =
          row.kind === "Fn default omitted" ||
          row.kind === "Fn default supplied" ||
          row.kind === "Fn layout default omitted"
            ? vec4(row.reference(refLive, refInput), refInput, 0.5, 0.25)
            : vec4(row.reference(refInput), refInput, 0.5, 0.25);
        const refMesh = new T.Mesh(rg, refMat);
        rs.add(refMesh);
        try {
          native.render(
            scene,
            [createFullscreenViewport(camera)],
            undefined,
            target,
          );
          ref.setRenderTarget(rt);
          ref.render(rs, rc);
          const pixels = new Float32Array(await native.readPixels(target));
          const bytes = await ref.readRenderTargetPixelsAsync(
            rt,
            0,
            0,
            COLUMNS,
            1,
          );
          actual.push(Array.from(pixels.slice(column * 4, column * 4 + 4)));
          referenceValues.push(
            [0, 1, 2, 3].map((lane) =>
              T.DataUtils.fromHalfFloat(bytes[column * 4 + lane]),
            ),
          );
          expected.push(expectedFnRow(row.kind, input));
        } finally {
          material.dispose();
          scene.remove(mesh);
          rs.remove(refMesh);
          refMat.dispose();
        }
      }
      rows.push({
        kind: "Fn",
        name: row.kind,
        actual,
        reference: referenceValues,
        expected,
        error: nativeError,
      });
    }
  } finally {
    rg.dispose();
  }
  return rows;
}

/**
 * Stubs `performance.now` with a base-anchored script: the reads inside one
 * r187 `NodeFrame.update` are `base`, `base + step`, `base + 2 × step`, so the
 * frame reports exactly one `step` whatever ran since the last frame. Both
 * engines are driven from the same schedule, and every step is exact in
 * float16.
 */
function armScriptedClock(base, step) {
  const real = performance.now.bind(performance);
  let read = 0;
  performance.now = () => base + read++ * step * 1000;
  return () => {
    performance.now = real;
  };
}

/**
 * `time` rows: one render per measured frame.
 *
 * Each engine reads its own clock, the same split the merged delta-time fixture
 * uses: the fourJS `ShaderFrameClock` takes an injected `now`, and r187's node
 * frame reads the stubbed `performance.now`. Both advance by the same step per
 * frame, so the accumulated seconds agree, but neither depends on how the two
 * renders interleave.
 */
async function runTimeRows(native, ref, geometry, target, rt) {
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

  const rs = new T.Scene();
  const rc = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  rc.position.z = 2;
  const rg = new T.PlaneGeometry(2, 2);
  const refMat = new T.MeshBasicNodeMaterial({
    depthTest: false,
    depthWrite: false,
  });
  refMat.fragmentNode = vec4(time, 0.5, 0.25, 1);
  const refMesh = new T.Mesh(rg, refMat);
  rs.add(refMesh);
  const nodeFrame = ref._nodes.nodeFrame;
  let refTick = null;
  ref._animation.setContext({
    requestAnimationFrame: (callback) => {
      refTick = callback;
      return 1;
    },
    cancelAnimationFrame() {
      refTick = null;
    },
  });
  const view = { ...createFullscreenViewport(camera), clearColor: CLEAR };
  const rows = [];
  const read = async (kind) => {
    const bytes = await ref.readRenderTargetPixelsAsync(rt, 0, 0, 1, 1);
    const pixels = new Float32Array(await native.readPixels(target));
    return {
      kind: "time",
      name: kind,
      actual: [Array.from(pixels.slice(0, 4))],
      reference: [
        [0, 1, 2, 3].map((lane) => T.DataUtils.fromHalfFloat(bytes[lane])),
      ],
    };
  };
  try {
    // The first reference render starts r187's animation loop, whose tick calls
    // `nodeFrame.update` once; every later frame ticks it explicitly.
    for (const [frame, frameStep] of TIME_STEPS.entries()) {
      step = frameStep;
      const restore = armScriptedClock(
        typeof nodeFrame.lastTime === "number"
          ? nodeFrame.lastTime + frameStep * 1000
          : 0,
        frameStep,
      );
      try {
        native.render(scene, [view], undefined, target);
        if (refTick !== null) refTick(0);
        ref.setRenderTarget(rt);
        ref.render(rs, rc);
      } finally {
        restore();
      }
      const row = await read(`time frame ${String(frame)}`);
      row.expected = [expectedTimeRow(frame)];
      rows.push(row);
    }
    // Neither clock advances: both must repeat the last measured value, so a
    // row read from wall-clock time instead of the explicit schedule fails. The
    // clock step is zero and r187's node frame is not ticked.
    step = 0;
    native.render(scene, [view], undefined, target);
    ref.setRenderTarget(rt);
    ref.render(rs, rc);
    const frozen = await read("time frozen");
    frozen.expected = [expectedFrozenTimeRow()];
    rows.push(frozen);
    // One animation frame rendered twice: r187's node frame advances once per
    // animation tick, so a second render call must leave `time` at one step
    // past the schedule. A wiring that advances the clock once per render call
    // gains two steps and fails this row.
    step = TIME_STEPS[0];
    const restoreDouble = armScriptedClock(
      typeof nodeFrame.lastTime === "number"
        ? nodeFrame.lastTime + step * 1000
        : 0,
      step,
    );
    try {
      withShaderFrame(native, () => {
        native.render(scene, [view], undefined, target);
        native.render(scene, [view], undefined, target);
      });
      if (refTick !== null) refTick(0);
      ref.setRenderTarget(rt);
      ref.render(rs, rc);
      ref.render(rs, rc);
    } finally {
      restoreDouble();
    }
    const doubled = await read("time two renders");
    doubled.expected = [expectedTwoRendersTimeRow()];
    rows.push(doubled);
  } finally {
    setShaderDrawHooks(material, null);
    material.dispose();
    scene.remove(mesh);
    rs.remove(refMesh);
    refMat.dispose();
    rg.dispose();
  }
  return rows;
}

window.shaderCodeWrappersProbe = async (gpu) => {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const ref = new T.WebGPURenderer({
    canvas: document.createElement("canvas"),
    forceWebGL: !gpu,
  });
  const geometry = planeGeometry({ width: 2, height: 2 });
  const target = new RenderTarget({
    width: COLUMNS,
    height: 1,
    format: "rgba16float",
  });
  const rt = new T.RenderTarget(COLUMNS, 1, { type: T.HalfFloatType });
  rt.texture.colorSpace = T.NoColorSpace;
  const rows = [];
  try {
    await native.initialize({ canvas: document.createElement("canvas") });
    await ref.init();
    ref.outputColorSpace = T.LinearSRGBColorSpace;
    ref.setClearColor(new T.Color(CLEAR[0], CLEAR[1], CLEAR[2]), CLEAR[3]);
    ref.setSize(COLUMNS, 1);
    // Clock rows are measured first but reported last. r187's node frame
    // accumulates real time from the very first reference render, so the `time`
    // sequence has to begin before any other row draws one; every `Fn` row
    // renders after it and never reads the clock.
    const timeRows = await runTimeRows(native, ref, geometry, target, rt);
    rows.push(...(await runFnRows(native, ref, geometry, target, rt)));
    rows.push(...timeRows);
    return { rows, clear: CLEAR, kinds: FN_KINDS };
  } finally {
    geometry.dispose();
    target.dispose();
    rt.dispose();
    native.dispose();
    await ref.dispose();
  }
};
document.body.dataset.shaderCodeWrappers = "ready";
