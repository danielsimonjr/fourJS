import * as gl from "@fourjs/render-webgl";
import * as gpu from "@fourjs/render-webgpu";
import {
  compileStaticBatch,
  RenderTarget,
  createRenderStatistics,
  resetRenderStatistics,
} from "@fourjs/render";
import {
  createFullscreenViewport,
  OrthographicCamera,
  resolveWorldTransforms,
  type Viewport,
} from "@fourjs/scene";
import type { Options } from "./cases.ts";
import { workload } from "./workloads.ts";

declare global {
  interface Window {
    runBench: typeof run;
  }
}
const now = () => performance.now();
const next = () =>
  new Promise<number>((done) => requestAnimationFrame(() => done(now())));

// Count API submissions, including uniforms. Only enabled for idle, sparse and texture cases.
// Each workload owns its page, so the probes cannot leak into subsequent scenarios.
function uploads(backend: string) {
  let calls: Record<string, number> = {};
  const api =
    backend === "webgl2"
      ? WebGL2RenderingContext.prototype
      : Reflect.get(window, "GPUQueue")?.prototype;
  if (!api) throw new Error("Cannot instrument uploads");
  const keys = new Set<string>();
  for (
    let proto: object | null = api;
    proto && proto !== Object.prototype;
    proto = Object.getPrototypeOf(proto) as object | null
  ) {
    for (const key of Object.getOwnPropertyNames(proto))
      if (
        /^(buffer(Sub)?Data|tex(Sub)?Image[23]D|uniform(Matrix)?[1-4]|writeBuffer|writeTexture|copyExternalImageToTexture)/.test(
          key,
        )
      )
        keys.add(key);
  }
  if (!keys.size) throw new Error("No upload methods found");
  for (const key of keys) {
    const fn = Reflect.get(api, key) as (
      this: unknown,
      ...args: unknown[]
    ) => unknown;
    Reflect.set(api, key, function (this: unknown, ...args: unknown[]) {
      calls[key] = (calls[key] ?? 0) + 1;
      return Reflect.apply(fn, this, args);
    });
  }
  return () => {
    const snapshot = calls;
    calls = {};
    return snapshot;
  };
}

