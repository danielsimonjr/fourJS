/**
 * r187 `deltaTime`, `frameId` and `RTTNode` comparisons on WebGL2 and WebGPU.
 * Clock rows render `vec4(value, 0.5, 0.25, 1)` once per measured frame into an
 * `rgba16float` target; RTT rows render a node into an internal target through
 * `ShaderRenderTexture` and sample it back. Every row is compared with the
 * recorded `three@0.187.0` node and with `shader-time-rtt-expected.mjs`.
 */
import { planeGeometry } from "@fourjs/geometry";
import {
  NodeMaterialBuilder,
  SHADER_DELTA_TIME_UNIFORM,
  SHADER_FRAME_ID_UNIFORM,
  SHADER_RTT_TEXTURE,
  ShaderFrameClock,
  ShaderGraphBuilder,
  shaderDeltaTime,
  shaderFrameId,
  shaderRTT,
} from "@fourjs/materials";
import {
  Mesh,
  RenderTarget,
  ShaderRenderTexture,
  setShaderDrawHooks,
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
  expectedClockRow,
  expectedRTTAutoUpdateKept,
  expectedRTTAutoUpdateLive,
  expectedRTTConstant,
  expectedRTTSizeSample,
  expectedVaryingDeltaRow,
  SCRIPTED_CLOCK_STEP_SECONDS,
  SCRIPTED_VARYING_STEPS,
} from "./shader-time-rtt-expected.mjs";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/shader-time-rtt-page.json" with { type: "json" };

const recorded = recordedPage(recording);

const CLEAR_COLOR = [0.05, 0.1, 0.15, 1];

function fullscreenView(camera) {
  return {
    ...createFullscreenViewport(camera),
    clearColor: CLEAR_COLOR,
  };
}

/**
 * Clock rows: one render call is one clock update. The fourJS clock ticks in
 * the render call's first material draw hook, so the uniform values upload in
 * the frame they describe. It takes an injected `now`, so each delta is the
 * scripted step. The r187 rows were recorded from a node frame that read the
 * same steps through a stubbed `performance.now`.
 */
async function runClockRows(native, backend) {
  const nativeDeltaMaterial = (() => {
    const b = new NodeMaterialBuilder();
    b.output.color = b.vec4(shaderDeltaTime(b), 0.5, 0.25, 1);
    return b.build();
  })();
  const nativeFrameMaterial = (() => {
    const b = new NodeMaterialBuilder();
    b.output.color = b.vec4(shaderFrameId(b), 0.5, 0.25, 1);
    return b.build();
  })();

  let scriptedMs = 0;
  let currentStepSeconds = SCRIPTED_CLOCK_STEP_SECONDS;
  const clock = new ShaderFrameClock(() => {
    scriptedMs += currentStepSeconds * 1000;
    return scriptedMs;
  });
  let tickedScope = null;
  const tick = (context) => {
    if (tickedScope === context.frameId) return;
    tickedScope = context.frameId;
    clock.update();
    nativeDeltaMaterial.setUniform(SHADER_DELTA_TIME_UNIFORM, clock.deltaTime);
    nativeFrameMaterial.setUniform(SHADER_FRAME_ID_UNIFORM, clock.frameId);
  };
  setShaderDrawHooks(nativeDeltaMaterial, { frame: tick });
  setShaderDrawHooks(nativeFrameMaterial, { frame: tick });

  const geometry = planeGeometry({ width: 1, height: 2 });
  const scene = new Scene();
  const pairs = [
    ["deltaTime", nativeDeltaMaterial, -0.5],
    ["frameId", nativeFrameMaterial, 0.5],
  ];
  for (const [, nativeMaterial, x] of pairs) {
    const mesh = new Mesh(geometry, nativeMaterial);
    mesh.position.x = x;
    scene.add(mesh);
  }
  resolveWorldTransforms(scene);

  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    top: 1,
    bottom: -1,
    near: 0.1,
    far: 10,
  });
  camera.position.z = 2;
  resolveWorldTransforms(camera);

  const target = new RenderTarget({
    width: 2,
    height: 1,
    format: "rgba16float",
  });
  const view = fullscreenView(camera);
  const rows = [];
  try {
    for (let update = 0; update < 2; update += 1) {
      native.render(scene, [view], undefined, target);
      const reference = recorded(`${backend} clock ${update}`);
      const rgba = new Float32Array(await native.readPixels(target));
      for (const [index, [kind]] of pairs.entries()) {
        rows.push({
          kind: "clock",
          channel: kind,
          update,
          actual: Array.from(rgba.slice(index * 4, index * 4 + 4)),
          reference: reference.slice(index * 4, index * 4 + 4),
          expected: expectedClockRow(kind, update),
        });
      }
    }

    // Uneven phase: two more measured frames whose clock steps differ (0.5 s
    // then 0.125 s). The steady phase above cannot distinguish a measured
    // `deltaTime` from a uniform pinned to 0.25 — both its rows read 0.25 — so
    // this phase is what makes a frozen clock fail. `.g` carries the frame id
    // so one row proves both the uneven delta and the running ordinal.
    for (let phase = 0; phase < SCRIPTED_VARYING_STEPS.length; phase += 1) {
      const step = SCRIPTED_VARYING_STEPS[phase];
      currentStepSeconds = step;
      native.render(scene, [view], undefined, target);
      const reference = recorded(`${backend} uneven clock ${phase}`);
      const rgba = new Float32Array(await native.readPixels(target));
      const update = 2 + phase;
      rows.push({
        kind: "clock",
        channel: "deltaTime",
        update,
        actual: Array.from(rgba.slice(0, 4)),
        reference: reference.slice(0, 4),
        expected: expectedVaryingDeltaRow(update),
      });
      rows.push({
        kind: "clock",
        channel: "frameId",
        update,
        actual: Array.from(rgba.slice(4, 8)),
        reference: reference.slice(4, 8),
        expected: [update + 1, 0.5, 0.25, 1],
      });
    }
  } finally {
    setShaderDrawHooks(nativeDeltaMaterial, null);
    setShaderDrawHooks(nativeFrameMaterial, null);
    nativeDeltaMaterial.dispose();
    nativeFrameMaterial.dispose();
    geometry.dispose();
    target.dispose();
  }
  return rows;
}

