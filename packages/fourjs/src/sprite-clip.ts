import {
  AnimationClip,
  AnimationTrack,
  discreteAdapterFor,
} from "@fourjs/animation";
import type { SpriteAtlas, AtlasFrame } from "@fourjs/assets";

/**
 * Build a step track on Sprite.frame from a named atlas sequence.
 * Repeated names hold a pose. Every key, including the last, lasts 1/fps seconds.
 * Use AnimationMixer for playback, seeking and looping.
 */
export function createSpriteClip(
  name: string,
  atlas: SpriteAtlas,
  frames: readonly string[],
  fps: number,
): AnimationClip {
  if (
    !frames.length ||
    !Number.isFinite(fps) ||
    fps <= 0 ||
    !Number.isFinite(frames.length / fps)
  )
    throw new RangeError(
      "Expected sprite frames and a finite positive playback rate",
    );
  const values = Array.from(frames, (key) => atlas.get(key));
  const track = new AnimationTrack({
    path: "frame",
    times: values.map((_, index) => index / fps),
    values,
    interpolation: "step",
    adapter: discreteAdapterFor<AtlasFrame>(),
  });
  return new AnimationClip({
    name,
    tracks: [track],
    duration: frames.length / fps,
  });
}
