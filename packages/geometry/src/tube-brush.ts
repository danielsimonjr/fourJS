import { Vector3 } from "@fourjs/math";
import { BufferGeometry } from "./buffer-geometry.js";
import { mergeGeometries } from "./merge-geometries.js";
import { createIndices, requireSegments } from "./primitive-support.js";
import { tubeGeometry, type Point3D } from "./primitives-3d.js";

type Color = readonly [number, number, number, number];
interface Sample extends Point3D {
  readonly radius: number;
  readonly color: Color;
}

/** Editable pen strokes. Each sample records its radius and linear RGBA, and each snapshot is a separately owned mesh. */
export class TubeBrush {
  radius = 0.01;
  color: Color = [1, 1, 1, 1];
  readonly #strokes: Sample[][] = [];
  readonly #sides: number;
  readonly #capRings: number;
  readonly #maxVertices: number;
  constructor(
    options: {
      radialSegments?: number;
      capSegments?: number;
      maxVertices?: number;
    } = {},
  ) {
    this.#sides = requireSegments(
      "radialSegments",
      options.radialSegments ?? 15,
      3,
    );
    this.#capRings = requireSegments(
      "capSegments",
      options.capSegments ?? 4,
      1,
    );
    this.#maxVertices = options.maxVertices ?? 1_000_000;
    if (!Number.isSafeInteger(this.#maxVertices) || this.#maxVertices < 1)
      throw new RangeError("Expected a positive brush vertex budget.");
  }

  #sample(p: Point3D): Sample {
    if (
      ![p.x, p.y, p.z, this.radius, ...this.color].every(Number.isFinite) ||
      this.radius <= 0
    )
      throw new RangeError(
        "Brush positions and colors must be finite and radius positive.",
      );
    return {
      x: p.x,
      y: p.y,
      z: p.z,
      radius: this.radius,
      color: [...this.color],
    };
  }
  /** Raises the pen and starts a disconnected stroke. */
  moveTo(p: Point3D): this {
    const sample = this.#sample(p),
      last = this.#strokes.at(-1);
    if (last?.length === 1) last[0] = sample;
    else this.#strokes.push([sample]);
    return this;
  }
  /** Extends the current stroke, capturing the current radius and color at its new endpoint. */
  lineTo(p: Point3D): this {
    const stroke = this.#strokes.at(-1);
    if (!stroke) return this.moveTo(p);
    const sample = this.#sample(p),
      last = stroke[stroke.length - 1],
      prev = stroke.at(-2);
    if (last.x === p.x && last.y === p.y && last.z === p.z)
      stroke[stroke.length - 1] = sample;
    else if (prev && prev.x === p.x && prev.y === p.y && prev.z === p.z)
      this.#strokes.push([last, sample]);
    else stroke.push(sample);
    return this;
  }
  /** Removes all recorded strokes while keeping brush settings. */
  clear(): void {
    this.#strokes.length = 0;
  }

  /** Builds a single indexed mesh with rounded caps, smooth normals and interpolated vertex colors. */
  buildGeometry(): BufferGeometry {
    const strokes = this.#strokes.filter((s) => s.length >= 2);
    const count = strokes.reduce(
      (n, s) => n + 2 + this.#sides * (s.length + 2 * (this.#capRings - 1)),
      0,
    );
    if (count > this.#maxVertices)
      throw new RangeError("Brush geometry exceeds its vertex budget.");
    if (!strokes.length)
      return new BufferGeometry({
        positions: new Float32Array(),
        normals: new Float32Array(),
        colors: new Float32Array(),
        indices: new Uint16Array(),
      });
    if (strokes.length === 1)
      return strokeGeometry(strokes[0], this.#sides, this.#capRings);
    const parts: BufferGeometry[] = [];
    try {
      for (const s of strokes)
        parts.push(strokeGeometry(s, this.#sides, this.#capRings));
      return mergeGeometries(parts);
    } finally {
      for (const part of parts) part.dispose();
    }
  }
}

function strokeGeometry(
  path: Sample[],
  sides: number,
  capSegments: number,
): BufferGeometry {
  const rings = path.length + 2 * (capSegments - 1),
    count = 2 + rings * sides;
  const positions = new Float32Array(count * 3),
    normals = new Float32Array(count * 3),
    colors = new Float32Array(count * 4);
  const indices = createIndices(rings * sides * 6, count);
  const tube = tubeGeometry({ path, radialSegments: sides, radius: 1 });
  try {
    const radial = tube.normals!,
      axis = new Vector3(),
      p = new Vector3(),
      n = new Vector3();
    let vertex = 0;
    function write(sample: Sample) {
      p.toArray(positions, 3 * vertex);
      n.toArray(normals, 3 * vertex);
      colors.set(sample.color, 4 * vertex);
      vertex++;
    }
    for (let row = -capSegments; row < path.length + capSegments; row++) {
      const i = Math.max(0, Math.min(row, path.length - 1)),
        sample = path[i];
      const before = path[Math.max(0, i - 1)],
        after = path[Math.min(path.length - 1, i + 1)];
      axis.set(after.x - before.x, after.y - before.y, after.z - before.z);
      const distance = axis.length();
      axis.divideScalar(distance);
      const phi = ((row - i) / capSegments) * Math.PI * 0.5,
        axial = Math.sin(phi),
        radius = Math.cos(phi);
      const pole =
        row === -capSegments || row === path.length - 1 + capSegments;
      for (let j = 0; j < (pole ? 1 : sides); j++) {
        n.fromArray(radial, 3 * (i * (sides + 1) + j))
          .scale(pole ? 0 : radius)
          .addScaled(axis, axial);
        p.set(sample.x, sample.y, sample.z).addScaled(n, sample.radius);
        if (row === i)
          n.addScaled(
            axis,
            -(after.radius - before.radius) / distance,
          ).normalize();
        write(sample);
      }
    }
    let cursor = 0;
    for (let j = 0; j < sides; j++) {
      const next = (j + 1) % sides;
      indices.set([0, 1 + j, 1 + next], cursor);
      cursor += 3;
      for (let i = 0; i < rings - 1; i++) {
        const a = 1 + i * sides + j,
          b = 1 + i * sides + next;
        indices.set([a, a + sides, b, b, a + sides, b + sides], cursor);
        cursor += 6;
      }
      const a = 1 + (rings - 1) * sides;
      indices.set([a + j, count - 1, a + next], cursor);
      cursor += 3;
    }
    return new BufferGeometry({ positions, normals, colors, indices });
  } finally {
    tube.dispose();
  }
}
