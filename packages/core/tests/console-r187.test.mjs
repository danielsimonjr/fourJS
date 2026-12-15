import { expect, it, vi } from "vitest";
import * as THREE from "three";
import {
  devWarn,
  devWarnOnce,
  devLog,
  devError,
  setDevConsoleFunction,
  getDevConsoleFunction,
  resetDevWarnings,
} from "../src/index.js";

it("routes and restores development messages like the r187 console functions", () => {
  const saved = THREE.getConsoleFunction();
  const previous = getDevConsoleFunction();
  const native = vi.fn(),
    reference = vi.fn();
  const detail = { id: 17 };
  try {
    THREE.setConsoleFunction(reference);
    setDevConsoleFunction(native);
    expect(THREE.getConsoleFunction()).toBe(reference);
    expect(getDevConsoleFunction()).toBe(native);
    for (const [fn, ref] of [
      [devLog, THREE.log],
      [devWarn, THREE.warn],
      [devError, THREE.error],
    ]) {
      fn("test", detail, 2);
      ref("test", detail, 2);
    }
    for (let i = 0; i < 2; i++) {
      devWarnOnce("r187-key", "single emission", detail);
      THREE.warnOnce("single emission", detail);
    }
    expect(native.mock.calls).toEqual(
      reference.mock.calls.map(([level, message, ...args]) => [
        level,
        message.replace(/^THREE\./, "[fourJS] "),
        ...args,
      ]),
    );
    expect(native).toHaveBeenCalledTimes(4);
    setDevConsoleFunction(null);
    THREE.setConsoleFunction(null);
    expect(getDevConsoleFunction()).toBe(THREE.getConsoleFunction());
    for (const [level, fn] of [
      ["log", devLog],
      ["warn", devWarn],
      ["error", devError],
    ]) {
      const host = vi.spyOn(console, level).mockImplementation(() => {});
      fn("restored");
      expect(host).toHaveBeenCalledWith("[fourJS] restored");
    }
    expect(native).toHaveBeenCalledTimes(4);
  } finally {
    vi.restoreAllMocks();
    resetDevWarnings();
    setDevConsoleFunction(previous);
    THREE.setConsoleFunction(saved);
  }
});
