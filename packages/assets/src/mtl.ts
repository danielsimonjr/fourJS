import { readBoundedBytes } from "./bounded-body.js";
import type { AssetLoader } from "./asset-manager.js";
import {
  meshLoaderSettings,
  type MeshLoaderOptions,
} from "./mesh-loader-support.js";
import { ModelBudget, modelError } from "./model-package.js";

/** Three components of a Wavefront material property.
 * @inline
 */
type Triplet = [number, number, number];
/** A Wavefront texture reference in the material library’s coordinate system. */
export interface MtlTexture {
  uri: string;
  /** Scale from -s, in the file’s u, v, w order; w defaults to 1. */
  scale: Triplet;
  /** Offset from -o, in the file’s u, v, w order; w defaults to 0. */
  offset: Triplet;
  clamp: boolean;
  bumpMultiplier: number;
  /** Base and gain applied to sampled values by the -mm option. */
  range: [number, number];
  /**
   * Colour space of the image texels — `"srgb"` for the diffuse and emissive
   * slots and `"linear"` for every other slot, matching r187 `MTLLoader`’s
   * `setMapForType`, which assigns `SRGBColorSpace` to `map` and `emissiveMap`
   * and leaves the rest without a colour space. A resolver decodes the map
   * accordingly (§60a); the material channels themselves stay in the authored
   * 0–1 sRGB encoding.
   */
  colorSpace: "srgb" | "linear";
}
/** Conversion settings for Wavefront material libraries from different exporters. */
export interface MtlLoaderOptions extends MeshLoaderOptions {
  /** Interpret ambient, diffuse and specular channels as 0–255 values. */
  readonly normalizeRGB?: boolean;
  /** Treat all-zero ambient, diffuse and specular records as unspecified. */
  readonly ignoreZeroRGBs?: boolean;
  /** Interpret Tr as opacity instead of transparency. The d directive always supplies opacity. */
  readonly invertTrProperty?: boolean;
}

/** Wavefront properties after applying the loader’s color and transparency conventions. */
export interface MtlMaterial {
  name: string;
  ambient?: Triplet;
  diffuse?: Triplet;
  specular?: Triplet;
  emissive?: Triplet;
  shininess?: number;
  opacity?: number;
  opticalDensity?: number;
  illuminationModel?: number;
  maps: Partial<
    Record<
      | "diffuse"
      | "specular"
      | "emissive"
      | "normal"
      | "bump"
      | "displacement"
      | "alpha"
      | "ambient",
      MtlTexture
    >
  >;
}

function invalid(message: string): never {
  return modelError("mtl", message);
}
function numeric(token: string | undefined) {
  const value = Number(token);
  if (!Number.isFinite(value)) invalid("Expected finite MTL number.");
  return value;
}
function texture(
  args: string[],
  colorSpace: MtlTexture["colorSpace"],
): MtlTexture {
  const map: MtlTexture = {
    uri: "",
    scale: [1, 1, 1],
    offset: [0, 0, 0],
    clamp: false,
    bumpMultiplier: 1,
    range: [0, 1],
    colorSpace,
  };
  let i = 0;
  while (i < args.length && args[i].startsWith("-")) {
    const flag = args[i++].toLowerCase();
    if (flag === "-bm") map.bumpMultiplier = numeric(args[i++]);
    else if (flag === "-mm")
      map.range = [numeric(args[i++]), numeric(args[i++])];
    else if (flag === "-clamp") {
      const mode = args[i++]?.toLowerCase();
      if (mode !== "on" && mode !== "off") invalid("Invalid MTL clamp mode.");
      map.clamp = mode === "on";
    } else if (flag === "-s" || flag === "-o") {
      const values = flag === "-s" ? map.scale : map.offset;
      values[0] = numeric(args[i++]);
      for (let k = 1; k < 3 && Number.isFinite(Number(args[i])); k++)
        values[k] = numeric(args[i++]);
    } else invalid("Unsupported MTL map option " + flag);
  }
  map.uri = args.slice(i).join(" ");
  if (!map.uri) invalid("Missing MTL map filename.");
  return map;
}

