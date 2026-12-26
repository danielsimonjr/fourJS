/**
 * Component geometry adapted from Three.js r187 city generators.
 * The MIT License
 *
 * Copyright © 2010-2026 three.js authors
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in
 * all copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
 * THE SOFTWARE.
 */
import { Quaternion, Vector3 } from "@fourjs/math";
import { cityPrimitive, part, mergeCityParts } from "./city-part.js";

const streetlightDefaults = {
  height: 9, // mast height ( NYC arterial standard ~9 m )
  reach: 2.4, // how far the arm reaches out over the road
  radius: 0.1, // mast radius at the top
};

// material-zone codes baked per vertex
const STREETLIGHT_METAL = 0,
  STREETLIGHT_LENS = 1;

// a capsule-less strut: a cylinder spanning two points, oriented from +Y
function strut(a: Vector3, b: Vector3, radius: number, segments = 6) {
  const dir = new Vector3().subVectors(b, a);
  const length = dir.length();
  const geometry = cityPrimitive.cylinder(radius, radius, length, segments);
  geometry.applyQuaternion(
    new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), dir.normalize()),
  );
  geometry.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  return geometry;
}

function buildStreetlightGeometry(p: typeof streetlightDefaults) {
  const h = p.height;

  const base = cityPrimitive.cylinder(0.18, 0.22, 0.6, 8).translate(0, 0.3, 0);
  const pole = cityPrimitive
    .cylinder(p.radius, p.radius * 1.7, h, 8)
    .translate(0, h / 2, 0);

  // the arm rises off the mast then sweeps out over the road to the luminaire
  const armBase = new Vector3(0, h - 0.4, 0);
  const armKnee = new Vector3(0, h + 0.5, p.reach * 0.35);
  const armEnd = new Vector3(0, h + 0.2, p.reach);
  const arm = mergeCityParts([
    strut(armBase, armKnee, 0.07),
    strut(armKnee, armEnd, 0.06),
  ]);

  // a tapering cobra-head luminaire at the arm end, with a pale lens underneath
  const head = cityPrimitive
    .box(0.26, 0.16, 0.7)
    .translate(armEnd.x, armEnd.y - 0.05, armEnd.z + 0.2);
  const lens = cityPrimitive
    .box(0.2, 0.05, 0.5)
    .translate(armEnd.x, armEnd.y - 0.14, armEnd.z + 0.2);

  return mergeCityParts([
    part(base, STREETLIGHT_METAL),
    part(pole, STREETLIGHT_METAL),
    part(arm, STREETLIGHT_METAL),
    part(head, STREETLIGHT_METAL),
    part(lens, STREETLIGHT_LENS),
  ]);
}

/** Builds the indexed streetlight model and its per-vertex partId material zones. */
export function streetlightGeometry(
  options: Partial<typeof streetlightDefaults> = {},
) {
  const params = { ...streetlightDefaults, ...options };
  if (!Object.values(params).every((v) => Number.isFinite(v) && v > 0))
    throw new RangeError(
      "Street furniture dimensions must be finite and positive.",
    );
  return buildStreetlightGeometry(params).geometry;
}

const trafficlightDefaults = {
  height: 6.5, // pole height at the curb, so the mast arm clears traffic
  reach: 5.5, // how far the mast arm reaches out over the road
  radius: 0.14, // pole radius
};

// material-zone codes baked per vertex
const TRAFFICLIGHT_METAL = 0,
  TRAFFICLIGHT_RED = 1,
  TRAFFICLIGHT_AMBER = 2,
  TRAFFICLIGHT_GREEN = 3;

// a short lens disc on the front of the signal head, facing back down the arm
function lensDisc(y: number, z: number, id: number) {
  return part(
    cityPrimitive
      .cylinder(0.13, 0.13, 0.08, 12)
      .rotateX(Math.PI / 2)
      .translate(0, y, z),
    id,
  );
}

