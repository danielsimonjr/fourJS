import {
  rollerCoasterShadowGeometry,
  rollerCoasterSkyGeometry,
  rollerCoasterSupportsGeometry,
  rollerCoasterTrackGeometry,
  rollerCoasterTreesGeometry,
} from "@fourjs/geometry";
import { createMulberry32 } from "@fourjs/math";
import { BufferGeometry } from "../../geometry.js";
import { Raycaster } from "../../raycaster.js";
import { Vector3 } from "../../math.js";
import type { Object3D } from "../../object3d.js";

/** Curve contract accepted by the RollerCoaster geometry builders. */
export interface RollerCoasterCurve {
  getPointAt(t: number): { x: number; y: number; z: number };
  getTangentAt(t: number): { x: number; y: number; z: number };
}

/** Procedural roller-coaster track geometry backed by native `@fourjs/geometry`. */
export class RollerCoasterGeometry extends BufferGeometry {
  override type = "RollerCoasterGeometry";

  constructor(curve: RollerCoasterCurve, divisions = 1500) {
    super(rollerCoasterTrackGeometry(curve, divisions));
  }
}

/** Procedural roller-coaster vertical support columns backed by native `@fourjs/geometry`. */
export class RollerCoasterLiftersGeometry extends BufferGeometry {
  override type = "RollerCoasterLiftersGeometry";

  constructor(curve: RollerCoasterCurve, divisions = 100) {
    super(rollerCoasterSupportsGeometry(curve, divisions));
  }
}

/** Ground-projected track shadow ribbon backed by native `@fourjs/geometry`. */
export class RollerCoasterShadowGeometry extends BufferGeometry {
  override type = "RollerCoasterShadowGeometry";

  constructor(
    curve: Pick<RollerCoasterCurve, "getPointAt">,
    divisions = 500,
    width = 0.6,
  ) {
    super(rollerCoasterShadowGeometry(curve, divisions, width));
  }
}

/** Procedural horizontal cloud-quad sky canopy backed by native `@fourjs/geometry`. */
export class SkyGeometry extends BufferGeometry {
  override type = "SkyGeometry";

  constructor(count = 100, random?: () => number) {
    const rng = random ?? (() => createMulberry32(1).nextFloat01());
    const seeded = random
      ? rng
      : (() => {
          const gen = createMulberry32(1337);
          return () => gen.nextFloat01();
        })();
    super(rollerCoasterSkyGeometry(seeded, count));
  }
}

/** Procedural crossed-plane trees scattered onto a landscape mesh via raycasting. */
export class TreesGeometry extends BufferGeometry {
  override type = "TreesGeometry";

  constructor(
    landscape: Object3D | ((x: number, z: number) => number | null),
    attempts = 200,
    random?: () => number,
  ) {
    const seeded =
      random ??
      (() => {
        const gen = createMulberry32(4242);
        return () => gen.nextFloat01();
      })();
    const sampleHeight: (x: number, z: number) => number | null =
      typeof landscape === "function"
        ? landscape
        : (() => {
            const raycaster = new Raycaster();
            const origin = new Vector3();
            const down = new Vector3(0, -1, 0);
            landscape.updateMatrixWorld(true);
            return (x: number, z: number): number | null => {
              origin.set(x, 50, z);
              raycaster.set(origin, down);
              const hits = raycaster.intersectObject(landscape, true);
              return hits.length > 0 ? hits[0].point.y : null;
            };
          })();
    super(rollerCoasterTreesGeometry(sampleHeight, seeded, attempts));
  }
}
