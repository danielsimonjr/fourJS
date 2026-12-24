import { expect, it } from "vitest";
import {
  AssetManager,
  CONTENT_HASH_ALGORITHM,
  type AssetLoader,
} from "../src/index.js";

const HASH_OF_ABC = `${CONTENT_HASH_ALGORITHM}-ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad`;

/** A loader that records what it was shown and what it went on to request. */
function recorder() {
  const state = { decoded: 0, followUps: [] as string[] };
  const loader: AssetLoader<string> = {
    name: "recorder",
    async load(response, url) {
      state.decoded++;
      const text = await response.text();
      state.followUps.push(url + "#" + text);
      return text;
    },
  };
  return { state, loader };
}
const manager = (options = {}) =>
  new AssetManager({
    fetch: () => Promise.resolve(new Response("abc")),
    ...options,
  });

it("refuses bytes that match no declared hash before the loader runs", async () => {
  const { state, loader } = recorder();
  const assets = manager();
  await expect(
    assets.load("/a.txt", loader, { expectedHash: "sha256-deadbeef" }),
  ).rejects.toMatchObject({
    code: "ASSET_LOAD_FAILED",
    context: {
      reason: "hash-mismatch",
      expectedHash: "sha256-deadbeef",
      observedHash: HASH_OF_ABC,
    },
  });
  expect(state).toEqual({ decoded: 0, followUps: [] });
  expect(assets.refCount("/a.txt", loader)).toBe(0);
  expect(assets.size).toBe(0);
  // A refusal is not cached: the right hash loads the same key afterwards.
  await expect(
    assets.load("/a.txt", loader, { expectedHash: HASH_OF_ABC }),
  ).resolves.toBe("abc");
  expect(state.decoded).toBe(1);
});

it("tells each waiter of the hash it declared when none of them matches", async () => {
  const { state, loader } = recorder();
  const assets = manager();
  const first = assets.load("/a.txt", loader, { expectedHash: "sha256-01" });
  const second = assets.load("/a.txt", loader, { expectedHash: "sha256-02" });
  await expect(first).rejects.toMatchObject({
    context: { reason: "hash-mismatch", expectedHash: "sha256-01" },
  });
  await expect(second).rejects.toMatchObject({
    context: { reason: "hash-mismatch", expectedHash: "sha256-02" },
  });
  expect(state.decoded).toBe(0);
  expect(assets.size).toBe(0);
});

it("still decodes once when some waiter's hash matches or a waiter declared none", async () => {
  for (const other of [
    { expectedHash: HASH_OF_ABC },
    { hashContent: true },
    {},
  ]) {
    const { state, loader } = recorder();
    const assets = manager();
    const bad = assets.load("/a.txt", loader, { expectedHash: "sha256-00" });
    const good = assets.load("/a.txt", loader, other);
    await expect(good).resolves.toBe("abc");
    await expect(bad).rejects.toMatchObject({
      context: { reason: "hash-mismatch", expectedHash: "sha256-00" },
    });
    expect(state.decoded).toBe(1);
    expect(assets.refCount("/a.txt", loader)).toBe(1);
  }
});

it("gives a verified loader the bytes whether it reads them whole or as a stream", async () => {
  const streaming: AssetLoader<number> = {
    name: "streaming",
    async load(response) {
      const reader = response.body?.getReader();
      if (!reader) return (await response.arrayBuffer()).byteLength;
      let total = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) return total;
        total += value?.byteLength ?? 0;
      }
    },
  };
  await expect(
    manager().load("/a.txt", streaming, { expectedHash: HASH_OF_ABC }),
  ).resolves.toBe(3);
});
