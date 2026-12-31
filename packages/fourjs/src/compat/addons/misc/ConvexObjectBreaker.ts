import {
  ConvexHull,
  convexGeometry,
  fractureConvexHull,
  measureConvexHull,
  splitConvexHull,
  type ConvexSolid,
  type Point3D,
} from "@fourjs/geometry";
import { createMulberry32 } from "@fourjs/math";
import { BufferGeometry } from "../../geometry.js";
import { Matrix4, Plane, Vector3 } from "../../math.js";
import { Mesh, type MeshSurface } from "../../mesh.js";

/** Mesh type handled by {@link ConvexObjectBreaker}. */
export type BreakableMesh = Mesh<BufferGeometry, MeshSurface>;

/** Result record filled by {@link ConvexObjectBreaker.cutByPlane}. */
export interface CutByPlaneOutput {
  object1: BreakableMesh | null;
  object2: BreakableMesh | null;
}

const hullCache = new WeakMap<BreakableMesh, ConvexSolid>();

function buildLocalHull(mesh: BreakableMesh): ConvexSolid {
  const cached = hullCache.get(mesh);
  if (cached) return cached;
  const pos = mesh.geometry.getAttribute("position");
  if (!pos || pos.count < 4) {
    throw new RangeError(
      "ConvexObjectBreaker requires a mesh with at least 4 position vertices.",
    );
  }
  const points: Point3D[] = [];
  for (let i = 0; i < pos.count; i++) {
    points.push({ x: pos.getX(i), y: pos.getY(i), z: pos.getZ(i) });
  }
  const hull = new ConvexHull(points);
  hullCache.set(mesh, hull);
  return hull;
}

function createCenteredPiece(
  source: BreakableMesh,
  solid: ConvexSolid,
  mass: number,
  velocity: Vector3,
  angularVelocity: Vector3,
  breakable: boolean,
): BreakableMesh {
  const { centroid } = measureConvexHull(solid);
  const nativeGeom = convexGeometry(solid);
  const positions = nativeGeom.positions;
  for (let i = 0; i < positions.length; i += 3) {
    positions[i] -= centroid.x;
    positions[i + 1] -= centroid.y;
    positions[i + 2] -= centroid.z;
  }
  nativeGeom.markDirty();
  const geometry = new BufferGeometry(nativeGeom);
  const piece = new Mesh<BufferGeometry, MeshSurface>(
    geometry,
    source.material,
  );
  const worldCentroid = new Vector3(
    centroid.x,
    centroid.y,
    centroid.z,
  ).applyMatrix4(source.matrixWorld);
  piece.position.copy(worldCentroid);
  piece.quaternion.copy(source.quaternion);
  piece.scale.copy(source.scale);
  piece.updateMatrixWorld(true);
  piece.userData.mass = mass;
  piece.userData.velocity = velocity.clone();
  piece.userData.angularVelocity = angularVelocity.clone();
  piece.userData.breakable = breakable;
  return piece;
}

/** Cuts and fractures convex meshes by planes and impacts via native `@fourjs/geometry` convex solids. */
export class ConvexObjectBreaker {
  readonly #random = createMulberry32(0x42524b52);

  constructor(
    public minSizeForBreak = 1.4,
    public smallDelta = 0.0001,
  ) {}

  /** Registers mass, motion state, and convex hull data on a breakable mesh. */
  prepareBreakableObject(
    object: BreakableMesh,
    mass: number,
    velocity: Vector3,
    angularVelocity: Vector3,
    breakable: boolean,
  ): void {
    object.userData.mass = mass;
    object.userData.velocity = velocity.clone();
    object.userData.angularVelocity = angularVelocity.clone();
    object.userData.breakable = breakable;
    buildLocalHull(object);
  }

  /** Subdivides a convex mesh around an impact point and normal, conserving total mass. */
  subdivideByImpact(
    object: BreakableMesh,
    pointOfImpact: Vector3,
    normal: Vector3,
    maxRadialIterations = 2,
    maxRandomIterations = 1,
  ): BreakableMesh[] {
    object.updateMatrixWorld();
    const hull = buildLocalHull(object);
    const totalVolume = measureConvexHull(hull).volume;
    const totalMass =
      typeof object.userData.mass === "number" ? object.userData.mass : 1;
    const velocity =
      object.userData.velocity instanceof Vector3
        ? object.userData.velocity
        : new Vector3();
    const angularVelocity =
      object.userData.angularVelocity instanceof Vector3
        ? object.userData.angularVelocity
        : new Vector3();
    const breakable = Boolean(object.userData.breakable ?? true);

    const localImpact = pointOfImpact.clone();
    ConvexObjectBreaker.transformTiedVectorInverse(
      localImpact,
      object.matrixWorld,
    );
    const localNormal = normal.clone();
    ConvexObjectBreaker.transformFreeVectorInverse(
      localNormal,
      object.matrixWorld,
    );
    if (localNormal.lengthSq() === 0) localNormal.set(0, 1, 0);
    localNormal.normalize();

    const pieces = fractureConvexHull(hull, localImpact, localNormal, {
      radialPasses: Math.max(0, Math.floor(maxRadialIterations)),
      randomPasses: Math.max(0, Math.floor(maxRandomIterations)),
      random: () => this.#random.nextFloat01(),
    });

    const results: BreakableMesh[] = [];
    for (const solid of pieces) {
      const { volume } = measureConvexHull(solid);
      const mass = totalVolume > 0 ? totalMass * (volume / totalVolume) : 0;
      results.push(
        createCenteredPiece(
          object,
          solid,
          mass,
          velocity,
          angularVelocity,
          breakable,
        ),
      );
    }
    return results;
  }

