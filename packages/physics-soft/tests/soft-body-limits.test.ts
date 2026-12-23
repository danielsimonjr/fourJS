/**
 * Upper limits on what a soft-body descriptor may ask for. A descriptor
 * reaches the constructor from a scene document (§79), and its counts size the
 * solver's storage and its per-step loops.
 */
import { FourError, type JsonValue } from "@fourjs/core";
import { describe, expect, it } from "vitest";

import {
  SOFT_BODY_SERIALIZER,
  SoftBody,
  type SoftBodyDescriptor,
} from "../src/index.js";

// The limits `soft-body.ts` applies; they are not part of the package surface.
const MAXIMUM_SOFT_BODY_PARTICLES = 1_048_576;
const MAXIMUM_SOFT_BODY_SUBSTEPS = 64;
const MAXIMUM_SOFT_BODY_ITERATIONS = 256;

const rope: SoftBodyDescriptor = { kind: "rope", segments: 5, length: 2 };
const cloth: SoftBodyDescriptor = {
  kind: "cloth",
  columns: 3,
  rows: 2,
  width: 1,
  height: 1,
};
const tetra = {
  kind: "pressure",
  positions: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1],
  indices: [0, 2, 1, 0, 1, 3, 0, 3, 2, 1, 2, 3],
} as const;

function refused(d: SoftBodyDescriptor, message: RegExp): void {
  expect(() => new SoftBody(d)).toThrow(FourError);
  expect(() => new SoftBody(d)).toThrow(message);
}

describe("SoftBody descriptor limits", () => {
  it("refuses a solver loop count over the limit", () => {
    refused({ ...rope, substeps: 1e15 }, /substeps must be at most 64/);
    refused({ ...rope, iterations: 1e15 }, /iterations must be at most 256/);
    refused({ ...rope, substeps: MAXIMUM_SOFT_BODY_SUBSTEPS + 1 }, /substeps/);
    refused(
      { ...rope, iterations: MAXIMUM_SOFT_BODY_ITERATIONS + 1 },
      /iterations/,
    );
  });

  it("accepts loop counts at the limit", () => {
    const body = new SoftBody({
      ...rope,
      substeps: MAXIMUM_SOFT_BODY_SUBSTEPS,
      iterations: MAXIMUM_SOFT_BODY_ITERATIONS,
    });
    expect(body.particleCount).toBe(5);
  });

  it("refuses a particle count that would size gigabytes of storage", () => {
    refused({ ...rope, segments: 1e9 }, /segments must be at most/);
    refused({ ...cloth, columns: 1e9 }, /columns must be at most/);
    refused(
      { ...cloth, columns: 100_000, rows: 100_000 },
      /at most 1048576 particles/,
    );
    refused({ ...rope, segments: MAXIMUM_SOFT_BODY_PARTICLES + 1 }, /segments/);
  });

  it("refuses the same documents through the serializer", () => {
    const documents: JsonValue[] = [
      { kind: "rope", segments: 1e9, length: 1 },
      { kind: "rope", segments: 4, length: 1, substeps: 1e15 },
      { kind: "rope", segments: 4, length: 1, iterations: 1e15 },
      { kind: "cloth", columns: 1e5, rows: 1e5, width: 1, height: 1 },
    ];
    for (const document of documents) {
      expect(() =>
        SOFT_BODY_SERIALIZER.deserialize(document, undefined),
      ).toThrow(FourError);
    }
  });

  it("refuses pressure positions that are not finite", () => {
    // 1e39 is a finite JSON number that a Float32Array stores as Infinity.
    const positions = Float32Array.from(tetra.positions);
    positions[4] = 1e39;
    refused(
      {
        kind: "pressure",
        positions,
        indices: Uint32Array.from(tetra.indices),
      },
      /positions\[4\] must be a finite number/,
    );
    expect(() =>
      SOFT_BODY_SERIALIZER.deserialize(
        {
          kind: "pressure",
          positions: tetra.positions.map((v, i) => (i === 4 ? 1e39 : v)),
          indices: [...tetra.indices],
        },
        undefined,
      ),
    ).toThrow(FourError);
  });

  it("refuses pressure indices that are negative or fractional", () => {
    for (const bad of [-1, 1.5, Number.NaN]) {
      const indices = [...tetra.indices] as number[];
      indices[0] = bad;
      refused(
        {
          kind: "pressure",
          positions: Float32Array.from(tetra.positions),
          indices: indices as unknown as Uint32Array,
        },
        /index out of range/,
      );
    }
  });

  it("still builds the valid bodies", () => {
    expect(new SoftBody(rope).particleCount).toBe(5);
    expect(new SoftBody(cloth).particleCount).toBe(6);
    expect(
      new SoftBody({
        kind: "pressure",
        positions: Float32Array.from(tetra.positions),
        indices: Uint32Array.from(tetra.indices),
      }).particleCount,
    ).toBe(4);
  });
});
