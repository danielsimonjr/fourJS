/*!
 * Seeded facade construction adapted from the Three.js r187 SkyscraperGenerator addon.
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
import {
  createMulberry32,
  Matrix3,
  Matrix4,
  Vector2,
  Vector3,
} from "@fourjs/math";
import { BufferAttribute } from "./buffer-attribute.js";
import { BufferGeometry } from "./buffer-geometry.js";
import { boxGeometry, planeGeometry } from "./primitives.js";
import { extrudeGeometry, latheGeometry } from "./primitives-3d.js";
import { triangulatePolygon } from "./tessellation.js";
import { transformGeometry } from "./transform-geometry.js";
import { mergeGeometries } from "./merge-geometries.js";

const WALL = 0,
  PIER = 1,
  FRAME = 2,
  ORNAMENT = 3,
  GLASS = 4,
  AC = 5,
  SHOPGLASS = 6,
  STORE = 7,
  AWNING = 8;
const WINDOW_HEIGHT_RATIO = 0.62,
  WINDOW_BORDER = 0.1,
  BRICK = { height: 0.3, length: 0.6 };
const _scale = new Vector3(),
  _point = new Vector3(),
  _identity = new Matrix4();
const defaults = {
  seed: 35,
  totalHeight: 140,
  floorHeight: 4,
  bayWidth: 2.6,
  stringCourseEvery: 6,
  chamferWidth: 4,
  chamferCornerX: 1,
  chamferCornerZ: 1,
  setbackDepth: 1.5,
  acChance: 0.12,
};
/** Dimensions in metres, facade tier proportions and seeded architectural controls. */
export type SkyscraperOptions = Partial<
  typeof defaults & ReturnType<typeof randomStyle>
>;
type Style = typeof defaults &
  ReturnType<typeof randomStyle> & { windowHeight: number };
interface Room {
  center: Vector3;
  size: Vector2;
}
type AddPier = (
  frame: FaceFrame,
  u: number,
  vBottom: number,
  height: number,
) => void;
interface Storefront {
  glass: Matrix4[];
  glassRooms: Room[];
  mullions: Matrix4[];
  storeBands: Matrix4[];
  backWalls: Matrix4[];
  awnings: Matrix4[];
  addPier: AddPier;
}
interface FacadeGroup {
  geometry: BufferGeometry;
  matrices: Matrix4[];
  partId: number;
  rooms?: Room[];
  rigid?: boolean;
}

