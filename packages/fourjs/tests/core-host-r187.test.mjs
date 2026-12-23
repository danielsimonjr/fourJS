import { expect, it, vi } from "vitest";
import { FrameTimer, createCanvasElement } from "../src/index.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

it("creates a fresh XHTML block canvas in the chosen document like r187", () => {
  const r187 = recording.inOrder("creates a fresh XHTML block canvas in");

  const document = {
    createElementNS(namespaceURI, localName) {
      return { namespaceURI, localName, style: {} };
    },
  };
  vi.stubGlobal("document", document);
  try {
    const actual = createCanvasElement(document);
    expect(actual).toEqual(r187("createCanvasElement"));
    expect(actual).not.toBe(createCanvasElement(document));
    expect(actual.style.display).toBe("block");
  } finally {
    vi.unstubAllGlobals();
  }
});

it("samples the same scaled frame deltas as Timer and real time as Clock", () => {
  const r187 = recording.inOrder("samples the same scaled frame deltas as");

  let now = 560;
  const spy = vi.spyOn(performance, "now").mockImplementation(() => now);
  try {
    const scaled = new FrameTimer(),
      real = new FrameTimer();
    for (const [step, scale] of [
      [20, 1],
      [10, 2],
      [25, 0],
      [30, 0.5],
      [0, 1],
    ]) {
      now += step;
      scaled.timeScale = scale;
      scaled.update(now);
      expect(scaled.delta).toBeCloseTo(r187("getDelta"), 12);
      expect(scaled.elapsed).toBeCloseTo(r187("getElapsed"), 12);
      expect(real.update().delta).toBeCloseTo(r187("clock.getDelta"), 12);
      expect(real.elapsed).toBeCloseTo(r187("getElapsedTime"), 12);
    }
  } finally {
    spy.mockRestore();
  }
});
