import { advanceMorphActions, morphActions } from "../../../morph-playback.js";
import type { BufferGeometry } from "../../geometry.js";
import type { MeshSurface } from "../../mesh.js";
import { MorphMesh } from "./morph-mesh.js";

/** Mesh with single-clip frame-range morph target animation playback. */
export class MorphAnimMesh<
  G extends BufferGeometry = BufferGeometry,
  M extends MeshSurface = MeshSurface,
> extends MorphMesh<G, M> {
  override type = "MorphAnimMesh";
  direction: 1 | -1 = 1;
  #activeClip: ReturnType<typeof morphActions> = new Map();
  /** The weights of the active clip's targets before it started. */
  #before = new Map<number, number>();

  /** Reverses morph playback direction. */
  setDirectionBackward(): void {
    this.direction = -1;
    for (const action of this.#activeClip.values()) {
      action.direction = -1;
    }
  }

  /** Sets morph playback direction forward. */
  setDirectionForward(): void {
    this.direction = 1;
    for (const action of this.#activeClip.values()) {
      action.direction = 1;
    }
  }

  /**
   * Starts looping a named morph frame sequence at `fps` frames per second. It
   * stops the previous sequence and restores the weights that the sequence
   * changed. Throws an `Error` for an unknown name.
   */
  playAnimation(label: string, fps: number): void {
    this.#stop();
    const clip = morphActions(this.targetNames).get(label);
    if (!clip)
      throw new Error(`MorphAnimMesh: animation "${label}" is not defined.`);
    if (!(fps > 0 && Number.isFinite(fps)))
      throw new RangeError("Expected a finite positive frame rate.");
    for (let i = clip.start; i <= clip.end; i++) {
      this.#before.set(i, this.morphTargetInfluences[i]);
      this.morphTargetInfluences[i] = 0;
    }
    clip.playing = true;
    clip.weight = 1;
    clip.direction = this.direction;
    clip.current = clip.start;
    clip.last = clip.start;
    clip.duration = (clip.end - clip.start) / fps;
    this.#activeClip.set(label, clip);
  }

  #stop(): void {
    for (const [index, weight] of this.#before)
      this.morphTargetInfluences[index] = weight;
    this.#before.clear();
    this.#activeClip.clear();
  }

  /** Advances the active morph clip by `delta` seconds and updates `morphTargetInfluences`. */
  updateAnimation(delta: number): void {
    advanceMorphActions(this.#activeClip, this.morphTargetInfluences, delta, 1);
  }

  /**
   * Copies the transform, geometry, material, weights and direction from
   * `source`. As in r187, the copy does not play an animation.
   */
  override copy(source: MorphAnimMesh<G, M>, recursive = true): this {
    this.#stop();
    super.copy(source, recursive);
    this.direction = source.direction;
    return this;
  }
}
