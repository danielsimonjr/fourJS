import { Worker } from "node:worker_threads";
import { afterEach, expect, it, vi } from "vitest";
import {
  SplitSimulation,
  type SimulationStep,
  type PoolWorker,
} from "../src/index.js";
function create(): PoolWorker<SimulationStep<number | string>, Float64Array> {
  const worker = new Worker(
    new URL("./simulation-worker.mjs", import.meta.url),
  );
  return {
    postMessage(data, transfer) {
      worker.postMessage(data, transfer);
    },
    addEventListener(type, callback) {
      if (type === "message") worker.on(type, (data) => callback({ data }));
      else worker.on(type, callback);
    },
    terminate() {
      void worker.terminate();
    },
  };
}
afterEach(() => vi.unstubAllGlobals());
it.each([true, false])(
  "advances in a real worker with crossOriginIsolated=%s",
  async (isolated) => {
    vi.stubGlobal("crossOriginIsolated", isolated);
    const sim = new SplitSimulation(create, 2);
    try {
      expect(sim.shared).toBe(isolated);
      const pending = sim.step(2);
      await expect(sim.step(10)).rejects.toThrow(/previous/);
      const first = await pending;
      const second = await sim.step(5);
      expect([...second]).toEqual([7, Number(isolated)]);
      expect([...first]).toEqual([2, Number(isolated)]);
    } finally {
      sim.dispose();
    }
    await expect(sim.step(1)).rejects.toThrow(/disposed/);
  },
);
it("falls back without SharedArrayBuffer, and permits an explicit opt out", () => {
  vi.stubGlobal("SharedArrayBuffer", undefined);
  expect(new SplitSimulation(create, 1).shared).toBe(false);
  vi.unstubAllGlobals();
  expect(new SplitSimulation(create, 1, false).shared).toBe(false);
  expect(() => new SplitSimulation(create, 0)).toThrow(RangeError);
});
it.each(["invalid", "fail"])(
  "ends the stream on %s rather than resetting simulation",
  async (value) => {
    const sim = new SplitSimulation(create, 2);
    await expect(sim.step(value)).rejects.toThrow(
      /Invalid simulation|worker stopped/,
    );
    await expect(sim.step(0)).rejects.toThrow(/disposed/);
  },
);
it("rejects interrupted work", async () => {
  const sim = new SplitSimulation(create, 2);
  const pending = sim.step(1);
  sim.dispose();
  await expect(pending).rejects.toThrow(/disposed/);
});
