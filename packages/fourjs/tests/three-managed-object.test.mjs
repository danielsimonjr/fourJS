import { expect, it } from "vitest";
import { AnimationMixer } from "@fourjs/animation";
import {
  AssetManager,
  AssetLoaderRegistry,
  AssetLoadingLifecycle,
  jsonLoader,
} from "@fourjs/assets";
import { createThreeObjectLoader, writeThreeObject } from "../src/index.ts";
import { recorded } from "../../../tools/reference/recorded.mjs";
import { readByThree } from "./three-export.mjs";

const reference = recorded(import.meta.url);

it("shares a routed Object JSON transport across cancellation and round-trips the surviving animated mesh", async () => {
  // An r187 indexed triangle with a standard material and a two-second rise.
  const source = reference("animated mesh");
  const document = JSON.stringify(source);
  const url = "meshes/lift.object.json";
  const rewrite = (path) => "https://assets.example/" + path;
  const registry = new AssetLoaderRegistry();
  const loader = createThreeObjectLoader();
  registry.addHandler(/\.object\.json$/g, loader);
  registry.addHandler(/\.json$/, jsonLoader);
  const requests = [],
    progress = [];
  const manager = new AssetManager({
    abortController: () => new AbortController(),
    lifecycle: new AssetLoadingLifecycle({
      onProgress: (...args) => progress.push(args),
    }),
    fetch: async (path, init) => {
      requests.push([path, init.signal]);
      return new Response(document);
    },
  });
  manager.setURLModifier(rewrite);
  const controller = new AbortController();
  try {
    // An r187 LoadingManager with the same handlers and URL modifier also picks
    // `loader` and requests the same address.
    expect(registry.getHandler(url)).toBe(loader);
    const a = manager.load(url, registry.getHandler(url), {
      signal: controller.signal,
    });
    const b = manager.load(url, registry.getHandler(url));
    controller.abort();
    await expect(a).rejects.toMatchObject({ context: { reason: "aborted" } });
    const asset = await b;
    expect(requests).toHaveLength(1);
    expect(requests[0][0]).toBe(
      "https://assets.example/meshes/lift.object.json",
    );
    expect(requests[0][1].aborted).toBe(false);
    expect(progress).toEqual([[url, 1, 1]]);
    expect(manager.refCount(url, loader)).toBe(1);
    const node = asset.root;
    const times = [0, 0.5, 1.75];
    const reloaded = readByThree(
      reference,
      "animated mesh export",
      writeThreeObject(node),
    );
    expect(reloaded.geometry.index.array).toEqual([2, 0, 1]);
    expect(reloaded.geometry.attributes.position.array).toEqual([
      0, 0, 0, 2, 0, 0, 0, 1, 0,
    ]);
    expect(reloaded.material.color).toBe(0x336699);
    expect(reloaded.material.roughness).toBe(0.375);
    node.transformAuthority = "animation";
    const action = new AnimationMixer(asset.animationTarget(node)).play(
      asset.nodeAnimations.get(node)[0],
    );
    for (const [i, t] of times.entries()) {
      action.seek(t);
      expect(node.position.y).toBeCloseTo(1 + 2 * t, 6);
      expect(reloaded.heights[i]).toBeCloseTo(node.position.y, 6);
    }
    manager.release(url, loader);
    expect(manager.has(url, loader)).toBe(false);
  } finally {
    manager.dispose();
  }
});
