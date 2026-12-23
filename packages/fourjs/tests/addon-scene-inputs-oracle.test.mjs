import { describe, expect, it } from "vitest";
import * as O from "../../../tests/browser/fixtures/addon-scene-inputs-expected.mjs";

/**
 * Challenger review of the #1409e-0 shared scene-input harness — the CPU oracle.
 *
 * This file attacks the *oracle* rather than either engine. The harness claims
 * a renderer-free oracle, raying a box and a sphere, is a third independent
 * opinion both engines must match. That claim only holds if
 *
 * 1. the transcribed r187 packing and depth arithmetic really is the arithmetic
 *    r187 runs;
 * 2. the oracle's window depth is the projection matrix's own depth, derived
 *    here independently of the closed form the oracle uses;
 * 3. the gate texels sit where the oracle's answer is stable — inside one
 *    surface, away from a silhouette;
 * 4. the tolerances are narrower than the effect each gate claims to detect,
 *    so "fourJS equals r187 equals CPU" is a real statement rather than three
 *    values inside one wide window.
 *
 * Nothing here reads a renderer or a package under test.
 */

const {
  ASPECT,
  CLEAR,
  COLOR_UNIT,
  FAR,
  FIELD_OF_VIEW,
  GATES,
  OCCLUSION_GATES,
  MIN_GATE_DEPTH_GAP,
  NEAR,
  SAMPLED_TEXELS,
  SILHOUETTES,
  SIZE,
  SPHERE_NORMAL_DEVIATION,
  EYE,
  SPHERE_CENTER,
  SPHERE_RADIUS,
  BOX_HALF,
  floatTolerance,
  halfFloatUnit,
  packNormalToRGB,
  sceneTexel,
  unpackRGBToNormal,
  windowDepth,
} = O;

const subtract = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const normalize = (v) => {
  const length = Math.hypot(v[0], v[1], v[2]);
  return [v[0] / length, v[1] / length, v[2] / length];
};

const TARGET_POINT = [0, 0.5, 0];
const Z_AXIS = normalize(subtract(EYE, TARGET_POINT));
const X_AXIS = normalize(cross([0, 1, 0], Z_AXIS));
const Y_AXIS = cross(Z_AXIS, X_AXIS);
const toWorld = (view) => [
  X_AXIS[0] * view[0] + Y_AXIS[0] * view[1] + Z_AXIS[0] * view[2],
  X_AXIS[1] * view[0] + Y_AXIS[1] * view[1] + Z_AXIS[1] * view[2],
  X_AXIS[2] * view[0] + Y_AXIS[2] * view[1] + Z_AXIS[2] * view[2],
];

/** The texel-centre ray. */
function ray(bx, by) {
  const u = (bx + 0.5) / SIZE;
  const v = (by + 0.5) / SIZE;
  return toWorld([
    (2 * u - 1) * Math.tan(FIELD_OF_VIEW / 2) * ASPECT,
    (2 * v - 1) * Math.tan(FIELD_OF_VIEW / 2),
    -1,
  ]);
}

/** Entry distance and world normal of the box, or `null`. */
function boxEntry(direction) {
  let entry = -Infinity;
  let exit = Infinity;
  let normal = null;
  for (let axis = 0; axis < 3; axis++) {
    if (Math.abs(direction[axis]) < 1e-12) continue;
    const a = (-BOX_HALF - EYE[axis]) / direction[axis];
    const b = (BOX_HALF - EYE[axis]) / direction[axis];
    const lo = Math.min(a, b);
    const hi = Math.max(a, b);
    if (lo > entry) {
      entry = lo;
      normal = [0, 0, 0];
      normal[axis] = direction[axis] > 0 ? -1 : 1;
    }
    if (hi < exit) exit = hi;
  }
  if (!(entry <= exit) || entry <= 0) return null;
  return { distance: entry, normal };
}

