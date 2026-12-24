import { expect, it } from "vitest";
import { AssetManager, type AssetLoader } from "../src/asset-manager.js";

it("stops a dependency graph whose documents keep naming new children", async () => {
  let fetched = 0;
  const released: string[] = [];
  const manager = new AssetManager({
    fetch: (url) => {
      fetched++;
      return Promise.resolve({
        ok: true,
        status: 200,
        arrayBuffer: () => Promise.resolve(new ArrayBuffer(0)),
        text: () => Promise.resolve(JSON.stringify([url + "0", url + "1"])),
        json: () => Promise.resolve([url + "0", url + "1"]),
      });
    },
  });
  const loader: AssetLoader<{ dependencies: string[]; dispose(): void }> = {
    name: "document",
    async load(body, url) {
      const dependencies = (await body.json()) as string[];
      return { dependencies, dispose: () => released.push(url) };
    },
  };
  await expect(
    manager.loadGraph("r", loader, { maximumAssets: 50 }),
  ).rejects.toMatchObject({
    code: "ASSET_LOAD_FAILED",
    context: { url: "r", reason: "dependency-limit", limit: 50 },
  });
  expect(fetched).toBe(50);
  expect(released).toHaveLength(50);
  expect(manager.size).toBe(0);
  await expect(manager.loadGraph("r", loader)).rejects.toMatchObject({
    context: { reason: "dependency-limit", limit: 4096 },
  });
  expect(manager.size).toBe(0);
  await expect(
    manager.loadGraph("r", loader, { maximumAssets: 0 }),
  ).rejects.toMatchObject({ code: "INVALID_APPLICATION_STATE" });
  manager.dispose();
});
