import { Vector3 } from "@fourjs/math";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Timeline } from "../src/timeline.js";
import { tween } from "../src/tween.js";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("§16 timeline channel sequencing", () => {
  it("preserves adjacent segments, reverse seeks and loop restarts even when placed out of order", () => {
    const target = { x: 0, y: 0 };
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const t = new Timeline()
      .at(1, tween(target, { x: 20 }, 1))
      .at(0, tween(target, { x: 10, y: 4 }, 1))
      .loop(2)
      .play();
    for (const [time, x] of [
      [0, 0],
      [0.5, 5],
      [1, 10],
      [1.5, 15],
      [0.5, 5],
    ]) {
      t.seek(time);
      expect(target.x).toBeCloseTo(x);
      expect(target.y).toBeCloseTo(Math.min(time * 4, 4));
    }
    t.advance(1.75);
    expect(target.x).toBeCloseTo(2.5);
    expect(warn).not.toHaveBeenCalled();
  });
  it("samples eased handoffs and warns only for overlapping windows", () => {
    const target = { x: 0 };
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const t = new Timeline()
      .at(0, tween(target, { x: 8 }, 2).ease("quadratic-in"))
      .at(1, tween(target, { x: 10 }, 1))
      .play();
    t.seek(0.5);
    expect(target.x).toBeCloseTo(0.5);
    t.seek(1);
    expect(target.x).toBeCloseTo(2);
    t.seek(1.5);
    expect(target.x).toBeCloseTo(6);
    expect(warn).toHaveBeenCalledTimes(1);
  });
  it("uses a stable copy of a vector endpoint through a delay and keeps explicit from values", () => {
    const target = { position: new Vector3() };
    const t = new Timeline()
      .at(0, tween(target, { position: new Vector3(2, 0, 0) }, 1))
      .at(0, tween(target, { position: new Vector3(4, 0, 0) }, 1).delay(1.5))
      .at(
        3,
        tween(target, { position: new Vector3(8, 0, 0) }, 1).from({
          position: new Vector3(6, 0, 0),
        }),
      )
      .play();
    t.seek(1.25);
    expect(target.position.x).toBe(2);
    t.seek(2);
    expect(target.position.x).toBe(3);
    t.seek(3.5);
    expect(target.position.x).toBe(7);
    t.seek(0.75);
    expect(target.position.x).toBe(1.5);
  });
  it("lets an external claim revoke all windows without losing independent channels", () => {
    const target = { x: 0, y: 0 };
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const t = new Timeline()
      .at(0, tween(target, { x: 2, y: 6 }, 1))
      .at(1, tween(target, { x: 4 }, 1))
      .play();
    const external = tween(target, { x: 40 }, 1).play().seek(0.5);
    t.seek(1.5);
    expect(target).toEqual({ x: 20, y: 6 });
    t.seek(0.5);
    expect(target).toEqual({ x: 20, y: 3 });
    t.stop();
    external.seek(1);
    expect(target.x).toBe(40);
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

describe("§16 nested channels", () => {
  it("plays forward and backward across the nested-to-direct boundary", () => {
    const target = { x: 0 };
    const t = new Timeline()
      .at(0, new Timeline().at(0, tween(target, { x: 10 }, 1)))
      .at(1, tween(target, { x: 20 }, 1))
      .play();
    t.advance(0.5);
    expect(target.x).toBe(5);
    t.advance(1);
    expect(target.x).toBe(15);
    t.reverse().advance(1);
    expect(target.x).toBe(5);
  });

  it("chains both directions across multiple levels without moving marker cursors", () => {
    const o = { x: 0 };
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const marker = vi.fn();
    const inner = new Timeline().at(0, tween(o, { x: 10 }, 1)).at(0.5, marker);
    const t = new Timeline()
      .at(2, tween(o, { x: 20 }, 1))
      .at(1, new Timeline().at(0, inner))
      .at(0, tween(o, { x: 4 }, 1))
      .loop(2)
      .play();
    for (const [time, x] of [
      [0.5, 2],
      [1.5, 7],
      [2.5, 15],
      [1, 4],
      [0, 0],
    ]) {
      t.seek(time);
      expect(o.x).toBe(x);
    }
    expect(marker).not.toHaveBeenCalled();
    t.advance(4.5);
    expect(o.x).toBe(7);
    expect(marker).toHaveBeenCalledTimes(2);
    expect(warn).not.toHaveBeenCalled();
  });
  it("hands a looping child's last value to a direct sibling and rewinds its clock", () => {
    const o = { x: 0 };
    const t = new Timeline()
      .at(0, tween(o, { x: 4 }, 1))
      .at(
        1,
        new Timeline()
          .at(0, tween(o, { x: 10 }, 1))
          .at(1, tween(o, { x: 14 }, 1))
          .loop(2),
      )
      .at(5, tween(o, { x: 20 }, 1))
      .play();
    for (const [time, x] of [
      [0.5, 2],
      [1.5, 7],
      [2.5, 12],
      [3, 4],
      [4.5, 12],
      [5.5, 17],
      [1.5, 7],
    ]) {
      t.seek(time);
      expect(o.x).toBe(x);
    }
  });
  it("samples interrupted nested loops, warns on overlap and yields to external writers", () => {
    const o = { x: 0 };
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const t = new Timeline()
      .at(0, new Timeline().at(0, tween(o, { x: 10 }, 1)).loop(Infinity))
      .at(1.5, tween(o, { x: 15 }, 1))
      .play();
    t.seek(2);
    expect(o.x).toBe(10);
    t.seek(0.25);
    expect(o.x).toBe(2.5);
    expect(warn).toHaveBeenCalledTimes(1);
    const external = tween(o, { x: 30 }, 1).play().seek(1);
    t.seek(2);
    t.seek(0.5);
    expect(o.x).toBe(30);
    external.stop();
    t.stop();
  });
});
