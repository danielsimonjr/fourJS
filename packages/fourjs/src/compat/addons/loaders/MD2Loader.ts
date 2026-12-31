import { createNamedMorphClips } from "@fourjs/animation";
import { createMd2Loader, DEFAULT_MAXIMUM_BYTES } from "@fourjs/assets";
import { BufferGeometry as NativeGeometry } from "@fourjs/geometry";
import { AnimationClip, NumberKeyframeTrack } from "../../animation.js";
import { BufferAttribute, BufferGeometry } from "../../geometry.js";
import { maximumMorphChannels } from "../../morph-targets.js";
import { GeometryLoader } from "./geometry-loader.js";

/** A seam-preserving mesh with named absolute keyframes and looping 10 fps clips. */
export type MD2Geometry = BufferGeometry & { animations: AnimationClip[] };

class AnimatedGeometry extends BufferGeometry {
  animations: AnimationClip[] = [];
  override copy(source: BufferGeometry): this {
    super.copy(source);
    this.animations =
      source instanceof AnimatedGeometry
        ? source.animations.map((clip) => clip.clone())
        : [];
    return this;
  }
}

/** Decode MD2 version 8 data with the same bounded parser used by native characters. */
export class MD2Loader extends GeometryLoader<MD2Geometry> {
  parse(data: ArrayBuffer): MD2Geometry {
    const asset = createMd2Loader().parse(data);
    const { indices, positions, normals, uvs, frameNames } = asset;
    if (
      frameNames.length > maximumMorphChannels ||
      frameNames.length * (positions.byteLength + normals.byteLength) >
        DEFAULT_MAXIMUM_BYTES
    )
      throw new RangeError(
        "MD2 morph targets exceed 2,048 channels or 64 MiB.",
      );
    const position: BufferAttribute<Float32Array>[] = [],
      normal: BufferAttribute<Float32Array>[] = [];
    for (const [i, name] of frameNames.entries()) {
      const points = new Float32Array(positions.length),
        directions = new Float32Array(normals.length);
      asset.sample(i, i, 0, points, directions);
      const p = new BufferAttribute(points, 3),
        n = new BufferAttribute(directions, 3);
      p.name = n.name = name;
      position.push(p);
      normal.push(n);
    }
    const animations = createNamedMorphClips(frameNames, { fps: 10 }).map(
      (clip) =>
        new AnimationClip(
          clip.name,
          clip.duration,
          clip.tracks.map((track) => {
            const index = track.path.slice(track.path.lastIndexOf(".") + 1);
            return new NumberKeyframeTrack(
              ".morphTargetInfluences[" + index + "]",
              Array.from(track.times),
              track.values.map(Number),
            );
          }),
        ),
    );
    const mesh = new AnimatedGeometry(
      new NativeGeometry({ indices, positions, normals, uvs }),
    );
    mesh.animations = animations;
    mesh.morphAttributes = { position, normal };
    mesh.userData.skins = asset.skins.slice();
    return mesh;
  }
}