/** Entry distance and world normal of the sphere, or `null`. */
function sphereEntry(direction) {
  const offset = subtract(EYE, SPHERE_CENTER);
  const a = dot(direction, direction);
  const b = 2 * dot(offset, direction);
  const c = dot(offset, offset) - SPHERE_RADIUS * SPHERE_RADIUS;
  const discriminant = b * b - 4 * a * c;
  if (discriminant < 0) return null;
  const t = (-b - Math.sqrt(discriminant)) / (2 * a);
  if (t <= 0) return null;
  const point = EYE.map((value, axis) => value + direction[axis] * t);
  return { distance: t, normal: normalize(subtract(point, SPHERE_CENTER)) };
}

/** Both surfaces' entry distances. */
function entries(bx, by) {
  const direction = ray(bx, by);
  return { box: boxEntry(direction), sphere: sphereEntry(direction) };
}

/** The oracle's kind, recomputed independently from the nearer entry. */
function kindAt(bx, by) {
  const { box, sphere } = entries(bx, by);
  if (box === null && sphere === null) return "background";
  if (box === null) return "sphere";
  if (sphere === null) return "box";
  return box.distance <= sphere.distance ? "box" : "sphere";
}

/** Window depth from the projection matrix, independently of `windowDepth`. */
function matrixDepth(distance) {
  const m10 = (FAR + NEAR) / (NEAR - FAR);
  const m14 = (2 * FAR * NEAR) / (NEAR - FAR);
  const ndc = (m10 * -distance + m14) / distance;
  return (ndc + 1) / 2;
}

describe("the oracle transcribes r187 rather than paraphrasing it", () => {
  it("packNormalToRGB is normalize(n) * 0.5 + 0.5 and unpackRGBToNormal is 2r - 1", () => {
    for (const n of [
      [0, 0, 1],
      [0, 1, 0],
      [1, 0, 0],
      [0.3, -0.5, 0.81],
      [-0.058, 0.218, 0.974],
    ]) {
      const packed = packNormalToRGB(n);
      const unit = normalize(n);
      for (let c = 0; c < 3; c++)
        expect(packed[c], `${n.join(",")} channel ${c}`).toBeCloseTo(
          unit[c] * 0.5 + 0.5,
          15,
        );
      const round = unpackRGBToNormal(packed);
      for (let c = 0; c < 3; c++)
        expect(round[c], `round trip ${n.join(",")}`).toBeCloseTo(unit[c], 15);
    }
  });

  it("normalizes before packing, so a non-unit normal packs as its unit form", () => {
    // r187's chunk is `normalize( normal ) * 0.5 + 0.5`; the divide-then-scale
    // route reaches the same unit vector, so the packed triples agree to
    // float32 rounding rather than bit-for-bit.
    const unit = normalize([0.3, -0.5, 0.81]);
    const scaled = [unit[0] * 7, unit[1] * 7, unit[2] * 7];
    const packedScaled = packNormalToRGB(scaled);
    const packedUnit = packNormalToRGB(unit);
    for (let c = 0; c < 3; c++)
      expect(packedScaled[c], `channel ${c}`).toBeCloseTo(packedUnit[c], 15);
    // An unnormalized input must not escape the [0, 1] the target can hold:
    // if packing skipped the normalize, a 7x normal would clamp at 1.
    expect(Math.max(...packedScaled)).toBeLessThan(1);
  });

  it("window depth equals the perspective projection matrix's own NDC depth", () => {
    // Independent derivation: the r187 PerspectiveCamera matrix maps a
    // camera-space point at axial distance d to clip z = m10*(-d) + m14 over
    // w = d; both backends' window depth is (ndc + 1) / 2.
    for (const d of [NEAR, 0.2, 0.5, 1, 2, 3.554, 3.7, 4, 10, 19.9, FAR])
      expect(
        Math.abs(windowDepth(d) - matrixDepth(d)),
        `distance ${d}`,
      ).toBeLessThan(1e-12);
    expect(windowDepth(NEAR)).toBeCloseTo(0, 12);
    expect(windowDepth(FAR)).toBeCloseTo(1, 12);
  });

  it("is monotonic in distance and inside (0, 1) between the planes", () => {
    let previous = -Infinity;
    for (let d = NEAR + 1e-4; d < FAR; d += 0.05) {
      const value = windowDepth(d);
      expect(value, `monotonic at ${d}`).toBeGreaterThan(previous);
      expect(value, `inside (0,1) at ${d}`).toBeGreaterThan(0);
      expect(value, `inside (0,1) at ${d}`).toBeLessThan(1);
      previous = value;
    }
  });
});

