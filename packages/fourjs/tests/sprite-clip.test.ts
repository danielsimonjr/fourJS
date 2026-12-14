import { it, expect } from "vitest";
import { SpriteAtlas } from "@fourjs/assets";
import { SpriteMaterial } from "@fourjs/materials";
import { Sprite, Texture } from "@fourjs/render";
import { AnimationMixer, createSpriteClip } from "../src/animation.js";

it("plays named frames on a real Sprite with step boundaries, holds and seek", () => {
  const texture = new Texture({
    width: 4,
    height: 2,
    data: new Uint8Array(32),
  });
  const atlas = new SpriteAtlas(texture, {
    a: { x: 0, y: 0, width: 2, height: 2 },
    b: { x: 2, y: 0, width: 2, height: 2 },
  });
  const sprite = new Sprite(new SpriteMaterial({ texture }));
  const clip = createSpriteClip("blink", atlas, ["a", "b", "b", "a"], 4);
  const mixer = new AnimationMixer(sprite).play(clip);
  expect(clip.duration).toBe(1);
  mixer.seek(0.249);
  expect(sprite.frame).toEqual(atlas.get("a"));
  mixer.seek(0.25);
  expect(sprite.frame).toEqual(atlas.get("b"));
  expect(sprite.geometry.uvs?.[0]).toBe(0.5);
  mixer.advance(0.25);
  expect(sprite.frame).toEqual(atlas.get("b"));
  mixer.advance(0.25);
  expect(sprite.frame).toEqual(atlas.get("a"));
  expect(sprite.geometry.uvs?.[0]).toBe(0);
  mixer.stop();
  sprite.dispose();
  texture.dispose();
});
it("rejects unresolved names, empty sequences and invalid rates at construction", () => {
  const atlas = new SpriteAtlas({ width: 1, height: 1 }, {});
  expect(() => createSpriteClip("", atlas, [], 1)).toThrow(RangeError);
  for (const rate of [0, -1, Infinity, Number.MIN_VALUE, 1])
    expect(() => createSpriteClip("oops", atlas, ["missing"], rate)).toThrow(
      RangeError,
    );
});
