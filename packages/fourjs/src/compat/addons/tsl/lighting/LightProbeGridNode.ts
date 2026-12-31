import { ATLAS_PADDING, packLightProbeGrids } from "@fourjs/render";
import { LightProbeGrid as NativeLightProbeGrid } from "@fourjs/scene";
import {
  float,
  max,
  normalize,
  vec3,
  type TslInput,
  type TslNode,
} from "../../../tsl.js";

export { ATLAS_PADDING };

/** Duck-typed compatibility light probe grid accepted alongside native {@link NativeLightProbeGrid}. */
export interface LightProbeGridLike {
  readonly width?: number;
  readonly height?: number;
  readonly depth?: number;
  readonly intensity?: number;
  readonly resolution?: {
    readonly x: number;
    readonly y: number;
    readonly z: number;
  };
  readonly coefficients?: ArrayLike<number>;
}

/**
 * TSL node packing and evaluating spherical-harmonic irradiance volumes over
 * native `@fourjs/scene` {@link NativeLightProbeGrid} and `@fourjs/render`
 * `packLightProbeGrids`.
 */
export class LightProbeGridNode {
  readonly isLightProbeGridNode = true;
  readonly probeGrid: NativeLightProbeGrid | LightProbeGridLike;
  packedData: Float32Array = new Float32Array(4);
  private l0: [number, number, number] = [0, 0, 0];
  private l1y: [number, number, number] = [0, 0, 0];
  private l1z: [number, number, number] = [0, 0, 0];
  private l1x: [number, number, number] = [0, 0, 0];

  static get type(): string {
    return "LightProbeGridNode";
  }

  constructor(probeGrid: NativeLightProbeGrid | LightProbeGridLike) {
    this.probeGrid = probeGrid;
    this.update();
  }

  /** Re-packs probe SH coefficients using native `packLightProbeGrids` when available. */
  update(_frame?: unknown): void {
    const grid = this.probeGrid;
    if (grid instanceof NativeLightProbeGrid) {
      this.packedData = packLightProbeGrids([grid], this.packedData);
    } else {
      const coeffs = grid.coefficients ?? [];
      const out = new Float32Array(Math.max(4, coeffs.length));
      for (let i = 0; i < coeffs.length; i++) out[i] = coeffs[i];
      this.packedData = out;
    }

    const coeffs = grid.coefficients ?? [];
    const intensity = grid.intensity ?? 1;
    const probeCount = Math.max(1, Math.floor(coeffs.length / 27));
    const avg = (bandOffset: number): [number, number, number] => {
      let r = 0;
      let g = 0;
      let b = 0;
      for (let p = 0; p < probeCount; p++) {
        const base = p * 27 + bandOffset * 3;
        r += coeffs[base] ?? 0;
        g += coeffs[base + 1] ?? 0;
        b += coeffs[base + 2] ?? 0;
      }
      const scale = intensity / probeCount;
      return [r * scale, g * scale, b * scale];
    };
    this.l0 = avg(0);
    this.l1y = avg(1);
    this.l1z = avg(2);
    this.l1x = avg(3);
  }

  /** Evaluates L0+L1 spherical-harmonic irradiance along `normalNode`. */
  setup(_builder?: unknown, normalNode: TslInput = vec3(0, 1, 0)): TslNode {
    const n = normalize(vec3(normalNode));
    const c0 = float(0.886227);
    const c1 = float(1.023326);
    const dc = vec3(this.l0[0], this.l0[1], this.l0[2]).mul(c0);
    const dy = vec3(this.l1y[0], this.l1y[1], this.l1y[2]).mul(n.y.mul(c1));
    const dz = vec3(this.l1z[0], this.l1z[1], this.l1z[2]).mul(n.z.mul(c1));
    const dx = vec3(this.l1x[0], this.l1x[1], this.l1x[2]).mul(n.x.mul(c1));
    return max(dc.add(dy).add(dz).add(dx), vec3(0, 0, 0));
  }
}

/** Evaluates irradiance from a probe grid at a world position and surface normal. */
export function lightProbeGridIrradiance(
  probeGrid: NativeLightProbeGrid | LightProbeGridLike,
  _positionNode?: TslInput,
  normalNode: TslInput = vec3(0, 1, 0),
): TslNode {
  const node = new LightProbeGridNode(probeGrid);
  return node.setup(undefined, normalNode);
}