describe("the gate texels sit where the oracle's answer is stable", () => {
  it("every gate lies on the surface its oracle kind names", () => {
    for (const gate of GATES)
      expect(sceneTexel(gate.bx, gate.by).kind, gate.name).toBe(
        kindAt(gate.bx, gate.by),
      );
  });

  it("every gate has at least two texels of clearance from a change of surface", () => {
    // The oracle file claims a margin of "at least two texels to every
    // silhouette" for its gates. Hold it to that claim, measured as the
    // Euclidean distance to the nearest texel holding a different surface: a
    // gate on or beside an edge compares rasterization at the edge, which the
    // harness itself refuses to gate.
    for (const gate of GATES) {
      const own = sceneTexel(gate.bx, gate.by).kind;
      let clearance = Infinity;
      for (let by = 0; by < SIZE; by++)
        for (let bx = 0; bx < SIZE; bx++)
          if (kindAt(bx, by) !== own)
            clearance = Math.min(
              clearance,
              Math.hypot(bx - gate.bx, by - gate.by),
            );
      expect(clearance, `${gate.name} clearance`).toBeGreaterThanOrEqual(2);
    }
  });

  it("gates the surface that wins the depth test, not a hidden one", () => {
    // Where a ray meets both surfaces the texture holds the nearer one. The
    // oracle says so, and this recomputes it independently, so a depth-test
    // regression that let the hidden surface write cannot hide behind a gate.
    let overlaps = 0;
    for (let by = 0; by < SIZE; by++)
      for (let bx = 0; bx < SIZE; bx++) {
        const { box, sphere } = entries(bx, by);
        if (box === null || sphere === null) continue;
        overlaps++;
        expect(sceneTexel(bx, by).kind, `(${bx},${by})`).toBe(
          box.distance <= sphere.distance ? "box" : "sphere",
        );
      }
    // The scene promises the two silhouettes overlap; assert it rather than
    // assume it, so a moved sphere cannot quietly remove the overlap.
    expect(overlaps, "box and sphere share pixels").toBeGreaterThan(0);
  });

  it("the tolerances are narrower than the effect each gate measures", () => {
    const objects = GATES.filter(
      (gate) => sceneTexel(gate.bx, gate.by).kind !== "background",
    );
    for (let a = 0; a < objects.length; a++)
      for (let b = a + 1; b < objects.length; b++) {
        const first = objects[a];
        const second = objects[b];
        const one = sceneTexel(first.bx, first.by);
        const two = sceneTexel(second.bx, second.by);
        expect(
          Math.abs(one.depth - two.depth),
          `${first.name}/${second.name} depth separation vs tolerance`,
        ).toBeGreaterThan(floatTolerance(one.depth));
        const firstNormal = unpackRGBToNormal(one.normal);
        const secondNormal = unpackRGBToNormal(two.normal);
        const separation = Math.hypot(
          firstNormal[0] - secondNormal[0],
          firstNormal[1] - secondNormal[1],
          firstNormal[2] - secondNormal[2],
        );
        expect(
          separation,
          `${first.name}/${second.name} normal separation vs the sphere allowance`,
        ).toBeGreaterThan(4 * SPHERE_NORMAL_DEVIATION);
      }
  });

  it("MIN_GATE_DEPTH_GAP is the smallest object-gate depth gap, not a constant", () => {
    const depths = GATES.filter(
      (gate) => sceneTexel(gate.bx, gate.by).kind !== "background",
    ).map((gate) => sceneTexel(gate.bx, gate.by).depth);
    let smallest = Infinity;
    for (let a = 0; a < depths.length; a++)
      for (let b = a + 1; b < depths.length; b++)
        smallest = Math.min(smallest, Math.abs(depths[a] - depths[b]));
    expect(MIN_GATE_DEPTH_GAP).toBeCloseTo(smallest, 15);
  });

  it("the background gate is background at (0, 0) and no other gate is the clear", () => {
    const background = GATES[0];
    expect(background.name).toBe("background");
    expect([background.bx, background.by]).toEqual([0, 0]);
    expect(sceneTexel(0, 0).kind).toBe("background");
    expect(sceneTexel(0, 0).depth).toBe(1);
    expect(sceneTexel(0, 0).normal).toEqual([0.5, 0.5, 0.5]);
    for (const gate of GATES) {
      const texel = sceneTexel(gate.bx, gate.by);
      if (texel.kind === "background") continue;
      expect(
        texel.color[0] !== CLEAR[0] ||
          texel.color[1] !== CLEAR[1] ||
          texel.color[2] !== CLEAR[2],
        `${gate.name} is off the clear colour`,
      ).toBe(true);
    }
  });
});