const colors = new Map<string, "ambient" | "diffuse" | "specular" | "emissive">(
  [
    ["ka", "ambient"],
    ["kd", "diffuse"],
    ["ks", "specular"],
    ["ke", "emissive"],
  ] as const,
);
const maps = new Map<string, keyof MtlMaterial["maps"]>([
  ["map_ka", "ambient"],
  ["map_kd", "diffuse"],
  ["map_ks", "specular"],
  ["map_ke", "emissive"],
  ["norm", "normal"],
  ["bump", "bump"],
  ["map_bump", "bump"],
  ["disp", "displacement"],
  ["map_d", "alpha"],
] as const);
/** Slots whose texels r187 `MTLLoader` tags `SRGBColorSpace`. */
const srgbMaps = new Set<keyof MtlMaterial["maps"]>(["diffuse", "emissive"]);

/** Reads named Wavefront materials for selection by OBJ usemtl ranges. */
export function createMtlLoader(options: MtlLoaderOptions = {}): AssetLoader<
  ReadonlyMap<string, MtlMaterial>
> & {
  /** Decode an in-memory file with the same byte limits as a network request. */
  parse(bytes: ArrayBuffer): ReadonlyMap<string, MtlMaterial>;
} {
  const { maximumBytes, maximumDecodedBytes, decode } = meshLoaderSettings(
    options,
    "MTL",
  );
  const { normalizeRGB, ignoreZeroRGBs, invertTrProperty } = options;
  function parse(bytes: ArrayBuffer): ReadonlyMap<string, MtlMaterial> {
    if (bytes.byteLength > maximumBytes)
      invalid("MTL exceeds input limit or lacks a text decoder.");
    if (!decode) invalid("MTL exceeds input limit or lacks a text decoder.");
    const budget = new ModelBudget(maximumDecodedBytes, "mtl");
    const text = decode(bytes);
    budget.take(text.length * 2);
    const library = new Map<string, MtlMaterial>();
    let material: MtlMaterial | undefined;
    for (const match of text.replace(/\\\r?\n/g, " ").matchAll(/[^\r\n]+/g)) {
      const line = match[0].split("#", 1)[0].trim();
      if (!line) continue;
      if (line.length > 65536) invalid("MTL record exceeds 65536 characters.");
      const [keyword, ...args] = line.split(/\s+/);
      const op = keyword.toLowerCase();
      if (op === "newmtl") {
        const name = args.join(" ");
        if (!name) invalid("Missing MTL material name.");
        budget.take(256);
        material = { name, maps: {} };
        library.set(name, material);
      } else if (material) {
        const color = colors.get(op);
        const map = maps.get(op);
        if (color) {
          if (args.length !== 3) invalid("Expected RGB MTL color.");
          const channels: Triplet = [
            numeric(args[0]),
            numeric(args[1]),
            numeric(args[2]),
          ];
          if (
            color !== "emissive" &&
            ignoreZeroRGBs &&
            channels.every((channel) => channel === 0)
          ) {
            delete material[color];
          } else {
            if (color !== "emissive" && normalizeRGB)
              for (let i = 0; i < channels.length; i++) channels[i] /= 255;
            material[color] = channels;
          }
        } else if (map) {
          budget.take(128);
          material.maps[map] = texture(
            args,
            srgbMaps.has(map) ? "srgb" : "linear",
          );
        } else if (op === "ns") material.shininess = numeric(args[0]);
        else if (op === "ni") material.opticalDensity = numeric(args[0]);
        else if (op === "illum") material.illuminationModel = numeric(args[0]);
        else if (op === "d")
          material.opacity = numeric(args[0] === "-halo" ? args[1] : args[0]);
        else if (op === "tr") {
          const value = numeric(args[0]);
          material.opacity = invertTrProperty ? value : 1 - value;
        }
      }
    }
    return library;
  }
  return {
    parse,
    name: "mtl",
    async load(response) {
      const bytes = await readBoundedBytes(response, maximumBytes, () =>
        invalid("MTL exceeds input limit or lacks a text decoder."),
      );
      return parse(bytes);
    },
  };
}
