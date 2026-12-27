import { expect, it } from "vitest";
import van, { van as named, type StateView } from "../src/van.js";
import debug, { van as diagnostics } from "../src/van-debug.js";

it("shares production and debug exports without installing a DOM", () => {
  expect(van).toBe(named);
  expect(debug).toBe(diagnostics);
  expect(debug.startCapturingErrors()).toEqual([]);
  try {
    expect(debug.capturedErrors).toEqual([]);
  } finally {
    debug.stopCapturingErrors();
  }
  expect(debug.capturedErrors).toBeNull();
});

it("batches observed writes and leaves raw reads untracked", async () => {
  const source = van.state(1);
  const incidental = van.state(10);
  const values: number[] = [];
  const total: StateView<number> = van.derive(() => {
    values.push(source.val);
    return source.val + incidental.rawVal;
  });
  incidental.val = 20;
  await Promise.resolve();
  expect(total.val).toBe(11);
  source.val = 2;
  source.val = 3;
  expect(source.oldVal).toBe(1);
  expect(source.rawVal).toBe(3);
  await Promise.resolve();
  expect(values).toEqual([1, 3]);
  expect(total.val).toBe(23);
  expect(source.oldVal).toBe(3);
});
