import { BufferGeometry } from "fourJS/geometry";
import { LitMaterial, UnlitMaterial } from "fourJS/materials";
import { Vector3 } from "fourJS/math";
import { Renderable } from "fourJS/render";
import { Group, type Scene } from "fourJS/scene";

type Finish = LitMaterial | UnlitMaterial;
type Point = [number, number, number];
const turn = 2 * Math.PI;

// Sweep a bevelled radial cross section around Z. Keep each face flat and
// append directly to one indexed mesh per material and moving assembly.
class Hull {
  private positions: number[] = [];
  private normals: number[] = [];
  private indices: number[] = [];

  private face(points: Point[]) {
    const [a, b, c] = points;
    const u = new Vector3(...b).sub(new Vector3(...a));
    const v = new Vector3(...c).sub(new Vector3(...a));
    const n = u.cross(v).normalize();
    const first = this.positions.length / 3;
    for (const p of points) {
      this.positions.push(...p);
      this.normals.push(n.x, n.y, n.z);
    }
    for (let j = 2; j < points.length; j++)
      this.indices.push(first, first + j - 1, first + j);
  }

  arc(
    angle: number,
    width: number,
    inner: number,
    outer: number,
    back: number,
    front: number,
    bevel: number,
  ) {
    const section = (theta: number): Point[] => {
      const pt = (r: number, z: number): Point => [
        r * Math.cos(theta),
        r * Math.sin(theta),
        z,
      ];
      if (!bevel)
        return [
          pt(inner, back),
          pt(outer, back),
          pt(outer, front),
          pt(inner, front),
        ];
      return [
        pt(inner + bevel, back),
        pt(outer - bevel, back),
        pt(outer, back + bevel),
        pt(outer, front - bevel),
        pt(outer - bevel, front),
        pt(inner + bevel, front),
        pt(inner, front - bevel),
        pt(inner, back + bevel),
      ];
    };
    const count = Math.ceil(width / 0.07);
    const start = angle - width / 2;
    let prev = section(start);
    this.face(prev);
    for (let i = 1; i <= count; i++) {
      const next = section(start + (width * i) / count);
      for (let j = 0; j < prev.length; j++) {
        const k = (j + 1) % prev.length;
        this.face([prev[j], next[j], next[k], prev[k]]);
      }
      prev = next;
    }
    this.face(prev.reverse());
  }

  geometry() {
    return new BufferGeometry({
      mode: "triangles",
      positions: new Float32Array(this.positions),
      normals: new Float32Array(this.normals),
      indices: new Uint32Array(this.indices),
    });
  }
}

function assembly(scene: Scene) {
  const group = new Group();
  scene.add(group);
  const batches = new Map<Finish, Hull>();
  return {
    panel(
      this: void,
      material: Finish,
      angle: number,
      width: number,
      inner: number,
      outer: number,
      back: number,
      front: number,
      bevel = 0,
    ) {
      let hull = batches.get(material);
      if (!hull) {
        hull = new Hull();
        batches.set(material, hull);
      }
      hull.arc(angle, width, inner, outer, back, front, bevel);
    },
    finish() {
      for (const [material, hull] of batches)
        group.add(new Renderable(hull.geometry(), material));
      return group;
    },
  };
}