/** Consumes geometry to produce a triangle list suitable for baking multiple placements. */
function nonIndexed(geometry: BufferGeometry) {
  if (!geometry.indices) return geometry;
  const result = geometry.toNonIndexed();
  geometry.dispose();
  return result;
}
function merge(parts: BufferGeometry[]) {
  const geometries = parts.map(nonIndexed);
  const result = mergeGeometries(geometries);
  for (const g of geometries) g.dispose();
  return result;
}
function moved(g: BufferGeometry, m: Matrix4) {
  const result = transformGeometry(g, m);
  g.dispose();
  return result;
}
function translate(g: BufferGeometry, x: number, y: number, z: number) {
  return moved(g, new Matrix4().makeTranslation(x, y, z));
}
function plane(w: number, h: number) {
  return planeGeometry({ width: w, height: h });
}
function box(w: number, h: number, d: number) {
  return boxGeometry({ width: w, height: h, depth: d });
}
function bakeGroups(groups: FacadeGroup[]) {
  let total = 0;
  for (const group of groups)
    total += group.geometry.vertexCount * group.matrices.length;

  const position = new Float32Array(total * 3);
  const normal = new Float32Array(total * 3);
  const uv = new Float32Array(total * 2);
  const partId = new Float32Array(total);
  // per-window interior-mapping room ( centre + size ) the glass pane looks into; only
  // the glass group writes it, every other vertex stays zero. baked per vertex so the
  // material reads each building's own room sizes without a global uniform.
  const roomCenter = new Float32Array(total * 3);
  const roomSize = new Float32Array(total * 2);

  let w = 0;
  const ranges: { start: number; count: number; part: number }[] = [];
  const normalMatrix = new Matrix3();

  for (const group of groups) {
    const start = w;
    const geometry = group.geometry;
    const P = geometry.positions;
    const N = geometry.normals!;
    const U = geometry.uvs!;
    const count = geometry.vertexCount;
    const id = group.partId;
    const rooms = group.rooms; // per-instance { center, size }, glass only
    const rigid = group.rigid === true; // pure rotation ( + translation ): the normal matrix is the rotation itself

    for (let i = 0; i < group.matrices.length; i++) {
      const room = rooms?.[i];

      const matrix = group.matrices[i];
      const e = matrix.elements;
      const e0 = e[0],
        e1 = e[1],
        e2 = e[2],
        e4 = e[4],
        e5 = e[5],
        e6 = e[6],
        e8 = e[8],
        e9 = e[9],
        e10 = e[10],
        e12 = e[12],
        e13 = e[13],
        e14 = e[14];

      // for a rigid frame the inverse-transpose equals the rotation, so its columns
      // are read straight from the matrix and the per-instance 3×3 inverse is skipped
      let n0, n1, n2, n3, n4, n5, n6, n7, n8;

      if (rigid) {
        n0 = e0;
        n1 = e1;
        n2 = e2;
        n3 = e4;
        n4 = e5;
        n5 = e6;
        n6 = e8;
        n7 = e9;
        n8 = e10;
      } else {
        const ne = normalMatrix.getNormalMatrix(matrix).elements;
        n0 = ne[0];
        n1 = ne[1];
        n2 = ne[2];
        n3 = ne[3];
        n4 = ne[4];
        n5 = ne[5];
        n6 = ne[6];
        n7 = ne[7];
        n8 = ne[8];
      }

      for (let v = 0; v < count; v++) {
        const v3 = v * 3,
          w3 = w * 3;
        const x = P[v3],
          y = P[v3 + 1],
          z = P[v3 + 2];
        const wx = e0 * x + e4 * y + e8 * z + e12;
        const wy = e1 * x + e5 * y + e9 * z + e13;
        const wz = e2 * x + e6 * y + e10 * z + e14;
        position[w3] = wx;
        position[w3 + 1] = wy;
        position[w3 + 2] = wz;

        const nx = N[v3],
          ny = N[v3 + 1],
          nz = N[v3 + 2];
        const tx = n0 * nx + n3 * ny + n6 * nz,
          ty = n1 * nx + n4 * ny + n7 * nz,
          tz = n2 * nx + n5 * ny + n8 * nz;
        const inv = 1 / (Math.sqrt(tx * tx + ty * ty + tz * tz) || 1);
        normal[w3] = tx * inv;
        normal[w3 + 1] = ty * inv;
        normal[w3 + 2] = tz * inv;

        uv[w * 2] = U[v * 2];
        uv[w * 2 + 1] = U[v * 2 + 1];
        partId[w] = id;

        if (room) {
          roomCenter[w3] = room.center.x;
          roomCenter[w3 + 1] = room.center.y;
          roomCenter[w3 + 2] = room.center.z;
          roomSize[w * 2] = room.size.x;
          roomSize[w * 2 + 1] = room.size.y;
        }

        w++;
      }
    }

    if (w > start) ranges.push({ start, count: w - start, part: id });
  }

  const geometry = new BufferGeometry({
    positions: position,
    normals: normal,
    uvs: uv,
  });
  geometry.setAttribute("partId", new BufferAttribute(partId, 1));
  geometry.setAttribute("roomCenter", new BufferAttribute(roomCenter, 3));
  geometry.setAttribute("roomSize", new BufferAttribute(roomSize, 2));
  for (const range of ranges)
    geometry.addGroup(range.start, range.count, range.part);
  return geometry;
}
function floorHash(f: number, frame: FaceFrame, k: number) {
  const s =
    Math.sin(f * 12.9898 + frame.origin.x * 0.07 + frame.origin.z * 0.131 + k) *
    43758.5453;
  return s - Math.floor(s);
}
function randomStyle(random: () => number) {
  const base = 0.1 + random() * 0.07;
  const crown = 0.08 + random() * 0.08;

  return {
    footprint: { width: 26 + random() * 18, depth: 20 + random() * 14 },
    tierFractions: { base, crown },
    pierWidth: 0.4 + random() * 0.4,
    pierDepth: 0.3 + random() * 0.3,
    windowReveal: 0.12 + random() * 0.1,
    stringCourseHeight: 0.5 + random() * 0.5,
    archBayWidthRatio: Math.round(1.5 + random() * 1.5),
    archRise: 0.4 + random() * 0.5,
    baseStyle: random() < 0.22 ? "arcade" : "storefront", // most towers get retail storefronts; a few take a grand arcade
  };
}
/** Builds one native triangle mesh. Material slots and the partId attribute identify its nine physical surfaces. */
export function skyscraperGeometry(
  options: SkyscraperOptions = {},
): BufferGeometry {
  const source = createMulberry32((options.seed ?? defaults.seed) >>> 0 || 1);
  const random = () => source.nextFloat01();

  // precedence: fixed defaults < seed-driven style < caller parameters

  const p: Style = {
    ...defaults,
    ...randomStyle(random),
    ...options,
    windowHeight: 0,
  };
  const dims = [
    p.totalHeight,
    p.floorHeight,
    p.bayWidth,
    p.pierWidth,
    p.pierDepth,
    p.windowReveal,
    p.stringCourseHeight,
    p.archBayWidthRatio,
    p.footprint.width,
    p.footprint.depth,
  ];
  if (
    dims.some((v) => !Number.isFinite(v) || v <= 0) ||
    !Object.values(p.tierFractions).every(
      (v) => Number.isFinite(v) && v >= 0,
    ) ||
    !Number.isFinite(p.stringCourseEvery) ||
    p.stringCourseEvery < 0 ||
    (p.stringCourseEvery > 0 && p.stringCourseEvery < 1) ||
    !Number.isFinite(p.setbackDepth) ||
    p.setbackDepth < 0 ||
    !Number.isFinite(p.chamferWidth) ||
    p.chamferWidth < 0 ||
    !Number.isFinite(p.archRise) ||
    !Number.isFinite(p.acChance) ||
    p.tierFractions.base + p.tierFractions.crown > 1
  )
    throw new RangeError("Invalid skyscraper dimensions or tiers.");

  // snap the masonry-driving dimensions to the brick module so the procedural
  // brickwork ( courses up local Y, columns along each face ) lines up with the
  // geometry: a whole number of courses per floor and bricks per bay
  const vModule = BRICK.height * 2; // a course pair, so floor / window halves still land on a joint
  p.floorHeight = Math.max(
    vModule * 3,
    Math.round(p.floorHeight / vModule) * vModule,
  );
  p.windowHeight =
    Math.round((p.floorHeight * WINDOW_HEIGHT_RATIO) / vModule) * vModule;
  p.bayWidth = Math.max(
    BRICK.length * 3,
    Math.round(p.bayWidth / BRICK.length) * BRICK.length,
  );
  p.pierWidth = Math.max(
    BRICK.length,
    Math.round(p.pierWidth / BRICK.length) * BRICK.length,
  );

  // vertical layout: base / shaft / crown as whole floor counts, so every floor
  // line sits on a course ( the requested total height is rounded to suit )
  const floors = Math.max(3, Math.round(p.totalHeight / p.floorHeight));
  const baseFloors = Math.max(1, Math.round(floors * p.tierFractions.base));
  const crownFloors = Math.max(1, Math.round(floors * p.tierFractions.crown));
  const shaftFloors = Math.max(1, floors - baseFloors - crownFloors);

  if (
    ((floors + 3) * (p.footprint.width + p.footprint.depth)) / p.bayWidth >
      24000 ||
    p.bayWidth <= p.pierWidth + 0.2
  )
    throw new RangeError("Unsupported skyscraper bay count or width.");
  const baseHeight = baseFloors * p.floorHeight;
  const crownHeight = crownFloors * p.floorHeight;
  const shaftHeight = shaftFloors * p.floorHeight;
  p.totalHeight = baseHeight + shaftHeight + crownHeight;

  const baseTop = baseHeight;
  const shaftTop = baseHeight + shaftHeight;

  // one accumulator per kind of part, mostly instance matrices. kept separate so the
  // bake below can order them by draw order ( which controls overdraw ), not build order.

  const windows: Matrix4[] = [];
  const glass: Matrix4[] = [];
  const glassRooms: Room[] = []; // per-glass interior-mapping room ( centre + size ), aligned with `glass`
  const backWalls: Matrix4[] = []; // the thin wall closing the volume behind the glass
  const bands: Matrix4[] = []; // spandrel bands, one at each floor line
  const shopGlass: Matrix4[] = []; // ground-floor display glazing ( scaled unit quads )
  const shopRooms: Room[] = []; // interior-mapping room per shop, aligned with shopGlass
  const mullions: Matrix4[] = []; // slim shopfront dividers
  const storeBands: Matrix4[] = []; // storefront bulkhead and signboard fascia
  const awnings: Matrix4[] = []; // projecting shop awnings
  const piers = new Map<number, Matrix4[]>(); // pier height -> matrices, so each tier's continuous piers share one geometry
  const trim: Matrix4[] = []; // cornices and parapets ( axis-aligned unit boxes )
  const acUnits: Matrix4[] = []; // window air-conditioner boxes on a random subset of shaft windows
  const finials: Matrix4[] = []; // pinnacles along the crown
  const extras: BufferGeometry[] = []; // bespoke geometry: the base arcade and the setback / roof slabs

  const addPier: AddPier = (frame, u, vBottom, height) => {
    const key = Math.round(height * 1000); // bucket equal pier heights ( a number key, no string )
    if (piers.has(key) === false) piers.set(key, []);
    piers.get(key)!.push(frame.matrix(u, vBottom, 0));
  };

  // footprints: full mass, and the inset crown after the setback

  const footprint = buildFootprint(
    p.footprint.width,
    p.footprint.depth,
    p.chamferWidth,
    p.chamferCornerX,
    p.chamferCornerZ,
  );
  const faces = buildFaces(footprint);

  const inset = p.setbackDepth * p.bayWidth;
  const crownFootprint = buildFootprint(
    Math.max(p.bayWidth * 2, p.footprint.width - inset * 2),
    Math.max(p.bayWidth * 2, p.footprint.depth - inset * 2),
    Math.max(0, p.chamferWidth - inset),
    p.chamferCornerX,
    p.chamferCornerZ,
  );
  const crownFaces = buildFaces(crownFootprint);

  // --- generate the parts -----------------------------------------------

  const crownCornice = p.stringCourseHeight * 1.6; // the crown's heavy cap; its piers stop below it

  // the street-level retail floor; a few larger towers take a grand arcade instead
  const groundHeight = p.floorHeight;
  const useArcade = p.baseStyle === "arcade" && baseHeight > groundHeight * 1.5;

  // shaft and crown are the same facade over different faces, spans and pier heights;
  // the masonry base above the storefront is that facade again
  const tiers = [
    {
      faces,
      bottom: baseTop,
      height: shaftHeight,
      pierHeight: shaftHeight,
      ac: acUnits,
    },
    {
      faces: crownFaces,
      bottom: shaftTop,
      height: crownHeight,
      pierHeight: crownHeight - crownCornice,
      ac: null,
    },
  ];

  if (!useArcade && baseHeight > groundHeight + 0.1) {
    tiers.push({
      faces,
      bottom: groundHeight,
      height: baseHeight - groundHeight,
      pierHeight: baseHeight - groundHeight,
      ac: null,
    });
  }

  for (const t of tiers) {
    for (const frame of t.faces) {
      addWindows(
        frame,
        windows,
        glass,
        glassRooms,
        t.ac,
        t.bottom,
        t.height,
        p,
      );
      addWall(backWalls, frame, t.bottom, t.bottom + t.height, 0.8, -0.6);
      addSpandrelBands(bands, frame, t.bottom, t.height, p);
      addPiers(frame, t.bottom, t.pierHeight, p, addPier);
    }
  }

  // the ground floor: NYC retail storefronts, or a grand gothic arcade. either is
  // capped by the base string course
  const storefront = {
    glass: shopGlass,
    glassRooms: shopRooms,
    mullions,
    storeBands,
    backWalls,
    awnings,
    addPier,
  };
  for (const frame of faces) {
    if (useArcade) addArcade(extras, frame, baseHeight, p);
    else addStorefront(frame, groundHeight, p, storefront);

    addCornice(
      trim,
      frame,
      baseTop - p.stringCourseHeight,
      p.stringCourseHeight,
      0.5,
    );
  }

  // periodic string courses banding the shaft
  if (p.stringCourseEvery > 0) {
    for (
      let f = p.stringCourseEvery;
      f < shaftFloors;
      f += p.stringCourseEvery
    ) {
      for (const frame of faces)
        addCornice(
          trim,
          frame,
          baseTop + f * p.floorHeight - p.stringCourseHeight * 0.5,
          p.stringCourseHeight,
          0.3,
        );
    }
  }

  // the crown's heavy cornice, its parapet and the finials along the top
  for (const frame of crownFaces) {
    addCornice(trim, frame, p.totalHeight - crownCornice, crownCornice, 0.9);
    addParapet(trim, frame, p.totalHeight, p);
    addFinials(frame, finials, shaftTop, crownHeight, p);
  }

  // thin slabs capping the setback ledge and the roof
  extras.push(slab(footprint, shaftTop, 0.6));
  extras.push(slab(crownFootprint, p.totalHeight, 0.6));

  // --- bake every part into one geometry ---------------------------------

  // one mesh = one draw the renderer can't sort, so bake order is draw order: the
  // facade front-to-back, the backing wall last so its hidden fragments never shade.

  const _unitBox = nonIndexed(box(1, 1, 1)),
    _unitPlane = nonIndexed(plane(1, 1));
  const groups: FacadeGroup[] = [
    {
      geometry: buildWindowGeometry(p),
      matrices: windows,
      partId: FRAME,
      rigid: true,
    },
    {
      geometry: nonIndexed(buildGlassGeometry(p)),
      matrices: glass,
      partId: GLASS,
      rooms: glassRooms,
      rigid: true,
    },
    {
      geometry: _unitPlane,
      matrices: shopGlass,
      partId: SHOPGLASS,
      rooms: shopRooms,
    }, // scaled per shop, so not rigid
    { geometry: _unitBox, matrices: mullions, partId: FRAME },
    { geometry: _unitBox, matrices: storeBands, partId: STORE },
    { geometry: _unitBox, matrices: awnings, partId: AWNING },
    { geometry: _unitBox, matrices: bands, partId: WALL },
  ];

  for (const [key, matrices] of piers)
    groups.push({
      geometry: buildPierGeometry(p, key / 1000),
      matrices,
      partId: PIER,
      rigid: true,
    });

  groups.push({ geometry: _unitBox, matrices: trim, partId: WALL }); // cornices, parapets
  groups.push({ geometry: _unitBox, matrices: acUnits, partId: AC });
  groups.push({
    geometry: nonIndexed(buildFinialGeometry(p)),
    matrices: finials,
    partId: ORNAMENT,
    rigid: true,
  });

  for (const geometry of extras)
    groups.push({
      geometry: nonIndexed(geometry),
      matrices: [_identity],
      partId: WALL,
      rigid: true,
    }); // base arcade + slabs, in building-local space

  groups.push({ geometry: _unitBox, matrices: backWalls, partId: WALL }); // last — hidden behind the facade

  const geometry = bakeGroups(groups);

  for (const piece of new Set(groups.map((group) => group.geometry)))
    piece.dispose();
  return geometry;
}
function buildFootprint(
  width: number,
  depth: number,
  chamfer: number,
  cornerX = 1,
  cornerZ = 1,
) {
  const hw = width / 2;
  const hd = depth / 2;
  const c = Math.min(chamfer, hw, hd);

  // the four corners, counter-clockwise
  const corners = [
    new Vector2(hw, hd),
    new Vector2(-hw, hd),
    new Vector2(-hw, -hd),
    new Vector2(hw, -hd),
  ];

  const points = [];

  for (let i = 0; i < corners.length; i++) {
    const corner = corners[i];

    // cut the requested corner: replace it with two points pulled back along
    // each adjacent edge, leaving a 45° face that points out to that corner
    if (
      c > 0 &&
      Math.sign(corner.x) === cornerX &&
      Math.sign(corner.y) === cornerZ
    ) {
      const prev = corners[(i + 3) % 4];
      const next = corners[(i + 1) % 4];
      points.push(corner.clone().lerp(prev, c / corner.distanceTo(prev)));
      points.push(corner.clone().lerp(next, c / corner.distanceTo(next)));
    } else {
      points.push(corner.clone());
    }
  }

  return points;
}
function buildFaces(points: Vector2[]) {
  const faces = [];
  const up = new Vector3(0, 1, 0);

  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];

    // outward normal: perpendicular to the edge, pointing away from the
    // origin (the footprint is centred there)

    const n = new Vector3(b.y - a.y, 0, -(b.x - a.x)).normalize();
    const mid = new Vector3((a.x + b.x) / 2, 0, (a.y + b.y) / 2);
    if (n.dot(mid) < 0) n.negate();

    // right-handed basis: u = v × n, so makeBasis( u, v, n ) is a pure rotation

    const u = new Vector3().crossVectors(up, n).normalize();

    const pa = new Vector3(a.x, 0, a.y);
    const pb = new Vector3(b.x, 0, b.y);
    const length = pa.distanceTo(pb);

    // the edge end that u points away from becomes the origin

    const origin = pb.clone().sub(pa).dot(u) > 0 ? pa : pb;

    faces.push(new FaceFrame(origin, u, up.clone(), n, length));
  }

  return faces;
}
function boxMatrix(
  frame: FaceFrame,
  u: number,
  v: number,
  w: number,
  sizeU: number,
  sizeV: number,
  sizeN: number,
) {
  return new Matrix4()
    .makeBasis(frame.u, frame.v, frame.n)
    .scale(_scale.set(sizeU, sizeV, sizeN))
    .setPosition(frame.point(u, v, w, _point));
}
function addWall(
  target: Matrix4[],
  frame: FaceFrame,
  vBottom: number,
  vTop: number,
  thickness = 0.8,
  front = 0,
) {
  const h = vTop - vBottom;
  target.push(
    boxMatrix(
      frame,
      frame.length / 2,
      vBottom + h / 2,
      front - thickness / 2,
      frame.length + thickness * 2,
      h,
      thickness,
    ),
  );
}
function addSpandrelBands(
  target: Matrix4[],
  frame: FaceFrame,
  vBottom: number,
  height: number,
  p: Style,
) {
  const floors = Math.max(1, Math.round(height / p.floorHeight));
  const fh = height / floors;
  const bandHeight = p.floorHeight - p.windowHeight; // whole courses: floor minus the glazed opening

  // pull the ends in by the band depth so a band doesn't poke its end-cap
  // into the plane of the perpendicular face at the corners ( overdraw )
  const bandLength = Math.max(0.2, frame.length - 0.6);

  const vTop = vBottom + height;

  for (let f = 0; f <= floors; f++) {
    // the end bands ( f = 0 / f = floors ) are centred on the tier boundary; clamp
    // them so they don't extend into the neighbouring tier
    const center = vBottom + f * fh;
    const top = Math.min(center + bandHeight / 2, vTop);
    const bottom = Math.max(center - bandHeight / 2, vBottom);
    const h = top - bottom;
    if (h <= 0) continue;

    // front flush at w = 0, meeting the backing wall behind
    target.push(
      boxMatrix(
        frame,
        frame.length / 2,
        (top + bottom) / 2,
        -0.3,
        bandLength,
        h,
        0.6,
      ),
    );
  }
}
function addCornice(
  target: Matrix4[],
  frame: FaceFrame,
  vBottom: number,
  height: number,
  depth: number,
) {
  target.push(
    boxMatrix(
      frame,
      frame.length / 2,
      vBottom + height * 0.275,
      depth / 2,
      frame.length,
      height * 0.55,
      depth,
    ),
  );
  target.push(
    boxMatrix(
      frame,
      frame.length / 2,
      vBottom + height * 0.775,
      depth * 0.85,
      frame.length,
      height * 0.45,
      depth * 1.7,
    ),
  );
}
function addParapet(
  target: Matrix4[],
  frame: FaceFrame,
  vTop: number,
  p: Style,
) {
  const height = 1.4;
  target.push(
    boxMatrix(
      frame,
      frame.length / 2,
      vTop + height / 2,
      p.pierDepth * 0.4,
      frame.length,
      height,
      p.pierDepth * 0.8,
    ),
  );
}
function addStorefront(
  frame: FaceFrame,
  height: number,
  p: Style,
  parts: Storefront,
) {
  const bulkhead = 0.5; // the solid kickplate the glazing stands on
  const fascia = Math.min(0.9, height * 0.22); // the signboard band above the glass
  const glassBottom = bulkhead;
  const glassHeight = height - fascia - bulkhead;
  const len = frame.length;

  // a stone bulkhead and a projecting signboard band run the full face
  parts.storeBands.push(
    boxMatrix(frame, len / 2, bulkhead / 2, 0, len, bulkhead, 0.55),
  );
  parts.storeBands.push(
    boxMatrix(frame, len / 2, height - fascia / 2, 0.08, len, fascia, 0.72),
  );

  // the shop interior wall behind the glazing
  addWall(parts.backWalls, frame, 0, height, 0.8, -0.6);

  // shopfronts are wider than the window bays above, so group bays into ~4 m shops
  const shopWidth = Math.max(4, p.bayWidth * 2);
  const { count, margin, width } = frame.bays(shopWidth);

  for (let i = 0; i < count; i++) {
    const x0 = margin + i * width;
    const cx = x0 + width / 2;

    // a structural pier at each shopfront edge, full ground-floor height ( the far
    // end is the shared corner the next face piers, like addPiers )
    parts.addPier(frame, x0, 0, height);

    // the display glazing for this shop, set back behind the frame, with the
    // interior-mapping room it looks into ( one shop-wide, ground-floor-tall box )
    const reveal = 0.18;
    const gw = width - p.pierWidth - 0.12;
    const cy = glassBottom + glassHeight / 2;
    parts.glass.push(boxMatrix(frame, cx, cy, -reveal, gw, glassHeight, 1));
    parts.glassRooms.push({
      center: frame.point(cx, cy, -reveal),
      size: new Vector2(gw, glassHeight),
    });

    // two slim mullions dividing the shopfront into three lights
    parts.mullions.push(
      boxMatrix(
        frame,
        x0 + width / 3,
        glassBottom + glassHeight / 2,
        0,
        0.08,
        glassHeight,
        0.16,
      ),
    );
    parts.mullions.push(
      boxMatrix(
        frame,
        x0 + (width * 2) / 3,
        glassBottom + glassHeight / 2,
        0,
        0.08,
        glassHeight,
        0.16,
      ),
    );

    // an awning over roughly half the shops, projecting from below the signboard
    const r =
      Math.sin(i * 23.7 + frame.origin.x * 0.21 + frame.origin.z * 0.11) *
      43758.5453;
    if (r - Math.floor(r) < 0.5) {
      const depth = 1.3;
      parts.awnings.push(
        boxMatrix(
          frame,
          cx,
          height - fascia - 0.12,
          depth / 2 + 0.05,
          width - 0.3,
          0.14,
          depth,
        ),
      );
    }
  }
}
function addPiers(
  frame: FaceFrame,
  vBottom: number,
  height: number,
  p: Style,
  addPier: AddPier,
) {
  const { count, margin, width } = frame.bays(p.bayWidth);

  // a pier on every bay edge except the far end: that corner is shared with
  // the next face, which places its own pier there, so emitting both would
  // stack two piers at each corner

  for (let i = 0; i < count; i++) {
    addPier(frame, margin + i * width, vBottom, height);
  }
}
function addWindows(
  frame: FaceFrame,
  windows: Matrix4[],
  glass: Matrix4[],
  glassRooms: Room[],
  acUnits: Matrix4[] | null,
  vBottom: number,
  height: number,
  p: Style,
) {
  const { count, margin, width } = frame.bays(p.bayWidth);
  const floors = Math.max(1, Math.round(height / p.floorHeight));
  const fh = height / floors;

  // a window AC unit sitting on the sill, protruding from the facade. about half the window
  // width, capped at a real unit's size ( ~0.66 m ) and kept wider than tall, sticking out
  // about half its width
  const acW = Math.min((p.bayWidth - p.pierWidth) * 0.55, 0.66);
  const acH = acW * 0.6;
  const acD = acW * 0.5;
  const acV = -p.windowHeight / 2 + acH / 2 + WINDOW_BORDER; // bottom rests on the sill ( the top of the window's bottom frame rail )

  // a real ~0.66 m unit looks lost in a wide opening, so only fit ACs where it still spans a
  // fair share of the window — in practice, the narrower ( older-style ) windows
  const acFits = acW >= (width - p.pierWidth) * 0.34;

  for (let f = 0; f < floors; f++) {
    const cy = vBottom + (f + 0.5) * fh;

    // the interior-mapping room module: one floor tall, a run of two or three bays
    // wide, chosen per floor so neighbouring windows share an interior. the choice
    // is deterministic ( seeded by the floor and the face ) so it is stable, and the
    // run is recorded per window so the material can ray-march the right box.
    const roomBays = floorHash(f, frame, 0) > 0.5 ? 3 : 2;
    const roomPhase = Math.floor(floorHash(f, frame, 1) * roomBays);

    for (let b = 0; b < count; b++) {
      const cx = margin + (b + 0.5) * width;

      windows.push(frame.matrix(cx, cy, 0));
      glass.push(frame.matrix(cx, cy, -p.windowReveal));

      // the run of bays this window's room spans, clamped at the face ends, recorded
      // as the room's centre on the facade and its width × height in metres
      const room = Math.floor((b + roomPhase) / roomBays);
      const bStart = Math.max(0, room * roomBays - roomPhase);
      const bEnd = Math.min(count, (room + 1) * roomBays - roomPhase);
      const span = bEnd - bStart;
      glassRooms.push({
        center: frame.point(
          margin + (bStart + span / 2) * width,
          cy,
          -p.windowReveal,
        ),
        size: new Vector2(span * width, fh - 1),
      }); // centred on the glass plane, so the interior is anchored to the pane it is drawn on

      if (acUnits && acFits) {
        // deterministic per-window hash ( varies per face via the frame origin )
        const r =
          Math.sin(
            f * 41.3 + b * 12.7 + frame.origin.x * 0.13 + frame.origin.z * 0.31,
          ) * 43758.5453;
        // the back tucks into the window reveal ( just in front of the glass ) so the unit sits
        // in the opening instead of floating on the facade
        const acW0 = acD / 2 - p.windowReveal + 0.04;
        if (r - Math.floor(r) < p.acChance)
          acUnits.push(boxMatrix(frame, cx, cy + acV, acW0, acW, acH, acD));
      }
    }
  }
}
function addFinials(
  frame: FaceFrame,
  finials: Matrix4[],
  vBottom: number,
  height: number,
  p: Style,
) {
  const { count, margin, width } = frame.bays(p.bayWidth);
  const top = vBottom + height;

  // skip the far-end bay edge: it is the shared corner the next face also
  // caps, so emitting both would stack two finials at each corner

  for (let i = 0; i < count; i++) {
    finials.push(
      new Matrix4().setPosition(
        frame.point(margin + i * width, top, p.pierDepth * 0.5, _point),
      ),
    );
  }
}
class FaceFrame {
  constructor(
    readonly origin: Vector3,
    readonly u: Vector3,
    readonly v: Vector3,
    readonly n: Vector3,
    readonly length: number,
  ) {}

