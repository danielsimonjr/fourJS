import { describe, expect, it, vi } from "vitest";
import { Matrix4 } from "@fourjs/math";
import { webXRDepthReader } from "../src/webxr-depth.js";
import type {
  WebXRFrame,
  WebXRSession,
  WebXRView,
  WebXRRuntimeCpuDepth,
} from "../src/webxr-types.js";

const eye = { eye: "none" } as WebXRView;
const info: WebXRRuntimeCpuDepth = {
  width: 1,
  height: 1,
  rawValueToMeters: 0.001,
  normDepthBufferFromNormView: {
    matrix: new Float32Array(new Matrix4().elements),
  },
  data: Uint16Array.of(500).buffer,
};
const session = {
  depthUsage: "cpu-optimized",
  depthDataFormat: "unsigned-short",
} as WebXRSession;

describe("optional XR depth", () => {
  it("leaves unavailable, ungranted, inactive and unknown depth configurations empty", () => {
    const get = vi.fn(() => info),
      frame = { getDepthInformation: get } as unknown as WebXRFrame;
    const refused = {
      get depthUsage() {
        throw new DOMException("No depth feature", "InvalidStateError");
      },
    } as unknown as WebXRSession;
    expect(webXRDepthReader(refused, {}, false).read(frame, eye)).toBeNull();
    expect(webXRDepthReader(refused, {}, true).read(frame, eye)).toBeNull();
    expect(
      webXRDepthReader({ ...session, depthActive: false }, {}, true).read(
        frame,
        eye,
      ),
    ).toBeNull();
    expect(
      webXRDepthReader(
        { ...session, depthDataFormat: undefined },
        {},
        true,
      ).read(frame, eye),
    ).toBeNull();
    expect(get).not.toHaveBeenCalled();
    const broken = {
      get depthUsage() {
        throw new Error("broken XR device");
      },
    } as unknown as WebXRSession;
    expect(() => webXRDepthReader(broken, {}, true)).toThrow(
      "broken XR device",
    );
  });
  it("ignores missing platform data or invalid mappers and dimensions", () => {
    const reader = webXRDepthReader(session, {}, true);
    const raw = (item: WebXRRuntimeCpuDepth | null) =>
      reader.read(
        { getViewerPose: () => null, getDepthInformation: () => item },
        eye,
      );
    expect(raw(null)).toBeNull();
    for (const bad of [
      { ...info, width: 0 },
      { ...info, height: 0.5 },
      { ...info, rawValueToMeters: NaN },
      { ...info, rawValueToMeters: Infinity },
      { ...info, normDepthBufferFromNormView: { matrix: Float32Array.of(1) } },
      {
        ...info,
        normDepthBufferFromNormView: { matrix: new Float32Array(16).fill(NaN) },
      },
      { ...info, data: new ArrayBuffer(1) },
    ])
      expect(raw(bad)).toBeNull();
    expect(reader.read({ getViewerPose: () => null }, eye)).toBeNull();
  });
  it("keeps rendering when an old runtime does not expose XRWebGLBinding", () => {
    vi.stubGlobal("XRWebGLBinding", undefined);
    try {
      const g = webXRDepthReader(
        { ...session, depthUsage: "gpu-optimized" },
        {},
        true,
      );
      expect(g.read({ getViewerPose: () => null }, eye)).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
