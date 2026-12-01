import {
  ModelBudget,
  modelDecimal,
  modelError,
  type ModelXmlTag,
} from "./model-package.js";

/** 3MF beam lattice namespace URI. */
export const beamLatticeNamespace =
  "http://schemas.microsoft.com/3dmanufacturing/beamlattice/2017/02";
/** 3MF lattice ball extension namespace URI. */
export const ballLatticeNamespace =
  "http://schemas.microsoft.com/3dmanufacturing/beamlattice/balls/2020/07";

/** Object-local lattice coordinates in metres.
 * @inline
 */
type Point = [x: number, y: number, z: number];
/** Resolved beam endpoints and single joint spheres, in metres and object-local space. */
export interface ThreeMfLattice {
  capped: boolean;
  beams: { start: Point; end: Point; startRadius: number; endRadius: number }[];
  balls: { center: Point; radius: number }[];
}
/** Parsed lattice, retaining authored vertex indices until the whole object has been read. */
export interface PendingThreeMfLattice {
  minimum: number;
  radius: number;
  capped: boolean;
  allBalls: boolean;
  ballRadius?: number;
  beams: { a: number; b: number; r1: number; r2: number }[];
  balls: { id: number; r: number }[];
}
function fail(message: string): never {
  return modelError("3mf", message);
}
function dimensional(value: string | undefined, scale: number) {
  const v = modelDecimal(value) * scale;
  if (!Number.isFinite(Math.fround(v)) || v < 0)
    fail("Invalid 3MF lattice radius or length.");
  return v;
}
function ballAttr(tag: ModelXmlTag, name: string) {
  for (const [key, value] of Object.entries(tag.attrs)) {
    const colon = key.indexOf(":");
    if (
      colon >= 0 &&
      key.slice(colon + 1) === name &&
      tag.namespaces[key.slice(0, colon)] === ballLatticeNamespace
    )
      return value;
  }
}
function vertex(value: string | undefined) {
  if (!value || !/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)))
    fail("Invalid 3MF lattice vertex.");
  return Number(value);
}
/** Resolve a beam or ball declaration while visiting a mesh's XML subtree. */
export function readLatticeTag(
  tag: ModelXmlTag,
  lattice: PendingThreeMfLattice | undefined,
  scale: number,
  budget: ModelBudget,
): PendingThreeMfLattice | undefined {
  const { ns, name, parent, attrs: a } = tag;
  if (
    ns === beamLatticeNamespace &&
    name === "beamlattice" &&
    parent === "mesh"
  ) {
    if (lattice) fail("Duplicate 3MF beam lattice.");
    const cap = a.cap ?? "sphere",
      mode = ballAttr(tag, "ballmode") ?? "none",
      ball = ballAttr(tag, "ballradius");
    if (
      !["butt", "sphere", "hemisphere"].includes(cap) ||
      !["none", "mixed", "all"].includes(mode)
    )
      fail("Invalid 3MF lattice cap or ball mode.");
    if (mode === "all" && ball === undefined)
      fail("3MF all-ball mode requires ballradius.");
    return {
      minimum: dimensional(a.minlength ?? "0", scale),
      radius: dimensional(a.radius, scale),
      capped: cap === "butt",
      allBalls: mode === "all",
      ballRadius: ball === undefined ? undefined : dimensional(ball, scale),
      beams: [],
      balls: [],
    };
  }
  if (!lattice) return;
  if (ns === beamLatticeNamespace && name === "beam" && parent === "beams") {
    const r1 = a.r1 === undefined ? lattice.radius : dimensional(a.r1, scale);
    budget.take(64);
    lattice.beams.push({
      a: vertex(a.v1),
      b: vertex(a.v2),
      r1,
      r2: a.r2 === undefined ? r1 : dimensional(a.r2, scale),
    });
  } else if (
    ns === ballLatticeNamespace &&
    name === "ball" &&
    parent === "balls"
  ) {
    const r = a.r === undefined ? lattice.ballRadius : dimensional(a.r, scale);
    if (r === undefined) fail("Missing 3MF lattice ball radius.");
    budget.take(32);
    lattice.balls.push({ id: vertex(a.vindex), r });
  }
  return lattice;
}
/** Resolve vertex references, remove sub-minimum beams and keep the widest sphere at each joint. */
export function resolveThreeMfLattice(
  source: PendingThreeMfLattice,
  positions: ArrayLike<number>,
  budget: ModelBudget,
): ThreeMfLattice {
  const result: ThreeMfLattice = {
    capped: source.capped,
    beams: [],
    balls: [],
  };
  const radii = new Map<number, number>();
  function point(vertex: number): Point {
    const i = 3 * vertex;
    if (i >= positions.length) fail("3MF lattice vertex index out of range.");
    return [positions[i], positions[i + 1], positions[i + 2]];
  }
  function ball(id: number, r: number) {
    if (r > 0) radii.set(id, Math.max(r, radii.get(id) ?? 0));
  }
  for (const { a, b, r1, r2 } of source.beams) {
    const start = point(a),
      end = point(b);
    const length = Math.hypot(
      end[0] - start[0],
      end[1] - start[1],
      end[2] - start[2],
    );
    if (length === 0 || length < source.minimum || (r1 === 0 && r2 === 0))
      continue;
    // Includes the renderer’s temporary tessellation and merged typed arrays.
    budget.take(8192);
    result.beams.push({ start, end, startRadius: r1, endRadius: r2 });
    if (!source.capped) {
      ball(a, r1);
      ball(b, r2);
    }
    if (source.allBalls) {
      ball(a, source.ballRadius!);
      ball(b, source.ballRadius!);
    }
  }
  for (const { id, r } of source.balls) {
    point(id);
    ball(id, r);
  }
  for (const [id, radius] of radii) {
    budget.take(8192);
    result.balls.push({ center: point(id), radius });
  }
  return result;
}
