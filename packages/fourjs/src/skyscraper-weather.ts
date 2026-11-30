/** Building-local façade charts sampling the r187 world-space dirt fields. */
import type { BufferGeometry } from "@fourjs/geometry";
import { Matrix3, Vector3, type Matrix4 } from "@fourjs/math";
import { Texture } from "@fourjs/render";
import { materialXGradientNoise } from "./materialx-gradient.js";
import { hash, linearSwatchFromHex as linear } from "./skyscraper-palette.js";

const soot = linear(0x4a4236);
function smooth(start: number, end: number, value: number) {
  const t = Math.min(1, Math.max(0, (value - start) / (end - start)));
  return t * t * (3 - 2 * t);
}
function gradient(x: number, y: number, z: number) {
  return (
    materialXGradientNoise(x, y, z) +
    0.5 * materialXGradientNoise(2 * x, 2 * y, 2 * z)
  );
}
function valueNoise(x: number, y: number, z: number) {
  const ix = Math.floor(x),
    iy = Math.floor(y),
    iz = Math.floor(z),
    u = smooth(0, 1, x - ix),
    v = smooth(0, 1, y - iy),
    w = smooth(0, 1, z - iz);
  let sum = 0;
  for (let i = 0; i < 8; i++) {
    const a = i & 1,
      b = (i >> 1) & 1,
      c = i >> 2;
    const key =
      Math.imul(ix + a + 1048576, 73856093) ^
      Math.imul(iy + b + 1048576, 19349663) ^
      Math.imul(iz + c + 1048576, 83492791);
    sum += hash(key) * (a ? u : 1 - u) * (b ? v : 1 - v) * (c ? w : 1 - w);
  }
  return 2 * sum - 1;
}
function valueFractal(x: number, y: number, z: number, octaves: number) {
  let sum = 0,
    amplitude = 1;
  for (let i = 0; i < octaves; i++) {
    sum += amplitude * valueNoise(x, y, z);
    amplitude *= 0.5;
    x *= 2;
    y *= 2;
    z *= 2;
  }
  return sum;
}
const tileWidth = 12,
  tileHeight = 3;
/** Caches the stationary building's vertex-scale masonry and pane-scale glazing samples until its world matrix changes. */
export class SkyscraperWeather {
  private version = -1;
  private readonly base: Float32Array;
  private readonly brickVertices: number[] = [];
  private readonly panes: number[] = [];
  private readonly side: number;
  readonly film: Texture | null;
  constructor(
    private readonly geometry: BufferGeometry,
    furnished: boolean,
  ) {
    this.base = geometry.colors!.slice();
    const parts = geometry.getAttribute("partId")!.array;
    for (let i = 0; i < parts.length; i++) {
      const id = parts[i];
      if (id === 0 || id === 1 || id === 3) this.brickVertices.push(i);
      if ((id === 4 || id === 6) && i % 6 === 0) this.panes.push(i);
    }
    this.side = Math.max(1, Math.ceil(Math.sqrt(this.panes.length)));
    this.film = furnished
      ? new Texture({
          width: this.side * tileWidth,
          height: this.side * tileHeight,
          data: new Uint8Array(
            this.side * this.side * tileWidth * tileHeight * 2,
          ),
          format: "rg8unorm",
          role: "data",
          filter: "linear",
        })
      : null;
  }
  /** Resamples after a local or ancestor transform change. Light or camera movement reuses the cached samples. */
  update(geometry: BufferGeometry, world: Matrix4, version: number): void {
    if (
      geometry !== this.geometry ||
      geometry.disposed ||
      version === this.version
    )
      return;
    this.version = version;
    const pos = geometry.positions,
      normals = geometry.normals!,
      colors = geometry.colors!,
      parts = geometry.getAttribute("partId")!.array;
    const p = new Vector3(),
      n = new Vector3(),
      normalMatrix = new Matrix3().getNormalMatrix(world);
    for (const i of this.brickVertices) {
      p.fromArray(pos, i * 3).applyMatrix4(world);
      const { x, y, z } = p,
        tone = 0.18 * gradient(x * 0.03, y * 0.03, z * 0.03);
      let modulation = 1 + tone,
        dirt = 0;
      if (parts[i] !== 3) {
        n.fromArray(normals, i * 3)
          .applyMatrix3(normalMatrix)
          .normalize();
        const wall = smooth(0.7, 0.45, Math.abs(n.y));
        const streak =
          wall > 0
            ? smooth(-0.1, 0.45, gradient(x * 1.5, y * 0.04, z * 1.5)) *
              smooth(210, 0, y) *
              0.6
            : 0;
        const roof =
          wall < 1
            ? smooth(
                0,
                0.55,
                valueFractal(x * 0.025, y * 0.025, z * 0.025, 3),
              ) * 0.22
            : 0;
        dirt = roof + (streak - roof) * wall;
        modulation += valueNoise(x * 0.7, y * 0.7, z * 0.7) * 0.06;
      }
      for (let c = 0; c < 3; c++)
        colors[4 * i + c] =
          this.base[4 * i + c] * modulation * (1 - dirt) + soot[c] * dirt;
    }
    geometry.colors = colors;
    if (!this.film) return;
    const center = geometry.getAttribute("roomCenter")!.array,
      size = geometry.getAttribute("roomSize")!.array,
      bytes = this.film.data!;
    for (let k = 0; k < this.panes.length; k++) {
      const i = this.panes[k],
        tileX = (k % this.side) * tileWidth,
        tileY = Math.floor(k / this.side) * tileHeight;
      const acrossX = normals[i * 3 + 2],
        acrossZ = -normals[i * 3];
      for (let t = 0; t < tileHeight; t++)
        for (let s = 0; s < tileWidth; s++) {
          const dx = (s / (tileWidth - 1) - 0.5) * size[2 * i],
            dy = (t / (tileHeight - 1) - 0.5) * size[2 * i + 1];
          p.set(
            center[3 * i] + dx * acrossX,
            center[3 * i + 1] + dy,
            center[3 * i + 2] + dx * acrossZ,
          ).applyMatrix4(world);
          const dust = smooth(
            -0.15,
            0.5,
            gradient(p.x * 1.3, p.y * 0.06, p.z * 1.3),
          );
          const mottle =
            valueFractal(p.x * 0.3, p.y * 0.3, p.z * 0.3, 2) * 0.5 + 0.5;
          const dst = ((tileY + t) * this.film.width + tileX + s) * 2;
          bytes[dst] = Math.round(dust * 255);
          bytes[dst + 1] = Math.round(Math.max(0, Math.min(1, mottle)) * 255);
        }
    }
    this.film.markDirty();
  }
}
