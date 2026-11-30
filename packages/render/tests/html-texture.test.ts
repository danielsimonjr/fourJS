import { expect, it, vi } from "vitest";
import { HTMLTexture } from "../src/html-texture.js";

function canvas() {
  const listeners = new Set<(e: { changedElements?: object[] }) => void>();
  const closed = vi.fn();
  return {
    closed,
    listeners,
    requestPaint: vi.fn(),
    getElementImageDefaultSize: vi.fn(() => ({ width: 3, height: 2 })),
    captureElementImage: vi.fn(() => ({ close: closed })),
    addEventListener: (
      _t: string,
      l: (e: { changedElements?: object[] }) => void,
    ) => listeners.add(l),
    removeEventListener: (
      _t: string,
      l: (e: { changedElements?: object[] }) => void,
    ) => listeners.delete(l),
    paint(changedElements?: object[]) {
      for (const l of listeners) l({ changedElements });
    },
  };
}
it("isolates siblings, closes snapshots once and rebinds only its own listener", () => {
  const a = canvas(),
    b = canvas(),
    element = { parentElement: a },
    sibling = { parentElement: a };
  const t = new HTMLTexture(element),
    s = new HTMLTexture(sibling);
  a.paint();
  expect([t.width, t.height, t.version, s.version]).toEqual([3, 2, 1, 1]);
  a.paint([element]);
  expect([t.version, s.version, a.closed.mock.calls.length]).toEqual([2, 1, 1]);
  element.parentElement = b;
  a.paint([element]);
  expect(t.version).toBe(2);
  t.requestPaint();
  expect(a.listeners.size).toBe(1);
  b.paint([]);
  expect(t.drawable!.canvas).toBe(b);
  const late = [...b.listeners][0];
  t.dispose();
  t.dispose();
  late({});
  expect(b.closed).toHaveBeenCalledTimes(1);
  expect(t.drawable).toBeUndefined();
  expect(() => t.requestPaint()).toThrow("disposed");
  s.dispose();
});
it("retains the last valid paint through zero size, oversize, capture errors and late callbacks", () => {
  const a = canvas(),
    element = { parentElement: a };
  expect(() => new HTMLTexture(element, { maximumBytes: 3 })).toThrow(
    "byte limit",
  );
  expect(() => new HTMLTexture({ parentElement: null })).toThrow(
    "parent canvas",
  );
  const t = new HTMLTexture(element, { maximumBytes: 32 });
  a.paint();
  a.getElementImageDefaultSize.mockReturnValue({ width: 0, height: 0 });
  a.paint();
  expect(t.version).toBe(1);
  a.getElementImageDefaultSize.mockReturnValue({ width: 5, height: 2 });
  a.paint();
  expect(t.captureError).toBeInstanceOf(RangeError);
  a.getElementImageDefaultSize.mockReturnValue({ width: 3, height: 2 });
  a.captureElementImage.mockImplementationOnce(() => {
    throw new Error("capture");
  });
  a.paint();
  expect(t.version).toBe(1);
  a.paint();
  expect(t.version).toBe(2);
  expect(t.captureError).toBeNull();
  t.drawable!.failed("backend unavailable");
  expect(t.captureError?.message).toBe("backend unavailable");
  t.dispose();
});

it("restores a caller's 2D pixels and context after capture, including exceptions", () => {
  const host = Object.assign(canvas(), { width: 3, height: 2 });
  const original = { data: new Uint8ClampedArray(24).fill(6) },
    snapshot = { data: Uint8ClampedArray.from({ length: 24 }, (_, i) => i) };
  const ctx = {
    canvas: host,
    save: vi.fn(),
    restore: vi.fn(),
    resetTransform: vi.fn(),
    globalAlpha: 0.5,
    globalCompositeOperation: "source-over",
    shadowColor: "transparent",
    filter: "none",
    clearRect: vi.fn(),
    drawElementImage: vi.fn(),
    getImageData: vi.fn(() => original),
    putImageData: vi.fn(),
  };
  const t = new HTMLTexture({ parentElement: host }, { readbackContext: ctx });
  host.paint();
  ctx.getImageData.mockReturnValueOnce(original).mockReturnValueOnce(snapshot);
  expect(t.drawable!.readPixels!()).toEqual(
    Uint8Array.from([
      ...snapshot.data.slice(12),
      ...snapshot.data.slice(0, 12),
    ]),
  );
  expect(ctx.putImageData).toHaveBeenCalledWith(original, 0, 0);
  ctx.drawElementImage.mockImplementationOnce(() => {
    throw new Error("draw failed");
  });
  expect(() => t.drawable!.readPixels!()).toThrow("draw failed");
  expect(ctx.restore).toHaveBeenCalledTimes(2);
  host.width = 1;
  expect(() => t.drawable!.readPixels!()).toThrow("sufficiently sized");
  t.dispose();
});
