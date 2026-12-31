import { advanceMorphActions, morphActions } from "../../../morph-playback.js";
import type { BufferGeometry } from "../../geometry.js";
import { Mesh, type MeshSurface } from "../../mesh.js";

/** Mesh with single-clip frame-range morph target animation playback. */
export class MorphAnimMesh<
  G extends BufferGeometry = BufferGeometry,
  M extends MeshSurface = MeshSurface,
> extends Mesh<G, M> {
  override type = "MorphAnimMesh";
  morphTargetInfluences: number[] = [];
  morphTargetDictionary: Record<string, number> = {};
  direction: 1 | -1 = 1;
  #activeClip: ReturnType<typeof morphActions> = new Map();
  #fps = 1;

  constructor(geometry?: G, material?: M) {
    super(geometry, material);
  }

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

  /** Starts looping a named morph frame sequence at `fps` frames per second. */
  playAnimation(label: string, fps: number): void {
    const names = this.#resolveTargetNames();
    const all = morphActions(names);
    const chosen = all.get(label);
    this.#activeClip = new Map();
    if (!chosen) return;
    this.#fps = Math.max(1e-6, fps);
    chosen.playing = true;
    chosen.weight = 1;
    chosen.direction = this.direction;
    chosen.time = 0;
    chosen.current = chosen.start;
    chosen.last = chosen.start;
    chosen.duration = (chosen.end - chosen.start) / this.#fps;
    this.#activeClip.set(label, chosen);
  }

  /** Advances the active morph clip by `delta` seconds and updates `morphTargetInfluences`. */
  updateAnimation(delta: number): void {
    if (this.#activeClip.size === 0 || this.morphTargetInfluences.length === 0)
      return;
    const weights = Float32Array.from(this.morphTargetInfluences);
    advanceMorphActions(this.#activeClip, weights, delta, this.#fps);
    for (let i = 0; i < weights.length; i++) {
      this.morphTargetInfluences[i] = weights[i];
    }
  }

  /** Copies transform, geometry, material, and morph animation state from `source`. */
  override copy(source: MorphAnimMesh<G, M>, recursive = true): this {
    super.copy(source, recursive);
    this.direction = source.direction;
    this.morphTargetInfluences = source.morphTargetInfluences.slice();
    this.morphTargetDictionary = { ...source.morphTargetDictionary };
    return this;
  }

  #resolveTargetNames(): string[] {
    const fromUserData = this.geometry.userData.morphTargetNames;
    if (Array.isArray(fromUserData)) {
      return fromUserData.map(String);
    }
    const entries = Object.entries(this.morphTargetDictionary).sort(
      (a, b) => a[1] - b[1],
    );
    return entries.map(([name]) => name);
  }
}