describe("the sampler indices are what the page and oracle agree on", () => {
  it("the sampled set has no duplicate address and stays inside the target", () => {
    const seen = new Set();
    for (const texel of SAMPLED_TEXELS) {
      const key = `${texel.bx},${texel.by}`;
      expect(seen.has(key), `${texel.name} repeats ${key}`).toBe(false);
      seen.add(key);
      expect(texel.bx, `${texel.name} bx`).toBeGreaterThanOrEqual(0);
      expect(texel.by, `${texel.name} by`).toBeGreaterThanOrEqual(0);
      expect(texel.bx, `${texel.name} bx`).toBeLessThan(SIZE);
      expect(texel.by, `${texel.name} by`).toBeLessThan(SIZE);
    }
  });

  it("each occlusion gate hits both surfaces with the box in front", () => {
    for (const gate of OCCLUSION_GATES) {
      const { box, sphere } = entries(gate.bx, gate.by);
      expect(box, `${gate.name} hits the box`).not.toBeNull();
      expect(sphere, `${gate.name} hits the sphere`).not.toBeNull();
      expect(box.distance, `${gate.name} box nearer than sphere`).toBeLessThan(
        sphere.distance,
      );
      expect(kindAt(gate.bx, gate.by), `${gate.name} oracle kind`).toBe("box");
    }
  });

  it("the sphere-near-box silhouette is sphere-only on the ray", () => {
    const near = SILHOUETTES.find((texel) => texel.name === "sphere-near-box");
    expect(near, "the near-box silhouette exists").toBeDefined();
    const { box, sphere } = entries(near.bx, near.by);
    expect(sphere, "the silhouette hits the sphere").not.toBeNull();
    expect(box, "the silhouette does not lie on the box front").toBeNull();
  });
});

describe("half-float bookkeeping matches the target the harness writes", () => {
  it("halfFloatUnit is the ulp of a half float at the value", () => {
    expect(halfFloatUnit(1)).toBeCloseTo(2 ** -10, 15);
    expect(halfFloatUnit(0.5)).toBeCloseTo(2 ** -11, 15);
    expect(halfFloatUnit(0.25)).toBeCloseTo(2 ** -12, 15);
    expect(halfFloatUnit(0.978)).toBeCloseTo(2 ** -11, 15);
    // A zero value falls back to the value 1's exponent rather than -Infinity,
    // so it can never produce a NaN or infinite tolerance.
    expect(Number.isFinite(halfFloatUnit(0))).toBe(true);
    expect(halfFloatUnit(0)).toBe(halfFloatUnit(1));
  });

  it("the depth and normal tolerance is two write units of the value", () => {
    for (const value of [0.25, 0.5, 0.978, 1])
      expect(floatTolerance(value)).toBeCloseTo(2 * halfFloatUnit(value), 15);
  });

  it("colour is gated at one RGBA8 unit, coarser than any half float", () => {
    expect(COLOR_UNIT).toBeCloseTo(1 / 255, 15);
    expect(COLOR_UNIT).toBeGreaterThan(floatTolerance(0.5));
  });
});
