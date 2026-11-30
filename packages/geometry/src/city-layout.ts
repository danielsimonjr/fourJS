/**
 * Placement adapted from Three.js r187 CityGenerator.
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
import { createMulberry32, Matrix4, Quaternion, Vector3 } from "@fourjs/math";

const defaults = {
  seed: 1,
  street: 22,
  lot: 30,
  lotsX: 3,
  lotsZ: 2,
  blocksX: 2,
  blocksZ: 2,
  curbHeight: 0.15, // ~6 in standard curb reveal / sidewalk height above the road
  curbRadius: 5,
  sidewalkWidth: 5, // walkable strip between the street wall and the curb ( NYC ~15 ft )
};
/** Controls the dimensions, lot subdivisions and furniture seed of a city grid. */
export type CityOptions = Partial<typeof defaults>;
/** Builds deterministic tower specifications, proxy transforms, sidewalks and street-furniture placements. */
export function generateCity(options: CityOptions = {}) {
  const p = { ...defaults, ...options };
  const counts = [p.lotsX, p.lotsZ, p.blocksX, p.blocksZ];
  if (
    !Object.values(p).every(Number.isFinite) ||
    counts.some((n) => !Number.isSafeInteger(n) || n < 1) ||
    counts.reduce((a, b) => a * b, 1) > 4096 ||
    p.lot <= 0 ||
    p.lot > 512 ||
    p.sidewalkWidth < 0 ||
    p.street < 0 ||
    p.curbHeight < 0 ||
    p.curbRadius < 0
  )
    throw new RangeError("Invalid city dimensions or lot count.");
  const L = cityLayout(p);
  if (Math.min(L.innerLotX, L.innerLotZ) <= 1.4)
    throw new RangeError("Sidewalks leave too little space for buildings.");
  const source = createMulberry32(p.seed >>> 0 || 1),
    random = () => source.nextFloat01();
  const towers = [],
    shapes = [];
  const curb = p.curbHeight;
  const sw = p.sidewalkWidth;
  const slabs = [];

  for (let bx = 0; bx < L.blocksX; bx++) {
    for (let bz = 0; bz < L.blocksZ; bz++) {
      const blockX = -L.cityW / 2 + bx * (L.blockW + L.street);
      const blockZ = -L.cityD / 2 + bz * (L.blockD + L.street);

      if (curb > 0) {
        slabs.push(
          new Matrix4().makeTranslation(
            blockX + L.blockW / 2,
            0,
            blockZ + L.blockD / 2,
          ),
        );
      }

      // the lots sit in an inner zone set back from the block edge by the
      // sidewalk width, so a real walking strip is left between the street
      // wall and the curb. buildings front onto that building line.
      const zoneX = blockX + sw,
        zoneZ = blockZ + sw;

      for (let lx = 0; lx < L.lotsX; lx++) {
        for (let lz = 0; lz < L.lotsZ; lz++) {
          // a chamfered corner only reads as architecture when it faces the
          // block's corner ( the street intersection ), so only the four corner
          // lots are cut, each toward its own outward corner; the rest stay square
          const cornerX = lx === 0 ? -1 : lx === L.lotsX - 1 ? 1 : 0;
          const cornerZ = lz === 0 ? -1 : lz === L.lotsZ - 1 ? 1 : 0;
          const onCorner = cornerX !== 0 && cornerZ !== 0;

          const tall = random();

          // nearly fill the lot so neighbours abut into a continuous street
          // wall; the small slack goes to the interior side ( a light well )
          const fw = L.innerLotX - (0.4 + random() * 1);
          const fd = L.innerLotZ - (0.4 + random() * 1);

          const totalHeight = 38 + tall * tall * 114; // a few tall towers, mostly mid-rise

          const shape = {
            seed: Math.floor(random() * 100000),
            totalHeight,
            footprint: { width: fw, depth: fd },
            floorHeight: 3.4 + random() * 1.8,
            bayWidth: 1.9 + random() * 2.1,
            pierWidth: 0.4 + random() * 0.5,
            pierDepth: 0.3 + random() * 0.4,
            chamferWidth: onCorner ? 3 + random() * 4 : 0,
            chamferCornerX: cornerX,
            chamferCornerZ: cornerZ,
            setbackDepth: random() < 0.4 ? 0.8 + random() * 2 : 0, // only some towers step back at the crown; the rest rise flat
            stringCourseEvery:
              random() < 0.85 ? 3 + Math.floor(random() * 6) : 0,
          };

          // place within the lot, fronted toward the streets it borders so its
          // outer faces land on the building line; interior columns stay centred
          const lotLeft = zoneX + lx * L.innerLotX,
            lotNear = zoneZ + lz * L.innerLotZ;
          const cx =
            cornerX === -1
              ? lotLeft + fw / 2
              : cornerX === 1
                ? lotLeft + L.innerLotX - fw / 2
                : lotLeft + L.innerLotX / 2;
          const cz =
            cornerZ === -1
              ? lotNear + fd / 2
              : cornerZ === 1
                ? lotNear + L.innerLotZ - fd / 2
                : lotNear + L.innerLotZ / 2;
          shapes.push(shape);
          // record a plain box matching this tower for the GI proxy
          towers.push({
            x: cx,
            y: curb + totalHeight / 2,
            z: cz,
            w: fw,
            h: totalHeight,
            d: fd,
          });
        }
      }
    }
  }

  const top = p.curbHeight;
  const lights = [],
    signals = [],
    cans = [],
    benches = [],
    hydrants = [],
    trees = [],
    people = [],
    cars = [];

  // the kerbside mix of a New York street: yellow cabs over an almost
  // entirely grayscale fleet ( black livery cars, whites, silvers,
  // graphites ), with a dark navy, a burgundy or a bronze only here and
  // there. cumulative weights, so common colours repeat like they do kerb
  // to kerb
  const carColor = () => {
    const r = random();
    for (const [threshold, color] of CAR_COLORS)
      if (r < threshold) return color;
    return CAR_COLORS[CAR_COLORS.length - 1][1];
  };

  for (let bx = 0; bx < L.blocksX; bx++) {
    for (let bz = 0; bz < L.blocksZ; bz++) {
      const blockX = -L.cityW / 2 + bx * (L.blockW + L.street);
      const blockZ = -L.cityD / 2 + bz * (L.blockD + L.street);
      const edges = blockEdges(blockX, blockZ, L.blockW, L.blockD);

      for (const e of edges) {
        const len = e.length;

        // cars on opposite kerbs of a street face opposite ways ( with the
        // traffic on their side ), keyed off which way the kerb faces
        const fdir = Math.sign(e.nx + e.nz) || 1;

        // a point on the sidewalk, `lateral` metres in from the curb
        const onWalk = (t: number, lateral: number) =>
          place(
            e.x0 + e.dx * t - e.nx * lateral,
            top,
            e.z0 + e.dz * t - e.nz * lateral,
            e.nx,
            e.nz,
          );

        // streetlights spaced along the curb, facing the road so the arm reaches over it
        const lc = Math.max(1, Math.round(len / 30));
        for (let i = 0; i < lc; i++)
          lights.push(onWalk((len * (i + 0.5)) / lc, 0.8));

        // street trees in curbside pits, offset from the lights, clear of the corners
        const tc = Math.max(1, Math.round(len / 16));
        for (let i = 0; i < tc; i++) {
          const t = (len * (i + 0.5)) / tc + 5;
          if (t > 7 && t < len - 7 && random() < 0.85) {
            // random yaw and height so no two street trees read as copies
            trees.push(
              placeYawScale(
                e.x0 + e.dx * t - e.nx * 1.5,
                top,
                e.z0 + e.dz * t - e.nz * 1.5,
                random() * Math.PI * 2,
                0.8 + random() * 0.5,
              ),
            );
          }
        }

        // a single hydrant on the kerb, its no-parking zone honoured below
        const hydT = len * (0.25 + random() * 0.5);
        hydrants.push(onWalk(hydT, 0.7));

        // a bench facing the street on some edges
        if (random() < 0.4)
          benches.push(onWalk(len * (0.3 + random() * 0.4), 1.7));

        // pedestrians scattered across the walking strip, facing any way
        const pc = Math.max(2, Math.round(len / 9));
        for (let i = 0; i < pc; i++) {
          if (random() < 0.7) {
            const t = (len * (i + random())) / pc;
            const lateral = 0.9 + random() * (sw - 2);
            people.push(
              placeYawScale(
                e.x0 + e.dx * t - e.nx * lateral,
                top,
                e.z0 + e.dz * t - e.nz * lateral,
                random() * Math.PI * 2,
                0.92 + random() * 0.16,
              ),
            );
          }
        }

        // parked cars in the kerb lane, nose-to-tail with gaps, clear of the
        // corners ( daylighting ) and the hydrant
        for (let t = 9; t < len - 9; t += 5.8) {
          if (Math.abs(t - hydT) > 3 && random() < 0.72) {
            cars.push({
              matrix: place(
                e.x0 + e.dx * t + e.nx * 1.5,
                0,
                e.z0 + e.dz * t + e.nz * 1.5,
                e.dx * fdir,
                e.dz * fdir,
              ),
              color: carColor(),
            });
          }
        }

        // the occasional vehicle out in a travel lane
        for (let t = 14; t < len - 14; t += 13) {
          if (random() < 0.4)
            cars.push({
              matrix: place(
                e.x0 + e.dx * t + e.nx * 5.5,
                0,
                e.z0 + e.dz * t + e.nz * 5.5,
                e.dx * fdir,
                e.dz * fdir,
              ),
              color: carColor(),
            });
        }
      }

      // at two opposite corners: a mast-arm signal reaching over the crossing,
      // and a litter basket on every corner just along the kerb
      const corners = [
        [0, 0],
        [1, 0],
        [0, 1],
        [1, 1],
      ];
      for (const [cx, cz] of corners) {
        const x = blockX + cx * L.blockW,
          z = blockZ + cz * L.blockD;
        const ix = cx ? -1 : 1,
          iz = cz ? -1 : 1; // inward, toward the block centre

        if (cx === cz)
          signals.push(place(x + ix * 1.4, top, z + iz * 1.4, -ix, -iz));
        cans.push(place(x + ix * 2.2, top, z + iz * 2.2, ix, iz));
      }
    }
  }

  const proxyMatrices = new Float32Array(towers.length * 16);
  const transform = new Matrix4();
  for (const [i, tower] of towers.entries()) {
    transform
      .makeScale(tower.w, tower.h, tower.d)
      .setPosition(tower.x, tower.y, tower.z);
    proxyMatrices.set(transform.elements, i * 16);
  }
  return {
    layout: L,
    towers,
    shapes,
    proxyMatrices,
    sidewalks: slabs,
    furniture: {
      lights,
      signals,
      cans,
      benches,
      hydrants,
      trees,
      people,
      cars,
    },
  };
}
function cityLayout(parameters: Required<CityOptions>) {
  const { street, lot, lotsX, lotsZ, blocksX, blocksZ, sidewalkWidth } =
    parameters;

  const blockW = lotsX * lot;
  const blockD = lotsZ * lot;

  // the lots tile the inner zone left after the sidewalk strip is taken from
  // every edge; buildings front onto its perimeter ( the building line )
  const innerLotX = (blockW - 2 * sidewalkWidth) / lotsX;
  const innerLotZ = (blockD - 2 * sidewalkWidth) / lotsZ;

  return {
    street,
    lot,
    lotsX,
    lotsZ,
    blocksX,
    blocksZ,
    blockW,
    blockD,
    sidewalkWidth,
    innerLotX,
    innerLotZ,
    cityW: blocksX * blockW + (blocksX - 1) * street,
    cityD: blocksZ * blockD + (blocksZ - 1) * street,
  };
}