function buildTrafficlightGeometry(p: typeof trafficlightDefaults) {
  const h = p.height,
    reach = p.reach;
  const armY = h - 0.3; // the arm rides just below the pole top

  const base = cityPrimitive.cylinder(0.2, 0.26, 0.5, 8).translate(0, 0.25, 0);
  const pole = cityPrimitive
    .cylinder(p.radius, p.radius * 1.2, h, 8)
    .translate(0, h / 2, 0);

  // horizontal, slightly tapered mast arm out over the roadway toward +Z
  const arm = cityPrimitive
    .cylinder(0.07, 0.1, reach, 8)
    .rotateX(Math.PI / 2)
    .translate(0, armY, reach / 2);

  // pedestrian-signal box clamped to the pole at eye level, facing the crossing
  const pedBox = cityPrimitive
    .box(0.4, 0.42, 0.2)
    .translate(0, 2.6, p.radius + 0.1);

  // the three-section head hangs from the arm's far end, its bottom ~4.7 m over
  // the road for truck clearance, lenses aimed back at oncoming traffic
  const headZ = reach - 0.6,
    headY = armY - 1.05;
  const housing = cityPrimitive
    .box(0.36, 0.95, 0.32)
    .translate(0, headY, headZ);
  const dropLen = armY - (headY + 0.475);
  const drop = cityPrimitive
    .cylinder(0.05, 0.05, dropLen, 6)
    .translate(0, headY + 0.475 + dropLen / 2, headZ); // bracket hanging the head off the arm
  const lensZ = headZ - 0.19; // discs stand proud of the housing's -Z face

  return mergeCityParts([
    part(base, TRAFFICLIGHT_METAL),
    part(pole, TRAFFICLIGHT_METAL),
    part(arm, TRAFFICLIGHT_METAL),
    part(drop, TRAFFICLIGHT_METAL),
    part(pedBox, TRAFFICLIGHT_METAL),
    part(housing, TRAFFICLIGHT_METAL),
    lensDisc(headY + 0.28, lensZ, TRAFFICLIGHT_RED),
    lensDisc(headY, lensZ, TRAFFICLIGHT_AMBER),
    lensDisc(headY - 0.28, lensZ, TRAFFICLIGHT_GREEN),
  ]);
}

/** Builds the indexed trafficlight model and its per-vertex partId material zones. */
export function trafficlightGeometry(
  options: Partial<typeof trafficlightDefaults> = {},
) {
  const params = { ...trafficlightDefaults, ...options };
  if (!Object.values(params).every((v) => Number.isFinite(v) && v > 0))
    throw new RangeError(
      "Street furniture dimensions must be finite and positive.",
    );
  return buildTrafficlightGeometry(params).geometry;
}

const trashcanDefaults = {
  radius: 0.28, // ~0.55 m diameter basket
  height: 0.8,
};

const TRASHCAN_MESH = 0,
  TRASHCAN_RIM = 1,
  TRASHCAN_TRASH = 2;

function buildTrashcanGeometry(p: typeof trashcanDefaults) {
  const r = p.radius,
    h = p.height;

  const drum = cityPrimitive
    .cylinder(r, r * 0.92, h, 16, 1, true)
    .translate(0, h / 2, 0); // open-ended weave drum
  const rim = cityPrimitive
    .cylinder(r + 0.03, r + 0.03, 0.07, 16)
    .translate(0, h, 0);
  const foot = cityPrimitive
    .cylinder(r * 0.92, r * 0.86, 0.06, 16)
    .translate(0, 0.03, 0);
  const bag = cityPrimitive
    .cylinder(r * 0.86, r * 0.7, h * 0.9, 12)
    .translate(0, h * 0.5, 0); // dark refuse, just inside

  // the basket never quite closes: a lumpy mound of refuse crests over the rim
  const mound = cityPrimitive
    .ico(r * 0.82, 1)
    .scale(1, 0.55, 1)
    .translate(0.02, h + 0.02, -0.01);

  return mergeCityParts([
    part(drum, TRASHCAN_MESH),
    part(rim, TRASHCAN_RIM),
    part(foot, TRASHCAN_RIM),
    part(bag, TRASHCAN_TRASH),
    part(mound, TRASHCAN_TRASH),
  ]);
}

/** Builds the indexed trashcan model and its per-vertex partId material zones. */
export function trashcanGeometry(
  options: Partial<typeof trashcanDefaults> = {},
) {
  const params = { ...trashcanDefaults, ...options };
  if (!Object.values(params).every((v) => Number.isFinite(v) && v > 0))
    throw new RangeError(
      "Street furniture dimensions must be finite and positive.",
    );
  return buildTrashcanGeometry(params).geometry;
}

