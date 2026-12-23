import { expect, it, vi } from "vitest";
import { FrameTimer } from "../src/frame-timer.js";

// [delta, elapsed] from the r187 Timer after each tick below
const r187 = [
  [0.03, 0.03],
  [0.006, 0.036],
  [0, 0.036],
  [0.015, 0.051],
  [0.018, 0.069],
];

it("compares r187 scaled deltas after a reset and visibility changes", () => {
  let now = 125;
  const clock = vi.spyOn(performance, "now").mockImplementation(() => now);
  const document = new EventTarget();
  document.hidden = false;
  const native = new FrameTimer();
  const frames = r187.values();
  native.connect(document);
  const tick = (ms) => {
    now += ms;
    native.update(now);
    const [delta, elapsed] = frames.next().value;
    expect(native.delta).toBeCloseTo(delta, 12);
    expect(native.elapsed).toBeCloseTo(elapsed, 12);
  };
  const visible = (flag) => {
    document.hidden = !flag;
    document.dispatchEvent(new Event("visibilitychange"));
  };
  try {
    native.timeScale = 1.5;
    expect(native.timeScale).toBe(1.5);
    tick(20);
    now += 500;
    native.reset();
    tick(4);
    visible(false);
    tick(900);
    now += 2000;
    visible(true);
    tick(10);
    native.disconnect();
    visible(false);
    tick(12);
    expect(native.elapsed).toBeCloseTo(0.069, 12);
  } finally {
    native.dispose();
    clock.mockRestore();
  }
});