  point(u: number, v: number, w: number, target = new Vector3()) {
    return target
      .copy(this.origin)
      .addScaledVector(this.u, u)
      .addScaledVector(this.v, v)
      .addScaledVector(this.n, w);
  }

  /** Places a piece authored in the canonical local frame ( x across, y up, z outward ). */
  matrix(u: number, v: number, w: number) {
    return new Matrix4()
      .makeBasis(this.u, this.v, this.n)
      .setPosition(this.point(u, v, w, _point));
  }

  /** How many bays of `bayWidth` fit, with the remainder split into end margins. */
  bays(bayWidth: number) {
    const count = Math.max(1, Math.floor(this.length / bayWidth));
    const margin = (this.length - count * bayWidth) / 2;

    return { count, margin, width: bayWidth };
  }
}

/** Triangulates the visible front surface without generating invisible back faces. */
function frontFace(
  outline: Vector2[],
  holes: Vector2[][] = [],
): BufferGeometry {
  const points = outline.concat(...holes);
  const positions = new Float32Array(points.length * 3),
    normals = new Float32Array(positions.length),
    uvs = new Float32Array(points.length * 2);
  points.forEach((p, i) => {
    positions[i * 3] = uvs[i * 2] = p.x;
    positions[i * 3 + 1] = uvs[i * 2 + 1] = p.y;
    normals[i * 3 + 2] = 1;
  });
  return new BufferGeometry({
    positions,
    normals,
    uvs,
    indices: triangulatePolygon(outline, holes),
  });
}
function rectangle(x: number, y: number, w: number, h: number): Vector2[] {
  return [
    new Vector2(x, y),
    new Vector2(x + w, y),
    new Vector2(x + w, y + h),
    new Vector2(x, y + h),
  ];
}

