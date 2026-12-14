import { expect, it } from "vitest";
import * as T from "three";
import { AnimationMixer } from "@fourjs/animation";
import {
  AssetManager,
  AssetLoaderRegistry,
  AssetLoadingLifecycle,
  jsonLoader,
} from "@fourjs/assets";
import { createThreeObjectLoader, writeThreeObject } from "../src/index.ts";

it("shares a routed Object JSON transport across cancellation and round-trips the surviving animated mesh", async () => {
  const shape = new T.BufferGeometry();
  shape.setAttribute(
    "position",
    new T.Float32BufferAttribute([0, 0, 0, 2, 0, 0, 0, 1, 0], 3),
  );
  shape.setIndex([2, 0, 1]);
  const mesh = new T.Mesh(
    shape,
    new T.MeshStandardMaterial({ color: 0x336699, roughness: 0.375 }),
  );
  mesh.animations = [
    new T.AnimationClip("rise", 2, [
      new T.NumberKeyframeTrack(".position[y]", [0, 2], [1, 5]),
    ]),
  ];
  const document = JSON.stringify(mesh.toJSON());
  const url = "meshes/lift.object.json";
  const rewrite = (path) => "https://assets.example/" + path;
  const ref = new T.LoadingManager().setURLModifier(rewrite);
  const registry = new AssetLoaderRegistry();
  const loader = createThreeObjectLoader();
  for (const r of [ref, registry]) {
    r.addHandler(/\.object\.json$/g, loader);
    r.addHandler(/\.json$/, jsonLoader);
  }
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
    expect(registry.getHandler(url)).toBe(ref.getHandler(url));
    const a = manager.load(url, registry.getHandler(url), {
      signal: controller.signal,
    });
    const b = manager.load(url, registry.getHandler(url));
    controller.abort();
    await expect(a).rejects.toMatchObject({ context: { reason: "aborted" } });
    const asset = await b;
    expect(requests).toHaveLength(1);
    expect(requests[0][0]).toBe(ref.resolveURL(url));
    expect(requests[0][1].aborted).toBe(false);
    expect(progress).toEqual([[url, 1, 1]]);
    expect(manager.refCount(url, loader)).toBe(1);
    const node = asset.root;
    const reloaded = new T.ObjectLoader().parse(
      JSON.parse(JSON.stringify(writeThreeObject(node))),
    );
    expect(reloaded.geometry.index.array).toEqual(shape.index.array);
    expect(reloaded.geometry.attributes.position.array).toEqual(
      shape.attributes.position.array,
    );
    expect(reloaded.material.color.getHex()).toBe(0x336699);
    expect(reloaded.material.roughness).toBe(0.375);
    node.transformAuthority = "animation";
    const action = new AnimationMixer(asset.animationTarget(node)).play(
      asset.nodeAnimations.get(node)[0],
    );
    const mixer = new T.AnimationMixer(reloaded);
    mixer.clipAction(reloaded.animations[0]).play();
    for (const t of [0, 0.5, 1.75]) {
      action.seek(t);
      mixer.setTime(t);
      expect(node.position.y).toBeCloseTo(1 + 2 * t, 6);
      expect(reloaded.position.y).toBeCloseTo(node.position.y, 6);
    }
    manager.release(url, loader);
    expect(manager.has(url, loader)).toBe(false);
  } finally {
    manager.dispose();
  }
});