async function run(options: Options) {
  const { backend, scenario, count, frames, warmup } = options;
  const canvas = document.querySelector("canvas")!;
  const width = canvas.width,
    height = canvas.height;
  const skip = (reason: string) => ({ status: "skipped", reason });
  if (backend === "webgl2" && scenario === "gpuParticles")
    return skip("GPU integration requires WebGPU compute");
  let adapterName = "";
  if (backend === "webgpu") {
    const adapter = await Reflect.get(navigator, "gpu")?.requestAdapter();
    if (!adapter) return skip("WebGPU adapter unavailable");
    adapterName = [
      adapter.info?.vendor,
      adapter.info?.architecture,
      adapter.info?.description,
    ].join(" ");
    gpu.registerPickingPipeline();
  } else {
    const probe = document.createElement("canvas").getContext("webgl2");
    if (!probe) return skip("WebGL2 unavailable");
    const debug = probe.getExtension("WEBGL_debug_renderer_info");
    adapterName = String(
      probe.getParameter(debug?.UNMASKED_RENDERER_WEBGL ?? probe.RENDERER),
    );
    gl.registerPickingPipeline();
    gl.registerParticlePipeline();
  }
  const takeUploads =
    scenario === "texture" || scenario === "idle" || scenario === "sparse"
      ? uploads(backend)
      : null;
  const renderer =
    backend === "webgl2" ? new gl.WebglRenderer() : new gpu.WebgpuRenderer();
  if (renderer instanceof gl.WebglRenderer)
    renderer.batching = gl.createGlBatching();
  else renderer.batching = gpu.createWgpuBatching();
  await renderer.initialize({ canvas });
  renderer.resize(width, height);
  const camera = new OrthographicCamera({
    left: -8,
    right: 8,
    top: 4.5,
    bottom: -4.5,
    near: 0.1,
    far: 100,
  });
  camera.position.z = 20;
  camera.updateProjectionMatrix();
  resolveWorldTransforms(camera);
  const view: Viewport = {
    ...createFullscreenViewport(camera),
    clearColor: [0, 0, 0, 1],
  };
  const stats = createRenderStatistics();
  renderer.statistics = stats;
  const {
    scene: source,
    check,
    update,
    dispose,
    expectedId,
  } = await workload(options, renderer);
  const prepareStart = now();
  const scene =
    options.prepared &&
    ["sprites", "meshes", "shapes", "idle"].includes(scenario)
      ? compileStaticBatch(source)
      : source;
  const prepareMs = now() - prepareStart;
  const picker = scenario === "pick" ? renderer.createPickingService() : null;
  const target =
    options.smoke && backend === "webgpu"
      ? new RenderTarget({ width, height })
      : null;

  takeUploads?.();
  const samples = [];
  let priorGpu = renderer.lastGpuFrameTimeSeconds;
  let frameStart = await next();
  for (let i = 0; i < frames + warmup; i++) {
    const start = now();
    update(i);
    const updated = now();
    resolveWorldTransforms(scene);
    const resolved = now();
    resetRenderStatistics(stats);
    renderer.render(scene, [view], undefined, target);
    const submitted = now();
    const quads =
      scenario === "mixed" ? count + 1 : scenario === "texture" ? 1 : count;
    if (!stats.drawCalls || stats.triangles !== quads * 2)
      throw new Error("Unexpected geometry " + JSON.stringify(stats));
    if (
      scenario === "meshes" &&
      (stats.instances !== count || stats.drawCalls >= count)
    )
      throw new Error("Expected instanced mesh draws " + JSON.stringify(stats));
    const gpuSeconds = renderer.lastGpuFrameTimeSeconds;
    // The public getter holds the last valid asynchronous result, including after a disjoint.
    // Keep only changes, never count a stale value as an additional sample.
    const gpuMs =
      Number.isFinite(gpuSeconds) && gpuSeconds !== priorGpu
        ? 1000 * gpuSeconds
        : null;
    priorGpu = gpuSeconds;
    let pick = null;
    if (picker) {
      picker.update(scene, view);
      let extraFrames = 0,
        raf = 0;
      const tick = () => {
        extraFrames++;
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
      const before = now();
      const pending = picker.pick({ viewport: view, ndcX: 0, ndcY: 0 });
      const dispatchMs = now() - before;
      const result = await pending;
      pick = { dispatchMs, completionMs: now() - before, extraFrames };
      cancelAnimationFrame(raf);
      if (result.nodeId !== expectedId) throw new Error("Incorrect picked ID");
    }
    const uploadCalls = takeUploads?.();
    if (
      scenario === "texture" &&
      !Object.keys(uploadCalls ?? {}).some((k) =>
        /tex(Sub)?Image2D|writeTexture/.test(k),
      )
    )
      throw new Error("Missing texture upload");
    if (
      i >= warmup &&
      uploadCalls &&
      (scenario === "idle" || scenario === "sparse")
    ) {
      // One WebGPU view-uniform write is expected even for an unchanged view.
      const streams =
        (uploadCalls.bufferData ?? 0) +
        (uploadCalls.bufferSubData ?? 0) +
        Math.max(0, (uploadCalls.writeBuffer ?? 0) - 1);
      if ((scenario === "idle") !== (streams === 0))
        throw new Error(
          "Unexpected geometry uploads for " +
            scenario +
            ": " +
            JSON.stringify(uploadCalls),
        );
    }
    const end = await next();
    if (i >= warmup)
      samples.push({
        ...stats,
        updateMs: updated - start,
        resolveMs: resolved - updated,
        submitMs: submitted - resolved,
        frameMs: end - frameStart,
        gpuMs,
        pick,
        uploadCalls,
      });
    frameStart = end;
  }
  if (!check()) throw new Error("Workload validation failed");
  // Pixel check outside all frame samples, before the browser discards the framebuffer.
  async function capture(root: typeof scene) {
    renderer.render(root, [view], undefined, target);
    if (target) return new Uint8Array(await renderer.readPixels(target));
    const context = document.createElement("canvas");
    context.width = width;
    context.height = height;
    const ctx = context.getContext("2d")!;
    ctx.drawImage(canvas, 0, 0);
    return ctx.getImageData(0, 0, width, height).data;
  }
  const data = await capture(scene);
  if (scene !== source) {
    const reference = await capture(source);
    if (
      data.length !== reference.length ||
      data.some((v, i) => v !== reference[i])
    )
      throw new Error("Static batch changed the reference pixels");
  }
  target?.dispose();
  let litPixels = 0;
  for (let i = 0; i < data.length; i += 4)
    if (data[i] + data[i + 1] + data[i + 2] > 0) litPixels++;
  if (!litPixels) throw new Error("Black framebuffer");
  const timerSupport = renderer.capabilities.timestampQueries;
  picker?.dispose();
  dispose();
  renderer.dispose();
  const frameTimes = samples.map((s) => s.frameMs).sort((a, b) => a - b);
  const percentile = (q: number) => frameTimes[Math.ceil(q * frames) - 1];
  return {
    status: "ok",
    adapterName,
    width,
    height,
    timerSupport,
    surface: target ? "offscreen" : "canvas",
    litPixels,
    prepareMs,
    samples,
    gpuTiming: samples.some((s) => s.gpuMs !== null)
      ? "completed changes"
      : "unavailable or no new completion",
    medianMs: percentile(0.5),
    p95Ms: frames >= 20 ? percentile(0.95) : null,
    p99Ms: frames >= 100 ? percentile(0.99) : null,
    missed60HzSlots: frameTimes.reduce(
      (n, t) => n + Math.max(0, Math.round((t * 60) / 1000) - 1),
      0,
    ),
  };
}
window.runBench = run;