function slab(
  footprint: Vector2[],
  y: number,
  thickness: number,
): BufferGeometry {
  const center = new Vector2();
  for (const point of footprint) center.add(point);
  center.divideScalar(footprint.length);
  const inner = footprint.map((p) => {
    const delta = center.clone().sub(p);
    return p.clone().addScaledVector(delta, 0.8 / (delta.length() || 1));
  });
  const cap = extrudeGeometry({ shape: inner, depth: thickness });
  return moved(
    cap,
    new Matrix4()
      .makeRotationX(Math.PI / 2)
      .setPosition(0, y - 0.2 - thickness / 2, 0),
  );
}
function addArcade(
  target: BufferGeometry[],
  frame: FaceFrame,
  height: number,
  p: Style,
): void {
  const archWidth = p.bayWidth * p.archBayWidthRatio,
    { count, margin } = frame.bays(archWidth);
  const sill = height * 0.04,
    spring = height * 0.55,
    apex = Math.min(
      height * 0.96,
      spring + (archWidth / 2) * (0.8 + p.archRise),
    );
  const holes: Vector2[][] = [];
  const positions: number[] = [],
    normals: number[] = [];
  for (let bay = 0; bay < count; bay++) {
    const cx = margin + (bay + 0.5) * archWidth,
      half = archWidth * 0.34;
    const hole = [new Vector2(cx - half, sill), new Vector2(cx - half, spring)];
    for (const [ax, ay, bx, by, ex, ey] of [
      [cx - half, spring, cx - half, apex, cx, apex],
      [cx, apex, cx + half, apex, cx + half, spring],
    ]) {
      for (let step = 1; step <= 8; step++) {
        const t = step / 8,
          r = 1 - t;
        hole.push(
          new Vector2(
            r * r * ax + 2 * r * t * bx + t * t * ex,
            r * r * ay + 2 * r * t * by + t * t * ey,
          ),
        );
      }
    }
    hole.push(new Vector2(cx + half, sill));
    holes.push(hole);
    for (let j = 0; j < hole.length; j++) {
      const a = hole[j],
        b = hole[(j + 1) % hole.length],
        dx = b.x - a.x,
        dy = b.y - a.y,
        length = Math.hypot(dx, dy);
      positions.push(
        a.x,
        a.y,
        0,
        a.x,
        a.y,
        -1.1,
        b.x,
        b.y,
        -1.1,
        a.x,
        a.y,
        0,
        b.x,
        b.y,
        -1.1,
        b.x,
        b.y,
        0,
      );
      for (let k = 0; k < 6; k++) normals.push(dy / length, -dx / length, 0);
    }
  }
  const front = frontFace(rectangle(0, 0, frame.length, height), holes);
  const reveals = new BufferGeometry({
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    uvs: new Float32Array((positions.length * 2) / 3),
  });
  target.push(
    moved(merge([front, reveals]), frame.matrix(0, 0, 0)),
    moved(
      plane(frame.length, height),
      frame.matrix(frame.length / 2, height / 2, -1.5),
    ),
  );
}
function buildPierGeometry(p: Style, height: number): BufferGeometry {
  const pilaster = Math.max(1, height - 0.6);
  return merge([
    translate(
      box(p.pierWidth, height, p.pierDepth * 0.6),
      0,
      height / 2,
      p.pierDepth * 0.3,
    ),
    translate(
      box(p.pierWidth * 0.55, pilaster, p.pierDepth * 0.45),
      0,
      pilaster / 2,
      p.pierDepth * 0.825,
    ),
  ]);
}
function buildWindowGeometry(p: Style): BufferGeometry {
  const w = p.bayWidth - p.pierWidth,
    h = p.windowHeight,
    depth = p.windowReveal,
    iw = w / 2 - WINDOW_BORDER,
    ih = h / 2 - WINDOW_BORDER;
  const front = frontFace(rectangle(-w / 2, -h / 2, w, h), [
    rectangle(-iw, -ih, iw * 2, ih * 2).reverse(),
  ]);
  const cheek = (
    x: number,
    y: number,
    rx: number,
    ry: number,
    sw: number,
    sh: number,
  ) =>
    moved(
      plane(sw, sh),
      new Matrix4()
        .makeRotationY(ry)
        .multiply(new Matrix4().makeRotationX(rx))
        .setPosition(x, y, -depth / 2),
    );
  return merge([
    front,
    cheek(-iw, 0, 0, Math.PI / 2, depth, ih * 2),
    cheek(iw, 0, 0, -Math.PI / 2, depth, ih * 2),
    cheek(0, -ih, -Math.PI / 2, 0, iw * 2, depth),
    cheek(0, ih, Math.PI / 2, 0, iw * 2, depth),
    translate(plane(iw * 2, 0.05), 0, h * 0.04, -depth + 0.02),
  ]);
}
function buildGlassGeometry(p: Style) {
  return plane(
    p.bayWidth - p.pierWidth - 2 * WINDOW_BORDER,
    p.windowHeight - 2 * WINDOW_BORDER,
  );
}
function buildFinialGeometry(p: Style) {
  const s = p.pierWidth;
  return latheGeometry({
    segments: 8,
    points: [
      { x: 0, y: 0 },
      { x: s * 0.9, y: 0 },
      { x: s * 0.9, y: s * 0.4 },
      { x: s * 0.55, y: s },
      { x: 0, y: s * 3.2 },
    ],
  });
}
