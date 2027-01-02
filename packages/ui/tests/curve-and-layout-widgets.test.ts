import { describe, expect, it, vi } from "vitest";
import { SceneKeyEvent, dispatchKeyEvent } from "@fourjs/input";
import { ColorRampEditor, type UIWidget } from "../src/index.js";

function keyEvent(
  target: UIWidget,
  key: string,
  extra: Partial<{ shiftKey: boolean; ctrlKey: boolean; altKey: boolean }> = {},
) {
  return new SceneKeyEvent({
    type: "keydown",
    target,
    key,
    code: key,
    repeat: false,
    modifiers: {
      shift: extra.shiftKey ?? false,
      ctrl: extra.ctrlKey ?? false,
      alt: extra.altKey ?? false,
      meta: false,
    },
  });
}

describe("ColorRampEditor interaction", () => {
  it("dispatches keyboard edits to the ramp", () => {
    const ramp = new ColorRampEditor();
    const event = keyEvent(ramp, "ArrowRight");
    dispatchKeyEvent(event, [ramp]);
    expect(event.defaultPrevented).toBe(true);
    expect(ramp.stops[0].position).toBeCloseTo(0.05);
  });

  it("ignores disabled ramps and keys from another target", () => {
    const ramp = new ColorRampEditor();
    expect(
      ramp.handleKeyDown(keyEvent(new ColorRampEditor(), "ArrowRight")),
    ).toBe(false);
    ramp.disabled = true;
    const blocked = keyEvent(ramp, "ArrowRight");
    expect(ramp.handleKeyDown(blocked)).toBe(false);
    expect(blocked.defaultPrevented).toBe(false);
  });

  it("generates unique IDs after the default pair and rejects duplicates", () => {
    const ramp = new ColorRampEditor();
    const stop = ramp.addStop(0.5);
    expect(new Set(ramp.stops.map(({ id }) => id)).size).toBe(3);
    expect(() => ramp.addStop(0.3, undefined, stop.id)).toThrow(RangeError);
  });

  it("reserves explicit IDs before generating any and rejects duplicate inputs", () => {
    const black = [0, 0, 0, 1] as const;
    const white = [1, 1, 1, 1] as const;
    const ramp = new ColorRampEditor({
      stops: [
        { position: 0, color: black },
        { id: "stop-1", position: 1, color: white },
      ],
    });
    expect(new Set(ramp.stops.map(({ id }) => id)).size).toBe(2);
    expect(
      () =>
        new ColorRampEditor({
          stops: [
            { id: "same", position: 0, color: black },
            { id: "same", position: 1, color: white },
          ],
        }),
    ).toThrow(RangeError);
  });

  it("uses the new value at an interior step key", () => {
    const ramp = new ColorRampEditor({ interpolation: "step" });
    ramp.addStop(0.5, [1, 0, 0, 1], "middle");
    expect(ramp.sample(0.499)).toEqual([0, 0, 0, 1]);
    expect(ramp.sample(0.5)).toEqual([1, 0, 0, 1]);
  });

  it("returns independent entries and color tuples", () => {
    const ramp = new ColorRampEditor();
    const stop = ramp.addStop(0.5, [1, 0, 0, 1], "middle");
    ramp.stops[0].position = 0.8;
    stop.color[0] = 0;
    expect(ramp.stops[0].position).toBe(0);
    expect(ramp.stops[1].color).toEqual([1, 0, 0, 1]);
  });
});

describe("ColorRampEditor", () => {
  it("samples linear, smooth, and step gradients and manages stops", () => {
    const changes: unknown[] = [];
    const ramp = new ColorRampEditor({
      stops: [
        { id: "start", position: 0, color: [0, 0, 0, 1] },
        { id: "end", position: 1, color: [1, 0.5, 0, 1] },
      ],
      onChange: (event) => changes.push(event),
    });

    expect(ramp.stops).toHaveLength(2);
    expect(ramp.interpolation).toBe("linear");
    expect(ramp.sample(-0.5)).toEqual([0, 0, 0, 1]);
    expect(ramp.sample(1.5)).toEqual([1, 0.5, 0, 1]);
    expect(ramp.sample(0.5)).toEqual([0.5, 0.25, 0, 1]);

    // Auto-sampled middle stop
    const mid = ramp.addStop(0.5);
    expect(mid.color).toEqual([0.5, 0.25, 0, 1]);
    expect(ramp.stops).toHaveLength(3);
    expect(ramp.selectedStopId).toBe(mid.id);

    ramp.setStopColor(mid.id, [0, 1, 0.5, 0.8]);
    expect(ramp.sample(0.5)).toEqual([0, 1, 0.5, 0.8]);

    ramp.interpolation = "step";
    expect(ramp.sample(0.25)).toEqual([0, 0, 0, 1]);
    expect(ramp.sample(0.75)).toEqual([0, 1, 0.5, 0.8]);

    ramp.interpolation = "smooth";
    const s25 = ramp.sample(0.25);
    expect(s25[1]).toBeCloseTo(0.5, 5);
    expect(ramp.sample(0.5)).toEqual([0, 1, 0.5, 0.8]);

    ramp.moveStop(mid.id, 0.25);
    expect(ramp.stops.find((s) => s.id === mid.id)?.position).toBeCloseTo(0.25);

    // Keyboard nudging, fine step, cycle, Home/End, Delete
    ramp.selectStop(mid.id);
    ramp.handleKeyDown(keyEvent(ramp, "ArrowRight"));
    expect(ramp.stops.find((s) => s.id === mid.id)?.position).toBeCloseTo(0.3);
    ramp.handleKeyDown(keyEvent(ramp, "ArrowLeft", { shiftKey: true }));
    expect(ramp.stops.find((s) => s.id === mid.id)?.position).toBeCloseTo(0.29);
    ramp.handleKeyDown(keyEvent(ramp, "Home"));
    expect(ramp.stops.find((s) => s.id === mid.id)?.position).toBe(0);
    ramp.handleKeyDown(keyEvent(ramp, "End"));
    expect(ramp.stops.find((s) => s.id === mid.id)?.position).toBe(1);
    ramp.handleKeyDown(keyEvent(ramp, "PageUp"));
    ramp.handleKeyDown(keyEvent(ramp, "PageDown"));
    ramp.selectStop(mid.id);
    ramp.handleKeyDown(keyEvent(ramp, "Delete"));
    expect(ramp.stops).toHaveLength(2);

    // Cannot delete below 2 stops
    expect(ramp.removeStop("start")).toBe(false);
    expect(ramp.stops).toHaveLength(2);
    expect(ramp.removeStop("missing")).toBe(false);
    expect(ramp.moveStop("missing", 0.5)).toBe(false);
    expect(ramp.setStopColor("missing", [1, 1, 1, 1])).toBe(false);
    expect(ramp.selectStop("missing")).toBe(false);
    expect(ramp.handleKeyDown(keyEvent(ramp, "KeyX"))).toBe(false);
    expect(changes.length).toBeGreaterThan(0);

    // Default constructor creates a black-to-white ramp
    const def = new ColorRampEditor();
    expect(def.stops).toHaveLength(2);
    expect(def.sample(0.5)).toEqual([0.5, 0.5, 0.5, 1]);
  });
});
