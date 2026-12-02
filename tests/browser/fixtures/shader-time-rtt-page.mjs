/**
 * r187 `deltaTime`, `frameId` and `RTTNode` comparisons on WebGL2 and WebGPU.
 * Clock rows render `vec4(value, 0.5, 0.25, 1)` once per measured frame into an
 * `rgba16float` target; RTT rows render a node into an internal target through
 * `ShaderRenderTexture` and sample it back. Every row is compared with the
 * pinned `three@0.187.0` node and with `shader-time-rtt-expected.mjs`.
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
import * as T from "three/webgpu";
import { deltaTime, frameId, uniform, uv, vec2, vec4 } from "three/tsl";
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

const CLEAR_COLOR = [0.05, 0.1, 0.15, 1];

function fullscreenView(camera) {
  return {
    ...createFullscreenViewport(camera),
    clearColor: CLEAR_COLOR,
  };
}

/**
 * Stubs `performance.now` with a base-anchored script: the reads inside one
 * r187 `NodeFrame.update` are `base`, `base + step`, `base + 2 * step`, where
 * `base` is the frame's own previous `lastTime`. Every update therefore reports
 * exactly one `step` whatever else ran since the last one, and the CPU deltas in
 * `shader-time-rtt-expected.mjs` stay exact. `step` is a parameter so the
 * uneven phase can move the clock by different amounts per frame.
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
 * Clock rows: one render call is one clock update. r187's node frame advances
 * inside its animation loop, whose scheduling the probe owns the same way the
 * MaterialX clock fixture does: the loop's `requestAnimationFrame` context is
 * replaced by a manual step, the first reference render starts the loop (one
 * synchronous update), and each later measured frame ticks the loop once before
 * its render. The fourJS clock ticks in the same render call's first material
 * draw hook, so the uniform values upload in the frame they describe. Each
 * engine reads its own scripted clock — the fourJS `ShaderFrameClock` takes an
 * injected `now`, the r187 node frame reads the stubbed `performance.now` — so
 * the two deltas stay independent of how the renders interleave.
 */
