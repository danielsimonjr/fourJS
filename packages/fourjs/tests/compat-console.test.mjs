import { expect, it, vi, afterEach } from "vitest";
import { getDevConsoleFunction } from "@fourjs/core";
import * as F from "../src/compat/three.js";
import * as GPU from "../src/compat/webgpu.js";

afterEach(() => {
  F.setConsoleFunction(null);
  vi.restoreAllMocks();
});

it("preserves per-level callback arguments and restores the host independently of native output", () => {
  const native = getDevConsoleFunction();
  const handler = vi.fn();
  const value = { id: 8 };
  expect(F.getConsoleFunction()).toBeNull();
  F.setConsoleFunction(handler);
  expect(GPU.getConsoleFunction()).toBe(handler);
  expect(() => F.setConsoleFunction(1)).toThrow(TypeError);
  expect(getDevConsoleFunction()).toBe(native);
  const methods = { log: F.log, warn: F.warn, error: F.error };
  for (const send of Object.values(methods)) send("test", value, 2);
  F.warnOnce("single emission", value);
  GPU.warnOnce("single emission", value);
  expect(handler.mock.calls).toEqual([
    ["log", "THREE.test", value, 2],
    ["warn", "THREE.test", value, 2],
    ["error", "THREE.test", value, 2],
    ["warn", "THREE.single emission", value],
  ]);
  expect(handler.mock.calls[0][2]).toBe(value);
  F.setConsoleFunction(null);
  expect(GPU.getConsoleFunction()).toBeNull();
  for (const [level, send] of Object.entries(methods)) {
    const host = vi.spyOn(console, level).mockImplementation(() => {});
    send("restored");
    expect(host).toHaveBeenCalledWith("THREE.restored");
  }
});

it("limits retained warnings even when a callback re-enters the logger", () => {
  const handler = vi.fn((_level, label) => {
    if (label === "THREE.first") F.warnOnce("first");
  });
  F.setConsoleFunction(handler);
  F.warnOnce("first");
  for (let i = 0; i < 4096; i++) F.warnOnce("entry" + i);
  F.warnOnce("entry4095");
  F.warnOnce("first");
  expect(handler).toHaveBeenCalledTimes(4098);
});

it("routes development warnings and unhandled loads, preserving explicit error callbacks", async () => {
  const handler = vi.fn();
  F.setConsoleFunction(handler);
  new F.Clock();
  expect(handler).toHaveBeenCalledWith(
    "warn",
    expect.stringMatching(/Clock.*deprecated/),
  );
  const url = "data:application/json,%7B";
  const loader = new F.ObjectLoader();
  const explicit = await new Promise((resolve, reject) =>
    loader.load(url, reject, undefined, resolve),
  );
  expect(explicit).toBeInstanceOf(Error);
  expect(handler).toHaveBeenCalledTimes(1);
  loader.load(url, () => {
    throw new Error("Invalid JSON accepted.");
  });
  await vi.waitFor(() =>
    expect(handler).toHaveBeenCalledWith(
      "error",
      "THREE.Loader failed",
      expect.any(Error),
    ),
  );
});
