import { readBoundedBytes } from "./bounded-body.js";
import { FourError } from "@fourjs/core";
import type { AssetLoader } from "./asset-manager.js";
import {
  meshLoaderSettings,
  type MeshLoaderOptions,
} from "./mesh-loader-support.js";

/** Independent line segments for travel and deposition in millimetres, with Z up. */
export interface GcodeAsset {
  /** Start vertex in each stream for each deposition layer. The initial layer includes approach moves. */
  readonly layers: {
    readonly z: Float32Array;
    readonly travelStart: Uint32Array;
    readonly extrusionStart: Uint32Array;
  };
  readonly travel: { readonly mode: "lines"; readonly positions: Float32Array };
  readonly extrusion: {
    readonly mode: "lines";
    readonly positions: Float32Array;
  };
}

/** Reports malformed or unsupported motion before publishing partial geometry. */
function invalid(message: string): never {
  throw new FourError("UNTRUSTED_INPUT_REJECTED", message, {
    context: { loader: "gcode" },
  });
}

type Segment = (extrusion: boolean, start: number[], end: number[]) => void;

/** Walks the Cartesian and extrusion state independently, applying coordinate resets as offsets. */
function visit(text: string, segment: Segment): void {
  const offset = [0, 0, 0, 0];
  let position = [0, 0, 0, 0],
    absolute = true,
    absoluteE = true,
    unit = 1,
    motion = 0;
  const word = /([A-Z])([+-]?(?:\d+\.?\d*|\.\d+))/gy;
  for (let start = 0; start < text.length;) {
    const next = text.indexOf("\n", start);
    const raw = text.slice(start, next < 0 ? text.length : next);
    start = next < 0 ? text.length : next + 1;
    const line = raw
      .split(/[;*]/, 1)[0]
      .replace(/\([^()]*\)/g, "")
      .replace(/\s/g, "")
      .toUpperCase()
      .replace(/^N\d+/, "");
    if (!line || !/^[GMXYZE]/.test(line)) continue;
    if (
      /^[GM]/.test(line) &&
      !/^(?:G(?:0*[0123]|20|21|90|91|92)|M8[23])(?=[A-Z]|$)/.test(line)
    )
      continue;
    word.lastIndex = 0;
    let command = "",
      index = 0;
    const values = new Map<string, number>();
    while (index < line.length) {
      const match = word.exec(line);
      if (!match) invalid("Invalid G-code word.");
      index = word.lastIndex;
      const key = match[1],
        value = Number(match[2]);
      if (!Number.isFinite(value)) invalid("Non-finite G-code word.");
      if (key === "G" || key === "M") {
        if (command) invalid("Multiple commands on one G-code line.");
        command = key + String(value);
      } else values.set(key, value);
    }
    if (command === "G2" || command === "G3")
      invalid("Circular G-code moves require linearization.");
    if (command === "G20" || command === "G21") {
      unit = command === "G20" ? 25.4 : 1;
      continue;
    }
    if (command === "G90" || command === "G91") {
      absolute = command === "G90";
      absoluteE = absolute;
      continue;
    }
    if (command === "M82" || command === "M83") {
      absoluteE = command === "M82";
      continue;
    }
    if (command === "G0" || command === "G1") motion = Number(command[1]);
    const end = position.slice();
    for (const [i, axis] of ["X", "Y", "Z", "E"].entries()) {
      const value = values.get(axis);
      if (value === undefined) continue;
      const scaled = value * unit;
      if (command === "G92") offset[i] = position[i] - scaled;
      else
        end[i] =
          scaled + ((i === 3 ? absoluteE : absolute) ? offset[i] : position[i]);
      if (!Number.isFinite(Math.fround(end[i])) || !Number.isFinite(offset[i]))
        invalid("G-code coordinates exceed the supported range.");
    }
    if (
      end[0] !== position[0] ||
      end[1] !== position[1] ||
      end[2] !== position[2]
    )
      segment(motion === 1 && end[3] > position[3], position, end);
    position = end;
  }
}

/** Loads linear G-code toolpaths as geometry streams for display. */
export function createGcodeLoader(
  options: MeshLoaderOptions = {},
): AssetLoader<GcodeAsset> {
  const settings = meshLoaderSettings(options, "G-code");
  return {
    name: "gcode",
    async load(response) {
      const bytes = await readBoundedBytes(
        response,
        settings.maximumBytes,
        () => invalid("G-code exceeds maximumBytes."),
      );

      if (!settings.decode)
        throw new FourError(
          "ASSET_LOAD_FAILED",
          "G-code needs a text decoder.",
        );
      const text = settings.decode(bytes);
      const counts = [0, 0];
      let layers = 0,
        lastZ: number | undefined;
      visit(text, (extrusion, _a, b) => {
        if (extrusion && lastZ !== b[2]) {
          layers++;
          lastZ = b[2];
        }
        counts[Number(extrusion)] += 6;
        if (
          (counts[0] + counts[1]) * 4 + layers * 12 >
          settings.maximumDecodedBytes
        )
          invalid("G-code exceeds maximumDecodedBytes.");
      });
      const streams = counts.map((n) => new Float32Array(n)),
        cursors = [0, 0];
      const z = new Float32Array(layers),
        travelStart = new Uint32Array(layers),
        extrusionStart = new Uint32Array(layers);
      lastZ = undefined;
      let layer = 0;
      visit(text, (extrusion, a, b) => {
        if (extrusion && lastZ !== b[2]) {
          z[layer] = b[2];
          travelStart[layer] = layer ? cursors[0] / 3 : 0;
          extrusionStart[layer] = cursors[1] / 3;
          layer++;
          lastZ = b[2];
        }
        const kind = Number(extrusion),
          stream = streams[kind];
        for (const point of [a, b])
          for (let c = 0; c < 3; c++) stream[cursors[kind]++] = point[c];
      });
      return {
        layers: { z, travelStart, extrusionStart },
        travel: { mode: "lines", positions: streams[0] },
        extrusion: { mode: "lines", positions: streams[1] },
      };
    },
  };
}