  /** Splits a convex mesh against a world-space plane, populating {@link output} and returning the piece count. */
  cutByPlane(
    object: BreakableMesh,
    plane: Plane,
    output: CutByPlaneOutput,
  ): number {
    object.updateMatrixWorld();
    const hull = buildLocalHull(object);
    const localPlane = new Plane();
    ConvexObjectBreaker.transformPlaneToLocalSpace(
      plane,
      object.matrixWorld,
      localPlane,
    );
    const cut = splitConvexHull(hull, localPlane, this.smallDelta);
    const totalVolume = measureConvexHull(hull).volume;
    const totalMass =
      typeof object.userData.mass === "number" ? object.userData.mass : 1;
    const velocity =
      object.userData.velocity instanceof Vector3
        ? object.userData.velocity
        : new Vector3();
    const angularVelocity =
      object.userData.angularVelocity instanceof Vector3
        ? object.userData.angularVelocity
        : new Vector3();
    const breakable = Boolean(object.userData.breakable ?? true);

    output.object1 = null;
    output.object2 = null;
    let count = 0;

    if (cut.positive) {
      const { volume } = measureConvexHull(cut.positive);
      output.object1 = createCenteredPiece(
        object,
        cut.positive,
        totalVolume > 0 ? totalMass * (volume / totalVolume) : totalMass,
        velocity,
        angularVelocity,
        breakable,
      );
      count++;
    }
    if (cut.negative) {
      const { volume } = measureConvexHull(cut.negative);
      const piece = createCenteredPiece(
        object,
        cut.negative,
        totalVolume > 0 ? totalMass * (volume / totalVolume) : totalMass,
        velocity,
        angularVelocity,
        breakable,
      );
      if (output.object1 === null) output.object1 = piece;
      else output.object2 = piece;
      count++;
    }
    return count;
  }

  /** Rotates a free vector by the upper 3x3 of {@link m} without translation. */
  static transformFreeVector(v: Vector3, m: Matrix4): Vector3 {
    const x = v.x;
    const y = v.y;
    const z = v.z;
    const e = m.elements;
    v.x = e[0] * x + e[4] * y + e[8] * z;
    v.y = e[1] * x + e[5] * y + e[9] * z;
    v.z = e[2] * x + e[6] * y + e[10] * z;
    return v;
  }

  /** Applies the transpose of the upper 3x3 of {@link m} to a free vector. */
  static transformFreeVectorInverse(v: Vector3, m: Matrix4): Vector3 {
    const x = v.x;
    const y = v.y;
    const z = v.z;
    const e = m.elements;
    v.x = e[0] * x + e[1] * y + e[2] * z;
    v.y = e[4] * x + e[5] * y + e[6] * z;
    v.z = e[8] * x + e[9] * y + e[10] * z;
    return v;
  }

  /** Transforms a world-space point into the local space of rigid transform {@link m}. */
  static transformTiedVectorInverse(v: Vector3, m: Matrix4): Vector3 {
    const e = m.elements;
    v.x -= e[12];
    v.y -= e[13];
    v.z -= e[14];
    return ConvexObjectBreaker.transformFreeVectorInverse(v, m);
  }

  /** Transforms a world-space plane into the local space of rigid transform {@link m}. */
  static transformPlaneToLocalSpace(
    plane: Plane,
    m: Matrix4,
    resultPlane: Plane,
  ): Plane {
    const normal = new Vector3(plane.normal.x, plane.normal.y, plane.normal.z);
    ConvexObjectBreaker.transformFreeVectorInverse(normal, m);
    const point = new Vector3(
      plane.normal.x * -plane.constant,
      plane.normal.y * -plane.constant,
      plane.normal.z * -plane.constant,
    );
    ConvexObjectBreaker.transformTiedVectorInverse(point, m);
    resultPlane.setFromNormalAndCoplanarPoint(normal.normalize(), point);
    return resultPlane;
  }
}
