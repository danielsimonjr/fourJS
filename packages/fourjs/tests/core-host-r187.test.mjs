import { expect, it, vi } from "vitest";
import * as three from "three";
import { FrameTimer, createCanvasElement } from "../src/index.js";

it("creates a fresh XHTML block canvas in the chosen document like r187", () => {
  const document = {
    createElementNS(namespaceURI, localName) {
      return { namespaceURI, localName, style: {} };
    },
  };
  vi.stubGlobal("document", document);
  try {
    const actual = createCanvasElement(document);
    expect(actual).toEqual(three.createCanvasElement());
    expect(actual).not.toBe(createCanvasElement(document));
    expect(actual.style.display).toBe("block");
  } finally {
    vi.unstubAllGlobals();
  }
});

it("samples the same scaled frame deltas as Timer and real time as Clock", () => {
  let now = 560;
  const spy = vi.spyOn(performance, "now").mockImplementation(() => now);
  const old = three.getConsoleFunction();
  try {
    three.setConsoleFunction(() => {});
    const timer = new three.Timer(),
      clock = new three.Clock(false);
    const scaled = new FrameTimer(),
      real = new FrameTimer();
    clock.start();
    for (const [step, scale] of [
      [20, 1],
      [10, 2],
      [25, 0],
      [30, 0.5],
      [0, 1],
    ]) {
      now += step;
      scaled.timeScale = scale;
      timer.setTimescale(scale).update(now);
      scaled.update(now);
      expect(scaled.delta).toBeCloseTo(timer.getDelta(), 12);
      expect(scaled.elapsed).toBeCloseTo(timer.getElapsed(), 12);
      expect(real.update().delta).toBeCloseTo(clock.getDelta(), 12);
      expect(real.elapsed).toBeCloseTo(clock.getElapsedTime(), 12);
    }
    timer.dispose();
    clock.stop();
  } finally {
    three.setConsoleFunction(old);
    spy.mockRestore();
  }
});
