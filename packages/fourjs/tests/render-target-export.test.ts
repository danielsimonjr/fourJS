import { parseKtx2, createExrLoader } from "@fourjs/assets";
import { RenderTarget } from "@fourjs/render";
import { expect, it } from "vitest";
import {
  exportRenderTargetKtx2,
  exportRenderTargetExr,
} from "../src/render-target-export.js";

it("retains captured dimensions, transfer, row order and attachment precision", async () => {
  for (const format of ["rgba8", "rgba16float", "rgba32float"] as const) {
    const byte = format === "rgba8";
    const target = new RenderTarget({
      width: 1,
      height: 2,
      format,
      colorSpace: byte ? "srgb" : "linear",
    });
    const data = byte
      ? new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8])
      : new Float32Array([-2, 0, 1, 4, 5, 6, 7, 8]);
    const result = await exportRenderTargetKtx2(
      {
        readPixels(requested) {
          expect(requested).toBe(target);
          target.resize(2, 1);
          return Promise.resolve(data.buffer);
        },
      },
      target,
    );
    const info = parseKtx2(result.buffer);
    expect([info.width, info.height, info.orientation, info.vkFormat]).toEqual([
      1,
      2,
      "ru",
      byte ? 43 : format === "rgba16float" ? 97 : 109,
    ]);
    const offset = info.levels[0].byteOffset;
    if (format === "rgba16float")
      expect([...new Uint16Array(result.buffer, offset)]).toEqual([
        0xc000, 0, 0x3c00, 0x4400, 0x4500, 0x4600, 0x4700, 0x4800,
      ]);
    else expect(result.slice(offset)).toEqual(new Uint8Array(data.buffer));
  }
});
it("rejects renderers without readable attachments", async () => {
  await expect(
    exportRenderTargetKtx2({}, new RenderTarget({ width: 1, height: 1 })),
  ).rejects.toThrow("readback");
});

it("linearizes sRGB color and preserves alpha on EXR capture", async () => {
  const target = new RenderTarget({ width: 1, height: 1, colorSpace: "srgb" });
  const file = await exportRenderTargetExr(
    {
      readPixels: () => Promise.resolve(Uint8Array.of(128, 0, 255, 64).buffer),
    },
    target,
    { sampleType: "float", compression: "none" },
  );
  const { data } = await createExrLoader().load(
    new Response(file),
    "capture.exr",
  );
  expect(data[0]).toBeCloseTo(0.21586, 5);
  expect(data[1]).toBe(0);
  expect(data[2]).toBe(1);
  expect(data[3]).toBeCloseTo(64 / 255, 7);
});
