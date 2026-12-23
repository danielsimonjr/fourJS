import { expect, it } from "vitest";
import { EventEmitter } from "../src/events.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const recording = recorded(import.meta.url);

it("queries callback identity by event type throughout the r187 registration lifecycle", () => {
  const r187 = recording.inOrder("queries callback identity by event type");

  const emitter = new EventEmitter();
  const later = () => {};
  const membership = (type, fn) =>
    expect(emitter.listenerCount(type, fn) > 0).toBe(r187("hasEventListener"));
  const check = () => {
    for (const type of ["change", "move"])
      for (const fn of [first, later]) membership(type, fn);
  };
  function first() {
    emitter.off("change", later);
    check();
  }
  check();
  for (const [type, fn] of [
    ["change", first],
    ["change", later],
    ["move", later],
  ]) {
    emitter.on(type, fn);
  }
  check();
  emitter.emit("change", {});
  check();
  emitter.off("move", later);
  check();
});

it("counts repeated registrations and excludes spent one-shot callbacks during dispatch", () => {
  const emitter = new EventEmitter(),
    fn = () => expect(emitter.listenerCount("once", fn)).toBe(0);
  emitter.once("once", fn);
  emitter.emit("once", {});
  const unsubscribe = emitter.on("many", fn);
  emitter.on("many", fn);
  emitter.on("many", () => {});
  expect(emitter.listenerCount("many", fn)).toBe(2);
  unsubscribe();
  expect(emitter.listenerCount("many", fn)).toBe(1);
  expect(emitter.listenerCount("many")).toBe(2);
});