/** Build a fixed service ring and two independent magnetic bearing races. */
export function buildStation(
  scene: Scene,
): (seconds: number, power: number) => void {
  const ceramic = new LitMaterial({ color: [0.95, 0.97, 1, 1] });
  const alloy = new LitMaterial({ color: [0.43, 0.53, 0.64, 1] });
  const carbon = new LitMaterial({ color: [0.055, 0.075, 0.105, 1] });
  const gold = new LitMaterial({ color: [1, 0.58, 0.11, 1] });
  const amber = new LitMaterial({ color: [0.8, 0.32, 0.055, 1] });
  const cell = new LitMaterial({ color: [0.075, 0.18, 0.46, 1] });
  const cyan = new UnlitMaterial({ color: [0.12, 0.95, 1, 1] });
  const beacon = new UnlitMaterial({ color: [1, 0.3, 0.075, 1] });
  const body = assembly(scene);
  const { panel } = body;

  for (let i = 0; i < 24; i++) {
    const a = (i * turn) / 24;
    const service = i % 5 === 2;
    const edge = i % 3 === 0 ? 2.57 : 2.48;
    panel(carbon, a, turn / 24, 2.04, 2.41, -0.37, 0.37, 0.06);
    panel(
      service ? alloy : ceramic,
      a,
      0.228,
      2.09,
      edge,
      -0.425,
      0.425,
      0.048,
    );
    // Recessed collars and exposed longitudinal ribs between armour plates.
    const seam = a + turn / 48;
    panel(alloy, seam, 0.019, 2.11, 2.45, -0.403, 0.403);
    panel(gold, seam, 0.012, 2.26, 2.37, -0.409, 0.409);
    for (let j = -2; j <= 2; j++) {
      const z = j * 0.115;
      panel(carbon, a, 0.16, edge - 0.014, edge + 0.012, z - 0.037, z + 0.037);
      panel(
        j === 0 ? gold : alloy,
        a,
        0.137,
        edge + 0.011,
        edge + 0.028,
        z - 0.009,
        z + 0.009,
      );
    }
    // Different cable trays, vents and identification marks on each side.
    panel(carbon, a, 0.172, 2.19, 2.32, 0.419, 0.435);
    panel(service ? amber : gold, a - 0.045, 0.073, 2.2, 2.31, 0.43, 0.45);
    for (let j = 0; j < 5; j++)
      panel(alloy, a + 0.009 + j * 0.017, 0.009, 2.2, 2.31, 0.431, 0.455);
    panel(i % 4 === 0 ? beacon : cyan, a, 0.136, 2.353, 2.375, 0.422, 0.436);
    panel(carbon, a, 0.155, 2.17, 2.38, -0.44, -0.418);
    panel(gold, a, 0.129, 2.19, 2.26, -0.45, -0.439);
    panel(cyan, a, 0.094, 2.32, 2.35, -0.45, -0.438);
    if (service) {
      panel(carbon, a, 0.178, 2.16, 2.41, 0.453, 0.525, 0.018);
      panel(ceramic, a - 0.032, 0.089, 2.18, 2.39, 0.52, 0.61, 0.025);
      panel(gold, a + 0.045, 0.052, 2.19, 2.38, 0.52, 0.575, 0.013);
      panel(beacon, a - 0.032, 0.047, 2.256, 2.284, 0.608, 0.619);
    }
  }

  // Offset pairs of photovoltaic wings with foil hinge boxes and cell grids.
  for (const slot of [0, 3, 7, 12, 15, 19]) {
    const a = (slot * turn) / 24;
    panel(carbon, a, 0.117, 2.42, 2.93, -0.17, 0.17, 0.035);
    panel(gold, a, 0.094, 2.54, 2.83, -0.2, 0.2, 0.031);
    panel(ceramic, a, 0.072, 2.83, 3.07, -0.164, 0.164, 0.034);
    panel(beacon, a, 0.046, 3.069, 3.08, -0.07, 0.07);
    for (const side of [-1, 1]) {
      const center = a + side * 0.145;
      panel(alloy, center, 0.217, 2.643, 3.018, -0.037, 0.037);
      for (let j = 0; j < 6; j++) {
        const b = center + (j - 2.5) * 0.034;
        for (let row = 0; row < 4; row++) {
          const r = 2.657 + row * 0.088;
          panel(cell, b, 0.032, r, r + 0.082, -0.045, 0.045);
        }
      }
      panel(gold, center, 0.207, 2.63, 2.657, -0.055, 0.055);
    }
  }
  body.finish();

  const forward = assembly(scene);
  const aft = assembly(scene);
  for (let i = 0; i < 36; i++) {
    const a = (i * turn) / 36;
    const clamp = i % 6 === 0;
    forward.panel(carbon, a, turn / 36, 1.69, 2.075, 0.08, 0.345, 0.032);
    forward.panel(
      clamp ? gold : alloy,
      a,
      0.156,
      1.73,
      2.033,
      0.34,
      0.47,
      0.028,
    );
    forward.panel(carbon, a, 0.122, 1.781, 1.978, 0.465, 0.484);
    forward.panel(cyan, a, 0.103, 1.802, 1.845, 0.48, 0.49);
    forward.panel(
      clamp ? amber : ceramic,
      a,
      0.114,
      1.877,
      1.982,
      0.48,
      clamp ? 0.637 : 0.522,
      0.013,
    );
    forward.panel(cyan, a, 0.143, 1.678, 1.701, 0.147, 0.238);
    aft.panel(carbon, a, turn / 36, 1.735, 2.077, -0.39, 0.072, 0.035);
    aft.panel(
      i % 3 === 0 ? gold : ceramic,
      a,
      0.142,
      1.76,
      2.01,
      -0.53,
      -0.382,
      0.041,
    );
    aft.panel(cyan, a, 0.115, 1.82, 1.902, -0.54, -0.524);
    aft.panel(alloy, a, 0.112, 1.706, 1.743, -0.32, 0.01);
    aft.panel(
      i % 3 === 0 ? beacon : cyan,
      a,
      0.085,
      1.699,
      1.71,
      -0.236,
      -0.133,
    );
  }
  const front = forward.finish();
  const rear = aft.finish();
  const axis = new Vector3(0, 0, 1);
  return (seconds, power) => {
    front.rotation.setFromAxisAngle(axis, seconds * 0.12 + power * 0.24);
    rear.rotation.setFromAxisAngle(axis, -seconds * 0.17 - power * 0.45);
    cyan.setColor(
      0.06 + power * 0.54,
      0.51 + power * 0.49,
      0.77 + power * 0.23,
    );
    beacon.setColor(1, 0.31 + 0.28 * Math.sin(4 * seconds), 0.05);
  };
}
