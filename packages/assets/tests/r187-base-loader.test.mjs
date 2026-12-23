import { expect, it, vi } from "vitest";
import { AssetManager, textLoader } from "../src/index.js";

it("starts no request on an idle abort and leaves later loads usable, as r187 loaders do", async () => {
  const url = "https://assets.test/contract";
  const transport = vi.fn(async () => new Response("ready"));
  const native = new AssetManager({ fetch: transport });
  try {
    expect(native.abort()).toBe(native);
    await Promise.resolve();
    expect(transport).not.toHaveBeenCalled();
    expect(native.has(url, textLoader)).toBe(false);
    const actual = await native.load(url, textLoader);
    expect(actual).toBe("ready");
    expect(transport).toHaveBeenCalledOnce();
  } finally {
    native.dispose();
  }
});