/** Pairs one texel of fourJS output with r187 output at the same step. */
async function readRow(native, reference, outTarget, op, expected) {
  const rgba = new Float32Array(await native.readPixels(outTarget));
  return {
    kind: "rtt",
    op,
    actual: Array.from(rgba.slice(0, 4)),
    reference,
    expected,
  };
}

/**
 * Draws the output pass that samples `texture` (the rendered internal target)
 * through the `shaderRTT` output graph.
 */
function drawOutput(native, source, outTarget, rtt, texture) {
  native.renderEffect({
    kind: "effect",
    source,
    target: outTarget,
    effect: {
      ...rtt.output,
      textures: { [SHADER_RTT_TEXTURE]: texture },
    },
  });
}

async function runRTTRows(native, backend) {
  const inputTarget = new RenderTarget({ width: 1, height: 1 });
  native.render(
    new Scene(),
    [fullscreenView(new OrthographicCamera())],
    undefined,
    inputTarget,
  );
  const source = inputTarget.colorTexture;

  const outTarget = new RenderTarget({
    width: 1,
    height: 1,
    format: "rgba16float",
  });

  const rows = [];
  const internals = [];
  try {
    const runRow = async (rtt, op, expected, contentUniforms) => {
      const internal = new ShaderRenderTexture(
        contentUniforms
          ? { ...rtt.content, uniforms: contentUniforms }
          : rtt.content,
        {
          size: [rtt.width, rtt.height],
          resolutionScale: rtt.resolutionScale,
          autoUpdate: rtt.autoUpdate,
          format: "rgba16float",
        },
      );
      internals.push(internal);
      const texture = internal.update(native, source);
      drawOutput(native, source, outTarget, rtt, texture);
      rows.push(
        await readRow(
          native,
          recorded(`${backend} ${op}`),
          outTarget,
          op,
          expected(),
        ),
      );
      return { internal, texture };
    };

    // Constant fill: `new RTTNode(vec4(0.25, 0.5, 0.75, 1), 1, 1)`.
    const constantContent = new ShaderGraphBuilder("screen");
    const constantRTT = shaderRTT(
      constantContent,
      constantContent.vec4(0.25, 0.5, 0.75, 1),
      1,
      1,
    );
    await runRow(constantRTT, "constant", expectedRTTConstant);

    // Size rows: the rendered texture's aspect must match the constructor's
    // width/height, so both rows sample the fixed texel (0.75, 0.25).
    const sizeContent = new ShaderGraphBuilder("screen");
    const sizeUV = sizeContent.uv();
    const sizeNode = sizeContent.vec4(
      sizeUV.swizzle("x"),
      sizeUV.swizzle("y"),
      0.25,
      1,
    );
    for (const [width, height] of [
      [2, 1],
      [1, 2],
    ]) {
      const sizeRTT = shaderRTT(sizeContent, sizeNode, width, height, {
        sampleUV: [0.75, 0.25],
      });
      await runRow(sizeRTT, "size " + width + "x" + height, () =>
        expectedRTTSizeSample(width, height),
      );
    }

    // autoUpdate row: the content graph carries a uniform the probe changes
    // after the first frame. The fourth-argument object turns r187's refresh
    // off and `ShaderRenderTexture`'s autoUpdate skips the second update the
    // same way, so the kept texel stays the first color; a twin default
    // auto-update target proves the source really moved.
    const updateContent = new ShaderGraphBuilder("screen");
    const u = updateContent.uniform("u", "float");
    const updateRTT = shaderRTT(
      updateContent,
      updateContent.vec4(u, 0.5, 0.75, 1),
      1,
      1,
      { autoUpdate: false },
    );
    // One shared uniform object, mutated between frames. The kept pass must NOT
    // see the new value and the live twin must. The recorded r187
    // `autoUpdate: false` node held its first texel the same way. Binding
    // the kept pass its own frozen copy of the content graph (as an earlier
    // version did) made the row pass even when `autoUpdate` was ignored.
    const nativeUniform = { u: 0.25 };
    const kept = new ShaderRenderTexture(
      { ...updateRTT.content, uniforms: nativeUniform },
      {
        size: [updateRTT.width, updateRTT.height],
        autoUpdate: false,
        format: "rgba16float",
      },
    );
    const live = new ShaderRenderTexture(
      { ...updateRTT.content, uniforms: nativeUniform },
      {
        size: [updateRTT.width, updateRTT.height],
        autoUpdate: true,
        format: "rgba16float",
      },
    );
    internals.push(kept, live);
    const keptTexture = kept.update(native, source);
    drawOutput(native, source, outTarget, updateRTT, keptTexture);
    rows.push(
      await readRow(
        native,
        recorded(`${backend} autoUpdate kept`),
        outTarget,
        "autoUpdate kept",
        expectedRTTAutoUpdateKept(),
      ),
    );

    // One live update at the first value, so the `autoUpdate live` row below is
    // not the target's very first draw: it must re-render on the *changed*
    // value, which is what a default-autoUpdate target does.
    const liveFirstTexture = live.update(native, source);
    drawOutput(native, source, outTarget, updateRTT, liveFirstTexture);
    rows.push(
      await readRow(
        native,
        recorded(`${backend} autoUpdate live before change`),
        outTarget,
        "autoUpdate live before change",
        expectedRTTAutoUpdateKept(),
      ),
    );

    // Move the source. The kept pass skips the update; the live twin
    // renders the new value through.
    nativeUniform.u = 0.9;
    const keptAfter = kept.update(native, source);
    drawOutput(native, source, outTarget, updateRTT, keptAfter);
    rows.push(
      await readRow(
        native,
        recorded(`${backend} autoUpdate kept after change`),
        outTarget,
        "autoUpdate kept after change",
        expectedRTTAutoUpdateKept(),
      ),
    );

    const liveTexture = live.update(native, source);
    drawOutput(native, source, outTarget, updateRTT, liveTexture);
    rows.push(
      await readRow(
        native,
        recorded(`${backend} autoUpdate live`),
        outTarget,
        "autoUpdate live",
        expectedRTTAutoUpdateLive(),
      ),
    );
  } finally {
    for (const internal of internals) internal.dispose();
    outTarget.dispose();
    inputTarget.dispose();
  }
  return rows;
}

window.shaderTimeRttProbe = async (gpu) => {
  const backend = gpu ? "webgpu" : "webgl";
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({
    canvas: document.createElement("canvas"),
    reversedDepthBuffer: false,
  });
  const rows = [];
  try {
    rows.push(...(await runClockRows(native, backend)));
    rows.push(...(await runRTTRows(native, backend)));
  } finally {
    native.dispose();
  }
  return rows;
};
document.body.dataset.shaderTimeRtt = "ready";
