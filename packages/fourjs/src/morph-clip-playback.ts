import { AnimationMixer, type AnimationClip } from "@fourjs/animation";

/** Plays one named native morph clip at a time on a live MorphWeights component. */
export class MorphClipPlayback {
  direction: 1 | -1 = 1;
  private mixer?: AnimationMixer;
  private clip?: AnimationClip;
  private initial?: Float32Array;
  private time = 0;
  private speed = 1;
  constructor(
    readonly target: { readonly weights: Float32Array },
    readonly clips: readonly AnimationClip[],
  ) {}
  playAnimation(name: string, fps: number) {
    this.stop();
    const clip = this.clips.find((candidate) => candidate.name === name);
    if (!clip) throw new Error("Unknown morph animation: " + name);
    if (!Number.isFinite(fps))
      throw new RangeError("Expected a finite frame rate.");
    this.initial = this.target.weights.slice();
    this.clip = clip;
    this.time = 0;
    this.speed = clip.duration ? (clip.tracks.length * fps) / clip.duration : 0;
    this.mixer = new AnimationMixer(this.target).play(clip);
  }
  update(delta: number) {
    if (!this.clip || !this.mixer) return;
    const duration = this.clip.duration;
    this.time = duration
      ? (((this.time + delta * this.speed * this.direction) % duration) +
          duration) %
        duration
      : 0;
    this.mixer.seek(this.time);
  }
  stop() {
    this.mixer?.stop();
    if (this.initial) this.target.weights.set(this.initial);
    this.clip = undefined;
    this.mixer = undefined;
    this.initial = undefined;
  }
}