async function runClockRows(native, ref) {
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

  const deltaMat = new T.MeshBasicNodeMaterial({
    depthTest: false,
    depthWrite: false,
  });
  deltaMat.fragmentNode = vec4(deltaTime, 0.5, 0.25, 1);
  const frameMat = new T.MeshBasicNodeMaterial({
    depthTest: false,
    depthWrite: false,
  });
  frameMat.fragmentNode = vec4(frameId, 0.5, 0.25, 1);

  const geometry = planeGeometry({ width: 1, height: 2 });
  const refGeometry = new T.PlaneGeometry(1, 2);
  const scene = new Scene();
  const refScene = new T.Scene();
  const pairs = [
    ["deltaTime", nativeDeltaMaterial, deltaMat, -0.5],
    ["frameId", nativeFrameMaterial, frameMat, 0.5],
  ];
  for (const [, nativeMaterial, refMaterial, x] of pairs) {
    const mesh = new Mesh(geometry, nativeMaterial);
    mesh.position.x = x;
    const refMesh = new T.Mesh(refGeometry, refMaterial);
    refMesh.position.x = x;
    scene.add(mesh);
    refScene.add(refMesh);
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
  const refCamera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  refCamera.position.z = 2;

  const target = new RenderTarget({
    width: 2,
    height: 1,
    format: "rgba16float",
  });
  const rt = new T.RenderTarget(2, 1, { type: T.HalfFloatType });
  const view = fullscreenView(camera);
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
  const rows = [];
  try {
    for (let update = 0; update < 2; update += 1) {
      const restoreClock = armScriptedClock(
        typeof nodeFrame.lastTime === "number"
          ? nodeFrame.lastTime + SCRIPTED_CLOCK_STEP_SECONDS * 1000
          : 0,
        SCRIPTED_CLOCK_STEP_SECONDS,
      );
      try {
        native.render(scene, [view], undefined, target);
        if (refTick !== null) refTick(0);
        ref.setRenderTarget(rt);
        ref.render(refScene, refCamera);
      } finally {
        restoreClock();
      }
      const bytes = await ref.readRenderTargetPixelsAsync(rt, 0, 0, 2, 1);
      const rgba = new Float32Array(await native.readPixels(target));
      for (const [index, [kind]] of pairs.entries()) {
        rows.push({
          kind: "clock",
          channel: kind,
          update,
          actual: Array.from(rgba.slice(index * 4, index * 4 + 4)),
          reference: [0, 1, 2, 3].map((c) =>
            T.DataUtils.fromHalfFloat(bytes[index * 4 + c]),
          ),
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
      const restoreClock = armScriptedClock(
        typeof nodeFrame.lastTime === "number"
          ? nodeFrame.lastTime + step * 1000
          : 0,
        step,
      );
      try {
        native.render(scene, [view], undefined, target);
        if (refTick !== null) refTick(0);
        ref.setRenderTarget(rt);
        ref.render(refScene, refCamera);
      } finally {
        restoreClock();
      }
      const bytes = await ref.readRenderTargetPixelsAsync(rt, 0, 0, 2, 1);
      const rgba = new Float32Array(await native.readPixels(target));
      const update = 2 + phase;
      rows.push({
        kind: "clock",
        channel: "deltaTime",
        update,
        actual: Array.from(rgba.slice(0, 4)),
        reference: [0, 1, 2, 3].map((c) => T.DataUtils.fromHalfFloat(bytes[c])),
        expected: expectedVaryingDeltaRow(update),
      });
      rows.push({
        kind: "clock",
        channel: "frameId",
        update,
        actual: Array.from(rgba.slice(4, 8)),
        reference: [4, 5, 6, 7].map((c) => T.DataUtils.fromHalfFloat(bytes[c])),
        expected: [update + 1, 0.5, 0.25, 1],
      });
    }
  } finally {
    setShaderDrawHooks(nativeDeltaMaterial, null);
    setShaderDrawHooks(nativeFrameMaterial, null);
    for (const material of [
      nativeDeltaMaterial,
      nativeFrameMaterial,
      deltaMat,
      frameMat,
    ])
      material.dispose();
    geometry.dispose();
    refGeometry.dispose();
    target.dispose();
    rt.dispose();
  }
  return rows;
}

/** Reads one texel of both engines' output: fourJS floats and r187 half floats. */
async function readRow(native, ref, rt, outTarget, op, expected) {
  const rgba = new Float32Array(await native.readPixels(outTarget));
  const bytes = await ref.readRenderTargetPixelsAsync(rt, 0, 0, 1, 1);
  return {
    kind: "rtt",
    op,
    actual: Array.from(rgba.slice(0, 4)),
    reference: [0, 1, 2, 3].map((c) => T.DataUtils.fromHalfFloat(bytes[c])),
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

function refMaterialFor(node) {
  const mat = new T.MeshBasicNodeMaterial({
    depthTest: false,
    depthWrite: false,
  });
  mat.fragmentNode = node;
  return mat;
}

function renderRef(ref, rt, refScene, refCamera, tickFrame) {
  // r187's `RTTNode.updateBeforeType` is FRAME, so its internal target only
  // refreshes when the node frame advances. Without this the `autoUpdate: true`
  // twin would hold its first texel too and an ignored `autoUpdate: false` could
  // not be told apart from a correct one.
  tickFrame?.();
  ref.setRenderTarget(rt);
  ref.render(refScene, refCamera);
}

async function runRTTRows(native, ref) {
  const inputTarget = new RenderTarget({ width: 1, height: 1 });
  native.render(
    new Scene(),
    [fullscreenView(new OrthographicCamera())],
    undefined,
    inputTarget,
  );
  const source = inputTarget.colorTexture;

  const refCamera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 5);
  refCamera.position.z = 2;
  const refScene = new T.Scene();
  const refQuadGeometry = new T.PlaneGeometry(2, 2);
  const quad = new T.Mesh(refQuadGeometry);
  refScene.add(quad);
  const rt = new T.RenderTarget(1, 1, { type: T.HalfFloatType });
  ref.setSize(1, 1);
  const outTarget = new RenderTarget({
    width: 1,
    height: 1,
    format: "rgba16float",
  });

  const rows = [];
  // Wraps one RTT row: build the internal target from the helper's content
  // graph, render it, then sample it on both engines. The internal target is
  // disposed only after the sampling passes have finished (§83).
  const materials = [];
  const internals = [];
  // Every reference render advances r187's node frame one step, so each RTT
  // pass's FRAME-typed `updateBefore` runs exactly once per draw — the same
  // one-update-per-render contract the fourJS `ShaderRenderTexture` follows.
  let rttFrame = 0;
  const tickRefFrame = () => {
    rttFrame += 1;
    ref._nodes.nodeFrame.update();
  };
  try {
    const runRow = async (rtt, refNode, op, expected, contentUniforms) => {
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
      const material = refMaterialFor(refNode);
      materials.push(material);
      quad.material = material;
      const texture = internal.update(native, source);
      renderRef(ref, rt, refScene, refCamera, tickRefFrame);
      drawOutput(native, source, outTarget, rtt, texture);
      rows.push(await readRow(native, ref, rt, outTarget, op, expected()));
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
    await runRow(
      constantRTT,
      new T.RTTNode(vec4(0.25, 0.5, 0.75, 1), 1, 1),
      "constant",
      expectedRTTConstant,
    );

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
      const refRTT = new T.RTTNode(
        vec4(uv().x, uv().y, 0.25, 1),
        width,
        height,
      );
      refRTT.uvNode = vec2(0.75, 0.25);
      await runRow(sizeRTT, refRTT, "size " + width + "x" + height, () =>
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
    const refUniform = uniform(0.25);
    const refSourceNode = vec4(refUniform, 0.5, 0.75, 1);
    // One shared uniform object per engine, mutated between frames. The kept
    // pass must NOT see the new value, the live twin must, and r187's
    // `autoUpdate: false` node must hold its first texel the same way. Binding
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
    const keptMaterial = refMaterialFor(
      new T.RTTNode(refSourceNode, 1, 1, { autoUpdate: false }),
    );
    const liveMaterial = refMaterialFor(new T.RTTNode(refSourceNode, 1, 1));
    internals.push(kept, live);
    materials.push(keptMaterial, liveMaterial);
    const keptTexture = kept.update(native, source);
    quad.material = keptMaterial;
    renderRef(ref, rt, refScene, refCamera, tickRefFrame);
    drawOutput(native, source, outTarget, updateRTT, keptTexture);
    rows.push(
      await readRow(
        native,
        ref,
        rt,
        outTarget,
        "autoUpdate kept",
        expectedRTTAutoUpdateKept(),
      ),
    );

    // One live update at the first value, so the `autoUpdate live` row below is
    // not the target's very first draw: it must re-render on the *changed*
    // value, which is what a default-autoUpdate target does.
    const liveFirstTexture = live.update(native, source);
    quad.material = liveMaterial;
    renderRef(ref, rt, refScene, refCamera, tickRefFrame);
    drawOutput(native, source, outTarget, updateRTT, liveFirstTexture);
    rows.push(
      await readRow(
        native,
        ref,
        rt,
        outTarget,
        "autoUpdate live before change",
        expectedRTTAutoUpdateKept(),
      ),
    );

    // Move both engines' source. The kept pass skips the update; the live twin
    // renders the new value through.
    nativeUniform.u = 0.9;
    refUniform.value = 0.9;
    const keptAfter = kept.update(native, source);
    quad.material = keptMaterial;
    renderRef(ref, rt, refScene, refCamera, tickRefFrame);
    drawOutput(native, source, outTarget, updateRTT, keptAfter);
    rows.push(
      await readRow(
        native,
        ref,
        rt,
        outTarget,
        "autoUpdate kept after change",
        expectedRTTAutoUpdateKept(),
      ),
    );

    const liveTexture = live.update(native, source);
    quad.material = liveMaterial;
    renderRef(ref, rt, refScene, refCamera, tickRefFrame);
    drawOutput(native, source, outTarget, updateRTT, liveTexture);
    rows.push(
      await readRow(
        native,
        ref,
        rt,
        outTarget,
        "autoUpdate live",
        expectedRTTAutoUpdateLive(),
      ),
    );
  } finally {
    for (const internal of internals) internal.dispose();
    for (const material of materials) material.dispose();
    outTarget.dispose();
    rt.dispose();
    refQuadGeometry.dispose();
    inputTarget.dispose();
  }
  return rows;
}

window.shaderTimeRttProbe = async (gpu) => {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const ref = new T.WebGPURenderer({
    canvas: document.createElement("canvas"),
    forceWebGL: !gpu,
  });
  await native.initialize({
    canvas: document.createElement("canvas"),
    reversedDepthBuffer: false,
  });
  await ref.init();
  ref.outputColorSpace = T.LinearSRGBColorSpace;
  const rows = [];
  try {
    rows.push(...(await runClockRows(native, ref)));
    rows.push(...(await runRTTRows(native, ref)));
  } finally {
    native.dispose();
    await ref.dispose();
  }
  return rows;
};
document.body.dataset.shaderTimeRtt = "ready";