const CAR_COLORS = [
  [0.22, 0xf5c518], // yellow cab
  [0.42, 0x111216], // black ( livery sedans and SUVs )
  [0.59, 0xe9e8e3], // white
  [0.72, 0xb2b5b8], // silver
  [0.84, 0x3e4247], // graphite
  [0.9, 0x74787c], // mid grey
  [0.95, 0x1c2a3f], // dark navy
  [0.98, 0x571f1f], // burgundy
  [1.01, 0x5c4834], // bronze
];

function blockEdges(x: number, z: number, w: number, d: number) {
  return [
    { x0: x, z0: z, dx: 1, dz: 0, nx: 0, nz: -1, length: w },
    { x0: x, z0: z + d, dx: 1, dz: 0, nx: 0, nz: 1, length: w },
    { x0: x, z0: z, dx: 0, dz: 1, nx: -1, nz: 0, length: d },
    { x0: x + w, z0: z, dx: 0, dz: 1, nx: 1, nz: 0, length: d },
  ];
}

const _f = /*@__PURE__*/ new Vector3();
const _r = /*@__PURE__*/ new Vector3();
const _up = /*@__PURE__*/ new Vector3(0, 1, 0);

// a placement matrix at ( x, y, z ) whose local +Z faces ( faceX, faceZ ) in the
// XZ plane, so a canonical model authored facing +Z turns to face that way
function place(x: number, y: number, z: number, faceX: number, faceZ: number) {
  _f.set(faceX, 0, faceZ).normalize();
  _r.crossVectors(_up, _f).normalize();
  return new Matrix4().makeBasis(_r, _up, _f).setPosition(x, y, z);
}

const _q = /*@__PURE__*/ new Quaternion();
const _pos = /*@__PURE__*/ new Vector3();
const _sca = /*@__PURE__*/ new Vector3();

// a placement with a free yaw and a uniform scale, so repeated instances ( trees,
// pedestrians ) read as individuals rather than copies
function placeYawScale(
  x: number,
  y: number,
  z: number,
  yaw: number,
  scale: number,
) {
  _q.setFromAxisAngle(_up, yaw);
  return new Matrix4().compose(
    _pos.set(x, y, z),
    _q,
    _sca.set(scale, scale, scale),
  );
}
