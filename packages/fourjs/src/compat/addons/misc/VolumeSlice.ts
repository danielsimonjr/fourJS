import { DoubleSide, MeshBasicMaterial } from "../../basic.js";
import { PlaneGeometry } from "../../geometry.js";
import { Mesh } from "../../mesh.js";
import { DataTexture, RGBAFormat } from "../../texture.js";
import type { Volume, VolumeAxis } from "./Volume.js";

/** Perpendicular 2D slice plane extracted from a 3D {@link Volume}. */
export class VolumeSlice {
  readonly volume: Volume;
  axis: VolumeAxis;
  index: number;
  geometry: PlaneGeometry;
  readonly material: MeshBasicMaterial;
  readonly mesh: Mesh;
  readonly canvasBuffer: Uint8Array;
  readonly texture: DataTexture;
  iLength = 1;
  jLength = 1;
  sliceAccess: (i: number, j: number) => number;
  #planeSize: readonly [number, number];

  constructor(volume: Volume, index = 0, axis: VolumeAxis = "z") {
    this.volume = volume;
    this.axis = axis;
    this.index = index;
    const plane = volume.extractPerpendicularPlane(axis, index);
    this.iLength = plane.iLength;
    this.jLength = plane.jLength;
    this.sliceAccess = plane.sliceAccess;

    this.canvasBuffer = new Uint8Array(this.iLength * this.jLength * 4);
    this.texture = new DataTexture(
      this.canvasBuffer,
      this.iLength,
      this.jLength,
      RGBAFormat,
    );
    this.geometry = new PlaneGeometry(plane.planeWidth, plane.planeHeight);
    this.#planeSize = [plane.planeWidth, plane.planeHeight];
    this.material = new MeshBasicMaterial({
      map: this.texture,
      side: DoubleSide,
      transparent: true,
    });
    this.mesh = new Mesh(this.geometry, this.material);
    this.repaint();
  }

  /** Recomputes slice plane dimensions and mesh orientation for the current axis and index. */
  updateGeometry(): void {
    const plane = this.volume.extractPerpendicularPlane(this.axis, this.index);
    this.iLength = plane.iLength;
    this.jLength = plane.jLength;
    this.sliceAccess = plane.sliceAccess;

    const [width, height] = this.#planeSize;
    if (width !== plane.planeWidth || height !== plane.planeHeight) {
      this.geometry.dispose();
      this.geometry = new PlaneGeometry(plane.planeWidth, plane.planeHeight);
      this.mesh.geometry = this.geometry;
      this.#planeSize = [plane.planeWidth, plane.planeHeight];
    }
    this.mesh.matrixAutoUpdate = true;
    this.mesh.position.set(
      this.axis === "x" ? plane.positionOffset : 0,
      this.axis === "y" ? plane.positionOffset : 0,
      this.axis === "z" ? plane.positionOffset : 0,
    );
    this.mesh.rotation.set(
      this.axis === "y" ? Math.PI / 2 : 0,
      this.axis === "x" ? Math.PI / 2 : 0,
      0,
    );
    this.mesh.syncResources();
  }

  /**
   * Samples the owning {@link Volume} into the RGBA8 slice texture using window/threshold levels.
   * It first applies the current {@link index} and {@link axis} to the plane.
   */
  repaint(): void {
    this.updateGeometry();
    const volume = this.volume;
    const data = volume.data;
    const windowLow = volume.windowLow;
    const windowSpan = Math.max(1e-6, volume.windowHigh - windowLow);
    const lower = volume.lowerThreshold;
    const upper = volume.upperThreshold;

    const pixelCount = this.iLength * this.jLength;
    const pixels =
      this.canvasBuffer.length === pixelCount * 4
        ? this.canvasBuffer
        : new Uint8Array(pixelCount * 4);

    for (let j = 0; j < this.jLength; j++) {
      for (let i = 0; i < this.iLength; i++) {
        const idx = this.sliceAccess(i, j);
        const value = idx >= 0 && idx < data.length ? data[idx] : 0;
        const offset = (j * this.iLength + i) * 4;
        if (value < lower || value > upper) {
          pixels[offset] = 0;
          pixels[offset + 1] = 0;
          pixels[offset + 2] = 0;
          pixels[offset + 3] = 0;
        } else {
          const normalized = Math.max(
            0,
            Math.min(1, (value - windowLow) / windowSpan),
          );
          const gray = Math.round(normalized * 255);
          pixels[offset] = gray;
          pixels[offset + 1] = gray;
          pixels[offset + 2] = gray;
          pixels[offset + 3] = 255;
        }
      }
    }
    this.texture.image = {
      data: pixels,
      width: this.iLength,
      height: this.jLength,
    };
    this.texture.needsUpdate = true;
  }
}
