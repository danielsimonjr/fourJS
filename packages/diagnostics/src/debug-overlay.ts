import { defineCapability } from "@fourjs/core";
import type { DebugColor, DebugDrawBuffer, Vector3Like } from "./debug-draw.js";

/** §84 structural subset of a 2D context. The caller owns projection and styles. */
export interface OverlaySurface {
  fillStyle: unknown;
  fillRect(x: number, y: number, width: number, height: number): void;
  strokeRect(x: number, y: number, width: number, height: number): void;
  fillText(text: string, x: number, y: number): void;
}

/** Pixel coordinates in a host viewport, after projection. */
export interface OverlayBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Annotate submitted batch bounds, packed atlas regions and retained layout boxes in order. */
export function drawOverlayBoxes(
  surface: OverlaySurface,
  kind: "batch" | "atlas" | "layout",
  boxes: Iterable<OverlayBox & { readonly name: string }>,
): void {
  for (const { x, y, width, height, name } of boxes) {
    surface.strokeRect(x, y, width, height);
    surface.fillText(`${kind} ${name}`, x, y + 12);
  }
}

/** Reads RenderGraph.passes without running the graph or accessing its targets. */
export function drawRenderGraph(
  surface: OverlaySurface,
  passes: Iterable<{
    readonly name: string;
    readonly inputs: readonly string[];
    readonly enabled: boolean;
  }>,
): void {
  let y = 14;
  for (const pass of passes) {
    const prefix = pass.inputs.length ? pass.inputs.join(", ") + " → " : "";
    surface.fillText(
      prefix + pass.name + (pass.enabled ? "" : " (disabled)"),
      0,
      y,
    );
    y += 16;
  }
}

/**
 * Display exactly the supplied coverage samples. Call sample once per fragment
 * of interest, in top-left pixel coordinates. Count before depth rejection
 * to diagnose overdraw, pass an ID only on a successful picking write. A
 * resolved color buffer alone cannot reconstruct either information stream.
 */
export class PixelOverlay {
  readonly #counts: Uint16Array;
  readonly #ids: Uint32Array;
  constructor(
    readonly width: number,
    readonly height: number,
  ) {
    if (
      !Number.isSafeInteger(width) ||
      !Number.isSafeInteger(height) ||
      width < 1 ||
      height < 1 ||
      width * height > 4096 * 4096
    )
      throw new RangeError(
        "Expected positive dimensions up to 16,777,216 pixels.",
      );
    this.#counts = new Uint16Array(width * height);
    this.#ids = new Uint32Array(width * height);
  }
  clear(): void {
    this.#counts.fill(0);
    this.#ids.fill(0);
  }
  sample(x: number, y: number, pickingId?: number): void {
    if (
      !Number.isInteger(x) ||
      !Number.isInteger(y) ||
      x < 0 ||
      x >= this.width ||
      y < 0 ||
      y >= this.height
    )
      throw new RangeError("Expected an in-bounds integer pixel.");
    const index = y * this.width + x;
    if (pickingId !== undefined) {
      if (
        !Number.isInteger(pickingId) ||
        pickingId < 0 ||
        pickingId > 0xffffffff
      )
        throw new RangeError("Expected an unsigned 32-bit picking ID.");
      this.#ids[index] = pickingId;
    }
    this.#counts[index] = Math.min(65535, this.#counts[index] + 1);
  }
  /** Draw a heat map or the low 24 bits of picking IDs as RGB. Zero IDs are background. */
  draw(surface: OverlaySurface, mode: "overdraw" | "picking"): void {
    const previous = surface.fillStyle;
    try {
      for (let i = 0; i < this.#counts.length; i++) {
        if (mode === "overdraw") {
          const n = this.#counts[i];
          if (!n) continue;
          surface.fillStyle =
            n === 1
              ? "#008000"
              : n === 2
                ? "#ffd000"
                : n <= 4
                  ? "#ff8000"
                  : "#ff0000";
        } else {
          const id = this.#ids[i];
          if (!id) continue;
          surface.fillStyle =
            "#" + (id & 0xffffff).toString(16).padStart(6, "0");
        }
        surface.fillRect(i % this.width, Math.floor(i / this.width), 1, 1);
      }
    } finally {
      surface.fillStyle = previous;
    }
  }
  /** Full ID, including bits the false-color preview cannot display. */
  pickingIdAt(x: number, y: number): number | undefined {
    if (
      !Number.isInteger(x) ||
      !Number.isInteger(y) ||
      x < 0 ||
      x >= this.width ||
      y < 0 ||
      y >= this.height
    )
      return undefined;
    return this.#ids[y * this.width + x];
  }
}

/** Project an oriented pivot frame, e.g. joint axes or a node's world basis. */
export function collectPivot(
  buffer: DebugDrawBuffer,
  origin: Vector3Like,
  axes: readonly [Vector3Like, Vector3Like, Vector3Like],
  scale = 1,
): void {
  buffer.addVector(origin, axes[0], scale, [1, 0, 0, 1]);
  buffer.addVector(origin, axes[1], scale, [0, 1, 0, 1]);
  buffer.addVector(origin, axes[2], scale, [0, 0, 1, 1]);
}

/** Two endpoint marks and the span permitted along a slider axis. */
export function collectLinearLimits(
  buffer: DebugDrawBuffer,
  origin: Vector3Like,
  axis: Vector3Like,
  lower: number,
  upper: number,
  markerSize: number,
  color: DebugColor,
): void {
  if (!Number.isFinite(lower) || !Number.isFinite(upper) || lower > upper)
    throw new RangeError("Expected ordered finite linear limits.");
  const point = (distance: number) => ({
    x: origin.x + axis.x * distance,
    y: origin.y + axis.y * distance,
    z: origin.z + axis.z * distance,
  });
  const a = point(lower),
    b = point(upper);
  buffer.addCross(a, markerSize, color);
  buffer.addCross(b, markerSize, color);
  buffer.addLine(a, b, color);
}

/** Host-owned §81 diagnostic providers. Sequence is registration order. */
export class DiagnosticProviders {
  readonly #providers = new Map<string, (surface: OverlaySurface) => void>();
  register(name: string, draw: (surface: OverlaySurface) => void): void {
    if (!name.trim() || this.#providers.has(name))
      throw new Error("Expected a unique, nonempty diagnostic provider name.");
    this.#providers.set(name, draw);
  }
  draw(surface: OverlaySurface): void {
    for (const draw of this.#providers.values()) draw(surface);
  }
}

/** Registrations last for the lifetime of the host's table. */
export const DIAGNOSTIC_PROVIDERS =
  /* @__PURE__ */ defineCapability<DiagnosticProviders>(
    "fourJS:diagnostic-providers",
  );
