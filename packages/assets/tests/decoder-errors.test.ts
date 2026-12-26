import { expect, it, vi } from "vitest";
import { FourError } from "@fourjs/core";
import {
  AssetManager,
  type AssetLoader,
  createTextureLoader,
  createDdsBlockLoader,
  createKtx1BlockLoader,
  createKtx1TextureLoader,
  createDdsTextureLoader,
  createTgaTextureLoader,
  createTiffTextureLoader,
  createKtx2ImageLoader,
  createKtx2BlockLoader,
  createPvrLoader,
  createExrLoader,
  createNrrdLoader,
  createMddLoader,
} from "../src/index.js";
import { createJxlLoader } from "../src/jxl.js";

const response = () => new Response(new Uint8Array(2));

for (const loader of [
  createKtx1TextureLoader(),
  createDdsTextureLoader(),
  createTgaTextureLoader(),
  createTiffTextureLoader(),
  createDdsBlockLoader(),
  createKtx1BlockLoader(),
  createPvrLoader(),
  createJxlLoader({ decoder: "portable" }),
  createKtx2ImageLoader(),
  createKtx2BlockLoader(),
  createExrLoader(),
  createNrrdLoader(),
  createMddLoader(),
]) {
  it(
    loader.name +
      " keeps the same typed refusal directly and through AssetManager",
    async () => {
      const url = "/bad." + loader.name;
      const manager = new AssetManager({
        fetch: () => Promise.resolve(response()),
      });
      const direct = await loader
        .load(response(), url)
        .catch((error: unknown) => error);
      expect(direct).toBeInstanceOf(FourError);
      if (!(direct instanceof FourError)) throw direct;
      await expect(
        manager.load(url, loader as AssetLoader<unknown>),
      ).rejects.toMatchObject({ code: direct.code, message: direct.message });
      if (direct.code === "ASSET_LOAD_FAILED") {
        expect(direct.cause).toBeInstanceOf(Error);
        expect(direct.context).toMatchObject({
          loader: loader.name,
          url,
          status: 200,
        });
      }
      if ("parse" in loader) {
        await expect(
          Promise.resolve().then<unknown>(() =>
            loader.parse(new ArrayBuffer(2)),
          ),
        ).rejects.toMatchObject({ code: direct.code, message: direct.message });
      }
    },
  );
}
it("preserves the original error and loader limits across synchronous and response paths", async () => {
  const loader = createDdsBlockLoader({ maximumBytes: 1 });
  const expected = {
    code: "ASSET_LOAD_FAILED",
    cause: expect.any(RangeError),
    context: expect.objectContaining({ maximumBytes: 1 }),
  };
  expect(() => loader.parse(new ArrayBuffer(2))).toThrow(
    expect.objectContaining(expected),
  );
  await expect(loader.load(response(), "bad.dds")).rejects.toMatchObject(
    expected,
  );
});
it("preserves typed decoder failures and retains non-Error causes", async () => {
  const refusal = new FourError("UNTRUSTED_INPUT_REJECTED", "invalid");
  for (const cause of [refusal, 42]) {
    const loader = createTextureLoader({
      decode: vi.fn().mockRejectedValue(cause),
    });
    const result = loader.parse(new ArrayBuffer(2));
    if (cause === refusal) await expect(result).rejects.toBe(refusal);
    else
      await expect(result).rejects.toMatchObject({
        code: "ASSET_LOAD_FAILED",
        cause,
      });
  }
});
