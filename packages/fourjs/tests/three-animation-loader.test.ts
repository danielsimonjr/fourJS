import { expect, it } from "vitest";
import * as THREE from "three";
import { AssetManager } from "@fourjs/assets";
import { createThreeAnimationLoader } from "../src/index.js";

it("loads AnimationLoader arrays and individual Three clip exports through the native manager", async () => {
  const reference = new THREE.AnimationClip("translation", 1, [
    new THREE.NumberKeyframeTrack(".value", [0, 1], [3, 7]),
  ]);
  const raw = reference.toJSON();
  const fetch = (url: string) =>
    Promise.resolve(
      new Response(JSON.stringify(url.endsWith("array") ? [raw, raw] : raw)),
    );
  const manager = new AssetManager({ fetch }),
    loader = createThreeAnimationLoader({ mapPath: () => "position.x" });
  const clips = await manager.load("/array", loader);
  expect(clips).toHaveLength(2);
  expect(clips[0].uuid).toBe(reference.uuid);
  expect(clips[0].tracks[0].path).toBe("position.x");
  expect(clips[0].tracks[0].sample(0.25, 0)).toBe(4);
  expect(clips[1].tracks[0]).not.toBe(clips[0].tracks[0]);
  const single = await manager.load("/single", createThreeAnimationLoader());
  expect(single[0].tracks[0].path).toBe(".value");
  manager.dispose();
});
