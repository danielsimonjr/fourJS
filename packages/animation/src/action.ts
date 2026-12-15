import type { AnimationClip } from "./clip.js";

/** Repeats a clip, alternates its direction, or finishes after a single traversal. */
export type ActionLoop = "once" | "repeat" | "pingpong";

/** Action lifecycle events carry the signed number of crossed loops or the direction of completion. */
export type AnimationActionEvent =
  | { type: "loop"; action: AnimationAction; loopDelta: number }
  | { type: "finished"; action: AnimationAction; direction: number };

type Ramp = { start: number; end: number; from: number; to: number };
function valueAt(ramp: Ramp, t: number): number {
  if (t >= ramp.end) return ramp.to;
  if (t <= ramp.start) return ramp.from;
  return (
    ramp.from +
    ((ramp.to - ramp.from) * (t - ramp.start)) / (ramp.end - ramp.start)
  );
}
function finite(value: number): number {
  if (!Number.isFinite(value))
    throw new RangeError("Animation action controls require finite values.");
  return value;
}
function ramp(now: number, duration: number, from: number, to: number): Ramp {
  if (finite(duration) < 0)
    throw new RangeError("Animation envelope duration must be nonnegative.");
  return {
    start: now,
    end: now + duration,
    from: finite(from),
    to: finite(to),
  };
}

/** Controls a cached clip's clock, weight and playback envelopes on an AnimationActionMixer. */
export class AnimationAction<Owner extends object = object> {
  enabled = true;
  paused = false;
  clampWhenFinished = false;
  time = 0;
  weight = 1;
  timeScale = 1;
  #mode: ActionLoop = "repeat";
  #repetitions = Infinity;
  #pingPongFinish: "endpoint" | "r187" = "endpoint";
  #loops = 0;
  #started = false;
  #start: number | undefined;
  #fade: Ramp | undefined;
  #warp: Ramp | undefined;
  #restoreSpeed: number | undefined;
  #effectiveWeight = 1;
  #effectiveSpeed = 1;
  #sampleTime = 0;

