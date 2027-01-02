interface Action {
  mirrored?: boolean;
  duration?: number;
  start: number;
  end: number;
  last: number;
  current: number;
  time: number;
  direction: number;
  weight: number;
  playing: boolean;
}
/** Builds alphabetic-prefix frame ranges in declaration order. */
export function morphActions(names: readonly string[]) {
  const clips = new Map<string, Action>();
  names.forEach((frame, index) => {
    const name = /([a-z]+)_?\d+/i.exec(frame)?.[1];
    if (!name) return;
    const action = clips.get(name);
    if (action) action.end = index;
    else
      clips.set(name, {
        start: index,
        end: index,
        last: 0,
        current: 0,
        time: 0,
        direction: 1,
        weight: 0,
        playing: false,
      });
  });
  return clips;
}

/** Updates the old and new morph keys in clip order, retaining the previous sampled key across reversals. */
export function advanceMorphActions(
  clips: Map<string, Action>,
  weights: Float32Array,
  delta: number,
  fps: number,
) {
  for (const a of clips.values()) {
    if (!a.playing) continue;
    const duration = a.duration ?? (a.end - a.start) / fps,
      length = a.end - a.start + 1;
    if (!duration) {
      weights[a.start] = a.weight;
      continue;
    }
    a.time += delta * a.direction;
    if (a.mirrored) {
      if (a.time > duration || a.time < 0) {
        a.time = Math.max(0, Math.min(duration, a.time));
        a.direction *= -1;
      }
    } else {
      a.time %= duration;
      if (a.time < 0) a.time += duration;
    }
    const interval = duration / length;
    const frame = a.start + Math.min(length - 1, Math.floor(a.time / interval));
    if (frame !== a.current) {
      weights[a.last] = 0;
      a.last = a.current;
      a.current = frame;
    }
    let mix = (a.time % interval) / interval;
    if (a.direction < 0) mix = 1 - mix;
    if (a.current === a.last) weights[a.current] = a.weight;
    else {
      weights[a.current] = mix * a.weight;
      weights[a.last] = (1 - mix) * a.weight;
    }
  }
}

/** Independent frame-range animations writing a mesh's live MorphWeights component. */
export class MorphBlendPlayback {
  readonly actions: Map<string, Action> = new Map();
  constructor(readonly target: { readonly weights: Float32Array }) {
    // A mesh without morph targets has no clip to play.
    if (target.weights.length > 0)
      this.createAnimation(
        "__default",
        0,
        target.weights.length - 1,
        target.weights.length,
      );
  }
  createAnimation(name: string, start: number, end: number, fps: number) {
    if (
      !Number.isInteger(start) ||
      !Number.isInteger(end) ||
      start < 0 ||
      end < start ||
      end >= this.target.weights.length ||
      !(fps > 0 && Number.isFinite(fps))
    )
      throw new RangeError("Invalid morph frame range or rate.");
    const action = {
      start,
      end,
      time: 0,
      weight: 1,
      direction: 1,
      current: 0,
      last: 0,
      playing: false,
      duration: (end - start) / fps,
      mirrored: false,
    };
    this.actions.set(name, action);
    return action;
  }
  autoCreateAnimations(names: readonly string[], fps: number) {
    for (const [name, { start, end }] of morphActions(names))
      this.createAnimation(name, start, end, fps);
  }
  playAnimation(name: string) {
    const action = this.actions.get(name);
    if (action) {
      action.playing = true;
      action.time = 0;
    }
  }
  stopAnimation(name: string) {
    const action = this.actions.get(name);
    if (action) action.playing = false;
  }
  setAnimationFPS(name: string, fps: number) {
    if (!(fps > 0 && Number.isFinite(fps)))
      throw new RangeError("Expected a finite positive frame rate.");
    const action = this.actions.get(name);
    if (action) action.duration = (action.end - action.start) / fps;
  }
  update(delta: number) {
    advanceMorphActions(this.actions, this.target.weights, delta, 1);
  }
}
