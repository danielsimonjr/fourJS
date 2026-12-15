import { it, expect } from "vitest";
import { WebGLBackend, Renderer } from "three/webgpu";
import { GlGpuTimer } from "../src/gl-gpu-timer.js";
import { GL } from "../src/gl-program.js";

function timerContext() {
  const created = [],
    deleted = [],
    samples = [];
  let active;
  return {
    created,
    deleted,
    samples,
    QUERY_RESULT_AVAILABLE: GL.QUERY_RESULT_AVAILABLE,
    QUERY_RESULT: GL.QUERY_RESULT,
    getExtension: (name) =>
      name === "EXT_disjoint_timer_query_webgl2" ? GL : null,
    getParameter: (name) => {
      expect(name).toBe(GL.GPU_DISJOINT_EXT);
      return false;
    },
    createQuery() {
      const q = {};
      created.push(q);
      return q;
    },
    beginQuery(type, q) {
      expect(type).toBe(GL.TIME_ELAPSED_EXT);
      expect(active).toBeUndefined();
      active = q;
    },
    endQuery(type) {
      expect(type).toBe(GL.TIME_ELAPSED_EXT);
      samples.push(active);
      active = undefined;
    },
    getQueryParameter(q, p) {
      if (p === GL.QUERY_RESULT_AVAILABLE) return q.elapsed !== undefined;
      expect(p).toBe(GL.QUERY_RESULT);
      expect(q.elapsed).toBeDefined();
      return q.elapsed;
    },
    deleteQuery(q) {
      deleted.push(q);
    },
  };
}

it("retains delayed elapsed queries, bounds allocation and publishes the latest completed r187 duration", async () => {
  const gl = timerContext(),
    ref = timerContext();
  const backend = new WebGLBackend({
    canvas: { width: 8, height: 8, style: {} },
    trackTimestamp: true,
  });
  const renderer = new Renderer(backend);
  backend.renderer = renderer;
  renderer._initialized = true;
  backend.gl = ref;
  backend.disjoint = ref.getExtension("EXT_disjoint_timer_query_webgl2");
  const timer = new GlGpuTimer();
  timer.arm();
  const tick = () => {
    timer.begin(gl);
    timer.end(gl);
  };
  try {
    for (const uid of ["r:0:f3", "r:0:f4"]) {
      backend.initTimestampQuery("render", uid);
      backend.prepareTimestampBuffer("render", uid);
      tick();
    }
    for (let i = 0; i < 10; i++) tick();
    expect(gl.created).toHaveLength(2);
    expect(gl.samples).toHaveLength(2);
    expect(timer.lastGpuFrameTimeSeconds).toBeNaN();
    expect(backend.hasTimestampQuery("r:0:f3")).toBe(false);
    for (const ctx of [gl, ref]) ctx.samples[0].elapsed = 2250000;
    tick();
    const first = timer.lastGpuFrameTimeSeconds;
    for (const ctx of [gl, ref]) ctx.samples[1].elapsed = 5750000;
    gl.samples[2].elapsed = undefined;
    tick();
    const duration = await renderer.resolveTimestampsAsync("render");
    expect(duration).toBe(5.75);
    expect(backend.getTimestampFrames("render")).toEqual([3, 4]);
    expect(backend.hasTimestampQuery("r:0:f3")).toBe(true);
    expect(first * 1000).toBeCloseTo(backend.getTimestamp("r:0:f3"), 10);
    expect(timer.lastGpuFrameTimeSeconds * 1000).toBeCloseTo(duration, 10);
    // Results arrive together after several frames. Drain the entire queue
    // and publish only the most recent value, as the backend does.
    for (const [i, elapsed] of [
      [2, 7500000],
      [3, 3125000],
    ]) {
      const uid = "r:0:f" + String(i + 13);
      backend.initTimestampQuery("render", uid);
      backend.prepareTimestampBuffer("render", uid);
      ref.samples[i].elapsed = gl.samples[i].elapsed = elapsed;
    }
    tick();
    const latest = await backend.resolveTimestampsAsync("render");
    expect(latest).toBe(3.125);
    expect(backend.getTimestampFrames("render")).toEqual([15, 16]);
    expect(backend.hasTimestampQuery("r:0:f3")).toBe(false);
    expect(timer.lastGpuFrameTimeSeconds * 1000).toBeCloseTo(latest, 10);
    expect(gl.created).toHaveLength(2);
  } finally {
    timer.dispose(gl);
    backend.timestampQueryPool.render?.dispose();
    expect(gl.deleted).toHaveLength(gl.created.length);
    expect(new Set(gl.deleted)).toEqual(new Set(gl.created));
  }
});