  /** Actions are created and cached by AnimationActionMixer.action.
   * @internal
   */
  constructor(
    readonly clip: AnimationClip,
    readonly blendMode: "normal" | "additive",
    readonly mixer: Owner,
    readonly root: object,
    private readonly host: {
      now(): number;
      activate(action: AnimationAction<Owner>): void;
      deactivate(action: AnimationAction<Owner>): void;
      active(action: AnimationAction): boolean;
    },
  ) {}
  /** Current mixer-clock evaluated weight. */
  get effectiveWeight(): number {
    return this.#effectiveWeight;
  }
  /** Current mixer-clock evaluated speed. */
  get effectiveTimeScale(): number {
    return this.#effectiveSpeed;
  }
  /** Current direction-adjusted sample time, including ping-pong. */
  get sampleTime(): number {
    return this.#sampleTime;
  }
  /** Indicates whether this action is registered with its mixer. */
  get scheduled(): boolean {
    return this.host.active(this);
  }
  /** True while active and advancing without a pending scheduled start. */
  get running(): boolean {
    return (
      this.enabled &&
      !this.paused &&
      this.timeScale !== 0 &&
      this.#start === undefined &&
      this.scheduled
    );
  }
  /** Starts or resumes contributing to its mixer's pose. */
  play(): this {
    this.host.activate(this);
    return this;
  }
  /** Releases the action's bindings and rewinds it for reuse. */
  stop(): this {
    this.host.deactivate(this);
    return this.reset();
  }
  /** Rewinds and clears scheduled playback envelopes, preserving the configured weight and speed. */
  reset(): this {
    this.paused = false;
    this.enabled = true;
    this.rewindClock();
    this.#start = undefined;
    this.#fade = undefined;
    this.#warp = undefined;
    this.#restoreSpeed = undefined;
    return this;
  }
  /** Rewinds the clip clock without changing playback controls.
   * @internal
   */
  rewindClock(): void {
    this.time = 0;
    this.#sampleTime = 0;
    this.#loops = 0;
    this.#started = false;
  }
  /** Schedules playback at the given absolute mixer time. */
  startAt(time: number): this {
    this.#start = finite(time);
    return this;
  }
  /**
   * Configures playback repetitions. Ping-pong normally holds the endpoint
   * reached. r187 samples with the crossed loop count on the finish tick
   * only, then resumes sampling with the previously stored loop count.
   */
  setLoop(
    mode: ActionLoop,
    repetitions = Infinity,
    pingPongFinish: "endpoint" | "r187" = "endpoint",
  ): this {
    if (
      repetitions !== Infinity &&
      (!Number.isInteger(repetitions) || repetitions < 1)
    )
      throw new RangeError(
        "Animation repetitions must be a positive integer or Infinity.",
      );
    this.#mode = mode;
    this.#pingPongFinish = pingPongFinish;
    this.#repetitions = mode === "once" ? 1 : repetitions;
    return this;
  }
  /** Sets the weight and cancels any previous fade. */
  setWeight(weight: number): this {
    if (finite(weight) < 0)
      throw new RangeError("Animation action weights must be nonnegative.");
    this.weight = weight;
    this.#effectiveWeight = this.enabled ? weight : 0;
    return this.stopFading();
  }
  /** Sets the signed clip-time multiplier and cancels any warp. */
  setTimeScale(scale: number): this {
    this.timeScale = finite(scale);
    this.#effectiveSpeed = this.paused ? 0 : scale;
    return this.stopWarping();
  }
  /** Sets the time required to traverse this clip once. */
  setDuration(seconds: number): this {
    if (!(finite(seconds) > 0))
      throw new RangeError("Playback duration must be positive.");
    return this.setTimeScale(this.clip.duration / seconds);
  }
  /** Copies another action's clip clock and nominal speed. */
  syncWith(other: AnimationAction): this {
    this.time = other.time;
    return this.setTimeScale(other.timeScale);
  }
  /** Fades from zero to the configured weight. */
  fadeIn(seconds: number): this {
    this.#fade = ramp(this.host.now(), seconds, 0, 1);
    return this;
  }
  /** Fades from the configured weight to zero and disables the action at the endpoint. */
  fadeOut(seconds: number): this {
    this.#fade = ramp(this.host.now(), seconds, 1, 0);
    return this;
  }
  /** Clears the weight envelope. */
  stopFading(): this {
    this.#fade = undefined;
    return this;
  }
  /** Ramps playback speed over mixer time. */
  warp(from: number, to: number, seconds: number): this {
    this.#warp = ramp(this.host.now(), seconds, from, to);
    this.#restoreSpeed = undefined;
    return this;
  }
  /** Decelerates to a paused pose. */
  halt(seconds: number): this {
    return this.warp(this.effectiveTimeScale, 0, seconds);
  }
  /** Clears the time-scale envelope. */
  stopWarping(): this {
    this.#warp = undefined;
    this.#restoreSpeed = undefined;
    return this;
  }
  /** Starts destination playback and crossfades the two actions, optionally synchronizing clip durations. */
  crossFadeTo(other: AnimationAction, seconds: number, warp = false): this {
    this.#crossFade(other, seconds, warp, true);
    return this;
  }
  /** Schedules a fade from another action without activating this destination. Call play() to start it. */
  crossFadeFrom(other: AnimationAction, seconds: number, warp = false): this {
    other.#crossFade(this, seconds, warp, false);
    return this;
  }
  #crossFade(
    other: AnimationAction,
    seconds: number,
    warp: boolean,
    activate: boolean,
  ): void {
    if (this.host !== other.host)
      throw new Error("Crossfading requires actions on the same mixer.");
    if (warp && (!this.clip.duration || !other.clip.duration))
      throw new RangeError(
        "Warped crossfades require positive clip durations.",
      );
    if (finite(seconds) < 0)
      throw new RangeError("Crossfade duration must be nonnegative.");
    if (activate) {
      other.play();
      other.enabled = true;
    }
    this.fadeOut(seconds);
    other.fadeIn(seconds);
    if (warp) {
      const ratio = this.clip.duration / other.clip.duration;
      this.warp(1, ratio, seconds);
      this.#restoreSpeed = this.timeScale;
      other.warp(1 / ratio, 1, seconds);
      other.#restoreSpeed = other.timeScale;
    }
  }

  /** Advances this action once before the mixer accumulates all active poses.
   * @internal
   */
  update(
    now: number,
    delta: number,
    emit?: (event: AnimationActionEvent) => void,
  ): void {
    if (!this.enabled) {
      this.#effectiveWeight = 0;
      return;
    }
    if (this.#start !== undefined) {
      const since = now - this.#start;
      if (delta === 0 || since * Math.sign(delta) < 0) {
        delta = 0;
      } else {
        delta = since;
        this.#start = undefined;
      }
    }
    const warp = this.#warp;
    this.#effectiveSpeed = this.paused
      ? 0
      : warp
        ? valueAt(warp, now)
        : this.timeScale;
    if (warp && !this.paused && now >= warp.end) {
      if (warp.to === 0) {
        // The endpoint holds the pose; unpausing resumes the nominal signed rate.
        this.paused = true;
      } else {
        this.timeScale = this.#restoreSpeed ?? warp.to;
        if (now > warp.end) this.#effectiveSpeed = this.timeScale;
      }
      this.stopWarping();
    }
    const step = delta * this.#effectiveSpeed;
    const duration = this.clip.duration;
    const r187PingPong =
      this.#mode === "pingpong" && this.#pingPongFinish === "r187";
    if (step !== 0 && !this.#started) {
      this.#started = true;
      if (
        step < 0 &&
        (this.time === 0 || r187PingPong) &&
        this.#mode !== "once"
      )
        this.#loops = -1;
    }
    let next = this.time + step;
    let event: "finished" | "loop" | undefined;
    let crossed = 0;
    if (step !== 0 && (duration === 0 || next >= duration || next < 0)) {
      crossed = duration ? Math.floor(next / duration) : Math.sign(step);
      const remaining = this.#repetitions - this.#loops;
      if (duration === 0 || Math.abs(crossed) >= remaining) {
        if (!r187PingPong) {
          this.#loops += Number.isFinite(remaining)
            ? Math.max(0, remaining - 1)
            : 0;
        }
        next = step > 0 ? duration : 0;
        if (this.clampWhenFinished) this.paused = true;
        else this.enabled = false;
        event = "finished";
      } else {
        this.#loops += Math.abs(crossed);
        next -= duration * crossed;
        event = "loop";
      }
    }
    this.time = next;
    let sampleLoop = this.#loops;
    if (r187PingPong) {
      if (event === "finished") sampleLoop += Math.abs(crossed);
      // A reverse start may finish before a loop count is ever stored.
      // r187 samples the raw local time when paused in that initial state.
      else if (step === 0 && sampleLoop === -1) sampleLoop = 0;
    }
    this.#sampleTime =
      this.#mode === "pingpong" && sampleLoop % 2 ? duration - next : next;
    if (event === "finished")
      emit?.({ type: event, action: this, direction: Math.sign(step) });
    else if (event === "loop")
      emit?.({ type: event, action: this, loopDelta: crossed });
    const fade = this.#fade;
    this.#effectiveWeight = this.enabled
      ? this.weight * (fade ? valueAt(fade, now) : 1)
      : 0;
    if (fade && now >= fade.end) {
      if (fade.to === 0) this.enabled = false;
      this.stopFading();
    }
  }
}
