import { expect, it, vi } from "vitest";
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
  const previous = getDevConsoleFunction();
  const native = vi.fn();
  const detail = { id: 17 };
  try {
    setDevConsoleFunction(native);
    expect(getDevConsoleFunction()).toBe(native);
    for (const fn of [devLog, devWarn, devError]) fn("test", detail, 2);
    for (let i = 0; i < 2; i++)
      devWarnOnce("r187-key", "single emission", detail);
    // r187 log, warn, error and warnOnce make the same calls with "THREE." as the prefix.
    expect(native.mock.calls).toEqual([
      ["log", "[fourJS] test", { id: 17 }, 2],
      ["warn", "[fourJS] test", { id: 17 }, 2],
      ["error", "[fourJS] test", { id: 17 }, 2],
      ["warn", "[fourJS] single emission", { id: 17 }],
    ]);
    expect(native).toHaveBeenCalledTimes(4);
    setDevConsoleFunction(null);
    expect(getDevConsoleFunction()).toBeNull();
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
  }
});
