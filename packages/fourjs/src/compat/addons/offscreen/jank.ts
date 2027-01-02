/** Options controlling the periodic CPU jank helper. */
export interface JankOptions {
  /** Milliseconds between synthetic busy-wait steps (default `100`). */
  readonly intervalMs?: number;
  /** Number of trigonometric iterations per step (default `5000`). */
  readonly iterations?: number;
  /** Whether to immediately start a periodic timer (default `true`). */
  readonly autoStart?: boolean;
}

/** Handle returned by {@link initJank} to step or stop the synthetic load loop. */
export interface JankHandle {
  /** Runs one deterministic synthetic work burst and returns the accumulated checksum. */
  step(): number;
  /** Stops any active interval timer. */
  dispose(): void;
}

/* oxlint-disable import/no-default-export -- r187 three/addons/offscreen/jank.js exports default */
/**
 * Compatibility helper mirroring `three/addons/offscreen/jank.js` for testing
 * main-thread responsiveness alongside offscreen worker rendering.
 */
export default function initJank(options: JankOptions = {}): JankHandle {
  const intervalMs = Math.max(1, Math.floor(options.intervalMs ?? 100));
  const iterations = Math.max(1, Math.floor(options.iterations ?? 5000));
  let result = 0;

  function step(): number {
    let acc = 0;
    for (let i = 0; i < iterations; i++) {
      acc += Math.sin(i * 0.01) * Math.cos(i * 0.01);
    }
    result = acc;
    return result;
  }

  let timer: ReturnType<typeof setInterval> | null = null;
  if (options.autoStart !== false) {
    timer = setInterval(step, intervalMs);
  }

  return {
    step,
    dispose(): void {
      if (timer !== null) {
        clearInterval(timer);
        timer = null;
      }
    },
  };
}