const benchDefaults = {
  length: 1.8, // spans X
  depth: 0.55, // front-to-back
  seatHeight: 0.45,
  backHeight: 0.85,
};

// material-zone codes baked per vertex
const BENCH_WOOD = 0,
  BENCH_IRON = 1;

function buildBenchGeometry(p: typeof benchDefaults) {
  const halfLength = p.length / 2;
  const halfDepth = p.depth / 2;
  const seatY = p.seatHeight;
  const backY = p.backHeight;

  const frontZ = halfDepth - 0.075; // legs set just inside the depth
  const backZ = -frontZ;

  const parts = [];

  // two cast-iron end frames brace the slats and curl into armrests
  for (const side of [-1, 1]) {
    const x = side * (halfLength - 0.07);

    const frontLeg = cityPrimitive
      .box(0.05, seatY, 0.06)
      .translate(x, seatY / 2, frontZ);
    const backLeg = cityPrimitive
      .box(0.05, backY, 0.06)
      .translate(x, backY / 2, backZ); // doubles as the backrest post
    const seatRail = cityPrimitive
      .box(0.06, 0.05, frontZ - backZ + 0.1)
      .translate(x, seatY - 0.04, 0);
    const armPost = cityPrimitive
      .box(0.05, 0.22, 0.05)
      .translate(x, seatY + 0.11, frontZ);
    const armRest = cityPrimitive
      .box(0.05, 0.05, frontZ - backZ + 0.06)
      .translate(x, seatY + 0.22, 0);
    const armCurl = cityPrimitive
      .box(0.05, 0.16, 0.05)
      .rotateX(-0.6)
      .translate(x, seatY + 0.18, frontZ + 0.07); // front scroll of the armrest

    parts.push(
      part(frontLeg, BENCH_IRON),
      part(backLeg, BENCH_IRON),
      part(seatRail, BENCH_IRON),
      part(armPost, BENCH_IRON),
      part(armRest, BENCH_IRON),
      part(armCurl, BENCH_IRON),
    );
  }

  // timber seat slats spaced front-to-back
  const slatLength = p.length - 0.1;
  const z0 = backZ + 0.02,
    z1 = frontZ - 0.02;
  for (let i = 0; i < 5; i++) {
    const z = z0 + (z1 - z0) * (i / 4);
    parts.push(
      part(
        cityPrimitive.box(slatLength, 0.03, 0.07).translate(0, seatY, z),
        BENCH_WOOD,
      ),
    );
  }

  // Keep the top slat centred on the post ends. Scale down the slats and
  // recline on short backs so the boards remain separate and reach the posts.
  const defaultRise = benchDefaults.backHeight - benchDefaults.seatHeight;
  const stretch = backY > seatY ? (backY - seatY) / defaultRise : 1;
  const fit = Math.min(1, stretch);
  for (let i = 0; i < 3; i++) {
    const t = i / 2;
    const y = seatY + (0.13 + t * 0.27) * stretch;
    const z = backZ + 0.01 - t * 0.06 * fit;
    parts.push(
      part(
        cityPrimitive
          .box(slatLength, 0.09 * fit, 0.025)
          .rotateX(0.18)
          .translate(0, y, z),
        BENCH_WOOD,
      ),
    );
  }

  return mergeCityParts(parts);
}

/** Builds the indexed bench model and its per-vertex partId material zones. */
export function benchGeometry(options: Partial<typeof benchDefaults> = {}) {
  const params = { ...benchDefaults, ...options };
  if (!Object.values(params).every((v) => Number.isFinite(v) && v > 0))
    throw new RangeError(
      "Street furniture dimensions must be finite and positive.",
    );
  return buildBenchGeometry(params).geometry;
}

const hydrantDefaults = {
  radius: 0.13, // barrel radius
  height: 0.55, // barrel height ( footing, bonnet and nut bring the total to ~0.9 m )
};

// material-zone codes baked per vertex
const HYDRANT_BODY = 0,
  HYDRANT_CAP = 1;

