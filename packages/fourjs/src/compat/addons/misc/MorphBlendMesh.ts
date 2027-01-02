import { MorphBlendPlayback } from "../../../morph-playback.js";
import type { BufferGeometry } from "../../geometry.js";
import type { MeshSurface } from "../../mesh.js";
import { MorphMesh } from "./morph-mesh.js";

/** Mesh with multi-clip weighted morph animation backed by native {@link MorphBlendPlayback}. */
export class MorphBlendMesh<
  G extends BufferGeometry = BufferGeometry,
  M extends MeshSurface = MeshSurface,
> extends MorphMesh<G, M> {
  override type = "MorphBlendMesh";
  #playback?: MorphBlendPlayback;

  /** The playback of the current weights. New weights discard its clips. */
  #ensurePlayback(): MorphBlendPlayback {
    const weights = this.morphTargetInfluences;
    if (this.#playback?.target.weights !== weights)
      this.#playback = new MorphBlendPlayback({ weights });
    return this.#playback;
  }

  /** Automatically groups morph target names by alphabetic prefix at `fps`. */
  autoCreateAnimations(fps: number): void {
    this.#ensurePlayback().autoCreateAnimations(this.targetNames, fps);
  }

  /** Defines a named morph clip over `[start, end]` at `fps` frames per second. */
  createAnimation(name: string, start: number, end: number, fps: number): void {
    this.#ensurePlayback().createAnimation(name, start, end, fps);
  }

  /** Starts playing a named morph clip from time `0`. */
  playAnimation(name: string): void {
    const playback = this.#ensurePlayback();
    playback.playAnimation(name);
    const action = playback.actions.get(name);
    if (action) {
      // Drop the weights of the frames that an earlier run left behind.
      for (const frame of [action.last, action.current])
        if (frame >= action.start && frame <= action.end)
          this.morphTargetInfluences[frame] = 0;
      action.current = action.start;
      action.last = action.start;
    }
  }

  /** Pauses a named morph clip. */
  stopAnimation(name: string): void {
    this.#ensurePlayback().stopAnimation(name);
  }

  /** Sets the blend weight for a named morph clip. */
  setAnimationWeight(name: string, weight: number): void {
    const action = this.#ensurePlayback().actions.get(name);
    if (action) action.weight = weight;
  }

  /** Updates the frame rate of a named morph clip. */
  setAnimationFPS(name: string, fps: number): void {
    this.#ensurePlayback().setAnimationFPS(name, fps);
  }

  /** Sets the playback duration in seconds of a named morph clip. */
  setAnimationDuration(name: string, duration: number): void {
    const action = this.#ensurePlayback().actions.get(name);
    if (action) action.duration = duration;
  }

  /** Returns the playback duration in seconds of a named morph clip. */
  getAnimationDuration(name: string): number {
    return this.#ensurePlayback().actions.get(name)?.duration ?? 0;
  }

  /** Seeks a named morph clip to `time` seconds. */
  setAnimationTime(name: string, time: number): void {
    const action = this.#ensurePlayback().actions.get(name);
    if (action) action.time = time;
  }

  /** Returns the current playback time in seconds of a named morph clip. */
  getAnimationTime(name: string): number {
    return this.#ensurePlayback().actions.get(name)?.time ?? 0;
  }

  /** Sets forward playback direction on a named morph clip. */
  setAnimationDirectionForward(name: string): void {
    const action = this.#ensurePlayback().actions.get(name);
    if (action) action.direction = 1;
  }

  /** Sets backward playback direction on a named morph clip. */
  setAnimationDirectionBackward(name: string): void {
    const action = this.#ensurePlayback().actions.get(name);
    if (action) action.direction = -1;
  }

  /** Advances all active morph clips by `delta` seconds and updates `morphTargetInfluences`. */
  update(delta: number): void {
    this.#ensurePlayback().update(delta);
  }
}
