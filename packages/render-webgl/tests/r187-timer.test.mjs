import { it, expect } from "vitest";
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

it("retains delayed elapsed queries, bounds allocation and publishes the latest completed r187 duration", () => {
  // The millisecond values are what the WebGLBackend timestamp queries of three
  // r187 report for the same elapsed nanoseconds.
  const gl = timerContext();
  const timer = new GlGpuTimer();
  timer.arm();
  const tick = () => {
    timer.begin(gl);
    timer.end(gl);
  };
  try {
    for (let i = 0; i < 12; i++) tick();
    expect(gl.created).toHaveLength(2);
    expect(gl.samples).toHaveLength(2);
    expect(timer.lastGpuFrameTimeSeconds).toBeNaN();
    gl.samples[0].elapsed = 2250000;
    tick();
    const first = timer.lastGpuFrameTimeSeconds;
    gl.samples[1].elapsed = 5750000;
    gl.samples[2].elapsed = undefined;
    tick();
    expect(first * 1000).toBeCloseTo(2.25, 10);
    expect(timer.lastGpuFrameTimeSeconds * 1000).toBeCloseTo(5.75, 10);
    // Results arrive together after several frames. Drain the entire queue
    // and publish only the most recent value, as the backend does.
    for (const [i, elapsed] of [
      [2, 7500000],
      [3, 3125000],
    ])
      gl.samples[i].elapsed = elapsed;
    tick();
    expect(timer.lastGpuFrameTimeSeconds * 1000).toBeCloseTo(3.125, 10);
    expect(gl.created).toHaveLength(2);
  } finally {
    timer.dispose(gl);
    expect(gl.deleted).toHaveLength(gl.created.length);
    expect(new Set(gl.deleted)).toEqual(new Set(gl.created));
  }
});
