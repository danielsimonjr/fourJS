import { MorphBlendPlayback } from "../../../morph-playback.js";
import type { BufferGeometry } from "../../geometry.js";
import { Mesh, type MeshSurface } from "../../mesh.js";

/** Mesh with multi-clip weighted morph animation backed by native {@link MorphBlendPlayback}. */
export class MorphBlendMesh<
  G extends BufferGeometry = BufferGeometry,
  M extends MeshSurface = MeshSurface,
> extends Mesh<G, M> {
  override type = "MorphBlendMesh";
  morphTargetInfluences: number[] = [];
  morphTargetDictionary: Record<string, number> = {};
  #playback?: MorphBlendPlayback;
  #buffer?: Float32Array;

  constructor(geometry?: G, material?: M) {
    super(geometry, material);
  }

  #ensurePlayback(): MorphBlendPlayback {
    const count = Math.max(1, this.morphTargetInfluences.length);
    if (!this.#playback || !this.#buffer || this.#buffer.length !== count) {
      this.#buffer = new Float32Array(count);
      for (let i = 0; i < this.morphTargetInfluences.length; i++) {
        this.#buffer[i] = this.morphTargetInfluences[i];
      }
      this.#playback = new MorphBlendPlayback({ weights: this.#buffer });
    }
    return this.#playback;
  }

  /** Automatically groups morph target names by alphabetic prefix at `fps`. */
  autoCreateAnimations(fps: number): void {
    const playback = this.#ensurePlayback();
    const names = Array.isArray(this.geometry.userData.morphTargetNames)
      ? (this.geometry.userData.morphTargetNames as unknown[]).map(String)
      : Object.entries(this.morphTargetDictionary)
          .sort((a, b) => a[1] - b[1])
          .map(([name]) => name);
    playback.autoCreateAnimations(names, fps);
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

  /** Advances all active morph clips by `delta` seconds and syncs `morphTargetInfluences`. */
  update(delta: number): void {
    const playback = this.#ensurePlayback();
    playback.update(delta);
    const buffer = this.#buffer!;
    for (let i = 0; i < this.morphTargetInfluences.length; i++) {
      this.morphTargetInfluences[i] = buffer[i];
    }
  }
}
