import { Matrix4 } from "../../math.js";
import { VolumeSlice } from "./VolumeSlice.js";

/** Principal axis along which a {@link Volume} can be sliced. */
export type VolumeAxis = "x" | "y" | "z";

/** Geometry and indexing metadata for one perpendicular plane of a {@link Volume}. */
export interface VolumePerpendicularPlane {
  readonly iLength: number;
  readonly jLength: number;
  readonly sliceAccess: (i: number, j: number) => number;
  readonly planeWidth: number;
  readonly planeHeight: number;
  readonly positionOffset: number;
}

/** 3D scalar voxel volume supporting min/max, mapping, and perpendicular slicing. */
export class Volume {
  xLength: number;
  yLength: number;
  zLength: number;
  data: ArrayLike<number> & { [index: number]: number };
  spacing: [number, number, number] = [1, 1, 1];
  offset: [number, number, number] = [0, 0, 0];
  matrix = new Matrix4();
  lowerThreshold = -Infinity;
  upperThreshold = Infinity;
  windowLow = 0;
  windowHigh = 1;
  readonly sliceList: VolumeSlice[] = [];
  min = Infinity;
  max = -Infinity;

  /**
   * Creates a volume of `xLength * yLength * zLength` voxels.
   *
   * @throws Error when `arrayBuffer` is given and its element count, decoded as `type`, differs
   * from the number of voxels. A volume without `arrayBuffer` starts with empty data.
   */
  constructor(
    xLength = 1,
    yLength = 1,
    zLength = 1,
    type?: string,
    arrayBuffer?:
      ArrayBuffer | (ArrayLike<number> & { [index: number]: number }),
  ) {
    this.xLength = xLength;
    this.yLength = yLength;
    this.zLength = zLength;

    if (arrayBuffer instanceof ArrayBuffer) {
      this.data = createTypedData(type, arrayBuffer);
    } else if (arrayBuffer && "length" in arrayBuffer) {
      this.data = arrayBuffer;
    } else {
      this.data = new Float32Array(0);
    }

    const voxelCount = xLength * yLength * zLength;
    if (arrayBuffer && this.data.length !== voxelCount) {
      throw new Error(
        `Volume: the data holds ${this.data.length} elements, which does not match ${xLength} x ${yLength} x ${zLength} = ${voxelCount} voxels.`,
      );
    }

    if (this.data.length > 0) {
      const [lo, hi] = this.computeMinMax();
      this.windowLow = lo;
      this.windowHigh = hi;
    }
  }

  /** Returns the linear array index for voxel `(i, j, k)`. */
  access(i: number, j: number, k: number): number {
    return i + j * this.xLength + k * this.xLength * this.yLength;
  }

  /** Converts a linear voxel index back into `[i, j, k]` coordinates. */
  reverseAccess(index: number): [number, number, number] {
    const planeSize = this.xLength * this.yLength;
    const z = Math.floor(index / planeSize);
    const rem = index - z * planeSize;
    const y = Math.floor(rem / this.xLength);
    const x = rem - y * this.xLength;
    return [x, y, z];
  }

  /** Reads the scalar value at voxel `(i, j, k)`. */
  getData(i: number, j: number, k: number): number {
    return this.data[this.access(i, j, k)];
  }

  /** Applies `functionToMap` in place across all voxels in the volume. */
  map(
    functionToMap: (
      value: number,
      index: number,
      data: ArrayLike<number>,
    ) => number,
    context?: unknown,
  ): this {
    const length = this.data.length;
    for (let i = 0; i < length; i++) {
      this.data[i] = functionToMap.call(context, this.data[i], i, this.data);
    }
    return this;
  }

  /** Computes and caches `[min, max]` over all voxels in {@link data}. */
  computeMinMax(): [number, number] {
    let min = Infinity;
    let max = -Infinity;
    for (let i = 0; i < this.data.length; i++) {
      const value = this.data[i];
      if (value < min) min = value;
      if (value > max) max = value;
    }
    this.min = min;
    this.max = max;
    return [min, max];
  }

  /** Computes plane dimensions, world offset, and voxel indexer perpendicular to `axis`. */
  extractPerpendicularPlane(
    axis: VolumeAxis,
    RASIndex: number,
  ): VolumePerpendicularPlane {
    const [sx, sy, sz] = this.spacing;
    switch (axis) {
      case "x": {
        const clamped = Math.max(
          0,
          Math.min(this.xLength - 1, Math.round(RASIndex)),
        );
        // The slice is rotated about Y: its width runs along -Z, its height along Y.
        return {
          iLength: this.zLength,
          jLength: this.yLength,
          sliceAccess: (i, j) => this.access(clamped, j, this.zLength - 1 - i),
          planeWidth: this.zLength * sz,
          planeHeight: this.yLength * sy,
          positionOffset: (clamped - (this.xLength - 1) * 0.5) * sx,
        };
      }
      case "y": {
        const clamped = Math.max(
          0,
          Math.min(this.yLength - 1, Math.round(RASIndex)),
        );
        return {
          iLength: this.xLength,
          jLength: this.zLength,
          sliceAccess: (i, j) => this.access(i, clamped, j),
          planeWidth: this.xLength * sx,
          planeHeight: this.zLength * sz,
          positionOffset: (clamped - (this.yLength - 1) * 0.5) * sy,
        };
      }
      case "z": {
        const clamped = Math.max(
          0,
          Math.min(this.zLength - 1, Math.round(RASIndex)),
        );
        return {
          iLength: this.xLength,
          jLength: this.yLength,
          sliceAccess: (i, j) => this.access(i, j, clamped),
          planeWidth: this.xLength * sx,
          planeHeight: this.yLength * sy,
          positionOffset: (clamped - (this.zLength - 1) * 0.5) * sz,
        };
      }
    }
  }

  /** Extracts, registers, and returns a live {@link VolumeSlice} along `axis` at `index`. */
  extractSlice(axis: VolumeAxis, index: number): VolumeSlice {
    const slice = new VolumeSlice(this, index, axis);
    this.sliceList.push(slice);
    return slice;
  }

  /** Repaints every slice previously created by {@link extractSlice}. */
  repaintAllSlices(): this {
    for (const slice of this.sliceList) {
      slice.repaint();
    }
    return this;
  }
}

/** Views `buffer` as the scalar type that an r187 type name selects. */
function createTypedData(
  type: string | undefined,
  buffer: ArrayBuffer,
): ArrayLike<number> & { [index: number]: number } {
  switch (type?.toLowerCase()) {
    case "uint8":
    case "uchar":
    case "unsigned char":
    case "uint8_t":
      return new Uint8Array(buffer);
    case "int8":
    case "signed char":
    case "int8_t":
      return new Int8Array(buffer);
    case "int16":
    case "short":
    case "short int":
    case "signed short":
    case "signed short int":
    case "int16_t":
      return new Int16Array(buffer);
    case "uint16":
    case "ushort":
    case "unsigned short":
    case "unsigned short int":
    case "uint16_t":
      return new Uint16Array(buffer);
    case "int32":
    case "int":
    case "signed int":
    case "int32_t":
      return new Int32Array(buffer);
    case "uint32":
    case "uint":
    case "unsigned int":
    case "uint32_t":
      return new Uint32Array(buffer);
    case undefined:
    case "float32":
    case "float":
      return new Float32Array(buffer);
    case "float64":
    case "double":
      return new Float64Array(buffer);
    default:
      throw new Error(`Volume: type "${String(type)}" is not supported.`);
  }
}
