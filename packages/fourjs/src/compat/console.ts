import type { DevConsoleFunction } from "@fourjs/core";

// Keep this callback independent from development-only diagnostics so an
// application redirecting its compatibility output leaves native logs alone.
let handler: DevConsoleFunction | null = null;
const warnings = /* @__PURE__ */ new Set<string>();

/** Return the compatibility console callback, or null when using the host. */
export function getConsoleFunction(): DevConsoleFunction | null {
  return handler;
}

/** Redirect compatibility messages and unhandled loader failures. Pass null to restore the host console. */
export function setConsoleFunction(next: DevConsoleFunction | null): void {
  if (next !== null && typeof next !== "function")
    throw new TypeError("Expected a console callback or null.");
  handler = next;
}

function send(
  level: Parameters<DevConsoleFunction>[0],
  message: string,
  details: unknown[],
) {
  const label = "THREE." + message;
  if (handler) handler(level, label, ...details);
  else console[level](label, ...details);
}

/** Send a message and its original diagnostic values. */
export function log(message: string, ...details: unknown[]): void {
  send("log", message, details);
}

/** Send a warning to the active callback or host. */
export function warn(message: string, ...details: unknown[]): void {
  send("warn", message, details);
}

/** Suppress repeats by message within the last 4,096 distinct warnings. */
export function warnOnce(message: string, ...details: unknown[]): void {
  if (warnings.has(message)) return;
  if (warnings.size >= 4096) {
    for (const oldest of warnings) {
      warnings.delete(oldest);
      break;
    }
  }
  warnings.add(message);
  warn(message, ...details);
}

/** Report an error without throwing it. */
export function error(message: string, ...details: unknown[]): void {
  send("error", message, details);
}

/** Preserve the host console's native Error rendering when there is no callback. */
export function reportLoadFailure(reason: unknown): void {
  if (handler) error("Loader failed", reason);
  else console.error(reason);
}
