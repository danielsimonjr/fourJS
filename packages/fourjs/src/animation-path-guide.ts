import type { AnimationClip } from "@fourjs/animation";
import { BufferGeometry } from "@fourjs/geometry";
import { PointMaterial, UnlitMaterial } from "@fourjs/materials";
import { Vector3 } from "@fourjs/math";
import { Mesh, PointCloud } from "@fourjs/render";
import { Group } from "@fourjs/scene";

/** Visual settings for a sampled position path and its authored keyframe markers. */
export interface AnimationPathGuideOptions {
  divisions?: number;
  color?: readonly [number, number, number, number];
  markerColor?: readonly [number, number, number, number];
  showMarkers?: boolean;
  /** Keyframe marker width in physical pixels. Defaults to five. */
  markerSize?: number;
}

/** Samples an animation position channel without seeking a live player.
 * Attach the guide to the animated node's parent to display it in the same coordinate system.
 */
export function createAnimationPathGuide(
  clip: AnimationClip,
  path: string,
  options: AnimationPathGuideOptions = {},
) {
  const divisions = options.divisions ?? 100;
  if (!Number.isSafeInteger(divisions) || divisions < 1 || divisions > 1048576)
    throw new RangeError(
      "Animation path subdivisions must be between 1 and 1048576.",
    );
  const markerSize = options.markerSize ?? 5;
  if (!Number.isFinite(markerSize) || markerSize < 0)
    throw new RangeError("Marker size must be finite and nonnegative.");
  const tracks = clip.tracks.filter((t) => t.path === path);
  if (tracks.length !== 1 || tracks[0].adapter.kind !== "vector3")
    throw new RangeError(
      "Animation path requires one vector3 track with the selected binding.",
    );
  const track = tracks[0],
    positions = new Float32Array(3 * (divisions + 1)),
    indices = new Uint32Array(2 * divisions),
    scratch = new Vector3();
  function write(time: number, array: Float32Array, offset: number) {
    const value = track.sample(time, scratch);
    if (!(value instanceof Vector3))
      throw new TypeError("Expected a vector3 animation sample.");
    value.toArray(array, offset);
  }
  for (let i = 0; i <= divisions; i++) {
    write((i / divisions) * clip.duration, positions, 3 * i);
    if (i < divisions) {
      indices[2 * i] = i;
      indices[2 * i + 1] = i + 1;
    }
  }
  const keys =
    options.showMarkers === false
      ? undefined
      : new Float32Array(track.times.length * 3);
  if (keys) track.times.forEach((time, i) => write(time, keys, i * 3));
  const scene = new Group();
  const line = new Mesh(
    new BufferGeometry({ mode: "lines", positions, indices }),
    new UnlitMaterial({ color: options.color ?? [0, 1, 0, 1] }),
  );
  let markers: PointCloud | undefined;
  function dispose() {
    scene.parent?.remove(scene);
    line.geometry.dispose();
    line.material.dispose();
    line.dispose();
    if (markers) {
      markers.source.dispose();
      markers.material.dispose();
      markers.dispose();
    }
  }
  try {
    scene.add(line);
    if (keys) {
      markers = new PointCloud(
        new BufferGeometry({ mode: "points", positions: keys }),
        new PointMaterial({
          baseColor: options.markerColor ?? [1, 0, 0, 1],
          size: markerSize,
          sizeAttenuation: false,
        }),
      );
      scene.add(markers);
    }
    return { scene, line, markers, dispose };
  } catch (error) {
    dispose();
    throw error;
  }
}
