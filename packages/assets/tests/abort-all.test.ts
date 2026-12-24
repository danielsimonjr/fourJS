import { expect, it } from "vitest";
import { AssetManager, binaryLoader, textLoader } from "../src/index.js";

it("aborts every pending load even when one abort handle throws", async () => {
  let handles = 0;
  const aborted: number[] = [];
  const assets = new AssetManager({
    fetch: () => new Promise<Response>(() => undefined),
    abortController: () => {
      const index = handles++;
      const controller = new AbortController();
      return {
        signal: controller.signal,
        abort() {
          aborted.push(index);
          controller.abort();
          if (index === 0) throw new Error("handle failed");
        },
      };
    },
  });
  const first = assets.load("/a.bin", binaryLoader);
  const second = assets.load("/b.txt", textLoader);
  expect(() => assets.abort()).toThrow("handle failed");
  expect(aborted).toEqual([0, 1]);
  for (const load of [first, second])
    await expect(load).rejects.toMatchObject({
      code: "ASSET_LOAD_FAILED",
      context: { reason: "aborted" },
    });
  expect(assets.size).toBe(0);
});