function buildHydrantGeometry(p: typeof hydrantDefaults) {
  const r = p.radius,
    h = p.height;

  const footing = cityPrimitive
    .cylinder(r * 1.5, r * 1.7, 0.08, 12)
    .translate(0, 0.04, 0);
  const barrel = cityPrimitive
    .cylinder(r, r * 1.1, h, 12)
    .translate(0, 0.08 + h / 2, 0);
  const barrelTop = 0.08 + h;
  const domeBase = barrelTop + 0.12;
  const shoulder = cityPrimitive
    .cylinder(r * 0.65, r, 0.12, 12)
    .translate(0, barrelTop + 0.06, 0); // taper up to the bonnet
  const dome = cityPrimitive
    .sphere(r * 0.65, 10, 4, 0, Math.PI * 2, 0, Math.PI / 2)
    .translate(0, domeBase, 0);
  // Retain the reference nut clearance as the hemisphere radius changes.
  const nutY = domeBase + 0.12 + (r - hydrantDefaults.radius) * 0.65;
  const nut = cityPrimitive.cylinder(0.05, 0.05, 0.07, 6).translate(0, nutY, 0); // hex operating nut on top

  // bolted flange rings where the castings meet: at the bonnet and above the footing
  const bonnetFlange = cityPrimitive
    .cylinder(r * 1.18, r * 1.18, 0.035, 12)
    .translate(0, barrelTop + 0.015, 0);
  const baseFlange = cityPrimitive
    .cylinder(r * 1.28, r * 1.28, 0.04, 12)
    .translate(0, 0.11, 0);

  // Keep the outlets and their caps at the same proportions of the barrel.
  const nozzleY = 0.08 + 0.37 * (h / hydrantDefaults.height);
  const pumperY = 0.08 + 0.32 * (h / hydrantDefaults.height);
  const nozzleL = cityPrimitive
    .cylinder(0.06, 0.06, 0.12, 8)
    .rotateZ(Math.PI / 2)
    .translate(-(r + 0.03), nozzleY, 0);
  const capL = cityPrimitive
    .cylinder(0.07, 0.07, 0.025, 8)
    .rotateZ(Math.PI / 2)
    .translate(-(r + 0.102), nozzleY, 0);
  const nozzleR = cityPrimitive
    .cylinder(0.06, 0.06, 0.12, 8)
    .rotateZ(Math.PI / 2)
    .translate(r + 0.03, nozzleY, 0);
  const capR = cityPrimitive
    .cylinder(0.07, 0.07, 0.025, 8)
    .rotateZ(Math.PI / 2)
    .translate(r + 0.102, nozzleY, 0);

  // larger front pumper nozzle, faces +Z toward the road
  const pumper = cityPrimitive
    .cylinder(0.075, 0.075, 0.12, 8)
    .rotateX(Math.PI / 2)
    .translate(0, pumperY, r + 0.03);
  const pumperCap = cityPrimitive
    .cylinder(0.085, 0.085, 0.025, 8)
    .rotateX(Math.PI / 2)
    .translate(0, pumperY, r + 0.102);

  return mergeCityParts([
    part(footing, HYDRANT_BODY),
    part(barrel, HYDRANT_BODY),
    part(shoulder, HYDRANT_BODY),
    part(dome, HYDRANT_BODY),
    part(bonnetFlange, HYDRANT_BODY),
    part(baseFlange, HYDRANT_BODY),
    part(nozzleL, HYDRANT_BODY),
    part(nozzleR, HYDRANT_BODY),
    part(pumper, HYDRANT_BODY),
    part(capL, HYDRANT_CAP),
    part(capR, HYDRANT_CAP),
    part(pumperCap, HYDRANT_CAP),
    part(nut, HYDRANT_CAP),
  ]);
}

/** Builds the indexed hydrant model and its per-vertex partId material zones. */
export function hydrantGeometry(options: Partial<typeof hydrantDefaults> = {}) {
  const params = { ...hydrantDefaults, ...options };
  if (!Object.values(params).every((v) => Number.isFinite(v) && v > 0))
    throw new RangeError(
      "Street furniture dimensions must be finite and positive.",
    );
  return buildHydrantGeometry(params).geometry;
}
