import {
  binaryLoader,
  createNrrdLoader,
  nrrdValueRange,
  sliceNrrd,
  type AssetLoadOptions,
  type AssetManager,
  type NrrdVolume,
} from "@fourjs/assets";
import { Loader } from "../../file-loader.js";
import { Matrix4 } from "../../math.js";
import { toResponseBody } from "./native-scene.js";

/** Extracted 2D slice returned by {@link NRRDVolume.extractSlice}. */
export interface NRRDVolumeSlice {
  readonly axis: "x" | "y" | "z";
  readonly index: number;
  readonly iLength: number;
  readonly jLength: number;
  readonly data: NrrdVolume["data"];
}

/** Compatibility NRRD volume matching Three.js r187 Volume fields and slice extraction. */
export interface NRRDVolume {
  readonly xLength: number;
  readonly yLength: number;
  readonly zLength: number;
  readonly data: NrrdVolume["data"];
  readonly spacing: readonly [number, number, number];
  readonly header: Record<string, string>;
  readonly matrix: Matrix4;
  readonly RASDimensions: readonly [number, number, number];
  readonly min: number;
  readonly max: number;
  windowLow: number;
  windowHigh: number;
  readonly segmentation: boolean;
  extractSlice(
    axis: "x" | "y" | "z" | 0 | 1 | 2,
    index: number,
  ): NRRDVolumeSlice;
}

function axisIndex(axis: "x" | "y" | "z" | 0 | 1 | 2): 0 | 1 | 2 {
  if (axis === 0 || axis === "x") return 0;
  if (axis === 1 || axis === "y") return 1;
  if (axis === 2 || axis === "z") return 2;
  throw new RangeError(`Unsupported NRRD slice axis: ${String(axis)}.`);
}

function axisLabel(index: 0 | 1 | 2): "x" | "y" | "z" {
  return index === 0 ? "x" : index === 1 ? "y" : "z";
}

function vectorLength(v: readonly [number, number, number]): number {
  return Math.hypot(v[0], v[1], v[2]);
}

function wrapNrrdVolume(native: NrrdVolume, segmentation: boolean): NRRDVolume {
  const [xLength, yLength, zLength] = native.sizes;
  const [di, dj, dk] = native.directions;
  const spacing: readonly [number, number, number] = [
    vectorLength(di),
    vectorLength(dj),
    vectorLength(dk),
  ];
  const matrix = new Matrix4();
  matrix.set(
    di[0],
    dj[0],
    dk[0],
    native.origin[0],
    di[1],
    dj[1],
    dk[1],
    native.origin[1],
    di[2],
    dj[2],
    dk[2],
    native.origin[2],
    0,
    0,
    0,
    1,
  );
  const [min, max] = native.displayWindow ?? nrrdValueRange(native);
  const header: Record<string, string> = Object.create(null) as Record<
    string,
    string
  >;
  if (native.header) {
    for (const [k, v] of native.header) header[k] = v;
  }
  return {
    xLength,
    yLength,
    zLength,
    data: native.data,
    spacing,
    header,
    matrix,
    RASDimensions: [xLength, yLength, zLength],
    min,
    max,
    windowLow: min,
    windowHigh: max,
    segmentation,
    extractSlice(axis, index) {
      const idx = axisIndex(axis);
      const sliced = sliceNrrd(native, idx, index);
      return {
        axis: axisLabel(idx),
        index,
        iLength: sliced.width,
        jLength: sliced.height,
        data: sliced.data,
      };
    },
  };
}

/** Load NRRD scalar volumes backed by native createNrrdLoader. */
export class NRRDLoader extends Loader<NRRDVolume> {
  segmentation = false;

  setSegmentation(segmentation: boolean): this {
    this.segmentation = Boolean(segmentation);
    return this;
  }

  async parseAsync(data: ArrayBuffer | ArrayBufferView): Promise<NRRDVolume> {
    const loader = createNrrdLoader({ segmentation: this.segmentation });
    const volume = await loader.load(
      new Response(toResponseBody(data)),
      "volume.nrrd",
    );
    return wrapNrrdVolume(volume, this.segmentation);
  }

  parse(data: ArrayBuffer | ArrayBufferView): Promise<NRRDVolume> {
    return this.parseAsync(data);
  }

  protected override async fetchAndParse(
    url: string,
    assets: AssetManager<AbortSignal>,
    options: AssetLoadOptions,
  ): Promise<NRRDVolume> {
    const bytes = await assets.load(url, binaryLoader, options);
    return this.parseAsync(bytes);
  }
}
