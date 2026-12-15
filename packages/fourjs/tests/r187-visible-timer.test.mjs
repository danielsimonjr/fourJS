import { Timer } from "three";
import { expect, it, vi } from "vitest";
import { FrameTimer } from "../src/frame-timer.js";

it("compares r187 scaled deltas after a reset and visibility changes", () => {
  let now = 125;
  const clock = vi.spyOn(performance, "now").mockImplementation(() => now);
  const document = new EventTarget();
  document.hidden = false;
  const timer = new Timer(),
    native = new FrameTimer();
  timer.connect(document);
  native.connect(document);
  const tick = (ms) => {
    now += ms;
    timer.update(now);
    native.update(now);
    expect(native.delta).toBeCloseTo(timer.getDelta(), 12);
    expect(native.elapsed).toBeCloseTo(timer.getElapsed(), 12);
  };
  const visible = (flag) => {
    document.hidden = !flag;
    document.dispatchEvent(new Event("visibilitychange"));
  };
  try {
    native.timeScale = 1.5;
    timer.setTimescale(1.5);
    expect(native.timeScale).toBe(timer.getTimescale());
    tick(20);
    now += 500;
    timer.reset();
    native.reset();
    tick(4);
    visible(false);
    tick(900);
    now += 2000;
    visible(true);
    tick(10);
    native.disconnect();
    timer.disconnect();
    visible(false);
    tick(12);
    expect(native.elapsed).toBeCloseTo(0.069, 12);
  } finally {
    native.dispose();
    timer.dispose();
    clock.mockRestore();
  }
});
