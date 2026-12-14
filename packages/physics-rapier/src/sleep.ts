/** Fixed-step sleep tuning shared by both Rapier dimensions (§32). */
import { FourError } from "@fourjs/core";
import { DEFAULT_SLEEPING_CONFIG, type SleepingConfig } from "@fourjs/physics";

/** Use per-body rest timing only for non-default automatic sleep policies. */
export function customSleep(config: SleepingConfig): boolean {
  return (
    config.enabled &&
    (config.linearThreshold !== DEFAULT_SLEEPING_CONFIG.linearThreshold ||
      config.angularThreshold !== DEFAULT_SLEEPING_CONFIG.angularThreshold ||
      config.timeThreshold !== DEFAULT_SLEEPING_CONFIG.timeThreshold)
  );
}

/** Solver velocity in the active dimension. */
interface Velocity {
  x: number;
  y: number;
  z?: number;
}

/** Magnitude in solver units per second. */
function speed(v: Velocity): number {
  return Math.hypot(v.x, v.y, v.z ?? 0);
}

/** Accumulate only consecutive fixed seconds below both limits. */
export function restTime(
  config: SleepingConfig,
  delta: number,
  clock: { restSeconds: number; restError: number },
  linear: Velocity,
  angular: Velocity | number,
): number {
  if (
    speed(linear) > config.linearThreshold ||
    (typeof angular === "number" ? Math.abs(angular) : speed(angular)) >
      config.angularThreshold
  )
    return 0;
  // Kahan accumulation keeps integer frame boundaries stable at 60 Hz.
  // A zero interval starts a new quiet period after motion or an explicit wake.
  const adjusted = clock.restSeconds === 0 ? delta : delta - clock.restError;
  const sum = clock.restSeconds + adjusted;
  clock.restError = sum - clock.restSeconds - adjusted;
  return sum;
}

/** Optional §34 metadata aligned with the insertion-ordered bodies array. */
export function validateRestTimes(meta: Record<string, unknown>): void {
  const times: unknown = meta["restSeconds"];
  const errors: unknown = meta["restErrors"];
  if (times === undefined && errors === undefined) return;
  const bodies = meta["bodies"];
  if (
    !Array.isArray(times) ||
    !Array.isArray(bodies) ||
    times.length !== bodies.length ||
    times.some(
      (t: unknown) => typeof t !== "number" || !Number.isFinite(t) || t < 0,
    ) ||
    (errors !== undefined &&
      (!Array.isArray(errors) ||
        errors.length !== times.length ||
        errors.some(
          (error: unknown, i) =>
            typeof error !== "number" ||
            !Number.isFinite(error) ||
            Math.abs(error) > Number.EPSILON * times[i],
        )))
  ) {
    throw new FourError(
      "UNTRUSTED_INPUT_REJECTED",
      "Invalid §32 snapshot rest times.",
    );
  }
}
