import { afterEach, expect, it, vi } from "vitest";
import { recorded } from "../../../tools/reference/recorded.mjs";
import { Timer, Clock } from "../src/compat/time.js";

const recording = recorded(
  new URL("./core-host-r187.test.mjs", import.meta.url),
);
afterEach(() => vi.restoreAllMocks());

it("matches the recorded r187 scaled frame timer and running clock", () => {
  const r = recording.inOrder("samples the same scaled frame deltas as");
  let now = 560;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
  const timer = new Timer(),
    clock = new Clock();
  expect(warning).toHaveBeenCalledWith(
    expect.stringMatching(/Clock.*deprecated.*Timer/),
  );
  clock.start();
  expect(clock.startTime).toBe(now);
  expect(timer.getTimescale()).toBe(1);
  for (const [step, scale] of [
    [20, 1],
    [10, 2],
    [25, 0],
    [30, 0.5],
    [0, 1],
  ]) {
    now += step;
    expect(timer.setTimescale(scale)).toBe(timer);
    expect(timer.getTimescale()).toBe(scale);
    expect(timer.update(now)).toBe(timer);
    expect(timer.getDelta()).toBeCloseTo(r("getDelta"), 12);
    expect(timer.getElapsed()).toBeCloseTo(r("getElapsed"), 12);
    expect(clock.getDelta()).toBeCloseTo(r("clock.getDelta"), 12);
    expect(clock.getElapsedTime()).toBeCloseTo(r("getElapsedTime"), 12);
    expect(clock.oldTime).toBe(now);
  }
  timer.dispose();
  clock.stop();
});

it("starts lazily, samples the last interval on stop, and restarts at zero", () => {
  let now = 100;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  vi.spyOn(console, "warn").mockImplementation(() => {});
  const lazy = new Clock(),
    explicit = new Clock(false);
  expect(explicit.getDelta()).toBe(0);
  expect(explicit.running).toBe(false);
  expect(lazy.getElapsedTime()).toBe(0);
  expect(lazy.running).toBe(true);
  expect(lazy.startTime).toBe(now);
  now = 300;
  expect(lazy.getElapsedTime()).toBe(0.2);
  now = 350;
  lazy.stop();
  expect(lazy.autoStart).toBe(false);
  expect(lazy.running).toBe(false);
  now = 500;
  expect(lazy.getElapsedTime()).toBe(0.25);
  expect(lazy.getDelta()).toBe(0);
  lazy.start();
  expect(lazy.elapsedTime).toBe(0);
  expect(lazy.startTime).toBe(500);
});

it("excludes hidden intervals, reconnects cleanly and disposes listeners", () => {
  let now = 125;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  const first = new EventTarget(),
    other = new EventTarget();
  first.hidden = false;
  other.hidden = false;
  const remove = vi.spyOn(first, "removeEventListener"),
    removeOther = vi.spyOn(other, "removeEventListener");
  const timer = new Timer().setTimescale(1.5).connect(first);
  const tick = (step, delta, elapsed) => {
    now += step;
    timer.update();
    expect(timer.getDelta()).toBeCloseTo(delta, 12);
    expect(timer.getElapsed()).toBeCloseTo(elapsed, 12);
  };
  // The r187 visibility trace in r187-visible-timer.test.mjs.
  tick(20, 0.03, 0.03);
  now += 500;
  timer.reset();
  tick(4, 0.006, 0.036);
  first.hidden = true;
  first.dispatchEvent(new Event("visibilitychange"));
  tick(900, 0, 0.036);
  now += 2000;
  first.hidden = false;
  first.dispatchEvent(new Event("visibilitychange"));
  tick(10, 0.015, 0.051);
  timer.disconnect();
  expect(remove).toHaveBeenCalledOnce();
  first.hidden = true;
  tick(12, 0.018, 0.069);
  timer.connect(first).connect(other);
  expect(remove).toHaveBeenCalledTimes(2);
  timer.dispose();
  timer.dispose();
  expect(removeOther).toHaveBeenCalledOnce();
});

it("keeps repeated reads stable and rejects invalid samples before accumulation", () => {
  let now = 1000;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  const timer = new Timer().setTimescale(-2).update(1010);
  now += 50;
  expect(timer.getDelta()).toBe(-0.02);
  expect(timer.getElapsed()).toBe(-0.02);
  expect(() => timer.setTimescale(Infinity)).toThrow(RangeError);
  expect(() => timer.update(NaN)).toThrow(RangeError);
  expect(timer.getTimescale()).toBe(-2);
  expect(timer.update(1005).getDelta()).toBeCloseTo(0, 12);
  expect(timer.update().getElapsed()).toBeCloseTo(-0.1, 12);
});
