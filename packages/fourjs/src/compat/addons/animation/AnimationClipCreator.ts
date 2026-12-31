import {
  createMaterialColorClip,
  createPulsationClip,
  createShakeClip,
  createVisibilityClip,
  type AnimationClip as NativeClip,
} from "@fourjs/animation";
import type { ColorRGBA, Vector3 } from "@fourjs/math";
import {
  AnimationClip,
  BooleanKeyframeTrack,
  ColorKeyframeTrack,
  NumberKeyframeTrack,
  VectorKeyframeTrack,
  type KeyframeTrack,
} from "../../animation.js";
import type { Color } from "../../basic.js";
import { MathUtils } from "../../math.js";

type Axis = "x" | "y" | "z";
const maxKeys = 100_000;

function duration(seconds: number, count = 1) {
  if (
    !(Math.fround(seconds) > 0 && Number.isFinite(Math.fround(seconds))) ||
    count < 1 ||
    count > maxKeys
  )
    throw new RangeError(
      "Expected positive finite seconds and 1 to 100,000 keys.",
    );
}
function clip(seconds: number, track: KeyframeTrack) {
  if (!track.validate())
    throw new RangeError("Invalid procedural animation samples.");
  return new AnimationClip("", seconds, [track]);
}
function component(seconds: number, field: string, axis: Axis, end: number) {
  duration(seconds);
  if (axis !== "x" && axis !== "y" && axis !== "z")
    throw new RangeError("Expected an x, y or z axis.");
  return clip(
    seconds,
    new NumberKeyframeTrack(
      "." + field + "[" + axis + "]",
      [0, seconds],
      [0, end],
    ),
  );
}
function vectorClip(source: NativeClip, path: string) {
  const [track] = source.tracks;
  const values = new Float32Array(3 * track.times.length);
  (track.values as readonly Vector3[]).forEach(({ x, y, z }, i) => {
    values[3 * i] = x;
    values[3 * i + 1] = y;
    values[3 * i + 2] = z;
  });
  return clip(
    source.duration,
    new VectorKeyframeTrack(path, track.times, values),
  );
}
function uniform() {
  return MathUtils.randFloat(0, 1);
}

/** Generate editable r187-style clips with native fourJS samplers and mixer bindings. */
export class AnimationClipCreator {
  /** Animate one Euler component through a full turn, leaving the other two intact. */
  static CreateRotationAnimation(period: number, axis: Axis = "x") {
    return component(period, "rotation", axis, 2 * Math.PI);
  }
  /** Scale one axis from zero to one over the given period. */
  static CreateScaleAxisAnimation(period: number, axis: Axis = "x") {
    return component(period, "scale", axis, 1);
  }
  /** Ten position samples per second. A caller can supply its own uniform stream. */
  static CreateShakeAnimation(
    seconds: number,
    shakeScale: Vector3,
    random: () => number = uniform,
  ) {
    duration(seconds, Math.ceil(seconds * 10));
    return vectorClip(
      createShakeClip(seconds, shakeScale, random),
      ".position",
    );
  }
  /** Ten uniform scale samples per second. The last sample holds to the end. */
  static CreatePulsationAnimation(
    seconds: number,
    pulseScale: number,
    random: () => number = uniform,
  ) {
    duration(seconds, Math.ceil(seconds * 10));
    return vectorClip(
      createPulsationClip(seconds, pulseScale, random),
      ".scale",
    );
  }
  /** Hide the object halfway through the clip and restore visibility at the end. */
  static CreateVisibilityAnimation(seconds: number) {
    duration(seconds);
    const [track] = createVisibilityClip(seconds).tracks;
    return clip(
      seconds,
      new BooleanKeyframeTrack(
        ".visible",
        track.times,
        Array.from(track.values as readonly boolean[]),
      ),
    );
  }
  /** Animate a single material's working-space RGB independently of its opacity. */
  static CreateMaterialColorAnimation(
    seconds: number,
    colors: readonly Color[],
  ) {
    duration(seconds, colors.length);
    const palette = colors.map(({ r, g, b }): ColorRGBA => [r, g, b, 1]);
    const [track] = createMaterialColorClip(seconds, palette).tracks;
    const values = new Float32Array(3 * colors.length);
    (track.values as readonly ColorRGBA[]).forEach(([r, g, b], i) => {
      values[3 * i] = r;
      values[3 * i + 1] = g;
      values[3 * i + 2] = b;
    });
    return clip(
      seconds,
      new ColorKeyframeTrack(".material.color", track.times, values),
    );
  }
}
