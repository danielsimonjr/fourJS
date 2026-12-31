import {
  AnimationClip as NativeClip,
  AnimationTrack as NativeTrack,
  vector3Adapter,
} from "@fourjs/animation";
import { Vector3 } from "@fourjs/math";
import { createAnimationPathGuide } from "../../../animation-path-guide.js";
import type { AnimationClip } from "../../animation.js";
import { Color } from "../../basic.js";
import { Group, type Object3D } from "../../object3d.js";

/** Options accepted by {@link AnimationPathHelper}. */
export interface AnimationPathHelperOptions {
  divisions?: number;
  color?: number | string | Color;
  markerColor?: number | string | Color;
  showMarkers?: boolean;
  markerSize?: number;
}

function toRgba(
  value: number | string | Color,
): [number, number, number, number] {
  const c = value instanceof Color ? value : new Color(value);
  return [c.r, c.g, c.b, 1];
}

/** Visualizes the sampled 3D position trajectory and keyframe markers of an AnimationClip via native {@link createAnimationPathGuide}. */
export class AnimationPathHelper extends Group {
  readonly object: Object3D;
  readonly clip: AnimationClip;
  #guide?: ReturnType<typeof createAnimationPathGuide>;
  #divisions: number;
  #color: [number, number, number, number];
  #markerColor: [number, number, number, number];
  #showMarkers: boolean;
  #markerSize: number;

  constructor(
    object: Object3D,
    clip: AnimationClip,
    options: AnimationPathHelperOptions = {},
  ) {
    super();
    this.type = "AnimationPathHelper";
    this.object = object;
    this.clip = clip;
    this.#divisions = options.divisions ?? 100;
    this.#color = toRgba(options.color ?? 0x00ff00);
    this.#markerColor = toRgba(options.markerColor ?? 0xff0000);
    this.#showMarkers = options.showMarkers ?? true;
    this.#markerSize = options.markerSize ?? 5;
    this.#rebuild();
  }

  #rebuild(): void {
    this.#guide?.dispose();
    this.#guide = undefined;
    const targetName = this.object.name;
    const track = this.clip.tracks.find(
      (t) =>
        t.name === `${targetName}.position` ||
        t.name === ".position" ||
        t.name.endsWith(".position"),
    );
    if (!track) return;
    const keyValues: Vector3[] = [];
    for (let i = 0; i + 2 < track.values.length; i += 3) {
      keyValues.push(
        new Vector3(
          Number(track.values[i]),
          Number(track.values[i + 1]),
          Number(track.values[i + 2]),
        ),
      );
    }
    const nativeTrack = new NativeTrack<Vector3>({
      path: "position",
      adapter: vector3Adapter,
      times: Array.from(track.times),
      values: keyValues,
    });
    const nativeClip = new NativeClip({
      name: this.clip.name || "path",
      duration: this.clip.duration > 0 ? this.clip.duration : undefined,
      tracks: [nativeTrack],
    });
    const guide = createAnimationPathGuide(nativeClip, "position", {
      divisions: this.#divisions,
      color: this.#color,
      markerColor: this.#markerColor,
      showMarkers: this.#showMarkers,
      markerSize: this.#markerSize,
    });
    this.#guide = guide;
    this.native.add(guide.scene);
    // Reflect the guide in the compat children list as well.
    if (this.children.length === 0) {
      const proxy = new Group();
      proxy.name = "AnimationPathGuide";
      this.add(proxy);
    }
  }

  setColor(color: number | string | Color): this {
    this.#color = toRgba(color);
    this.#rebuild();
    return this;
  }

  setMarkerColor(color: number | string | Color): this {
    this.#markerColor = toRgba(color);
    this.#rebuild();
    return this;
  }

  override updateMatrixWorld(force?: boolean): void {
    super.updateMatrixWorld(force);
  }

  override dispose(): void {
    this.#guide?.dispose();
    this.#guide = undefined;
    super.dispose();
  }
}
