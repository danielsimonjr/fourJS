import { FourError } from "@fourjs/core";
import { DEFAULT_SLEEPING_CONFIG, type SleepingConfig } from "@fourjs/physics";

// Preserve Rapier's native island policy for default worlds and their §33
// replay goldens. A custom policy must also prevent early native sleeping.
export function customSleep(config: SleepingConfig): boolean {
  return (
    config.enabled &&
    (config.linearThreshold !== DEFAULT_SLEEPING_CONFIG.linearThreshold ||
      config.angularThreshold !== DEFAULT_SLEEPING_CONFIG.angularThreshold ||
      config.timeThreshold !== DEFAULT_SLEEPING_CONFIG.timeThreshold)
  );
}

interface Velocity {
  x: number;
  y: number;
  z?: number;
}

function speed(v: Velocity): number {
  return Math.hypot(v.x, v.y, v.z ?? 0);
}

/** Accumulate only consecutive fixed seconds below both limits. */
export function restTime(
  config: SleepingConfig,
  delta: number,
  previous: number,
  linear: Velocity,
  angular: Velocity | number,
): number {
  if (
    speed(linear) > config.linearThreshold ||
    (typeof angular === "number" ? Math.abs(angular) : speed(angular)) >
      config.angularThreshold
  )
    return 0;
  return previous + delta;
}

/** Optional §34 metadata aligned with the insertion-ordered bodies array. */
export function validateRestTimes(meta: Record<string, unknown>): void {
  const times: unknown = meta["restSeconds"];
  if (times === undefined) return;
  const bodies = meta["bodies"];
  if (
    !Array.isArray(times) ||
    !Array.isArray(bodies) ||
    times.length !== bodies.length ||
    times.some(
      (t: unknown) => typeof t !== "number" || !Number.isFinite(t) || t < 0,
    )
  ) {
    throw new FourError(
      "UNTRUSTED_INPUT_REJECTED",
      "Invalid §32 snapshot rest times.",
    );
  }
}
